import type { Document } from 'yaml'
import { invoke } from '@tauri-apps/api/core'
import { useEffect, useState } from 'react'
import { savePreference } from './preferences'
import type { Scope } from './types/preferences'
import {
  healthLabels,
  type HealthPreferences,
  type HealthField,
  type HealthReport,
  type HealthSheet,
} from './types/health'
import type { VaultFile } from './types/vault'

export function HealthSettings({ preferences, scope }: { preferences: HealthPreferences; scope: Scope }) {
  return (
    <>
      <label>
        Enable Chapter Health
        <input
          type="checkbox"
          checked={preferences.enabled}
          onChange={(e) =>
            savePreference({ section: 'chapter_health', key: 'enabled', value: e.target.checked }, scope)
          }
        />
      </label>
      {preferences.enabled && (
        <details>
          <summary>Choose checks ({preferences.checks.length})</summary>
          <p>
            Each selected check counts once. Choose Character links to check POV and character names against
            Story Bible names and aliases.
          </p>
          {(Object.keys(healthLabels) as HealthField[]).map((field) => (
            <label key={field}>
              {healthLabels[field]}
              <input
                type="checkbox"
                checked={preferences.checks.includes(field)}
                onChange={(e) =>
                  savePreference(
                    {
                      section: 'chapter_health',
                      key: 'checks',
                      value: e.target.checked
                        ? [...preferences.checks, field]
                        : preferences.checks.filter((key) => key !== field),
                    },
                    scope,
                  )
                }
              />
            </label>
          ))}
        </details>
      )}
    </>
  )
}

function focusField(field: HealthField) {
  const input = document.querySelector<HTMLElement>(
    `#properties [data-field="${field}"] :is(input, textarea)`,
  )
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
        ? files
            .filter((f) => f.path.startsWith('StoryBible/'))
            .map(({ path, frontmatter }) => ({ path, frontmatter: frontmatter ?? '' }))
        : []
      const frontmatter = doc.toString({ lineWidth: 0 })
      invoke<HealthReport | null>('chapter_health', { preferences, frontmatter, sheets })
        .then((value) => {
          if (active) {
            setReport(value ?? undefined)
            setError('')
          }
        })
        .catch((reason) => {
          if (active) setError(String(reason))
        })
    }, 150)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [preferences, files, doc])
  const empty = !preferences.checks.length
  return (
    <details className="chapter-health">
      <summary>
        Chapter Health{!empty && !error && report && ` · ${report.completed}/${report.total}`}
      </summary>
      {empty ? (
        <p>No checks selected</p>
      ) : error ? (
        <p role="alert">{error}</p>
      ) : !report ? (
        <p>Checking…</p>
      ) : (
        ['Properties', 'Story Bible'].map((group) => {
          const checks = report.checks.filter(
            (c) => (c.field === 'character_links') === (group === 'Story Bible'),
          )
          return (
            checks.length > 0 && (
              <section key={group}>
                <h4>{group}</h4>
                {checks.map((check) =>
                  !check.findings.length ? (
                    <div key={check.field}>✓ {healthLabels[check.field]}</div>
                  ) : (
                    <div key={check.field}>
                      {check.findings.map((item, i) => (
                        <button key={i} onClick={() => focusField(item.field)}>
                          {healthLabels[item.field]} · {item.message} →
                        </button>
                      ))}
                    </div>
                  ),
                )}
              </section>
            )
          )
        })
      )}
      <button onClick={settings}>Configure checks…</button>
    </details>
  )
}
