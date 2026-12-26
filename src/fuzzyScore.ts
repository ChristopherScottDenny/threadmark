export function fuzzyScore(label: string, query: string) {
  const text = label.toLowerCase()
  if (text.startsWith(query)) return 0
  if (text.includes(query)) return 1
  let cursor = 0
  for (const letter of query) {
    const index = text.indexOf(letter, cursor)
    if (index < 0) return Infinity
    cursor = index + 1
  }
  return 2 + cursor
}
