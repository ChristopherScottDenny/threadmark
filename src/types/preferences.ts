import type { HealthPreferences } from './health'
import type { ThemeChoice } from '../Settings'
import type { HighlightMode } from '../Focus'

/** Resolved application and writing settings. */
export interface Preferences {
  appearance: {
    theme: ThemeChoice | 'nord'
    font: string
    font_size: number
    line_height: number
    line_width: number
  }
  writing: { typewriter: boolean; focus_highlight: HighlightMode }
  proofreading: { language: string }
  chapter_health: HealthPreferences
  layout: { explorer: 'expanded' | 'icons' | 'hidden'; explorer_width: number }
  analysis: { delay_ms: number }
}
/** Preferences and their sources for the settings editor. */
export interface Snapshot {
  application: Preferences
  effective: Preferences
  overrides: { chapter_health?: Partial<HealthPreferences>; proofreading?: { language?: string } }
}
/** Storage level for a preference change. */
export type Scope = 'application' | 'vault'
/** Change or reset a preference within a section. */
export interface Edit {
  section: keyof Preferences
  key?: string
  value?: string | number | boolean | string[]
}
