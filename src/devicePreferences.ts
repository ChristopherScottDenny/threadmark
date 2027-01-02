import { useSyncExternalStore } from 'react'
import { jsonObject } from './jsonObject'

const key = 'threadmark.devicePreferences'
export const delays = [500, 1000, 2000, 5000, 10000]
export const zooms = [80, 90, 100, 110, 125, 150]
export const writingDefaults = { quotes: false, dash: false, ellipsis: false, marks: false }
const defaults = {
  ...writingDefaults,
  windowBounds: true,
  sidebars: true,
  wordCount: true,
  readingTime: true,
  storyNames: true,
  autosave: 1000,
  zoom: 100,
  dictionary: [] as string[],
}
type Options = typeof defaults
function read() {
  const saved = jsonObject(localStorage.getItem(key))
  const options = { ...defaults }
  for (const field of Object.keys(defaults) as (keyof Options)[]) {
    if (typeof defaults[field] === 'boolean' && typeof saved[field] === 'boolean')
      Object.assign(options, { [field]: saved[field] })
  }
  if (typeof saved.zoom === 'number' && zooms.includes(saved.zoom)) options.zoom = saved.zoom
  if (typeof saved.autosave === 'number' && delays.includes(saved.autosave)) options.autosave = saved.autosave
  if (Array.isArray(saved.dictionary))
    options.dictionary = saved.dictionary.filter((word): word is string => typeof word === 'string')
  return options
}
let state = read()
const listeners = new Set<() => void>()
export function subscribeDevice(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}
export const devicePreferences = () => state
export const useDevicePreferences = () => useSyncExternalStore(subscribeDevice, devicePreferences)
function publish(next: Options) {
  const previous = state
  state = next
  listeners.forEach((fn) => fn())
  if (next.storyNames !== previous.storyNames || next.dictionary !== previous.dictionary)
    window.dispatchEvent(new Event('proofing-change'))
}
export function changeDevice(patch: Partial<Options>) {
  const next = { ...state, ...patch }
  localStorage.setItem(key, JSON.stringify(next))
  publish(next)
}
window.addEventListener('storage', (event) => {
  if (event.key === key || event.key === null) publish(read())
})
export function addWord(word: string) {
  const value = word.trim()
  if (!value || /\s/.test(value) || state.dictionary.some((w) => w.toLowerCase() === value.toLowerCase()))
    return
  changeDevice({ dictionary: [...state.dictionary, value].sort((a, b) => a.localeCompare(b)) })
}
