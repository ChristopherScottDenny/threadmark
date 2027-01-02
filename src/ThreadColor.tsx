import { useState } from 'react'

const palettes = {
  light: ['#527acf', '#bb5083', '#248873', '#b87920', '#8459bf', '#bd5944'],
  dark: ['#87abf7', '#ec87b8', '#5bc9af', '#efb458', '#be96ed', '#f18e78'],
  nordLight: [
    '#5e81ac',
    '#bf616a',
    '#8fbcbb',
    '#d08770',
    '#b48ead',
    '#a3be8c',
    '#ebcb8b',
    '#81a1c1',
    '#88c0d0',
  ],
  nordDark: [
    '#88c0d0',
    '#b48ead',
    '#a3be8c',
    '#ebcb8b',
    '#81a1c1',
    '#d08770',
    '#bf616a',
    '#8fbcbb',
    '#5e81ac',
  ],
}

export function timelineTheme(nord: boolean, dark: boolean) {
  return {
    colors: nord ? (dark ? palettes.nordDark : palettes.nordLight) : dark ? palettes.dark : palettes.light,
    paper: nord ? (dark ? '#2e3440' : '#eceff4') : dark ? '#181818' : '#ffffff',
    dark,
  }
}

function rgb(hex: string) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
}

function luminance(channels: number[]) {
  const [r, g, b] = channels
    .map((c) => c / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

// Keep the saved hex intact. Check the marker against the tinted bar behind it.
export function markerColor(hex: string, theme: ReturnType<typeof timelineTheme>) {
  const original = rgb(hex)
  const paper = rgb(theme.paper)
  const target = theme.dark ? 255 : 0
  for (let step = 0; step <= 20; step++) {
    const color = original.map((c) => Math.round(c + ((target - c) * step) / 20))
    const tint = color.map((c, i) => c * 0.18 + paper[i] * 0.82)
    const ratio = (luminance(color) + 0.05) / (luminance(tint) + 0.05)
    if (theme.dark ? ratio >= 3 : ratio <= 1 / 3) return 'rgb(' + color.join(', ') + ')'
  }
  return theme.dark ? 'white' : 'black'
}

export function ThreadColor({
  colors,
  current,
  used,
}: {
  colors: string[]
  current?: string
  used: string[]
}) {
  const [value, select] = useState(
    () =>
      current?.toLowerCase() ?? colors.find((c) => !used.includes(c)) ?? colors[used.length % colors.length],
  )
  return (
    <section className="thread-colors" aria-label="Thread color">
      <strong>Color</strong>
      {colors.map((color) => (
        <button
          type="button"
          key={color}
          title={color}
          aria-label={'Choose ' + color}
          aria-pressed={color === value}
          style={{ background: color }}
          onClick={() => select(color)}
        />
      ))}
      <label>
        Custom
        <input type="color" name="color" value={value} onChange={(e) => select(e.target.value)} />
      </label>
    </section>
  )
}
