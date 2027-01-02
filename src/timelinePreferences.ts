import { useEffect, useState } from 'react'
import { jsonObject } from './jsonObject'

const key = 'threadmark.timeline.preferences'
const changed = 'threadmark:timeline-preferences'

export function readTimelinePreferences() {
  const data = jsonObject(localStorage.getItem(key))
  return {
    zoom: data.zoom === 'fit' || data.zoom === '100' ? data.zoom : 'remember',
    height: data.height !== false,
    sections: data.sections !== false,
  }
}

export function saveTimelinePreferences(value: ReturnType<typeof readTimelinePreferences>) {
  localStorage.setItem(key, JSON.stringify(value))
  window.dispatchEvent(new Event(changed))
}

export function useTimelinePreferences() {
  const [preferences, set] = useState(readTimelinePreferences)
  useEffect(() => {
    const refresh = () => set(readTimelinePreferences())
    window.addEventListener(changed, refresh)
    return () => window.removeEventListener(changed, refresh)
  }, [])
  return preferences
}
