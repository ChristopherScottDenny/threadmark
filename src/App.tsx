import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { invoke } from '@tauri-apps/api/core'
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
type Dialog = 'files' | 'palette' | 'diff' | 'revision' | 'model' | null

export function App() {
  const [vault, setVault] = useState<VaultSnapshot | null>(null)
  const [index, setIndex] = useState<number | null>(null)
  const current = index === null ? undefined : vault?.files[index]
  const chapter = current?.path.startsWith('Chapters/')
  const [sceneCount, setSceneCount] = useState(1)
  const [modal, setModal] = useState<Dialog>(null)
  const [pickerError, setPickerError] = useState('')
  const [visible, setVisible] = useState(() => localStorage.getItem(visibilityKey) === 'true')
  const [dark, setDark] = useState(() => localStorage.getItem('threadmark.theme') === 'dark')
  const [initialDraft] = useState(() => localStorage.getItem(draftKey) ?? '')
  const [draftStatus, setDraftStatus] = useState(initialDraft ? 'Saved locally' : 'Local draft')
  const [draftWords, setDraftWords] = useState(0)
  const [fileWords, setFileWords] = useState(0)
  const [properties, setProperties] = useState(false)
  const [metadata, setMetadata] = useState<Document | null>(null)
  const [dirty, setDirty] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const draft = useRef<EditorHandle>(null)
  const file = useRef<EditorHandle>(null)
  const [entities, setEntities] = useState(false)
  const analysis = useAnalysis(index, file)
  const main = useRef<HTMLElement>(null)
  const draftScroll = useRef(0)
  const active = current ? file : draft

  useLayoutEffect(() => {
    document.body.classList.toggle('dark', dark)
    localStorage.setItem('threadmark.theme', dark ? 'dark' : 'light')
  }, [dark])
  useEffect(() => {
    localStorage.setItem(visibilityKey, String(visible))
  }, [visible])
  useLayoutEffect(() => {
    if (!busy && !modal) active.current?.focus()
  }, [busy, modal, active, dark])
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
    if (changed) saveDraft()
  }, [saveDraft])
  const updateFile = useCallback((count: number, changed: boolean, scenes: number) => {
    analysis.check()
    setSceneCount(scenes)
    setDirty(changed)
    setFileWords(changed ? count : current?.words ?? 0)
  }, [current, analysis.check])

  // Lock editing before sampling the document. Only navigate after a successful write.
  const transition = useCallback(async (next: () => void | Promise<void>) => {
    if (busy) return
    flushSync(() => setBusy(true))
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
        setFileWords(saved.words)
        setDirty(false)
      }
      setError('')
      await next()
    } catch (reason) {
      setError(String(reason))
    } finally {
      setBusy(false)
    }
  }, [busy, vault, index, metadata, current])

  const select = useCallback((entry: VaultFile) => {
    if (!vault) return
    void transition(() => {
      if (index === null) draftScroll.current = main.current!.scrollTop
      const next = vault.files.indexOf(entry)
      setIndex(next)
      if (next !== index) {
        setSceneCount(1)
        setFileWords(entry.words)
      }
      setDirty(false)
      setModal(null)
      if (matchMedia('(max-width: 680px)').matches) setVisible(false)
    })
  }, [vault, index, transition])

  const jumpToScene = useCallback((scene: number) => {
    file.current?.jumpToScene(scene)
    if (matchMedia('(max-width: 680px)').matches) setVisible(false)
  }, [])

  async function openVault() {
    try {
      const result = await invoke<VaultSnapshot | null>('open_vault')
      if (!result) return
      setVault(result)
      setIndex(null)
      setPickerError('')
      if (!visible) setModal('files')
    } catch (reason) {
      setPickerError(String(reason))
      setModal('files')
    }
  }

  function run(action: string) {
    if (busy) return
    document.querySelector<HTMLElement>('#actions:popover-open')?.hidePopover()
    if (!current && ['diff', 'draft', 'properties'].includes(action)) return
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
      case 'model': return setModal('model')
      case 'analyze':
        if (!chapter) return
        setProperties(true)
        setEntities(true)
        return analysis.analyze()
      case 'properties':
        setEntities(false)
        return setProperties(value => !value)
      case 'revision':
        if (!vault) return setError('Open a vault to save a revision.')
        return transition(() => setModal('revision'))
      case 'diff': if (file.current) setModal('diff')
        return
      case 'palette': return setModal('palette')
      case 'theme': return setDark(value => !value)
      case 'explorer': return setVisible(value => !value)
      case 'open': return transition(openVault)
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
    if (!current && !saveDraft()) return
    void transition(() => getCurrentWindow().destroy())
  }, setError)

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

  const close = () => setModal(null)
  return <>
    {modal === 'diff' && file.current && index !== null ?
      <DiffReview editor={file.current} index={index} close={close} /> :
      <WriterHeader hasVault={!!vault} file={current} explorer={visible} properties={properties} dark={dark} busy={busy} run={run} />}
    <ModelSettings open={modal === 'model'} close={close} />
    {modal === 'revision' && vault && <SaveRevision vault={vault.name} inDraft={!current} close={close} />}
    {modal === 'files' && <FilePicker vault={vault} error={pickerError} select={select} close={close} />}
    {modal === 'palette' && <Palette hasVault={!!vault} desktop={desktop} inFile={!!current} chapter={chapter} close={close}
      run={action => { flushSync(close); run(action) }} />}
    <div id="workspace">
      {desktop && <Explorer createChapter={() => run('new-chapter')} vault={vault} active={current} visible={visible && modal !== 'diff'} select={select}
        sceneCount={sceneCount} jumpToScene={jumpToScene} />}
      <main ref={main}>
        <section id="writing" aria-label="Draft" hidden={!!current}>
          <EditorPane ref={draft} initial={initialDraft} onUpdate={updateDraft} onError={setError} />
        </section>
        {current && <section id="preview" aria-label="Vault file" inert={busy || modal === 'diff'}>
          <EditorPane key={current.path} ref={file} createChapter={() => run('new-chapter')} chapter={chapter} initial={current.body} onUpdate={updateFile} onError={setError} />
        </section>}
      </main>
      {current && properties && modal !== 'diff' &&
        <Properties key={current.path} file={current} showEntities={!!chapter && entities} switchTab={setEntities}
          results={<Entities analysis={analysis} settings={() => run('model')} />} draft={metadata} busy={busy}
          update={value => { setMetadata(value); setError('') }}
          close={() => { setProperties(false); file.current?.focus() }} />}
    </div>
    <StatusBar file={current} count={current ? fileWords : draftWords} metadata={metadata}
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
