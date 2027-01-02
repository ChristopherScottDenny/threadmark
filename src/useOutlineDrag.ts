import { useState, type DragEvent } from 'react'
import type { Organization } from './types/vault'

// Scene and beat numbers are one-based within their parent.
type Location = { path: string; scene?: number | 'last'; beat?: number; label?: string }
export type OutlineMove = { source: Location; target: Location; after: boolean }

export function resolveMove({ outline }: Organization, move: OutlineMove) {
  const chapters = outline.children.flatMap((act) => act.children)
  function address(location: Location) {
    let item = chapters.find((chapter) => chapter.path === location.path)
    if (location.scene) item = item?.children.at(location.scene === 'last' ? -1 : location.scene - 1)
    if (location.beat) item = item?.children[location.beat - 1]
    if (!item || (location.label !== undefined && item.label !== location.label)) {
      throw Error('The outline changed. Check the manuscript and try again.')
    }
    return item.address
  }
  return {
    action: 'move' as const,
    source: address(move.source),
    target: address(move.target),
    after: move.after,
  }
}

function depth(item: Location) {
  return item.beat ? 3 : item.scene ? 2 : 1
}

export function useOutlineDrag(move: (change: OutlineMove) => void, busy: boolean) {
  const [dragged, drag] = useState<{ item: Location; row?: string }>()
  const source = dragged?.item
  const [hint, preview] = useState<{ target: Location; edge: string }>()
  function clear() {
    drag(undefined)
    preview(undefined)
  }
  function bind(item: Location, mode: 'row' | 'column' | 'heading' = 'row', row?: string) {
    // A chapter heading also accepts beats at the end of its final scene.
    const target: Location = mode === 'heading' && source?.beat ? { ...item, scene: 'last' } : item
    function destination(event: DragEvent) {
      if (!source || busy) return
      const difference = depth(source) - depth(target)
      if (
        difference < 0 ||
        difference > 1 ||
        (source.path === target.path && source.scene === target.scene && source.beat === target.beat)
      )
        return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'move'
      const rect = event.currentTarget.getBoundingClientRect()
      if (difference) return 'into'
      if (mode === 'heading') return event.clientX < rect.left + rect.width / 2 ? 'left' : 'right'
      return event.clientY < rect.top + rect.height / 2 ? 'before' : 'after'
    }
    const hovered =
      hint &&
      hint.target.path === target.path &&
      hint.target.scene === target.scene &&
      hint.target.beat === target.beat
    // A shared beat can have a separate row in each thread. Only preview
    // the destination chapter on the row where this drag started.
    let highlight = hovered ? hint.edge : undefined
    if (source?.beat) {
      const inRow = mode === 'column' && row && row === dragged?.row
      highlight = inRow && hint?.target.path === item.path ? 'into' : undefined
    }
    return {
      'data-outline-drop': highlight,
      draggable: mode !== 'column' && !busy,
      onDragStart(event: DragEvent) {
        event.dataTransfer.effectAllowed = 'move'
        event.dataTransfer.setData('application/x-threadmark-outline', target.path)
        drag({ item, row })
      },
      onDragEnd: clear,
      onDragOver(event: DragEvent) {
        const edge = destination(event)
        if (edge && (!hovered || hint.edge !== edge)) preview({ target, edge })
      },
      onDragLeave(event: DragEvent) {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) preview(undefined)
      },
      onDrop(event: DragEvent) {
        const edge = destination(event)
        clear()
        if (source && edge) move({ source, target, after: edge === 'after' || edge === 'right' })
      },
    }
  }
  return bind
}
