import { jsonObject } from './jsonObject'
import { useEffect, useState } from 'react'
import { useTimelinePreferences, saveTimelinePreferences } from './timelinePreferences'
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

export function useMarkers() {
  const [markers, set] = useState(loadMarkers)
  useEffect(() => {
    const refresh = (event: StorageEvent) => {
      if (event.key === key || event.key === null) set(loadMarkers())
    }
    window.addEventListener('storage', refresh)
    return () => window.removeEventListener('storage', refresh)
  }, [])
  return markers
}

export function TimelineSettings() {
  const options = useTimelinePreferences()
  const markers = useMarkers()
  function update(next: Markers) {
    localStorage.setItem(key, JSON.stringify(next))
    window.dispatchEvent(new StorageEvent('storage', { key }))
  }
  return (
    <>
      <label>
        Default zoom
        <select
          value={options.zoom}
          onChange={(e) => saveTimelinePreferences({ ...options, zoom: e.target.value })}
        >
          <option value="remember">Remember last zoom</option>
          <option value="100">100%</option>
          <option value="fit">Fit manuscript</option>
        </select>
      </label>
      <label>
        Remember timeline height
        <input
          type="checkbox"
          checked={options.height}
          onChange={(e) => saveTimelinePreferences({ ...options, height: e.target.checked })}
        />
      </label>
      <label>
        Remember collapsed sections
        <input
          type="checkbox"
          checked={options.sections}
          onChange={(e) => saveTimelinePreferences({ ...options, sections: e.target.checked })}
        />
      </label>
      <p>These preferences apply when you reopen a vault on this device.</p>
      <h3>Milestone markers</h3>
      {milestones.map((m) => (
        <label key={m}>
          {caption(m.replace('-', ' '))}
          <select value={markers[m]} onChange={(e) => update({ ...markers, [m]: e.target.value as Shape })}>
            {Object.entries(shapes).map(([name, symbol]) => (
              <option key={name} value={name}>
                {symbol} {name}
              </option>
            ))}
          </select>
        </label>
      ))}
      <button onClick={() => update(defaults)}>Reset markers to defaults</button>
    </>
  )
}
