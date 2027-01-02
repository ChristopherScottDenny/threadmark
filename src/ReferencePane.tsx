import { useLayoutEffect, useRef, type RefObject } from 'react'
import { EditorState } from '@milkdown/kit/prose/state'
import { EditorView } from '@milkdown/kit/prose/view'
import type { EditorHandle } from './EditorPane'

// Share immutable document nodes, never the writer's selection or editing plugins.
export function ReferencePane({
  editor,
  version,
  liveVersion,
  body,
}: {
  editor: RefObject<EditorHandle | null>
  version: number
  liveVersion: number | null
  body?: string
}) {
  const root = useRef<HTMLDivElement>(null)
  const preview = useRef<EditorView | null>(null)
  useLayoutEffect(() => {
    const source = editor.current
    if (!source || source.view.isDestroyed) return
    const doc = body === undefined ? source.view.state.doc : source.parse(body)
    if (preview.current) {
      if (preview.current.state.doc !== doc) preview.current.updateState(EditorState.create({ doc }))
    } else {
      preview.current = new EditorView(root.current, {
        state: EditorState.create({ doc }),
        editable: () => false,
        attributes: { tabindex: '0', 'aria-label': 'Read-only text' },
        handleDOMEvents: {
          click: (_, event) => {
            if (event.target instanceof Element && event.target.closest('a')) event.preventDefault()
            return false
          },
        },
        dispatchTransaction() {},
      })
    }
  }, [editor, version, liveVersion, body])
  useLayoutEffect(
    () => () => {
      preview.current?.destroy()
      preview.current = null
    },
    [],
  )
  return <div className="milkdown" ref={root} />
}
