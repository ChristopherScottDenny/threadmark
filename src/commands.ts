import commands from './desktopCommands.json'
const mac = /Mac/.test(navigator.platform)
export const mod = mac ? '⌘' : 'Ctrl+'
const shift = mac ? '⇧' : 'Shift+'
const alt = mac ? '⌥' : 'Alt+'

type Entry = [action: string, label: string, shortcut?: string]
export const palette: Entry = ['palette', 'Command palette', mod + shift + 'P']

interface Context {
  desktop: boolean
  hasVault: boolean
  inFile: boolean
  chapter?: boolean
  split: boolean
  canSplit: boolean
}

export function commandGroups({ desktop, hasVault, inFile, chapter, split, canSplit }: Context) {
  const file: Entry[] = []
  if (desktop) file.push(['create', 'New vault…'], ['open', 'Open vault…', mod + 'O'])
  if (hasVault) file.push(['vaults', 'Switch vault…', mod + shift + 'O'])
  if (hasVault) file.push(['close-vault', 'Close vault'])
  if (hasVault)
    file.push(['new-chapter', 'New chapter', chapter ? 'Enter ×3' : ''], ['files', 'Quick Open…', mod + 'P'])
  if (inFile || !desktop) file.push(['find', 'Find in document', mod + 'F'])
  if (hasVault) file.push(['search', 'Search entire vault', mod + shift + 'F'])
  if (inFile) file.push(['search-selection', 'Search for selected text'])
  if (desktop) file.push(['quick-start', 'Quick Start'])
  if (inFile || !desktop) file.push(['save', inFile ? 'Save file' : 'Save draft', mod + 'S'])
  if (hasVault) file.push(['book', 'Book Properties…'], ['export', 'Export manuscript…'])
  if (hasVault) file.push(['revision', 'Save revision…'])
  if (inFile) file.push(['diff', 'Review changes…'])

  const writing: Entry[] = [['scene', 'Insert scene break', 'Enter ×2']]
  if (chapter) writing.push(['goal', 'Set writing goal'], ['analyze', 'Analyze chapter (entities)'])
  else writing.push(['chapter', 'Insert chapter heading', 'Enter ×3'])

  const view: Entry[] = []
  if (hasVault) view.push(['explorer', 'Toggle file explorer', mod + '\\'])
  if (inFile) view.push(['properties', 'Toggle document properties'])
  if (inFile) view.push(['properties-tab', 'Toggle Properties tab', mod + shift + '\\'])
  if (chapter) view.push(['entities', 'Toggle Entities tab', mod + shift + 'E'])
  if (inFile && canSplit) view.push(['split', split ? 'Close other pane' : 'Split view'])
  const editing = inFile || !desktop
  if (editing) view.push(['focus', 'Toggle focus mode', mod + shift + 'J'])
  view.push(
    ['typewriter', 'Toggle typewriter scrolling in Focus mode', mod + shift + 'T'],
    ['theme', 'Toggle dark mode', mod + shift + 'D'],
  )

  const format: Entry[] = [
    ['bold', 'Toggle bold', mod + 'B'],
    ['italic', 'Toggle italic', mod + 'I'],
    ['strike', 'Toggle strikethrough', mod + shift + 'X'],
    ['code', 'Toggle inline code', mod + 'E'],
    ['quote', 'Blockquote', mod + shift + '.'],
    ['0', 'Paragraph', mod + alt + '0'],
  ]
  for (let i = 1; i <= 3; i++) format.push([String(i), 'Heading ' + i, mod + alt + i])

  const settings: Entry[] = [['settings', 'Settings…']]
  if (hasVault) settings.push(['templates', 'Story Bible templates…'])
  if (desktop) settings.push(['model', 'Entity model settings…'])
  const edit: Entry[] = [
    ['undo', 'Undo', mod + 'Z'],
    ['redo', 'Redo', mod + shift + 'Z'],
  ]
  const help: Entry[] = [
    ['guide', 'Writer’s Guide'],
    ['help', 'Show keyboard shortcuts'],
  ]
  if (desktop) help.push(['about', 'About Threadmark'])
  return {
    File: file,
    Edit: editing ? edit : [],
    Writing: editing ? writing : [],
    Format: editing ? format : [],
    View: view,
    Settings: settings,
    Help: help,
  }
}

export function desktopGroups(context: Context) {
  const groups: Record<string, Entry[]> = {}
  const enabled: Record<string, boolean> = {
    vault: context.hasVault,
    file: context.inFile,
    chapter: !!context.chapter,
    sheet: context.inFile && !context.chapter,
    split: context.inFile && context.canSplit,
  }
  for (const { id, label, group, key, scope } of commands) {
    if (id === 'palette' || (scope && !enabled[scope])) continue
    const shortcut =
      key &&
      mod +
        key
          .replace('Shift+', shift)
          .replace('Alt+', alt)
          .replace('Comma', ',')
          .replace('Period', '.')
          .replace('Backslash', '\\')
    const row: Entry = [id, id === 'split' && context.split ? 'Close other pane' : label, shortcut]
    const items = (groups[group] ??= [])
    items.push(row)
  }
  return groups
}
