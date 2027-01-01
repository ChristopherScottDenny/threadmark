export interface VaultSnapshot {
  preference_key: string
  name: string
  files: VaultFile[]
  resume_index: number | null
  wpm: number
}

export type SavedProse = Pick<VaultFile, 'words' | 'body'>

export interface VaultFile {
  navigation: {
    title: string | null
    id: string | null
    position: number | null
  }
  path: string
  words: number
  frontmatter: string
  body: string
}

export interface Revision {
  id: string
  summary: string
}

export interface RevisionFile {
  path: string
  change: string
}

export interface RevisionPreview {
  token: string
  files: RevisionFile[]
}

export interface ModelStatus {
  installed: boolean
  runtime: boolean
}

export interface Finding {
  name: string
  kind: 'person' | 'place' | 'organization' | 'event' | 'object' | 'concept' | 'unknown'
  known: boolean
  count: number
}

export interface Analysis {
  findings: Finding[]
  gliner: boolean
  warning: string | null
}

export interface ParagraphMention {
  candidates?: string[]
  text: string
  name: string
  kind: Finding['kind']
  known: boolean
  confidence: number | null
  /** Half-open UTF-16 offsets within the submitted paragraph. */
  start: number
  end: number
}

export interface ParagraphAnalysis {
  paragraphs: ParagraphMention[][]
  gliner: boolean
  warning: string | null
}

export interface Backlink {
  path: string
  line: number | null
  target: string
}

export interface Appearance {
  path: string
  scene: number
  line: number
  text: string
  linked: boolean
  excerpt: string
  ordinal: number
}

export interface EditorEntity {
  kind: Finding["kind"]
  name: string
  key: string
  aliases: string[]
  links: Backlink[]
  appearances: Appearance[]
}

export interface EditorIndex {
  chapters: number
  entities: EditorEntity[]
  skipped: string[]
}

export interface DbStatus {
  phase: 'indexing' | 'ready' | 'error'
  bytes: number
  chapters: number
  entities: number
  synced: number | null
  error: string | null
}

export interface EntityExtractionSettings {
  backend: 'dictionary' | 'gliner'
  model_path: string | null
  tokenizer_path: string | null
  labels: string[]
  minimum_confidence: number
  ort_library_path: string | null
}

export interface NerPreferences {
  configured: EntityExtractionSettings | null
  managed: EntityExtractionSettings
}

export interface RecentVault {
  path: string
  name: string
  alias: string | null
  opened: number
  pinned: boolean
  unavailable: boolean
}

export interface VaultRegistry {
  recent: RecentVault[]
  quick_folder: string | null
  reopen: boolean
  last: string | null
}

export type RegistryAction =
  | { action: 'list' }
  | { action: 'pin', path: string, enabled: boolean }
  | { action: 'reopen', enabled: boolean }
  | { action: 'rename', path: string, name: string }
  | { action: 'remove' | 'reveal', path: string }

export interface SearchDraft {
  path: string
  frontmatter: string
  body: string
}

export interface SearchRequest {
  query: string
  scope: string
  case_sensitive: boolean
  whole_word: boolean
  fuzzy: boolean
  drafts: SearchDraft[]
}

export interface Passage {
  ordinal: number
  text: string
  ranges: [number, number][]
  approximate: number[]
}

export interface SearchFile {
  path: string
  passages: Passage[]
}

export interface SearchError {
  message: string
  /** Zero-based UTF-16 position in the original query. */
  offset: number | null
}

export type SheetKind = 'person' | 'place' | 'object'

export interface SheetTemplate {
  default_body: string
  custom_body: string | null
}

export interface SheetReferences {
  prose: number
  chapters: number
  properties: number
  beats: number
  scenes: number
  sheets: number
}

export interface TrashedSheet {
  deleted_at: number
  id: string
  path: string
  name: string
}

export interface RemovedManuscript {
  id: string
  path: string
  title: string
  chapter_id: string | null
  scene: number | null
  after: string | null
  deleted_at: number
  fragment: string | null
}

export type ManuscriptChange =
  | { action: 'append', title: string | null, positions: { index: number, frontmatter: string }[] }
  | { action: 'insert', frontmatter: string, body: string, positions: { index: number, frontmatter: string }[] }
  | { action: 'delete_chapter', index: number }
  | { action: 'delete_scene', index: number, scene: number, title: string, fragment: string, remaining: string }
  | { action: 'restore', id: string, body: string | null }

export interface TimelineEntry extends Revision {
  note: string
  time: number
  tags: string[]
  files: RevisionFile[]
}

export interface ChapterEdit { path: string, before: string, body: string }
export interface ThreadEdit { name: string, before: string | null, body: string | null }
export interface PlotChange { chapters: ChapterEdit[], threads: ThreadEdit[] }

export interface OutlineItem {
  path?: string
  address: string
  label: string
  description?: string
  children: OutlineItem[]
}

export interface Organization {
  vault: VaultSnapshot
  outline: OutlineItem
  revision: number
  undo: boolean
}

export type OrganizeRequest =
  | { action: 'open' | 'undo' }
  | { action: 'add', title: string, description: string }
  | { action: 'move', source: string, target: string, after: boolean }
