export const healthLabels = {
  title: 'Title', position: 'Position', status: 'Status', summary: 'Summary',
  pov: 'Point of view', location: 'Location', characters: 'Characters',
  places: 'Places', tags: 'Tags', writing_goals: 'Writing goal', character_links: 'Character links',
}

export type HealthField = keyof typeof healthLabels
export interface HealthPreferences {
  enabled: boolean
  checks: HealthField[]
}
export interface HealthReport {
  completed: number
  total: number
  checks: { field: HealthField, findings: { field: HealthField, message: string }[] }[]
}
export interface HealthSheet {
  path: string
  frontmatter: string
}
