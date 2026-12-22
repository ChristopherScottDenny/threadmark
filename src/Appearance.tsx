import { useLayoutEffect, useState } from 'react'

const fonts = {
  Serif: 'Georgia, serif',
  'Sans serif': 'system-ui, sans-serif',
  Monospace: 'ui-monospace, monospace',
}
const ranges = [
  ['Font size', 'size', 14, 24, 1, 'px'],
  ['Line height', 'height', 1.5, 2, 0.05, ''],
  ['Line width', 'width', 60, 80, 1, 'ch'],
] as const
const defaults = { family: 'Serif' as keyof typeof fonts, size: 20, height: 1.65, width: 68 }
const key = 'threadmark.typography'

function readPreferences() {
  const settings = { ...defaults }
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? '{}')
    if (Object.hasOwn(fonts, saved.family)) settings.family = saved.family
    for (const [, name, min, max] of ranges) {
      if (Number.isFinite(saved[name]) && saved[name] >= min && saved[name] <= max)
        settings[name] = saved[name]
    }
  } catch { /* Ignore malformed local preferences. */ }
  return settings
}

export function Appearance() {
  const [settings, set] = useState(readPreferences)
  useLayoutEffect(() => {
    const style = document.documentElement.style
    style.setProperty('--threadmark-font-family', fonts[settings.family])
    style.setProperty('--threadmark-font-size', settings.size + 'px')
    style.setProperty('--threadmark-line-height', String(settings.height))
    style.setProperty('--threadmark-line-width', settings.width + 'ch')
    localStorage.setItem(key, JSON.stringify(settings))
  }, [settings])

  return <>
    <button popoverTarget="appearance" aria-label="Writing appearance" title="Writing appearance">Aa</button>
    <section id="appearance" popover="auto" aria-label="Typography">
      <label>Font family
        <select value={settings.family} onChange={event =>
          set({ ...settings, family: event.target.value as keyof typeof fonts })}>
          {Object.keys(fonts).map(name => <option key={name}>{name}</option>)}
        </select>
      </label>
      {ranges.map(([label, name, min, max, step, unit]) =>
        <label key={name}>{label}<span>{settings[name]}{unit}</span>
          <input type="range" aria-label={label} min={min} max={max} step={step}
            value={settings[name]} onChange={event => set({ ...settings, [name]: event.target.valueAsNumber })} />
        </label>)}
      <button onClick={() => set(defaults)}>Reset typography</button>
    </section>
  </>
}
