/** Book metadata and reading estimates for the active vault. */
export interface Book {
  source: string | null
  title: string | null
  subtitle: string | null
  author: string | null
  language: string | null
  genre: string | null
  series: string | null
  series_number: number | null
  synopsis: string | null
  words: number | null
  reading_time_seconds: number | null
  wpm: number | null
}
