export interface ExportChapter {
  path: string
  body: string | null
  frontmatter: string | null
}

export type WordPreset = 'standard_manuscript' | 'reading_copy'

export type ExportRequest = {
  chapters: ExportChapter[]
  entire: boolean
} & ({
  format: 'docx'
  preset: WordPreset
  title_page: boolean
  scene_separator: string | null
} | { format: 'pdf' | 'epub' })
