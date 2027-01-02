/** Ignore malformed or non-object values left by older versions in browser storage. */
export function jsonObject(text: string | null | undefined): Record<string, unknown> {
  if (!text) return {}
  try {
    const value: unknown = JSON.parse(text)
    if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>
  } catch {
    return {}
  }
  return {}
}
