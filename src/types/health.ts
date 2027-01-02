/** Display names for chapter health checks. */
export const healthLabels = {
  title: 'Title',
  position: 'Position',
  status: 'Status',
  summary: 'Summary',
  pov: 'Point of view',
  location: 'Location',
  characters: 'Characters',
  places: 'Places',
  tags: 'Tags',
  writing_goals: 'Writing goal',
  character_links: 'Character links',
}

/** Chapter property checked by the health report. */
export type HealthField = keyof typeof healthLabels
/** Checks enabled for the current vault. */
export interface HealthPreferences {
  enabled: boolean
  checks: HealthField[]
}
/** Progress and findings grouped by chapter property. */
export interface HealthReport {
  completed: number
  total: number
  checks: { field: HealthField; findings: { field: HealthField; message: string }[] }[]
}
/** Saved sheet metadata used to verify chapter links. */
export interface HealthSheet {
  path: string
  frontmatter: string
}
