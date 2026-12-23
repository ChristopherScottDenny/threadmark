import { Settings, type ThemeChoice } from './Settings'
import { DatabaseStatus } from './DatabaseStatus'
import { InlineLinks } from './InlineLinks'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { LinkCompletion, SavedLinks, jumpToLink, useVaultLinks } from './VaultLinks'
import type { Backlink } from './types/vault'
import { Focus, type HighlightMode } from './Focus'
import { flushSync } from 'react-dom'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { EditorPane, type EditorHandle } from './EditorPane'
import { SaveRevision } from './SaveRevision'
import { DiffReview } from './DiffReview'
import { Explorer } from './Explorer'
import { WriterHeader, StatusBar } from './WriterBars'
import { FilePicker } from './FilePicker'
import { Entities, ModelSettings, useAnalysis } from './Entities'
import { Properties } from './Properties'
import type { Document } from 'yaml'
import { Palette } from './Palette'
import { desktop, useCommands } from './useCommands'
import type { VaultFile, VaultSnapshot } from './types/vault'

const draftKey = 'threadmark.draft'
const visibilityKey = 'threadmark.explorer.visible'
type Dialog = 'files' | 'palette' | 'diff' | 'revision' | 'model' | 'settings' | null

export function App() {
  const [welcome, setWelcome] = useState(false)
  const [vault, setVault] = useState<VaultSnapshot | null>(null)
  const [vaultSession, setVaultSession] = useState(0)
  const [index, setIndex] = useState<number | null>(null)
  const current = index === null ? undefined : vault?.files[index]
  const chapter = current?.path.startsWith('Chapters/')
  const [sceneCount, setSceneCount] = useState(1)
  const [modal, setModal] = useState<Dialog>(null)
  const [pickerError, setPickerError] = useState('')
  const [visible, setVisible] = useState(() => localStorage.getItem(visibilityKey) === 'true')
  const [themeChoice, setThemeChoice] = useState<ThemeChoice>(() => {
    const value = localStorage.getItem('threadmark.themeChoice')
    if (value === 'nord') return 'nord-dark'
    return value === 'light' || value === 'dark' || value === 'nord-light' || value === 'nord-dark' ? value : 'default'
  })
  const [sessionDark, setSessionDark] = useState<boolean | null>(null)
  const [initialDraft] = useState(() => localStorage.getItem(draftKey) ?? '')
  const [draftStatus, setDraftStatus] = useState(initialDraft ? 'Saved locally' : 'Local draft')
  const [draftWords, setDraftWords] = useState(0)
  const [fileWords, setFileWords] = useState(0)
  const [properties, setProperties] = useState(false)
  const [metadata, setMetadata] = useState<Document | null>(null)
  const [dirty, setDirty] = useState(false)
  const [error, setError] = useState('')
  const [beats, setBeats] = useState<{ pos: number, value: string }[]>([])
  const [editorVersion, setEditorVersion] = useState(0)
  const editorReady = useCallback(() => setEditorVersion(version => version + 1), [])
  const [focused, setFocused] = useState(false)
  const [typewriter, setTypewriter] = useState(() => localStorage.getItem('threadmark.typewriter') === 'true')
  const [highlight, setHighlight] = useState<HighlightMode>(() => {
    const mode = localStorage.getItem('threadmark.highlight')
    return mode === 'paragraph' || mode === 'sentence' || mode === 'line' ? mode : 'none'
  })
  useEffect(() => {
    localStorage.setItem('threadmark.typewriter', String(typewriter))
    localStorage.setItem('threadmark.highlight', highlight)
  }, [typewriter, highlight])
  const [locked, setBusy] = useState(desktop)
  const [autosaving, setAutosaving] = useState(false)
  const busy = locked || autosaving
  const [editVersion, setEditVersion] = useState(0)
  const [externalSignal, setExternalSignal] = useState(0)
  const catalog = useVaultLinks(vault, externalSignal, vaultSession)
  const pendingLink = useRef<Backlink | null>(null)
  const [reloadVersion, setReloadVersion] = useState(0)
  const [pendingClose, setPendingClose] = useState(false)
  const processedSignal = useRef(0)
  const operation = useRef(false)
  const restoreFocus = useRef<HTMLElement | null>(null)
  const draft = useRef<EditorHandle>(null)
  const file = useRef<EditorHandle>(null)
  const [entities, setEntities] = useState(false)
  const analysis = useAnalysis(index, file)
  const main = useRef<HTMLElement>(null)
  const draftScroll = useRef(0)
  const active = current ? file : draft

  const [configuredTheme, setConfiguredTheme] = useState<string | null>(null)
  const [localDark, setLocalDark] = useState(() => localStorage.getItem('threadmark.theme') === 'dark')
  useEffect(() => {
    if (!desktop) return
    void invoke<string | null>('startup_theme').then(theme => {
      if (theme === 'nord') setConfiguredTheme('nord-dark')
      else if (theme === 'nord-dark' || theme === 'nord-light' || theme === 'light' || theme === 'dark') setConfiguredTheme(theme)
    }).catch(reason => console.warn('Could not load theme', reason))
  }, [])

  const theme = themeChoice === 'default' ? configuredTheme ?? (localDark ? 'dark' : 'light') : themeChoice
  const nord = theme === 'nord-light' || theme === 'nord-dark'
  const dark = sessionDark ?? (theme === 'dark' || theme === 'nord-dark')
  function chooseTheme(choice: ThemeChoice) {
    setSessionDark(null)
    setThemeChoice(choice)
    localStorage.setItem('threadmark.themeChoice', choice)
  }
  function toggleTheme() {
    if (themeChoice === 'default' && configuredTheme) return setSessionDark(!dark)
    if (themeChoice === 'default') {
      setLocalDark(!dark)
      localStorage.setItem('threadmark.theme', dark ? 'light' : 'dark')
    } else if (nord) chooseTheme(dark ? 'nord-light' : 'nord-dark')
    else chooseTheme(dark ? 'light' : 'dark')
  }
  useLayoutEffect(() => {
    document.body.classList.toggle('dark', dark)
    document.body.classList.toggle('nord', nord && dark)
    document.body.classList.toggle('nord-light', nord && !dark)
  }, [dark, nord])
  useEffect(() => {
    localStorage.setItem(visibilityKey, String(visible))
  }, [visible])
  useLayoutEffect(() => {
    if (!locked && !modal) {
      const previous = restoreFocus.current
      restoreFocus.current = null
      if (previous?.isConnected) previous.focus({ preventScroll: true })
      else active.current?.focus()
    }
  }, [locked, modal, active, dark, focused, welcome])
  useLayoutEffect(() => {
    main.current!.scrollTop = current ? 0 : draftScroll.current
  }, [index])

  const saveDraft = useCallback(() => {
    if (!draft.current) return
    try {
      const body = draft.current.markdown()
      localStorage.setItem(draftKey, body)
      draft.current.markSaved(body)
      setDraftStatus('Saved locally')
      return true
    } catch {
      setDraftStatus('Save failed · Copy your draft before closing')
    }
  }, [])
  useEffect(() => {
    window.addEventListener('pagehide', saveDraft)
    return () => window.removeEventListener('pagehide', saveDraft)
  }, [saveDraft])
  const updateDraft = useCallback((count: number, changed: boolean) => {
    setDraftWords(count)
    if (changed) { setWelcome(false); saveDraft() }
  }, [saveDraft])
  const updateFile = useCallback((count: number, changed: boolean, scenes: number) => {
    analysis.check()
    setSceneCount(scenes)
    setDirty(changed)
    if (changed) setEditVersion(version => version + 1)
    setFileWords(changed ? count : current?.words ?? 0)
  }, [current, analysis.check])

  // Navigation locks the editor. Background writes leave the live selection alone.
  const transition = useCallback(async (next: () => void | Promise<void>, background = false) => {
    if (operation.current) return
    operation.current = true
    const setSaving = background ? setAutosaving : setBusy
    flushSync(() => setSaving(true))
    try {
      const editor = file.current
      const changed = editor?.changed()
      if (vault && current && index !== null && (metadata || changed)) {
        const body = changed && editor ? editor.markdown() : current.body
        const saved = metadata
          ? await invoke<VaultFile>('save_properties', { index, body: changed ? body : null, frontmatter: metadata.toString({ lineWidth: 0 }) })
          : { ...current, body, words: await invoke<number>('save_file', { index, body }) }
        if (changed) editor?.markSaved(body)
        setMetadata(null)
        setVault({ ...vault, files: vault.files.map((entry, i) => i === index ? saved : entry) })
        // Only the sampled Markdown is on disk. Keep newer edits pending.
        const pending = background && !!editor?.changed()
        if (!pending) setFileWords(saved.words)
        setDirty(pending)
      }
      setError('')
      await next()
    } catch (reason) {
      setError(String(reason))
    } finally {
      operation.current = false
      setSaving(false)
    }
  }, [vault, index, metadata, current])

  useEffect(() => {
    if (!current || (!dirty && !metadata) || busy || error || modal === 'diff') return
    const timer = window.setTimeout(() => {
      const control = document.activeElement
      const editingProperties = !!metadata && control instanceof HTMLElement && !!control.closest('#properties')
      if (editingProperties) restoreFocus.current = control
      void transition(() => {}, !editingProperties)
    }, 1000)
    return () => window.clearTimeout(timer)
  }, [current, dirty, metadata, busy, error, modal, editVersion, transition])

  useEffect(() => {
    if (!desktop) return
    const subscriptions = [
      listen('vault-changed', () => setExternalSignal(value => value + 1)),
      listen<string>('vault-watch-error', event => setError(`Vault watcher failed: ${event.payload}`)),
    ]
    for (const task of subscriptions) task.catch(reason => setError(`Vault watcher failed: ${String(reason)}`))
    return () => { for (const task of subscriptions) void task.then(unlisten => unlisten(), () => {}) }
  }, [])

  useEffect(() => {
    if (!current || index === null || busy || modal === 'diff' || externalSignal === processedSignal.current) return
    let cancelled = false
    const timer = window.setTimeout(async () => {
      if (operation.current) return
      // Self-writes and unrelated files must not interrupt typing.
      let changed: boolean
      try {
        changed = await invoke<boolean>('file_changed', { index })
      } catch (reason) {
        if (!cancelled) {
          processedSignal.current = externalSignal
          setError(String(reason))
        }
        return
      }
      if (cancelled || operation.current) return
      processedSignal.current = externalSignal
      if (!changed) return
      if (file.current?.changed() || metadata) {
        setError('File changed on disk. Copy your unsaved edits before reopening.')
        return
      }
      operation.current = true
      if (document.activeElement instanceof HTMLElement) restoreFocus.current = document.activeElement
      flushSync(() => setBusy(true))
      try {
        const refreshed = await invoke<VaultFile | null>('refresh_file', { index })
        if (refreshed) {
          setVault(previous => previous && {
            ...previous, files: previous.files.map((entry, i) => i === index ? refreshed : entry),
          })
          setFileWords(refreshed.words)
          setReloadVersion(value => value + 1)
          setError('')
        }
      } catch (reason) {
        setError(String(reason))
      } finally {
        operation.current = false
        setBusy(false)
      }
    }, 200)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [externalSignal, current, index, busy, metadata, modal])

  useLayoutEffect(() => {
    const link = pendingLink.current
    if (link && link.path === current?.path && file.current) {
      pendingLink.current = null
      jumpToLink(file.current, current, link)
    }
  }, [editorVersion, current])

  const select = useCallback((entry: VaultFile, link?: Backlink) => {
    if (!vault) return
    void transition(async () => {
      if (index === null) draftScroll.current = main.current!.scrollTop
      const next = vault.files.indexOf(entry)
      const refreshed = await invoke<VaultFile | null>('refresh_file', { index: next })
      if (refreshed) setVault(previous => previous && {
        ...previous, files: previous.files.map((file, i) => i === next ? refreshed : file),
      })
      if (refreshed && next === index) setReloadVersion(value => value + 1)
      pendingLink.current = link ?? null
      if (link && !link.line) { setProperties(true); setEntities(false) }
      if (link && next === index && !refreshed && file.current) {
        pendingLink.current = null
        jumpToLink(file.current, entry, link)
      }
      setIndex(next)
      if (next !== index) {
        setSceneCount(1)
      }
      if (next !== index || refreshed) setFileWords((refreshed ?? entry).words)
      setDirty(false)
      setModal(null)
      if (matchMedia('(max-width: 680px)').matches) setVisible(false)
    })
  }, [vault, index, transition])

  const jumpToScene = useCallback((scene: number) => {
    file.current?.jumpToScene(scene)
    if (matchMedia('(max-width: 680px)').matches) setVisible(false)
  }, [])

  function enterVault(result: VaultSnapshot, resume = true) {
    const next = resume ? result.resume_index : null
    setReloadVersion(value => value + 1)
    setVaultSession(id => id + 1)
    setVault(result)
    setWelcome(false)
    setIndex(next)
    setFileWords(next === null ? 0 : result.files[next].words)
    setSceneCount(1)
    setPickerError('')
    setModal(!resume && result.files.length && !visible ? 'files' : null)
    if (!result.files.length) setVisible(true)
  }

  useEffect(() => {
    if (!desktop) return
    void invoke<VaultSnapshot | null>('restore_vault').then(result => {
      if (result) enterVault(result)
      else setWelcome(true)
    }).catch(reason => {
      setWelcome(true)
      setError(`Could not reopen the last vault. ${reason}`)
    }).finally(() => setBusy(false))
  }, [])

  async function openVault(create = false) {
    try {
      const result = await invoke<VaultSnapshot | null>('open_vault', { create })
      if (result) enterVault(result, create)
    } catch (reason) {
      if (welcome || create) setError(String(reason))
      else {
        setPickerError(String(reason))
        setModal('files')
      }
    }
  }

  function run(action: string) {
    if (busy) return
    document.querySelector<HTMLElement>('#actions:popover-open')?.hidePopover()
    if (!current && ['diff', 'draft', 'properties'].includes(action)) return
    if (action === 'typewriter') return setTypewriter(value => !value)
    if (action === 'focus') return setFocused(value => !value)
    if (['explorer', 'properties', 'analyze', 'diff', 'files', 'open', 'create', 'draft', 'new-chapter'].includes(action)) setFocused(false)
    switch (action) {
      case 'new-chapter':
        if (!vault) return setError('Open a vault to create a chapter.')
        if (!current && !saveDraft()) return
        return transition(async () => {
          const created = await invoke<VaultFile>('create_chapter')
          if (!current) draftScroll.current = main.current!.scrollTop
          setVault(previous => previous && { ...previous, files: [...previous.files, created] })
          setIndex(vault.files.length)
          setFileWords(0)
          setSceneCount(1)
          setDirty(false)
          if (matchMedia('(max-width: 680px)').matches) setVisible(false)
        })
      case 'settings': return setModal('settings')
      case 'model': return setModal('model')
      case 'analyze':
        if (!chapter) return
        setProperties(true)
        setEntities(true)
        return analysis.analyze()
      case 'properties':
        setEntities(false)
        return setProperties(value => !value)
      case 'goal':
        if (!chapter) return setError('Open a chapter to set a word goal.')
        flushSync(() => { setFocused(false); setProperties(true); setEntities(false) })
        document.querySelector<HTMLInputElement>('#word-target')?.select()
        return
      case 'snapshot':
        if (!current) return setError('Open a vault file to save a Git snapshot. Local drafts are outside Git.')
        return run('revision')
      case 'revision':
        if (!vault) return setError('Open a vault to save a revision.')
        return transition(() => setModal('revision'))
      case 'diff': if (file.current) setModal('diff')
        return
      case 'palette': return setModal('palette')
      case 'theme': return toggleTheme()
      case 'explorer': return setVisible(value => !value)
      case 'create':
      case 'open':
        if (!current && !saveDraft()) return
        return transition(() => openVault(action === 'create'))
      case 'draft': return transition(() => setIndex(null))
      case 'files': return transition(vault ? () => { setPickerError(''); setModal('files') } : openVault)
      case 'save':
        if (current) return transition(() => {})
        saveDraft()
        return
      default: active.current?.format(action)
    }
  }

  useCommands(action => { if (!modal) run(action) }, () => {
    if (operation.current) {
      setPendingClose(true)
      return
    }
    if (!current && !saveDraft()) return
    void transition(() => getCurrentWindow().destroy())
  }, setError)

  useEffect(() => {
    if (!pendingClose || busy) return
    if (error) {
      setPendingClose(false)
      return
    }
    const timer = window.setTimeout(() => {
      setPendingClose(false)
      if (!current && !saveDraft()) return
      void transition(() => getCurrentWindow().destroy())
    }, 0)
    return () => window.clearTimeout(timer)
  }, [pendingClose, busy, error, current, saveDraft, transition])

  useEffect(() => {
    const writing = () => document.body.classList.add('writing')
    const reveal = () => document.body.classList.remove('writing')
    const area = main.current!
    area.addEventListener('input', writing)
    document.addEventListener('pointermove', reveal)
    document.addEventListener('pointerdown', reveal)
    return () => {
      area.removeEventListener('input', writing)
      document.removeEventListener('pointermove', reveal)
      document.removeEventListener('pointerdown', reveal)
      reveal()
    }
  }, [])

  const [reviewRevision, setReviewRevision] = useState('')
  const close = () => {
    setReviewRevision('')
    setModal(null)
  }
  return <>
    {modal === 'diff' && file.current && index !== null ?
      <DiffReview initialRevision={reviewRevision} editor={file.current} index={index} close={close} /> :
      <WriterHeader hasVault={!!vault} file={current} explorer={visible} properties={properties} dark={dark} busy={busy} run={run} />}
    {modal === 'settings' && <Settings typewriter={typewriter} theme={themeChoice} chooseTheme={chooseTheme} highlight={highlight}
      changeHighlight={setHighlight} run={run} close={close} />}
    <ModelSettings open={modal === 'model'} close={close} />
    {modal === 'revision' && vault && <SaveRevision vault={vault.name} inDraft={!current} close={close} />}
    {modal === 'files' && <FilePicker vault={vault} error={pickerError} select={select} close={close} />}
    {modal === 'palette' && <Palette hasVault={!!vault} desktop={desktop} inFile={!!current} chapter={chapter} close={close}
      run={action => { flushSync(close); run(action) }} />}
    {current && vault && <InlineLinks key={`links-${editorVersion}`} editor={file} entities={catalog.entities} files={vault.files} open={select} />}
    {current && <LinkCompletion key={editorVersion} editor={file} entities={catalog.entities} />}
    {focused && <Focus key={editorVersion} editor={active} mode={highlight} change={setHighlight} exit={() => setFocused(false)} />}
    <div id="workspace">
      {desktop && <Explorer createChapter={() => run('new-chapter')} vault={vault} active={current} visible={visible && modal !== 'diff'} select={select}
        sceneCount={sceneCount} jumpToScene={jumpToScene} />}
      <main ref={main} data-typewriter={typewriter || undefined}>
        {welcome && <section id="welcome">
          <h1>Welcome to Threadmark</h1>
          <p>Choose an empty folder for a new vault or open an existing project.</p>
          <button disabled={busy} onClick={() => run('create')}>Create vault</button>
          <button disabled={busy} onClick={() => run('open')}>Open vault</button>
          <button disabled={busy} onClick={() => setWelcome(false)}>Continue with local draft</button>
        </section>}
        <section id="writing" aria-label="Draft" hidden={!!current}>
          <EditorPane onCommand={run} entities={catalog.entities} ref={draft} initial={initialDraft} onUpdate={updateDraft} onError={setError} />
        </section>
        {current && <section id="preview" aria-label="Vault file" inert={locked || modal === 'diff'}>
          <EditorPane onCommand={run} entities={catalog.entities} key={`${current.path}:${reloadVersion}`} ref={file} onBeats={chapter ? setBeats : undefined} onReady={editorReady} createChapter={() => run('new-chapter')} chapter={chapter} initial={current.body} onUpdate={updateFile} onError={setError} />
        </section>}
      </main>
      {current && properties && modal !== 'diff' &&
        <Properties editor={file} markers={beats} key={current.path} file={current} showEntities={!!chapter && entities} switchTab={setEntities}
          results={<><SavedLinks catalog={catalog} current={current} files={vault?.files ?? []} go={select} />
            <Entities analysis={analysis} settings={() => run('model')} /></>} draft={metadata} busy={busy}
          update={value => { setMetadata(value); setError('') }}
          close={() => { setProperties(false); file.current?.focus() }} />}
    </div>
    <StatusBar database={vault && <DatabaseStatus key={vaultSession} rebuild={catalog.rebuild} />} file={current} count={current ? fileWords : draftWords} metadata={metadata}
      historyIndex={modal === null ? index : null}
      review={id => { setReviewRevision(id); run('diff') }}
      wpm={current ? vault?.wpm : undefined}
      failed={!!error || (!current && draftStatus.startsWith('Save failed'))}
      status={error || (!current ? draftStatus : busy ? 'Saving…' : dirty || metadata ? 'Unsaved changes' : 'Saved')}
      discard={() => {
        if (window.confirm('Discard unsaved changes and return to your draft?')) {
          setIndex(null)
          setMetadata(null)
          setError('')
        }
      }} />
  </>
}
