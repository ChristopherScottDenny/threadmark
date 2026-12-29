export interface ExportChapter {
  path: string
  body: string | null
  frontmatter: string | null
}

export interface ExportRequest {
  chapters: ExportChapter[]
  entire: boolean
  preset: 'standard_manuscript' | 'reading_copy'
  title_page: boolean
  scene_separator: string | null
}
