import { flushSync } from 'react-dom'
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

const groups: Record<string, HealthField[]> = {
  'Chapter details': ['title', 'position', 'status', 'summary'],
  'Story details': ['pov', 'location', 'characters', 'places', 'tags'],
  Writing: ['writing_goals'],
  'Story Bible': ['character_links'],
}

const actions: Record<HealthField, string> = {
  title: 'Add a chapter title',
  position: 'Set the chapter position',
  status: 'Choose a status',
  summary: 'Add a chapter summary',
  pov: 'Set the point of view',
  location: 'Set the location',
  characters: 'Add characters',
  places: 'Add places',
  tags: 'Add tags',
  writing_goals: 'Set a writing goal',
  character_links: 'Review character links',
}

function action(field: HealthField, message: string) {
  if (message === 'Missing value') return actions[field]
  if (message.startsWith('Missing character sheet · '))
    return 'Check Story Bible name: ' + message.slice('Missing character sheet · '.length)
  if (message.startsWith('Ambiguous character · '))
    return 'Clarify character: ' + message.slice('Ambiguous character · '.length)
  return message
}

export function HealthSettings({ preferences, scope }: { preferences: HealthPreferences; scope: Scope }) {
  return (
    <>
      <label>
        Enable Chapter Checklist
        <input
          type="checkbox"
          checked={preferences.enabled}
          onChange={(e) =>
            savePreference({ section: 'chapter_health', key: 'enabled', value: e.target.checked }, scope)
          }
        />
      </label>
      {preferences.enabled &&
        Object.entries(groups).map(([name, fields]) => (
          <section key={name}>
            <h3>{name}</h3>
            {fields.map((field) => (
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
            {name === 'Story Bible' && (
              <p>Check point of view and character names against Story Bible names and aliases.</p>
            )}
          </section>
        ))}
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
  showProperties: () => void
}

export function ChapterHealth({ preferences, files, doc, settings, showProperties }: Props) {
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
  const remaining = report ? report.total - report.completed : 0
  return (
    <section className="chapter-health" aria-label="Chapter Checklist">
      <div className="checklist-heading">
        <strong>
          {empty
            ? 'No checks selected'
            : error
              ? 'Checklist unavailable'
              : !report
                ? 'Checking…'
                : remaining
                  ? remaining + ' remaining'
                  : '✓ Complete'}
        </strong>
        <button aria-label="Chapter Checklist settings" title="Chapter Checklist settings" onClick={settings}>
          ⚙
        </button>
      </div>
      {!empty &&
        (error ? (
          <p role="alert">{error}</p>
        ) : (
          report && (
            <>
              <progress aria-label="Completed checks" max={report.total} value={report.completed} />
              {report.checks.map(
                (check) =>
                  check.findings.length > 0 && (
                    <div key={check.field}>
                      {check.field === 'character_links' && <small>Character links</small>}
                      {check.findings.map((item, i) => (
                        <button
                          className="check-action"
                          key={i}
                          onClick={() => {
                            flushSync(showProperties)
                            focusField(item.field)
                          }}
                        >
                          <span aria-hidden="true">○</span>
                          {action(item.field, item.message)}
                          <span aria-hidden="true">›</span>
                        </button>
                      ))}
                    </div>
                  ),
              )}
              {report.completed > 0 && (
                <details>
                  <summary>{report.completed} completed</summary>
                  {report.checks.map(
                    (check) =>
                      !check.findings.length && (
                        <div key={check.field}>
                          <span aria-hidden="true">✓</span> <span>{healthLabels[check.field]}</span>
                        </div>
                      ),
                  )}
                </details>
              )}
            </>
          )
        ))}
    </section>
  )
}
