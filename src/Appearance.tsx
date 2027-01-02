import { jsonObject } from './jsonObject'
import { fontNames as labels, savePreference, usePreferences } from './preferences'
import { desktop } from './useCommands'
import { useLayoutEffect, useState } from 'react'

const fonts = {
  Serif: '"Literata Variable", Georgia, serif',
  Lora: '"Lora Variable", Georgia, serif',
  'Sans serif': '"Inter Variable", system-ui, sans-serif',
  Monospace: '"JetBrains Mono Variable", monospace',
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
    const saved = jsonObject(localStorage.getItem(key))
    if (typeof saved.family === 'string' && Object.hasOwn(fonts, saved.family))
      settings.family = saved.family as keyof typeof fonts
    for (const [, name, min, max] of ranges) {
      if (typeof saved[name] === 'number' && saved[name] >= min && saved[name] <= max)
        settings[name] = saved[name]
    }
  } catch {
    /* Ignore malformed local preferences. */
  }
  return settings
}

// Prime the bundled Latin faces before first paint and subsequent font changes.
export function loadWritingFonts() {
  return Promise.allSettled(
    Object.values(labels).flatMap((name) =>
      ['normal', 'italic'].map((style) => document.fonts.load(style + ' 20px "' + name + ' Variable"')),
    ),
  )
}

export function Appearance({ inline = false }: { inline?: boolean }) {
  const [settings, update] = useState(readPreferences)
  const appearance = usePreferences().data?.effective.appearance
  useLayoutEffect(() => {
    if (!appearance) return
    const family = (Object.keys(labels) as (keyof typeof labels)[]).find(
      (k) => labels[k] === appearance.font,
    )!
    update({
      family,
      size: appearance.font_size,
      height: appearance.line_height,
      width: appearance.line_width,
    })
  }, [appearance])
  function set(next: typeof settings) {
    update(next)
    const keys = { family: 'font', size: 'font_size', height: 'line_height', width: 'line_width' }
    for (const field of Object.keys(keys) as (keyof typeof keys)[]) {
      if (next[field] !== settings[field])
        savePreference({
          section: 'appearance',
          key: keys[field],
          value: field === 'family' ? labels[next.family] : next[field],
        })
    }
  }
  useLayoutEffect(() => {
    const style = document.documentElement.style
    style.setProperty('--threadmark-font-family', fonts[settings.family])
    style.setProperty('--threadmark-font-size', settings.size + 'px')
    style.setProperty('--threadmark-line-height', String(settings.height))
    style.setProperty('--threadmark-line-width', settings.width + 'ch')
    localStorage.setItem(key, JSON.stringify(settings))
  }, [settings])

  if (desktop && !inline) return null
  return (
    <>
      {!inline && (
        <button popoverTarget="appearance" aria-label="Writing appearance" title="Writing appearance">
          Aa
        </button>
      )}
      <section
        className="typography"
        id={inline ? undefined : 'appearance'}
        popover={inline ? undefined : 'auto'}
        aria-label="Typography"
      >
        <label>
          Font family
          <select
            value={settings.family}
            onChange={(event) => set({ ...settings, family: event.target.value as keyof typeof fonts })}
          >
            {Object.keys(fonts).map((name) => (
              <option key={name} value={name}>
                {labels[name as keyof typeof labels]}
              </option>
            ))}
          </select>
        </label>
        {ranges.map(([label, name, min, max, step, unit]) => (
          <label key={name}>
            {label}
            <span>
              {settings[name]}
              {unit}
            </span>
            <input
              type="range"
              aria-label={label}
              min={min}
              max={max}
              step={step}
              value={settings[name]}
              onChange={(event) => set({ ...settings, [name]: event.target.valueAsNumber })}
            />
          </label>
        ))}
        {inline && (
          <div className="type-sample">The last ferry left at dusk. By morning, the lake was still.</div>
        )}
        <button onClick={() => set(defaults)}>Reset typography</button>
      </section>
    </>
  )
}
