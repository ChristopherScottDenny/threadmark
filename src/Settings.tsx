import { GeneralOptions, TypingOptions, DisplayOptions, DictionaryOptions } from './DeviceSettings'
import { changeDevice, writingDefaults } from './devicePreferences'
import { TimelineSettings } from './MilestoneMarkers'
import { ModelSettings, type useModelDownload } from './Entities'
import { HealthSettings } from './ChapterHealth'
import { usePreferences, openPreferences, savePreference } from './preferences'
import type { Scope } from './types/preferences'
import { Appearance } from './Appearance'
import { ProofingLanguage } from './Explorer'
import license from '../LICENSE?raw'
import { flushSync } from 'react-dom'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { HighlightMode } from './Focus'
import { invoke } from '@tauri-apps/api/core'
import { desktop } from './useCommands'

export type ThemeChoice = 'default' | 'light' | 'dark' | 'nord-light' | 'nord-dark'

interface Props {
  download: ReturnType<typeof useModelDownload>
  initial?: string
  workspace: boolean
  typewriter: boolean
  theme: ThemeChoice
  chooseTheme: (theme: ThemeChoice) => void
  highlight: HighlightMode
  changeHighlight: (mode: HighlightMode) => void
  run: (action: string) => void
  close: () => void
}

function QuickStartFolder() {
  const [folder, setFolder] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  async function load(choose: boolean) {
    setLoading(true)
    try {
      setFolder(await invoke<string>('quick_start_folder', { choose }))
      setError('')
    } catch (reason) {
      setError(String(reason))
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => {
    void load(false)
  }, [])
  return (
    <>
      <h3>Quick Start</h3>
      <p>New untitled projects are saved in {folder || 'your project folder'}.</p>
      {error && <p role="alert">{error}</p>}
      <button disabled={loading} onClick={() => void load(true)}>
        Choose Quick Start folder…
      </button>
    </>
  )
}

export function Settings({
  download,
  initial,
  workspace,
  typewriter,
  theme,
  chooseTheme,
  highlight,
  changeHighlight,
  run,
  close,
}: Props) {
  const { data, error, vaultKey } = usePreferences()
  const [target, setTarget] = useState<Scope>('application')
  const scope = vaultKey ? target : 'application'
  const values = scope === 'vault' ? data?.effective : data?.application
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    dialog.current?.showModal()
  }, [])
  const [page, choose] = useState(initial ?? localStorage.getItem('threadmark.settings.page') ?? 'general')
  const [query, search] = useState('')
  const writing = (
    <>
      {!desktop && <h3>Writing</h3>}
      <label>
        Typewriter scrolling in Focus mode
        <input type="checkbox" checked={typewriter} onChange={() => run('typewriter')} />
      </label>
      <p>Keep the cursor centered as you type. {/Mac/.test(navigator.platform) ? '⌘⇧T' : 'Ctrl+Shift+T'}</p>
      <label>
        Focus mode highlight
        <select value={highlight} onChange={(e) => changeHighlight(e.target.value as HighlightMode)}>
          <option value="none">None</option>
          <option value="sentence">Sentence</option>
          <option value="paragraph">Paragraph</option>
          <option value="line">Line</option>
        </select>
      </label>
    </>
  )
  const appearance = (
    <>
      {!desktop && <h3>Appearance</h3>}
      <label>
        Theme
        <select value={theme} onChange={(event) => chooseTheme(event.target.value as ThemeChoice)}>
          <option value="default">Default</option>
          <option value="light">Crepe Light</option>
          <option value="dark">Crepe Dark</option>
          <option value="nord-light">Nord</option>
          <option value="nord-dark">Nord Dark</option>
        </select>
      </label>
    </>
  )
  if (!desktop)
    return (
      <dialog ref={dialog} id="preferences" aria-labelledby="settings-title" onClose={close}>
        <form method="dialog">
          <button>Done</button>
        </form>
        <h2 id="settings-title">Settings</h2>
        {writing}
        {appearance}
        {workspace && (
          <button
            onClick={() => {
              flushSync(close)
              document.getElementById('appearance')?.showPopover()
            }}
          >
            Writing typography…
          </button>
        )}
        <h3>License</h3>
        <p>
          Threadmark is licensed under the GNU Affero General Public License v3.0 only. You may convey it
          under that license. It is provided without warranty.
        </p>
        <details>
          <summary>View the license</summary>
          <pre tabIndex={0}>{license}</pre>
        </details>
      </dialog>
    )

  const pages = [
    {
      id: 'general',
      title: 'General',
      terms:
        'startup reopen last vault autosave delay window size position sidebar layout quick start folder new project about license settings.toml files',
      content: (
        <>
          <GeneralOptions />
          <QuickStartFolder />
          <h3>Settings files</h3>
          <button onClick={() => openPreferences()}>Open application settings.toml</button>
          {vaultKey && <button onClick={() => openPreferences(vaultKey)}>Open vault settings.toml</button>}
          <h3>Application information</h3>
          <button onClick={() => run('about')}>About Threadmark and third-party licenses…</button>
        </>
      ),
    },
    {
      id: 'writing',
      title: 'Writing',
      terms:
        'focus highlight typewriter scrolling cursor smart quotes apostrophes em dash hyphens ellipsis formatting marks',
      content: (
        <>
          {writing}
          <TypingOptions />
          <button
            onClick={() => {
              changeDevice(writingDefaults)
              if (data) return savePreference({ section: 'writing' })
              if (typewriter) run('typewriter')
              changeHighlight('none')
            }}
          >
            Reset writing preferences
          </button>
        </>
      ),
    },
    {
      id: 'appearance',
      title: 'Appearance',
      terms:
        'interface zoom word count estimated reading time theme typography font family size line height width dark light nord',
      content: (
        <>
          {appearance}
          <DisplayOptions />
          <Appearance inline />
        </>
      ),
    },
    {
      id: 'shortcuts',
      title: 'Keyboard Shortcuts',
      terms: 'commands keys palette',
      content: <button onClick={() => run('help')}>Search keyboard shortcuts…</button>,
    },
    {
      id: 'proofreading',
      title: 'Proofreading',
      terms: 'language spelling english dialect grammar personal dictionary ignore story bible names aliases',
      content: (
        <>
          <p>Choose the language for offline writing suggestions.</p>
          <ProofingLanguage scope={scope} />
          {scope === 'application' && <DictionaryOptions />}
        </>
      ),
    },
    {
      id: 'health',
      title: 'Chapter Checklist',
      terms:
        'chapter health checks completion characters links summary title position status point of view location places tags writing goal',
      content: values && <HealthSettings scope={scope} preferences={values.chapter_health} />,
    },
    {
      id: 'story',
      title: 'Story Bible',
      terms: 'templates sheets character place',
      content: workspace ? (
        <button onClick={() => run('templates')}>Story Bible templates…</button>
      ) : (
        <p>Open a vault to manage its Story Bible templates.</p>
      ),
    },
    {
      id: 'timeline',
      title: 'Story Timeline',
      terms:
        'zoom fit manuscript height collapsed sections milestone markers shapes introduction development turning point climax resolution',
      content: <TimelineSettings />,
    },
    {
      id: 'model',
      title: 'Entity recognition (NER)',
      terms:
        'advanced model gliner onnx runtime dictionary paths tokenizer labels confidence live chapter analysis delay backend download',
      content: <ModelSettings download={download} />,
    },
  ]
  const matches = pages.filter((item) =>
    (item.title + ' ' + item.terms).toLowerCase().includes(query.trim().toLowerCase()),
  )
  const active = matches.find((item) => item.id === page) ?? matches[0]
  const section =
    active?.id === 'health' ? 'chapter_health' : active?.id === 'proofreading' ? 'proofreading' : undefined
  const overrides = section ? Object.keys(data?.overrides[section] ?? {}) : []
  return (
    <dialog
      ref={dialog}
      id="preferences"
      className="desktop-settings"
      aria-labelledby="settings-title"
      onClose={close}
    >
      <div className="settings-head">
        <h2 id="settings-title">Settings</h2>
        <button onClick={close}>Done</button>
      </div>
      <div className="settings-body">
        <nav aria-label="Settings categories">
          <input
            type="search"
            aria-label="Search settings"
            placeholder="Search settings"
            value={query}
            onChange={(event) => search(event.target.value)}
          />
          {matches.map((item) => (
            <button
              key={item.id}
              aria-current={active === item ? 'page' : undefined}
              onClick={() => {
                choose(item.id)
                localStorage.setItem('threadmark.settings.page', item.id)
                search('')
              }}
            >
              {item.title}
            </button>
          ))}
        </nav>
        <section key={active?.id} className="settings-pane" aria-label={active?.title}>
          {error && <p role="alert">{error} Open the settings files in General to review them.</p>}
          {active ? (
            <>
              <h2>{active.title}</h2>
              {section && vaultKey ? (
                <label>
                  Scope
                  <select value={scope} onChange={(e) => setTarget(e.target.value as Scope)}>
                    <option value="application">Application</option>
                    <option value="vault">Current Vault</option>
                  </select>
                </label>
              ) : (
                <p>{active.id === 'story' ? 'Current vault' : 'Application'}</p>
              )}
              {section && vaultKey && (
                <p>
                  {overrides.length
                    ? 'Overridden in this vault — ' + overrides.join(', ')
                    : 'This vault uses application settings.'}
                </p>
              )}
              {active.content}
              {section &&
                data &&
                (scope === 'application' ? (
                  <button onClick={() => savePreference({ section })}>Restore defaults</button>
                ) : (
                  <>
                    {overrides.length > 1 &&
                      overrides.map((key) => (
                        <button key={key} onClick={() => savePreference({ section, key }, scope)}>
                          Inherit {key}
                        </button>
                      ))}
                    <button disabled={!overrides.length} onClick={() => savePreference({ section }, scope)}>
                      Use application settings
                    </button>
                  </>
                ))}
            </>
          ) : (
            <p role="status">No matching settings. Try “font” or “focus”.</p>
          )}
        </section>
      </div>
    </dialog>
  )
}
