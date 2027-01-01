import type { HealthPreferences } from './health'
import type { ThemeChoice } from '../Settings'
import type { HighlightMode } from '../Focus'

export interface Preferences {
  appearance: { theme: ThemeChoice | 'nord', font: string, font_size: number, line_height: number, line_width: number }
  writing: { typewriter: boolean, focus_highlight: HighlightMode }
  proofreading: { language: string }
  chapter_health: HealthPreferences
  layout: { explorer: 'expanded' | 'icons' | 'hidden', explorer_width: number }
  analysis: { delay_ms: number }
}
export interface Snapshot {
  application: Preferences
  effective: Preferences
  overrides: { chapter_health?: Partial<HealthPreferences>, proofreading?: { language?: string } }
}
export type Scope = 'application' | 'vault'
export interface Edit { section: keyof Preferences, key?: string, value?: string | number | boolean | string[] }
