import { jsonObject } from './jsonObject'
import { useState } from 'react'
import { Modal } from './Modal'
import { caption } from './annotations'
import { milestones } from './plotting'

const shapes = {
  Dot: '●',
  Square: '■',
  Diamond: '◆',
  Star: '★',
  Ring: '○',
  Triangle: '▲',
  Flag: '⚑',
  None: '',
}
type Shape = keyof typeof shapes
type Markers = Record<string, Shape>
const defaults: Markers = {
  introduction: 'Dot',
  development: 'Square',
  'turning-point': 'Diamond',
  climax: 'Star',
  resolution: 'Ring',
}
const key = 'threadmark.milestoneMarkers'

export function loadMarkers(): Markers {
  const markers = { ...defaults }
  try {
    const saved = jsonObject(localStorage.getItem(key))
    for (const milestone of milestones) {
      const shape = saved?.[milestone]
      if (typeof shape === 'string' && Object.hasOwn(shapes, shape)) markers[milestone] = shape as Shape
    }
  } catch {
    return defaults
  }
  return markers
}

export function milestoneSymbol(markers: Markers, milestone: string) {
  return Object.hasOwn(markers, milestone) ? shapes[markers[milestone]] : ''
}

export function MilestoneMarkers({
  markers,
  update,
}: {
  markers: Markers
  update: (markers: Markers) => void
}) {
  const [draft, setDraft] = useState<Markers>()
  const close = () => setDraft(undefined)
  return (
    <>
      <button onClick={() => setDraft(markers)} title="Customize milestone markers">
        Milestone markers
      </button>
      {draft && (
        <Modal className="plot-dialog" aria-label="Milestone markers" onCancel={close}>
          <form
            className="marker-settings"
            onSubmit={(event) => {
              event.preventDefault()
              localStorage.setItem(key, JSON.stringify(draft))
              update(draft)
              close()
            }}
          >
            <strong>Milestone markers</strong>
            <small>Applies to all threads and vaults on this device.</small>
            {milestones.map((m) => (
              <label key={m}>
                {caption(m.replace('-', ' '))}
                <select
                  value={draft[m]}
                  onChange={(e) => setDraft({ ...draft, [m]: e.target.value as Shape })}
                >
                  {Object.entries(shapes).map(([name, symbol]) => (
                    <option key={name} value={name}>
                      {symbol} {name}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            <div>
              <button type="button" onClick={() => setDraft(defaults)}>
                Reset to defaults
              </button>
              <button type="button" onClick={close}>
                Cancel
              </button>
              <button>Save</button>
            </div>
          </form>
        </Modal>
      )}
    </>
  )
}
