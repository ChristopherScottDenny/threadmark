import { isMap, isSeq, parseDocument } from 'yaml'

export type AnnotationKind = 'beat' | 'note'
export type Marker = { scene: number; pos: number; kind: AnnotationKind; value: string; fields: Annotation }
export const statuses = {
  beat: ['planned', 'in progress', 'written', 'revised', 'dropped'],
  note: ['open', 'in progress', 'resolved'],
}
export const priorities = ['low', 'medium', 'high']

export interface Annotation {
  id?: string
  label: string
  details: string
  status: string
  tags: string[]
  characters: string[]
  location: string
  priority: string
}

export const caption = (value: string) => value.charAt(0).toUpperCase() + value.slice(1)

// A leading newline distinguishes YAML from an existing single-line comment.
export function readAnnotation(kind: AnnotationKind, value: string): Annotation | undefined {
  const fields: Annotation = {
    label: value,
    details: '',
    status: statuses[kind][0],
    tags: [],
    characters: [],
    location: '',
    priority: '',
  }
  if (!value.startsWith('\n')) {
    const split = kind === 'beat' ? value.indexOf('|') : -1
    if (split >= 0) {
      fields.label = value.slice(0, split).trim()
      fields.details = value.slice(split + 1).trim()
    }
    return fields
  }
  const doc = parseDocument(value, { intAsBigInt: true })
  if (doc.errors.length || doc.warnings.length || !isMap(doc.contents)) return
  for (const key of ['id', 'label', 'details', 'status', 'location', 'priority'] as const) {
    const field = doc.get(key)
    if (field === undefined) continue
    if (typeof field !== 'string') return
    fields[key] = field
  }
  if (!doc.has('label') || !fields.label.trim() || /[\r\n]/.test(fields.label)) return
  for (const key of ['tags', 'characters'] as const) {
    const list = doc.get(key)
    if (list === undefined) continue
    if (!isSeq(list)) return
    const values: string[] = []
    for (let i = 0; i < list.items.length; i++) {
      const item = list.get(i)
      if (typeof item !== 'string') return
      values.push(item)
    }
    fields[key] = values
  }
  return fields
}

export function writeAnnotation(kind: AnnotationKind, previous: string, fields: Annotation) {
  const { label, details, status, tags, characters, location, priority } = fields
  const structured = previous.startsWith('\n')
  if (
    !fields.id &&
    !structured &&
    status === statuses[kind][0] &&
    !tags.length &&
    !characters.length &&
    !location &&
    !priority &&
    (kind === 'beat'
      ? !label.includes('|') && !details.includes('\n') && details === details.trim()
      : !details)
  ) {
    return details ? label + ' | ' + details : label
  }
  // Edit the original mapping so extension keys and YAML comments survive.
  const doc = parseDocument(structured ? previous : '{}', { intAsBigInt: true })
  if (isMap(doc.contents)) doc.contents.flow = false
  const old = structured ? readAnnotation(kind, previous) : undefined
  for (const key of Object.keys(fields) as (keyof Annotation)[]) {
    const value = fields[key]
    const before = old?.[key]
    if (
      value === before ||
      (Array.isArray(value) &&
        Array.isArray(before) &&
        value.length === before.length &&
        value.every((item, i) => item === before[i]))
    )
      continue
    if (!value?.length) doc.delete(key)
    else doc.set(key, doc.createNode(value))
  }
  return '\n' + doc.toString({ lineWidth: 0 }).trimEnd()
}
