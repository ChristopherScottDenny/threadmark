import type { EditorView } from '@milkdown/kit/prose/view'
import type { ToolbarFeatureConfig } from '@milkdown/crepe/feature/toolbar'
import { editorViewCtx } from '@milkdown/kit/core'

const tools = [
  ['open', 'Open Story Bible', 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14'],
  ['split', 'Open in Split View', 'M3 4h18v16H3z M12 4v16 M5.5 8h4 M5.5 11h4 M15 12h4 M17 10l2 2-2 2'],
  ['create', 'Create sheet…', 'M5 3h9l5 5v13H5z M14 3v5h5 M9 14h6 M12 11v6'],
  ['edit', 'Edit link', 'M4 16 16 4l4 4L8 20H4z M13 7l4 4'],
  [
    'unlink',
    'Remove link',
    'M9 15l6-6 M4 4l16 16 M6 11l-2 2a5 5 0 0 0 7 7l2-2 M18 13l2-2a5 5 0 0 0-7-7l-2 2',
  ],
  ['link', 'Link entity', 'M9 15l6-6 M6 11l-2 2a5 5 0 0 0 7 7l2-2 M18 13l2-2a5 5 0 0 0-7-7l-2 2'],
  ['alias', 'Remove alias', 'M14 4H4v10l7 7 10-10z M8 8h.1 M11 11l4 4m0-4-4 4'],
] as const

export type StoryActions = Partial<Record<(typeof tools)[number][0], () => void>>
// Each split pane resolves actions against its own current document and selection.
export const storyActions = new WeakMap<EditorView, () => StoryActions>()

export const buildToolbar: ToolbarFeatureConfig['buildToolbar'] = (builder) => {
  const { group } = builder.getGroup('function')
  group.items = group.items.filter((item) => item.key === 'link')
  const formatting = builder.getGroup('formatting')
  const items = formatting.group.items
  const remaining = items.splice(items.findIndex((item) => item.key === 'italic') + 1)
  for (const [id, label, path] of tools) {
    formatting.addItem('story-' + id, {
      label,
      icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="${path}"/></svg>`,
      active: (ctx) => !!storyActions.get(ctx.get(editorViewCtx))?.()[id],
      onRun: (ctx) => storyActions.get(ctx.get(editorViewCtx))?.()[id]?.(),
    })
  }
  items.push(...remaining)
}
