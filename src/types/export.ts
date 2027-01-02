/** Chapter path and optional draft overrides for export. */
export interface ExportChapter {
  path: string
  body: string | null
  frontmatter: string | null
}

/** Layout applied to a Word manuscript. */
export type WordPreset = 'standard_manuscript' | 'reading_copy'

/** Ordered chapter selection and manuscript output options. */
export type ExportRequest = {
  chapters: ExportChapter[]
  entire: boolean
} & (
  | {
      format: 'docx'
      preset: WordPreset
      title_page: boolean
      scene_separator: string | null
    }
  | { format: 'pdf' | 'epub' }
)
