import { addWord, devicePreferences } from './devicePreferences'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { $prose } from '@milkdown/kit/utils'
import { Plugin, PluginKey } from '@milkdown/kit/prose/state'
import { Decoration, DecorationSet, type EditorView } from '@milkdown/kit/prose/view'
import type { Diagnostic } from './types/proofing'

const key = new PluginKey<DecorationSet>('proofing')
export const refreshProofing = () => window.dispatchEvent(new Event('proofing-change'))

export function proofing(names: () => string[], fail: (error: string) => void) {
  let popup: HTMLElement | undefined
  function show(view: EditorView, pos: number) {
    if (document.getElementById('focus-controls')) return false
    const hit = key.getState(view.state)?.find(pos, pos)[0]
    if (!hit) return false
    const { from, to } = hit
    const { diagnostic, original } = hit.spec as { diagnostic: Diagnostic; original: string }
    const word = view.state.doc.textBetween(from, to)
    if (word !== original) return false
    popup?.remove()
    const menu = (popup = document.createElement('div'))
    menu.popover = 'auto'
    menu.className = 'proof-menu'
    menu.textContent = diagnostic.message
    function button(label: string, action: () => void) {
      const b = document.createElement('button')
      b.textContent = label
      b.onclick = () => {
        menu.remove()
        view.focus()
        action()
      }
      menu.append(b)
    }
    for (const replacement of diagnostic.replacements.slice(0, 5)) {
      button(replacement || 'Delete', () => view.dispatch(view.state.tr.insertText(replacement, from, to)))
    }
    function run(command: string, args: Record<string, string>) {
      void invoke(command, args)
        .then(refreshProofing)
        .catch((error) => fail(String(error)))
    }
    if (diagnostic.category === 'Spelling' && !/\s/.test(word))
      button('Add to Personal Dictionary', () => addWord(word))
    if (
      diagnostic.category === 'Spelling' &&
      !/\s/.test(word) &&
      document.querySelector('#file-status, #db-status')
    ) {
      button('Add to Vault Dictionary', () => run('add_to_dictionary', { word }))
    }
    button('Ignore rule for session', () => run('ignore_lint', { rule: diagnostic.rule }))
    document.body.append(menu)
    menu.showPopover()
    const rect = view.coordsAtPos(from)
    menu.style.left = Math.max(0, Math.min(rect.left, innerWidth - menu.offsetWidth)) + 'px'
    menu.style.top = Math.max(0, Math.min(rect.bottom, innerHeight - menu.offsetHeight)) + 'px'
    return true
  }
  return $prose(
    () =>
      new Plugin<DecorationSet>({
        key,
        state: {
          init: () => DecorationSet.empty,
          apply: (tr, old) => (tr.getMeta(key) as DecorationSet | undefined) ?? old.map(tr.mapping, tr.doc),
        },
        props: {
          decorations: (state) => key.getState(state),
          handleClick: (view, pos) => show(view, pos),
          handleKeyDown: (view, e) =>
            (e.metaKey || e.ctrlKey) && e.key === '.' && show(view, view.state.selection.head),
        },
        view(view) {
          let cache = new Map<string, Diagnostic[]>()
          let timer = 0,
            revision = 0
          async function lint(id: number) {
            const dialect = localStorage.getItem('proofing')
            const { doc } = view.state
            const blocks: { text: string; start: number }[] = []
            if (dialect && isTauri())
              doc.descendants((node, pos) => {
                if (!node.isTextblock || node.type.spec.code) return
                const text = node.textBetween(0, node.content.size, '', '\n')
                if (text.trim()) blocks.push({ text, start: pos + 1 })
                return false
              })
            const missing = [...new Set(blocks.map((b) => b.text).filter((text) => !cache.has(text)))]
            if (missing.length) {
              const results = await invoke<Diagnostic[][]>('lint_range', {
                blocks: missing,
                names: [
                  ...(devicePreferences().storyNames ? names() : []),
                  ...devicePreferences().dictionary,
                ],
                dialect,
              })
              if (revision !== id) return
              missing.forEach((text, i) => cache.set(text, results[i]))
            }
            const marks: Decoration[] = []
            const next = new Map<string, Diagnostic[]>()
            for (const { text, start } of blocks) {
              const results = cache.get(text) ?? []
              next.set(text, results)
              for (const diagnostic of results) {
                const { start: a, end: b, category } = diagnostic
                if (a >= b || text.slice(a, b).includes('\n')) continue
                marks.push(
                  Decoration.inline(
                    start + a,
                    start + b,
                    {
                      class: category === 'Spelling' ? 'proof-spelling' : 'proof-grammar',
                    },
                    { diagnostic, original: text.slice(a, b) },
                  ),
                )
              }
            }
            cache = next
            view.dispatch(
              view.state.tr.setMeta(key, DecorationSet.create(doc, marks)).setMeta('addToHistory', false),
            )
          }
          function schedule() {
            popup?.remove()
            clearTimeout(timer)
            const id = ++revision
            timer = window.setTimeout(
              () =>
                void lint(id).catch((error) => {
                  if (revision === id) fail(String(error))
                }),
              300,
            )
          }
          function reset() {
            cache.clear()
            schedule()
          }
          window.addEventListener('proofing-change', reset)
          schedule()
          return {
            update(view, prev) {
              if (prev.doc !== view.state.doc) schedule()
            },
            destroy() {
              revision++
              clearTimeout(timer)
              popup?.remove()
              window.removeEventListener('proofing-change', reset)
            },
          }
        },
      }),
  )
}
