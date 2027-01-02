import { formattingMarks, punctuation } from './typing'
import { ManuscriptBeatDialog } from './StoryBeatDialog'
import { buildToolbar } from './storyToolbar'
import { localFind } from './localFind'
import { typewriter } from './typewriter'
import { proofing, refreshProofing } from './proofing'
import { flushSync } from 'react-dom'
import { commands, consumeQuery, StoryDialog, type StoryCommand } from './StoryCommands'
import type { EditorEntity, ThreadEdit } from './types/vault'
import { editedProse } from './proseSerialization'
import { readAnnotation, type Marker, type Annotation } from './annotations'
import { beats, insertBeat, sceneIdentity, beatEditors, type BeatEdit } from './beats'
import { memo, useState, useEffectEvent, useLayoutEffect, useRef, type RefObject } from 'react'
import type { Node } from '@milkdown/kit/prose/model'
import { CrepeBuilder } from '@milkdown/crepe/builder'
import { blockEdit } from '@milkdown/crepe/feature/block-edit'
import { toolbar } from '@milkdown/crepe/feature/toolbar'
import { linkTooltip } from '@milkdown/crepe/feature/link-tooltip'
import { listenerConfigCtx } from '@milkdown/kit/plugin/listener'
import type { EditorView } from '@milkdown/kit/prose/view'
import {
  documentSerializerCtx,
  markdownSourceKey,
  editorViewCtx,
  parserCtx,
  serializerCtx,
  remarkStringifyOptionsCtx,
} from '@milkdown/kit/core'
import { hrSchema } from '@milkdown/kit/preset/commonmark'
import { NodeSelection, TextSelection, type Selection } from '@milkdown/kit/prose/state'
import { manuscript, proseInput, runFormat } from './manuscript'

export interface EditorHandle {
  focus(): void
  jumpToScene(index: number): void
  format(action: string): void
  markdown(state?: EditorView['state']): string
  view: EditorView
  parse(markdown: string): Node
  changed(): boolean
  markSaved(markdown: string): void
}

interface Props {
  ref: RefObject<EditorHandle | null>
  entities?: EditorEntity[]
  onCommand?: (action: string) => void
  initial: string
  createChapter?: () => void
  chapter?: boolean
  onScene?: (scene: number, beat?: number) => void
  onUpdate: (words: number, dirty: boolean, scenes: number) => void
  onAnnotations?: (items: Marker[]) => void
  onReady?: () => void
  saveBeat?: (body: string, threads: ThreadEdit[]) => Promise<void>
  onError: (error: string) => void
}

// One mount per document. Crepe owns all DOM below the host and all edit history.
export const EditorPane = memo(function EditorPane({
  ref,
  initial,
  entities,
  onCommand,
  chapter,
  createChapter,
  onScene,
  onUpdate,
  onAnnotations,
  onReady,
  onError,
  saveBeat,
}: Props) {
  const [beat, setBeat] = useState<BeatEdit>()
  const [dialog, setDialog] = useState<{ command: StoryCommand; breakPos?: number }>()
  function openBreak(target: EventTarget) {
    const view = ref.current?.view
    if (!view || !(target instanceof HTMLHRElement) || target.parentElement !== view.dom) return
    const index = Array.prototype.indexOf.call(view.dom.childNodes, target)
    const breakPos = view.posAtDOM(view.dom, index)
    if (view.state.doc.nodeAt(breakPos)?.type.name === 'hr') setDialog({ command: 'scene', breakPos })
  }
  const action = useEffectEvent((id: string) => onCommand?.(id))
  const host = useRef<HTMLDivElement>(null)
  const initialText = useRef(initial)
  const report = useEffectEvent((scene: number, beat?: number) => onScene?.(scene, beat))
  const update = useEffectEvent(onUpdate)
  const create = useEffectEvent(() => createChapter?.())
  const mounted = useEffectEvent(() => onReady?.())
  const fail = useEffectEvent(onError)
  const names = useEffectEvent(() => (entities ?? []).flatMap((e) => [e.name, ...e.aliases]))
  useLayoutEffect(() => {
    refreshProofing()
  }, [entities])

  useLayoutEffect(() => {
    const element = host.current!
    const editor = new CrepeBuilder({
      root: element,
      defaultValue: initialText.current,
      preserveSource: true,
    })
      .addFeature(linkTooltip)
      .addFeature(toolbar, { buildToolbar })
      .addFeature(blockEdit, {
        textGroup: { h4: null, h5: null, h6: null, divider: null },
        advancedGroup: null,
        buildMenu(builder) {
          const group = builder.addGroup('story', 'Story & Vault')
          const icons = {
            beat: '◆',
            scene: '⁂',
            note: '✎',
            epigraph: '“',
            character: '@',
            location: '⌖',
            item: '◇',
            link: '↗',
            snapshot: '◉',
            goal: '◎',
            export: '⇧',
          }
          for (const id of Object.keys(commands) as StoryCommand[]) {
            group.addItem(id, {
              label: commands[id],
              icon: '<span>' + icons[id] + '</span>',
              onRun(ctx) {
                const view = ctx.get(editorViewCtx)
                if (!consumeQuery(view)) return
                if (id === 'beat' || id === 'note') insertBeat(view, id)
                else if (id === 'export' || id === 'snapshot' || id === 'goal') action(id)
                else setDialog({ command: id })
              },
            })
          }
        },
      })
    editor.editor.config((ctx) => ctx.set(listenerConfigCtx, { debounce: 500 }))
    editor.editor.use(beats)
    if (chapter) editor.editor.use(sceneIdentity)
    editor.editor.use(typewriter)
    editor.editor.use(localFind)
    editor.editor.use(punctuation)
    editor.editor.use(formattingMarks)
    editor.editor.use(proofing(names, fail))
    // Both rule spellings share scene navigation and keyboard handling.
    editor.editor.config((ctx) =>
      ctx.update(hrSchema.key, (previous) => (context) => {
        const rule = previous(context)
        return {
          ...rule,
          attrs: { stars: { default: false } },
          toDOM: () => [
            'hr',
            {
              role: 'button',
              tabindex: '0',
              'aria-label': 'Edit scene details',
              title: 'Edit scene details',
            },
          ],
          toMarkdown: {
            ...rule.toMarkdown,
            runner(state, node) {
              state.addNode('thematicBreak', undefined, undefined, { stars: Boolean(node.attrs.stars) })
            },
          },
        }
      }),
    )
    editor.editor.config((ctx) =>
      ctx.update(remarkStringifyOptionsCtx, (options) => ({
        ...options,
        emphasis: '*' as const,
        strong: '*' as const,
        rule: '-' as const,
        ruleRepetition: 3,
        ruleSpaces: false,
        handlers: {
          ...options.handlers,
          thematicBreak(node: { stars?: boolean }) {
            return node.stars === true ? '***' : '---'
          },
          // Keep vault links readable by the Markdown indexer without touching code nodes.
          text(node: { value: string }, parent, state, info) {
            const siblings = parent?.children ?? []
            const index = state.indexStack[state.indexStack.length - 1]
            const escaped = state.safe(node.value, {
              ...info,
              beforeNode: siblings[index - 1],
              afterNode: siblings[index + 1],
            })
            return escaped.replace(/(?<!\\)\\\[\\\[([^[\]\n]+)\]\]/g, '[[$1]]')
          },
        },
      })),
    )
    let disposed = false
    let removeListeners: (() => void) | undefined
    let baseline = initialText.current
    let original: Node
    let cachedDoc: Node
    let cachedBody: string
    function markdown(state = ref.current!.view.state) {
      const doc = state.doc
      if (doc === cachedDoc) return cachedBody
      if (doc.eq(original)) return initialText.current
      const body = editor.editor.action(
        (ctx) =>
          editedProse(state, ctx.get(serializerCtx), ctx.get(parserCtx)) ??
          ctx.get(documentSerializerCtx)(doc, markdownSourceKey.getState(state)),
      )
      cachedDoc = doc
      // A rule at byte zero would be parsed as the start of YAML on reopen.
      cachedBody = chapter && /^---(?:\n|$)/.test(body) ? '\n' + body : body
      return cachedBody
    }
    const changed = () => markdown() !== baseline
    let sceneDoc: Node | undefined
    let positions: number[] = []
    let boundaries: { pos: number; beat?: number }[] = []
    function sceneStarts() {
      const doc = ref.current?.view.state.doc
      if (doc && doc === sceneDoc) return positions
      sceneDoc = doc
      const starts = [0]
      boundaries = []
      if (chapter)
        doc?.forEach((node, offset) => {
          if (node.type.name === 'hr') {
            starts.push(offset + node.nodeSize)
            boundaries.push({ pos: offset + node.nodeSize })
          } else if (node.type.name === 'beat_marker') {
            boundaries.push({ pos: offset, beat: offset })
          }
        })
      positions = starts
      return starts
    }
    const annotations = new WeakMap<Node, Annotation>()
    function notify() {
      if (disposed || !ref.current) return
      if (onAnnotations) {
        const items: Marker[] = []
        let scene = 1
        ref.current.view.state.doc.forEach((node, pos) => {
          if (node.type.name === 'hr') scene++
          if (node.type.name !== 'beat_marker' && node.type.name !== 'note_marker') return
          const kind = node.type.name === 'beat_marker' ? 'beat' : 'note'
          const value: string = String(node.attrs.value ?? '')
          const fields = annotations.get(node) ?? readAnnotation(kind, value)
          if (fields) {
            annotations.set(node, fields)
            items.push({ pos, kind, value, fields, scene })
          }
        })
        onAnnotations(items)
      }
      const doc = ref.current.view.state.doc
      const text = doc.textBetween(0, doc.content.size, ' ', ' ')
      reportScene(ref.current.view.state.selection)
      update(text.match(/[\p{L}\p{N}]+/gu)?.length ?? 0, changed(), sceneStarts().length)
    }
    function reportScene(selection: Selection) {
      const head = selection instanceof NodeSelection ? selection.from : selection.head
      if (!chapter || disposed || !ref.current) return
      const scene = sceneStarts().filter((pos) => pos <= head).length
      let i = boundaries.length - 1
      while (i >= 0 && boundaries[i].pos > head) i--
      report(scene, boundaries[i]?.beat)
    }
    editor.on((listener) =>
      listener.updated(notify).selectionUpdated((_, selection) => reportScene(selection)),
    )
    const ready = editor
      .create()
      .then(() => {
        if (disposed) return
        const view = editor.editor.action((ctx) => ctx.get(editorViewCtx))
        const parse = editor.editor.action((ctx) => ctx.get(parserCtx))
        if (chapter) {
          view.dom.dataset.chapter = 'true'
          beatEditors.set(view, setBeat)
        }
        proseInput(view, parse)
        removeListeners = manuscript(view, chapter, create)
        original = view.state.doc
        ref.current = {
          focus: () => view.focus(),
          jumpToScene: (index) => {
            const pos = sceneStarts()[index]
            if (pos === undefined) return
            const { doc, tr } = view.state
            const marker = doc.nodeAt(pos)
            const start = marker?.type.name === 'scene_marker' ? pos + marker.nodeSize : pos
            const next = doc.nodeAt(start)
            if (!next || next.type.name === 'hr') {
              // Give an empty scene a caret without turning navigation into a prose edit.
              tr.insert(start, doc.type.schema.nodes.paragraph.create()).setMeta('addToHistory', false)
              if (doc.eq(original)) original = tr.doc
            }
            view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(start))).scrollIntoView())
            view.focus()
          },
          format: (action) => runFormat(action, view),
          markdown,
          view,
          parse,
          changed,
          markSaved: (value) => {
            baseline = value
          },
        }
        mounted()
        notify()
        if (
          !element.closest('[hidden], main[data-active="false"]') &&
          !document.querySelector('dialog[open]')
        )
          view.focus()
      })
      .catch((error) => {
        if (!disposed) fail(String(error))
      })
    return () => {
      disposed = true
      removeListeners?.()
      if (ref.current) beatEditors.delete(ref.current.view)
      ref.current = null
      void ready.then(() => editor.destroy())
    }
  }, [ref, chapter, onAnnotations])
  return (
    <>
      <div
        ref={host}
        onClick={(event) => openBreak(event.target)}
        onKeyDownCapture={(event) => {
          if (!(event.target instanceof HTMLHRElement) || !['Enter', ' '].includes(event.key)) return
          event.preventDefault()
          event.stopPropagation()
          openBreak(event.target)
        }}
      />
      {beat && (
        <ManuscriptBeatDialog
          edit={beat}
          close={() => {
            setBeat(undefined)
            ref.current?.focus()
          }}
          save={async (text, threads) => {
            const editor = ref.current!
            const tr = beat.transaction(text)
            if (threads.length) {
              if (!saveBeat) throw Error('Cannot save thread changes here.')
              const body = editor.markdown(editor.view.state.apply(tr))
              await saveBeat(body, threads)
              editor.markSaved(body)
            }
            editor.view.dispatch(tr)
          }}
        />
      )}
      {dialog && ref.current && (
        <StoryDialog
          {...dialog}
          view={ref.current.view}
          entities={entities ?? []}
          close={() => {
            flushSync(() => setDialog(undefined))
            ref.current?.focus()
          }}
        />
      )}
    </>
  )
})
