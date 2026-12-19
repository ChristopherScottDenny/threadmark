import { memo, useEffectEvent, useLayoutEffect, useRef, type RefObject } from 'react'
import type { Node } from '@milkdown/kit/prose/model'
import { Crepe } from '@milkdown/crepe'
import type { EditorView } from '@milkdown/kit/prose/view'
import { editorViewCtx, parserCtx, remarkStringifyOptionsCtx } from '@milkdown/kit/core'
import { TextSelection } from '@milkdown/kit/prose/state'
import { manuscript, proseInput, runFormat } from './manuscript'

export interface EditorHandle {
  focus(): void
  jumpToScene(index: number): void
  format(action: string): void
  markdown(): string
  view: EditorView
  parse(markdown: string): Node
  changed(): boolean
  markSaved(markdown: string): void
}

interface Props {
  ref: RefObject<EditorHandle | null>
  initial: string
  createChapter?: () => void
  chapter?: boolean
  onUpdate: (words: number, dirty: boolean, scenes: number) => void
  onReady?: () => void
  onError: (error: string) => void
}

// One mount per document. Crepe owns all DOM below the host and all edit history.
export const EditorPane = memo(function EditorPane({ ref, initial, chapter, createChapter, onUpdate, onReady, onError }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const initialText = useRef(initial)
  const update = useEffectEvent(onUpdate)
  const create = useEffectEvent(() => createChapter?.())
  const mounted = useEffectEvent(() => onReady?.())
  const fail = useEffectEvent(onError)

  useLayoutEffect(() => {
    const element = host.current!
    const editor = new Crepe({
      root: element,
      defaultValue: initialText.current,
      featureConfigs: {
        [Crepe.Feature.BlockEdit]: {
          advancedGroup: { codeBlock: null, math: null },
        },
      },
    })
    if (chapter !== undefined) editor.editor.config(ctx => ctx.update(remarkStringifyOptionsCtx, options => ({
      ...options,
      ...(chapter ? { rule: '-' as const, ruleRepetition: 3, ruleSpaces: false } : {}),
      handlers: {
        ...options.handlers,
        // Keep vault links readable by the Markdown indexer without touching code nodes.
        text(node, parent, state, info) {
          const siblings = parent?.children ?? []
          const index = state.indexStack[state.indexStack.length - 1]
          const escaped = state.safe(node.value, {
            ...info, beforeNode: siblings[index - 1], afterNode: siblings[index + 1],
          })
          return escaped.replace(/(?<!\\)\\\[\\\[([^\[\]\n]+)\]\]/g, '[[$1]]')
        },
      },
    })))
    let disposed = false
    let baseline = ''
    function markdown() {
      const body = editor.getMarkdown()
      // A rule at byte zero would be parsed as the start of YAML on reopen.
      return chapter && /^---(?:\n|$)/.test(body) ? '\n' + body : body
    }
    const changed = () => markdown() !== baseline
    function sceneStarts() {
      const starts = [0]
      if (chapter) ref.current?.view.state.doc.forEach((node, offset) => {
        if (node.type.name === 'hr') starts.push(offset + node.nodeSize)
      })
      return starts
    }
    function notify() {
      if (disposed || !ref.current) return
      const text = element.querySelector<HTMLElement>('.ProseMirror')?.innerText ?? ''
      update(text.match(/[\p{L}\p{N}]+/gu)?.length ?? 0, changed(), sceneStarts().length)
    }
    editor.on(listener => listener.updated(notify))
    const ready = editor.create().then(() => {
      if (disposed) return
      const view = editor.editor.action(ctx => ctx.get(editorViewCtx))
      const parse = editor.editor.action(ctx => ctx.get(parserCtx))
      proseInput(view, parse)
      manuscript(view, chapter, create)
      baseline = markdown()
      ref.current = {
        focus: () => view.focus(),
        jumpToScene: index => {
          const pos = sceneStarts()[index]
          if (pos === undefined) return
          const { doc, tr } = view.state
          view.dispatch(tr.setSelection(TextSelection.near(doc.resolve(pos))).scrollIntoView())
          view.focus()
        },
        format: action => runFormat(action, view),
        markdown,
        view,
        parse,
        changed,
        markSaved: value => { baseline = value },
      }
      mounted()
      notify()
      if (!element.closest('[hidden]') && !document.querySelector('dialog[open]')) view.focus()
    }).catch(error => { if (!disposed) fail(String(error)) })
    return () => {
      disposed = true
      ref.current = null
      void ready.then(() => editor.destroy())
    }
  }, [ref, chapter])
  return <div ref={host} />
})
