export function parseItems(text: string) {
  let start = 0
  const values = ['']
  for (let i = 0; i < text.length; i++) {
    if (text[i] === ',' || text[i] === '\n') {
      values.push('')
      start = i + 1
    } else {
      if (text[i] === '\\' && (text[i + 1] === ',' || text[i + 1] === '\\')) i++
      values[values.length - 1] += text[i]
    }
  }
  return { values: values.map((value) => value.trim()).filter(Boolean), draft: text.slice(start).trimStart() }
}
