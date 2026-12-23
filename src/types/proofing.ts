export interface Diagnostic {
  start: number
  end: number
  category: string
  rule: string
  message: string
  replacements: string[]
}
