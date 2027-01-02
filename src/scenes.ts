import { fromMarkdown } from 'mdast-util-from-markdown'
import type { Node } from '@milkdown/kit/prose/model'

export const sceneFields = ['Scene goal', 'POV', 'Location', 'Title']

// IDs live in the scene header, independent of labels and reading order.
const suffix = /(?:^| \| )ID: ([\w.-]+)$/
export function sceneId(value: string) {
  return suffix.exec(value)?.[1]
}

export function sceneLabel(value: string) {
  return value.replace(suffix, '')
}

export function identifiedScene(value: string, id = sceneId(value) ?? crypto.randomUUID()) {
  return [sceneLabel(value), 'ID: ' + id].filter(Boolean).join(' | ')
}

export function readScene(value: string) {
  value = sceneLabel(value)
  const parts = sceneFields.map(() => '')
  for (const section of value.split(/ \| (?=(?:Scene goal|POV|Location|Title): )/)) {
    const index = sceneFields.findIndex((field) => section.startsWith(field + ': '))
    if (index < 0 || parts[index]) return [value, '', '', '']
    parts[index] = section.slice(sceneFields[index].length + 2)
  }
  return parts
}

export function liveTitles(doc?: Node) {
  const names = ['']
  let first = true
  doc?.forEach((node) => {
    if (node.type.name === 'hr') {
      names.push('')
      first = true
    } else {
      if (first && node.type.name === 'scene_marker')
        names[names.length - 1] = readScene(String(node.attrs.value ?? ''))[3]
      first = false
    }
  })
  return names.length === 1 &&
    !(doc?.firstChild?.type.name === 'scene_marker' && sceneLabel(String(doc.firstChild.attrs.value ?? '')))
    ? []
    : names
}

// Keep source slices instead of serializing the rest of the chapter again.
export function splitScenes(body: string, root = fromMarkdown(body)) {
  const starts = [{ from: 0, text: 0 }]
  for (const block of root.children) {
    if (block.type === 'thematicBreak')
      starts.push({ from: block.position!.start.offset!, text: block.position!.end.offset! })
  }
  return starts.map(({ from, text }, i) => {
    const end = starts[i + 1]?.from ?? body.length
    const fragment = body.slice(text, end)
    const match = /^(?:[ \t]*\r?\n)* {0,3}<!-- scene: (.+?) -->[ \t]*(?=\r?\n|$)/.exec(fragment)
    const details = readScene(match?.[1] ?? '')
    return {
      from,
      text,
      end,
      fragment,
      details,
      label: sceneLabel(match?.[1] ?? ''),
      id: sceneId(match?.[1] ?? ''),
      marker: match?.[0] ?? '',
      name: details[3] || 'Scene ' + (i + 1),
    }
  })
}

export type Scene = ReturnType<typeof splitScenes>[number]

export function sceneText(details: string[], source?: Scene) {
  const text = details
    .map((value, i) => value && sceneFields[i] + ': ' + value)
    .filter(Boolean)
    .join(' | ')
  if (text.includes('--') || readScene(text).some((part, i) => part !== details[i])) {
    throw new Error('Avoid double hyphens and field separators in scene details.')
  }
  const prose = source?.fragment.slice(source.marker.length) ?? ''
  return '<!-- scene: ' + identifiedScene(text, source?.id) + ' -->\n\n' + prose.replace(/^(?:\r?\n)+/, '')
}

export function identifyScenes(body: string, copy = false) {
  const scenes = splitScenes(body)
  if (scenes.length === 1 && !scenes[0].marker) return body
  for (const scene of scenes.reverse()) {
    if (!copy && scene.id) continue
    const header = '<!-- scene: ' + identifiedScene(scene.label, crypto.randomUUID()) + ' -->'
    const rest = body.slice(scene.text + scene.marker.length)
    body =
      body.slice(0, scene.text) +
      (scene.text ? '\n\n' : '') +
      header +
      (scene.marker || /^\r?\n\r?\n/.test(rest) ? '' : '\n\n') +
      rest
  }
  return body
}

export function insertScene(body: string, at: number, fragment: string) {
  if (!body.trim()) return fragment
  const scenes = splitScenes(body)
  const pos = scenes[at]?.from ?? body.length
  const separator = '\n\n***\n\n'
  const result =
    at === 0
      ? fragment + separator + body
      : body.slice(0, pos) + separator + fragment + '\n\n' + body.slice(pos)
  if (splitScenes(result).length !== scenes.length + 1)
    throw new Error('Check for an unclosed code block before inserting a scene.')
  return identifyScenes(result)
}

export function removeScene(body: string, scenes: Scene[], i: number) {
  const scene = scenes[i]
  return i === 0
    ? body.slice(scenes[1]?.text ?? body.length)
    : body.slice(0, scene.from) + body.slice(scene.end)
}

export function sceneCounts(body: string) {
  const counts = { words: 0, beats: 0, notes: 0 }
  function visit(
    node: ReturnType<typeof fromMarkdown> | ReturnType<typeof fromMarkdown>['children'][number],
  ) {
    if (node.type === 'html') {
      if (node.value.startsWith('<!-- beat:')) counts.beats++
      if (node.value.startsWith('<!-- note:')) counts.notes++
    } else if (node.type === 'text')
      counts.words +=
        node.value.replace(/\[\[(?:[^\]]+?\|)?([^\]]+)\]\]/g, '$1').match(/[\p{L}\p{N}]+/gu)?.length ?? 0
    else if ('children' in node) node.children.forEach(visit)
  }
  visit(fromMarkdown(body))
  return counts
}
