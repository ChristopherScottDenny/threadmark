import type { Document } from 'yaml'
import { invoke } from '@tauri-apps/api/core'
import { useEffect, useState } from 'react'
import { desktop } from './useCommands'
import { healthLabels, type HealthPreferences, type HealthField, type HealthReport, type HealthSheet } from './types/health'
import type { VaultFile } from './types/vault'

export function useHealth() {
  const [preferences, setPreferences] = useState<HealthPreferences>()
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    if (!desktop) return
    let active = true
    invoke<HealthPreferences>('health_preferences').then(value => {
      if (active) setPreferences(value)
    }).catch(reason => { if (active) setError(String(reason)) })
    return () => { active = false }
  }, [])
  async function save(update: HealthPreferences) {
    setSaving(true)
    try {
      setPreferences(await invoke<HealthPreferences>('health_preferences', { update }))
      setError('')
    } catch (reason) {
      setError(String(reason))
    } finally {
      setSaving(false)
    }
  }
  return { preferences, error, saving, save }
}

export function HealthSettings({ preferences, error, saving, save }: ReturnType<typeof useHealth>) {
  return <>
    <h3>Chapter Health</h3>
    {error && <p role="alert">{error}</p>}
    {preferences && <>
      <label>Enable Chapter Health
        <input type="checkbox" checked={preferences.enabled} disabled={saving}
          onChange={e => void save({ ...preferences, enabled: e.target.checked })} />
      </label>
      {preferences.enabled && <details>
        <summary>Choose checks ({preferences.checks.length})</summary>
        <p>Each selected check counts once. Choose Character links to check POV and character names against Story Bible names and aliases.</p>
        {(Object.keys(healthLabels) as HealthField[]).map(field =>
          <label key={field}>{healthLabels[field]}
            <input type="checkbox" disabled={saving} checked={preferences.checks.includes(field)}
              onChange={e => void save({ ...preferences, checks: e.target.checked
                ? [...preferences.checks, field] : preferences.checks.filter(key => key !== field) })} />
          </label>)}
      </details>}
    </>}
  </>
}

function focusField(field: HealthField) {
  const input = document.querySelector<HTMLElement>(`#properties [data-field="${field}"] :is(input, textarea)`)
  if (!input) return
  const details = input.closest('details')
  if (details) details.open = true
  input.focus()
  input.scrollIntoView({ block: 'center' })
}

interface Props {
  preferences: HealthPreferences
  files: VaultFile[]
  doc: Document
  settings: () => void
}

export function ChapterHealth({ preferences, files, doc, settings }: Props) {
  const [report, setReport] = useState<HealthReport>()
  const [error, setError] = useState('')
  useEffect(() => {
    if (!preferences.checks.length) return
    let active = true
    const timer = setTimeout(() => {
      const sheets: HealthSheet[] = preferences.checks.includes('character_links')
        ? files.filter(f => f.path.startsWith('StoryBible/')).map(({ path, frontmatter }) => ({ path, frontmatter: frontmatter ?? '' })) : []
      const frontmatter = doc.toString({ lineWidth: 0 })
      invoke<HealthReport | null>('chapter_health', { preferences, frontmatter, sheets }).then(value => {
        if (active) { setReport(value ?? undefined); setError('') }
      }).catch(reason => { if (active) setError(String(reason)) })
    }, 150)
    return () => { active = false; clearTimeout(timer) }
  }, [preferences, files, doc])
  const empty = !preferences.checks.length
  return <details className="chapter-health">
    <summary>Chapter Health{!empty && !error && report && ` · ${report.completed}/${report.total}`}</summary>
    {empty ? <p>No checks selected</p> : error ? <p role="alert">{error}</p> : !report ? <p>Checking…</p>
      : ['Properties', 'Story Bible'].map(group => {
        const checks = report.checks.filter(c => (c.field === 'character_links') === (group === 'Story Bible'))
        return checks.length > 0 && <section key={group}>
          <h4>{group}</h4>
          {checks.map(check => !check.findings.length
            ? <div key={check.field}>✓ {healthLabels[check.field]}</div>
            : <div key={check.field}>{check.findings.map((item, i) =>
              <button key={i} onClick={() => focusField(item.field)}>
                {healthLabels[item.field]} · {item.message} →
              </button>)}</div>)}
        </section>
      })}
    <button onClick={settings}>Configure checks…</button>
  </details>
}
