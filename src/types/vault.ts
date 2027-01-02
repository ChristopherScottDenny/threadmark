/** Files and reading settings returned when a vault opens. */
export interface VaultSnapshot {
  preference_key: string
  name: string
  files: VaultFile[]
  resume_index: number | null
  wpm: number
}

/** Canonical prose and word count returned after saving. */
export type SavedProse = Pick<VaultFile, 'words' | 'body'>

/** Markdown file with its YAML and manuscript ordering metadata. */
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

/** Git revision identifier and summary. */
export interface Revision {
  id: string
  summary: string
}

/** Change to one file in a revision. */
export interface RevisionFile {
  path: string
  change: string
}

/** Historical contents for the revision viewer. */
export interface RevisionPreview {
  token: string
  files: RevisionFile[]
}

/** Availability of the local entity recognition model. */
export interface ModelStatus {
  installed: boolean
  runtime: boolean
}

/** Entity candidate found in manuscript text. */
export interface Finding {
  name: string
  kind: 'person' | 'place' | 'organization' | 'event' | 'object' | 'concept' | 'unknown'
  known: boolean
  count: number
}

/** Document findings and any model warning. */
export interface Analysis {
  findings: Finding[]
  gliner: boolean
  warning: string | null
}

/** Entity match within a single paragraph. */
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

/** Live analysis results in input paragraph order. */
export interface ParagraphAnalysis {
  paragraphs: ParagraphMention[][]
  gliner: boolean
  warning: string | null
}

/** Source location and target of a vault link. */
export interface Backlink {
  path: string
  line: number | null
  target: string
}

/** Occurrence of a story entity in a scene. */
export interface Appearance {
  path: string
  scene: number
  line: number
  text: string
  linked: boolean
  excerpt: string
  ordinal: number
}

/** Story Bible identity and references used by the editor. */
export interface EditorEntity {
  kind: Finding['kind']
  name: string
  key: string
  aliases: string[]
  links: Backlink[]
  appearances: Appearance[]
}

/** Entity lookup data and files omitted during indexing. */
export interface EditorIndex {
  chapters: number
  entities: EditorEntity[]
  skipped: string[]
}

/** Progress and disk usage of the local index. */
export interface DbStatus {
  phase: 'indexing' | 'ready' | 'error'
  bytes: number
  chapters: number
  entities: number
  synced: number | null
  error: string | null
}

/** Recognition backend, model files and confidence threshold. */
export interface EntityExtractionSettings {
  backend: 'dictionary' | 'gliner'
  model_path: string | null
  tokenizer_path: string | null
  labels: string[]
  minimum_confidence: number
  ort_library_path: string | null
}

/** Configured and managed recognition settings. */
export interface NerPreferences {
  configured: EntityExtractionSettings | null
  managed: EntityExtractionSettings
}

/** Previously opened vault and its optional display alias. */
export interface RecentVault {
  path: string
  name: string
  alias: string | null
  opened: number
  pinned: boolean
  unavailable: boolean
}

/** Recent vaults and the last active path. */
export interface VaultRegistry {
  recent: RecentVault[]
  quick_folder: string | null
  reopen: boolean
  last: string | null
}

/** Operation on the recent vault list. */
export type RegistryAction =
  | { action: 'list' }
  | { action: 'pin'; path: string; enabled: boolean }
  | { action: 'reopen'; enabled: boolean }
  | { action: 'rename'; path: string; name: string }
  | { action: 'remove' | 'reveal'; path: string }

/** Unsaved file contents to search in place of the disk version. */
export interface SearchDraft {
  path: string
  frontmatter: string
  body: string
}

/** Query, matching options and draft overrides. */
export interface SearchRequest {
  query: string
  scope: string
  case_sensitive: boolean
  whole_word: boolean
  fuzzy: boolean
  drafts: SearchDraft[]
}

/** Matching text and highlight ranges within a search result. */
export interface Passage {
  ordinal: number
  text: string
  ranges: [number, number][]
  approximate: number[]
}

/** Search passages grouped by source path. */
export interface SearchFile {
  path: string
  passages: Passage[]
}

/** Query failure with an optional location for the editor. */
export interface SearchError {
  message: string
  /** Zero-based UTF-16 position in the original query. */
  offset: number | null
}

/** Supported Story Bible categories. */
export type SheetKind = 'person' | 'place' | 'object'

/** Built-in and optional user-defined sheet bodies. */
export interface SheetTemplate {
  default_body: string
  custom_body: string | null
}

/** Reference counts used before changing a Story Bible sheet. */
export interface SheetReferences {
  prose: number
  chapters: number
  properties: number
  beats: number
  scenes: number
  sheets: number
}

/** Deleted sheet available for recovery. */
export interface TrashedSheet {
  deleted_at: number
  id: string
  path: string
  name: string
}

/** Recoverable chapter or scene and its original location. */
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

/** Requested chapter or scene operation. */
export type ManuscriptChange =
  | { action: 'append'; title: string | null; positions: { index: number; frontmatter: string }[] }
  | {
      action: 'insert'
      frontmatter: string
      body: string
      positions: { index: number; frontmatter: string }[]
    }
  | { action: 'delete_chapter'; index: number }
  | {
      action: 'delete_scene'
      index: number
      scene: number
      title: string
      fragment: string
      remaining: string
    }
  | { action: 'restore'; id: string; body: string | null }

/** Revision with milestone tags and changed files. */
export interface TimelineEntry extends Revision {
  note: string
  time: number
  tags: string[]
  files: RevisionFile[]
}

/** Chapter replacement with the expected original body. */
export interface ChapterEdit {
  path: string
  before: string
  body: string
}
/** Plot thread creation, replacement or deletion. */
export interface ThreadEdit {
  name: string
  before: string | null
  body: string | null
}
/** Chapter and thread edits submitted together. */
export interface PlotChange {
  chapters: ChapterEdit[]
  threads: ThreadEdit[]
}

/** Addressable node in the manuscript outline. */
export interface OutlineItem {
  path?: string
  address: string
  label: string
  description?: string
  children: OutlineItem[]
}

/** Manuscript outline and revision used to coordinate edits. */
export interface Organization {
  vault: VaultSnapshot
  outline: OutlineItem
  revision: number
  undo: boolean
}

/** Requested operation on the manuscript outline. */
export type OrganizeRequest =
  | { action: 'open' | 'undo' }
  | { action: 'add'; title: string; description: string }
  | { action: 'move'; source: string; target: string; after: boolean }
