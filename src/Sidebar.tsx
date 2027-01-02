import { savePreference } from './preferences'
import { useState, useLayoutEffect } from 'react'

type Mode = 'expanded' | 'icons' | 'hidden'
export function useSidebar(saved: string | null = null, configured?: Mode) {
  // Start compact, with the first header toggle opening the full panel.
  const [state, setMode] = useState<Mode | 'initial'>(
    saved === 'true' ? 'expanded' : saved === 'false' ? 'hidden' : 'initial',
  )
  const mode = state === 'initial' ? 'icons' : state
  useLayoutEffect(() => {
    if (configured)
      setMode((previous) => (previous === 'initial' && configured === 'icons' ? previous : configured))
  }, [configured])
  function update(value: Mode) {
    setMode(value)
    if (configured) savePreference({ section: 'layout', key: 'explorer', value })
  }
  const show = (open: boolean) => update(open ? 'expanded' : 'hidden')
  const cycle = () => update(state === 'expanded' ? 'icons' : state === 'icons' ? 'hidden' : 'expanded')
  return { mode, show, cycle }
}

const paths = {
  Chapters: 'M5 4h14v16H5z M9 4v16 M12 9h4 M12 13h3',
  'Story Bible': 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  'Story Timeline': 'M3 4v16 M7 5h8v3H7z M11 11h10v3H11z M7 17h6v3H7z',
  Search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0 M15 15l6 6',
  History: 'M3 11a9 9 0 1 1 2 7 M3 5v6h6 M12 7v5l4 2',
  Settings: 'M4 7h5m4 0h7M4 17h9m4 0h3M13 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  'Export manuscript': 'M12 15V3M7 8l5-5 5 5M4 13v6a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6',
  Properties: 'M5 3h10l4 4v14H5z M9 9h3 M9 13h6 M9 17h6',
  Annotations: 'M4 4h16v13H9l-5 4z M8 9h8 M8 13h5',
  Checklist: 'M3 6l2 2 4-5M12 6h9M3 16l2 2 4-5M12 16h9',
  Entities: 'M14 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M3 20a7 6 0 0 1 14 0 M17 5q5 3 0 6 M18 14q4 1 4 6',
}

export function Sidebar({
  actions,
  timeline,
}: {
  timeline?: boolean
  actions: Partial<Record<keyof typeof paths, () => void>>
}) {
  return (
    <aside className="icon-rail" aria-label={actions.Properties ? 'Document tools' : 'Vault tools'}>
      {(Object.keys(actions) as (keyof typeof paths)[]).map((label) => (
        <button
          key={label}
          title={label}
          aria-label={label}
          disabled={!actions[label]}
          aria-expanded={label === 'Story Timeline' ? timeline : undefined}
          aria-controls={label === 'Story Timeline' ? 'plot' : undefined}
          onClick={actions[label]}
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinejoin="round"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d={paths[label]} />
          </svg>
        </button>
      ))}
    </aside>
  )
}
