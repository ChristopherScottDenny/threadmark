import { resolveMove, type OutlineMove } from './useOutlineDrag'
import { desktopGroups, editsManuscript } from './commands'
import { Organizer } from './Organizer'
import type { Organization, OrganizeRequest } from './types/vault'
import { canEdit } from './WritingGoal'
import { ReferencePane } from './ReferencePane'
import type { Beat } from './plotting'
import { changeDevice, zooms, useDevicePreferences } from './devicePreferences'
import { TimelineHost } from './TimelineWindow'
import { insertBeat } from './beats'
import { readAnnotation } from './annotations'
import { NodeSelection } from '@milkdown/kit/prose/state'
import { ExportDialog } from './ExportDialog'
import { createChapter, Manuscript, type ManuscriptAction, type Outcome } from './ManuscriptDialog'
import { DeleteSheet, SheetTrash } from './SheetTrash'
import type { SheetKind, SheetReferences } from './types/vault'
import { chapterCatalog } from './chapterLinks'
import { isMap, isSeq, parseDocument } from 'yaml'
import { FindBar } from './FindBar'
import { Sidebar, useSidebar } from './Sidebar'
import { Search, jumpToSearch, type SearchHit } from './Search'
import { MatchDiscovery } from './MatchDiscovery'
import { nameKey, sheetNames } from './storySheets'
import { Entities, findMentions } from './Appearances'
import { StoryFieldLinks, type FieldTarget } from './StoryFieldLinks'
import { SheetTemplates } from './SheetTemplates'
import { SheetFields } from './SheetFields'
import { insertEntityLink, insertEntityLinks, type EntityTarget } from './entityLinks'
import { Modal } from './Modal'
import { VaultManager } from './VaultManager'
import { About } from './About'
import { Settings, type ThemeChoice } from './Settings'
import { DatabaseStatus } from './DatabaseStatus'
import { InlineLinks } from './InlineLinks'
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { LinkCompletion, jumpToLink, useVaultLinks } from './VaultLinks'
import type { Appearance, Backlink } from './types/vault'
import { Focus, type HighlightMode } from './Focus'
import { flushSync } from 'react-dom'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { EditorPane, type EditorHandle } from './EditorPane'
import { SaveRevision } from './SaveRevision'
import { DiffReview } from './DiffReview'
import { BookProperties } from './BookProperties'
import { Explorer, manuscriptWords, title } from './Explorer'
import { RevisionHistory, useRevisionStatus } from './RevisionHistory'
import { WriterHeader, StatusBar } from './WriterBars'
import { FilePicker } from './FilePicker'
import { AnalysisStatus, useModelDownload } from './Entities'
import { Properties, type InspectorTab } from './Properties'
import { readDelay, settingsChanged } from './liveAnalysis'
import { saveDocument } from './saveDocument'
import { useFilePane } from './useFilePane'
import { usePreferenceFiles, savePreference } from './preferences'
import { Palette } from './Palette'
import { desktop, macTitlebar, useCommands } from './useCommands'
import type { VaultFile, VaultSnapshot } from './types/vault'

const draftKey = 'threadmark.draft'
const visibilityKey = 'threadmark.explorer.visible'
const ReleaseNotes = lazy(() => import('./ReleaseNotes'))
const WritersGuide = lazy(() => import('./WritersGuide'))

type Dialog =
  | 'add-act'
  | 'organize'
  | 'export'
  | 'manuscript'
  | 'new-sheet'
  | 'delete-sheet'
  | 'trash'
  | 'match'
  | 'templates'
  | 'release-notes'
  | 'guide'
  | 'about'
  | 'remove-alias'
  | 'book'
  | 'create'
  | 'example'
  | 'entity'
  | 'wiki-sheet'
  | 'vaults'
  | 'split'
  | 'files'
  | 'palette'
  | 'help'
  | 'diff'
  | 'revision'
  | 'settings'
  | null

export function App() {
  const [restoring, setRestoring] = useState(desktop)
  const [savedVault, setVault] = useState<VaultSnapshot | null>(null)
  const { data, error: preferenceError } = usePreferenceFiles(savedVault?.preference_key)
  const prefs = data?.effective
  const device = useDevicePreferences()
  const welcome = desktop && !savedVault
  const [plotVersion, setPlotVersion] = useState(0)
  const [timeline, setTimeline] = useState(false)
  const toggleTimeline = () => setTimeline((open) => !open)
  const [vaultSession, setVaultSession] = useState(0)
  const replace = useCallback((index: number, file: VaultFile) => {
    if (file.path.startsWith('StoryBible/')) setLive({ delay: readDelay() })
    setVault(
      (previous) =>
        previous && {
          ...previous,
          files: previous.files.map((entry, i) => (i === index ? file : entry)),
        },
    )
  }, [])
  const [live, setLive] = useState(() => ({ delay: readDelay() }))
  useEffect(() => {
    const refresh = () => setLive({ delay: readDelay() })
    window.addEventListener(settingsChanged, refresh)
    return () => window.removeEventListener(settingsChanged, refresh)
  }, [])
  const sheets = useMemo(() => chapterCatalog(savedVault?.files ?? []), [savedVault?.files])
  const left = useFilePane(savedVault, replace, live, sheets)
  const right = useFilePane(savedVault, replace, live, sheets)
  // Keep the same file objects in the panes and browser for selection by identity.
  const leftFile = left.current
  const rightFile = right.current
  const vault = useMemo(() => {
    if (!savedVault || (!left.metadata && !right.metadata)) return savedVault
    const files = savedVault.files.slice()
    if (left.index !== null && leftFile) files[left.index] = leftFile
    if (right.index !== null && rightFile) files[right.index] = rightFile
    return { ...savedVault, files }
  }, [savedVault, left.index, leftFile, left.metadata, right.index, rightFile, right.metadata])
  const [rightActive, setRightActive] = useState(false)
  const [swapped, setSwapped] = useState(false)
  const pane = rightActive ? right : left
  const other = rightActive ? left : right
  const [referencePath, setReferencePath] = useState<string | null>(null)
  const [referenceFocused, setReferenceFocused] = useState(false)
  const reference =
    pane.current && referencePath ? vault?.files.find((entry) => entry.path === referencePath) : undefined
  useLayoutEffect(() => {
    if (!reference) {
      setReferencePath(null)
      setReferenceFocused(false)
    }
  }, [reference])
  const split = !!other.current || !!reference
  useLayoutEffect(() => {
    if (!split) setSwapped(false)
  }, [split])
  const canSplit = !!pane.current
  const dirty = left.dirty || right.dirty || !!left.metadata || !!right.metadata
  const editVersion = left.editVersion + right.editVersion
  const { index, current, file, sceneCount, fileWords, metadata, setMetadata, annotations, analysis } = pane
  const chapter = current?.path.startsWith('Chapters/')

  const [recentFiles, setRecentFiles] = useState<string[]>([])
  useLayoutEffect(() => {
    const path = current?.path
    if (path) setRecentFiles((previous) => [path, ...previous.filter((item) => item !== path)].slice(0, 6))
  }, [current?.path, vaultSession])

  const [navigation, setNavigation] = useState<{ entries: number[]; cursor: number }>({
    entries: [],
    cursor: -1,
  })
  useLayoutEffect(() => {
    setNavigation((previous) => {
      const { entries, cursor } = previous
      if (entries[cursor] === index || index == null) return previous
      return { entries: [...entries.slice(0, cursor + 1), index], cursor: cursor + 1 }
    })
  }, [index, vaultSession])

  function clearPanes() {
    left.open(null)
    right.open(null)
    setReferencePath(null)
    setRightActive(false)
  }
  const [newKind, setNewKind] = useState<SheetKind | 'all'>('all')
  const [deletion, setDeletion] = useState<{ path: string; counts?: SheetReferences }>()
  const [removal, setRemoval] = useState<{ path: string; alias: string }>()
  const removeAlias = useCallback((sheet: VaultFile, alias: string) => {
    setRemoval({ path: sheet.path, alias })
    setError('')
    setModal('remove-alias')
  }, [])
  const createSheet = useCallback((name: string) => {
    setDiscovery(name)
    setEntityTarget(undefined)
    setError('')
    setModal('wiki-sheet')
  }, [])
  const [discovery, setDiscovery] = useState('')
  const [fieldTarget, setFieldTarget] = useState<FieldTarget>()
  const [entityTarget, setEntityTarget] = useState<EntityTarget>()
  const createLinkedSheet = useCallback(
    (target: EntityTarget) => {
      createSheet(target.hit.text)
      setEntityTarget(target)
    },
    [createSheet],
  )
  const chooseEntity = useCallback((target: EntityTarget) => {
    setError('')
    setDiscovery(target.hit.text)
    setEntityTarget(target)
    setModal('entity')
  }, [])
  const [organization, setOrganization] = useState<Organization>()
  const [manuscript, setManuscript] = useState<ManuscriptAction>()
  const pendingScene = useRef<{ path: string; scene: number } | null>(null)
  const [modal, setModal] = useState<Dialog>(null)
  const [pickerError, setPickerError] = useState('')
  const explorerBar = useSidebar(
    device.sidebars ? localStorage.getItem(visibilityKey) : null,
    device.sidebars ? prefs?.layout.explorer : undefined,
  )
  const visible = explorerBar.mode === 'expanded'
  const setVisible = explorerBar.show
  const [folder, setFolder] = useState<'chapters' | 'bible'>()
  function browseFolder(target: 'chapters' | 'bible') {
    setLeftPanel(null)
    setFolder(target)
    setVisible(true)
  }
  const [localChoice, setThemeChoice] = useState<ThemeChoice>(() => {
    const value = localStorage.getItem('threadmark.themeChoice')
    if (value === 'nord') return 'nord-dark'
    return value === 'light' || value === 'dark' || value === 'nord-light' || value === 'nord-dark'
      ? value
      : 'default'
  })
  const choice = prefs?.appearance.theme ?? localChoice
  const themeChoice = choice === 'nord' ? 'nord-dark' : choice
  const [sessionDark, setSessionDark] = useState<boolean | null>(null)
  const [initialDraft] = useState(() => (desktop ? '' : (localStorage.getItem(draftKey) ?? '')))
  const [draftStatus, setDraftStatus] = useState(initialDraft ? 'Saved locally' : 'Local draft')
  const [draftWords, setDraftWords] = useState(0)
  const inspector = useSidebar(device.sidebars ? localStorage.getItem('threadmark.inspector.visible') : null)
  useEffect(() => {
    if (device.sidebars)
      localStorage.setItem(
        'threadmark.inspector.visible',
        inspector.mode === 'icons' ? 'icons' : String(inspector.mode === 'expanded'),
      )
  }, [device.sidebars, inspector.mode])
  const properties = inspector.mode === 'expanded'
  const setProperties = inspector.show
  const [error, setError] = useState('')
  const [editorVersion, setEditorVersion] = useState(0)
  const editorReady = useCallback(() => setEditorVersion((version) => version + 1), [])
  const [focused, setFocused] = useState(false)
  const [localTypewriter, setTypewriter] = useState(
    () => localStorage.getItem('threadmark.typewriter') === 'true',
  )
  const [localHighlight, setLocalHighlight] = useState<HighlightMode>(() => {
    const mode = localStorage.getItem('threadmark.highlight')
    return mode === 'paragraph' || mode === 'sentence' || mode === 'line' ? mode : 'none'
  })
  const typewriter = prefs?.writing.typewriter ?? localTypewriter
  const highlight = prefs?.writing.focus_highlight ?? localHighlight
  function setHighlight(value: HighlightMode) {
    savePreference({ section: 'writing', key: 'focus_highlight', value })
    setLocalHighlight(value)
  }
  useEffect(() => {
    localStorage.setItem('threadmark.typewriter', String(typewriter))
    localStorage.setItem('threadmark.highlight', highlight)
  }, [typewriter, highlight])
  const [locked, setBusy] = useState(desktop)
  const [refreshing, setRefreshing] = useState<number[]>([])
  const [autosaving, setAutosaving] = useState(false)
  const busy = locked || autosaving || refreshing.length > 0
  const [externalSignal, setExternalSignal] = useState(0)
  const catalog = useVaultLinks(savedVault, externalSignal, vaultSession)
  const [leftPanel, setLeftPanel] = useState<{ seed?: string } | 'history' | null>(null)
  const revisionStatus = useRevisionStatus(savedVault, externalSignal, modal === 'revision')
  const historyOpen = leftPanel === 'history'
  function showHistory() {
    setVisible(true)
    setLeftPanel('history')
  }
  const pendingLink = useRef<Backlink | Appearance | SearchHit | null>(null)
  const jump = useCallback(
    (editor: EditorHandle, entry: VaultFile, link: Backlink | Appearance | SearchHit) => {
      if ('passage' in link) {
        if (!jumpToSearch(editor, link)) setError('The passage changed. Search again to locate it.')
      } else jumpToLink(editor, entry, link)
    },
    [],
  )
  const [pendingClose, setPendingClose] = useState(false)
  const processedSignal = useRef(0)
  const operation = useRef(false)
  const restoreFocus = useRef<HTMLElement | null>(null)
  const draft = useRef<EditorHandle>(null)
  const [tab, setTab] = useState<InspectorTab>('properties')
  const active = current ? file : draft
  const [find, setFind] = useState(0)
  useLayoutEffect(() => {
    setFind(0)
  }, [active, index, pane.reloadVersion, vaultSession])

  const [configuredTheme, setConfiguredTheme] = useState<string | null>(null)
  const [localDark, setLocalDark] = useState(() => localStorage.getItem('threadmark.theme') === 'dark')
  useEffect(() => {
    if (!desktop) return
    void invoke<string | null>('startup_theme')
      .then((theme) => {
        if (theme === 'nord') setConfiguredTheme('nord-dark')
        else if (theme === 'nord-dark' || theme === 'nord-light' || theme === 'light' || theme === 'dark')
          setConfiguredTheme(theme)
      })
      .catch((reason) => console.warn('Could not load theme', reason))
  }, [])

  const theme =
    themeChoice === 'default' ? (configuredTheme ?? (!prefs && localDark ? 'dark' : 'light')) : themeChoice
  const nord = theme === 'nord-light' || theme === 'nord-dark'
  const dark = sessionDark ?? (theme === 'dark' || theme === 'nord-dark')
  function chooseTheme(choice: ThemeChoice) {
    setSessionDark(null)
    savePreference({ section: 'appearance', key: 'theme', value: choice })
    setThemeChoice(choice)
    localStorage.setItem('threadmark.themeChoice', choice)
  }
  function toggleTheme() {
    if (themeChoice === 'default' && configuredTheme) return setSessionDark(!dark)
    if (themeChoice === 'default' && !prefs) {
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
    if (device.sidebars)
      localStorage.setItem(visibilityKey, explorerBar.mode === 'icons' ? 'icons' : String(visible))
  }, [visible, explorerBar.mode, device.sidebars])
  useLayoutEffect(() => {
    if (!locked && !modal) {
      const previous = restoreFocus.current
      restoreFocus.current = null
      if (previous?.isConnected) previous.focus({ preventScroll: true })
      else active.current?.focus()
    }
  }, [locked, modal, active, dark, focused, welcome])
  const saveDraft = useCallback(() => {
    if (!draft.current) return
    try {
      const body = draft.current.markdown()
      localStorage.setItem(draftKey, body)
      draft.current.markSaved(body)
      setDraftStatus('Saved locally')
    } catch {
      setDraftStatus('Save failed · Copy your draft before closing')
    }
  }, [])
  useEffect(() => {
    if (desktop) return
    window.addEventListener('pagehide', saveDraft)
    return () => window.removeEventListener('pagehide', saveDraft)
  }, [saveDraft])
  const updateDraft = useCallback(
    (count: number, changed: boolean) => {
      setDraftWords(count)
      if (changed) saveDraft()
    },
    [saveDraft],
  )
  // Navigation locks the editor. Background writes leave the live selection alone.
  const saveLeft = left.save
  const saveRight = right.save
  const transition = useCallback(
    async (next: (saved: VaultFile[]) => void | Promise<void>, background = false, explicit = false) => {
      if (operation.current) return
      operation.current = true
      const setSaving = background ? setAutosaving : setBusy
      flushSync(() => setSaving(true))
      try {
        const first = await saveLeft(explicit && !rightActive)
        const second = await saveRight(explicit && rightActive)
        setError('')
        await next([first, second].filter((entry): entry is VaultFile => !!entry))
      } catch (reason) {
        setError(String(reason))
      } finally {
        operation.current = false
        setSaving(false)
      }
    },
    [saveLeft, saveRight, rightActive],
  )

  useEffect(() => {
    if (!current || !dirty || busy || error || modal === 'export' || modal === 'diff') return
    const timer = window.setTimeout(() => {
      const control = document.activeElement
      const editingProperties =
        !!metadata &&
        control instanceof HTMLElement &&
        !!control.closest('#properties, #writing-summary, .chapter-title')
      if (editingProperties) restoreFocus.current = control
      void transition(() => {}, !editingProperties)
    }, device.autosave)
    return () => window.clearTimeout(timer)
  }, [device.autosave, current, dirty, metadata, busy, error, modal, editVersion, transition])

  useEffect(() => {
    if (!desktop) return
    const subscriptions = [
      listen('vault-changed', () => setExternalSignal((value) => value + 1)),
      listen<string>('vault-watch-error', (event) => setError(`Vault watcher failed: ${event.payload}`)),
    ]
    for (const task of subscriptions)
      task.catch((reason) => setError(`Vault watcher failed: ${String(reason)}`))
    return () => {
      for (const task of subscriptions)
        void task.then(
          (unlisten) => unlisten(),
          () => {},
        )
    }
  }, [])

  const checkFiles = useEffectEvent(async (cancelled: () => boolean) => {
    const changed: { target: typeof left; index: number }[] = []
    try {
      for (const target of [left, right]) {
        const { index } = target
        if (index !== null && (await invoke<boolean>('file_changed', { index })))
          changed.push({ target, index })
        if (cancelled() || operation.current) return
      }
      processedSignal.current = externalSignal
      if (!changed.length) return
      if (changed.some(({ target }) => target.file.current?.changed() || target.metadata)) {
        setError('File changed on disk. Copy your unsaved edits before reopening.')
        return
      }
    } catch (reason) {
      if (!cancelled()) {
        processedSignal.current = externalSignal
        setError(String(reason))
      }
      return
    }
    operation.current = true
    // Keep the unaffected editor live so its DOM selection survives the reload.
    flushSync(() => setRefreshing(changed.map(({ index }) => index)))
    try {
      for (const { target, index } of changed) {
        const refreshed = await invoke<VaultFile | null>('refresh_file', { index })
        if (refreshed) {
          replace(index, refreshed)
          target.open(index, refreshed)
        }
      }
    } catch (reason) {
      setError(String(reason))
    } finally {
      operation.current = false
      setRefreshing([])
    }
  })

  useEffect(() => {
    if (
      !current ||
      busy ||
      manuscript ||
      modal === 'export' ||
      modal === 'diff' ||
      externalSignal === processedSignal.current
    )
      return
    let cancelled = false
    const timer = window.setTimeout(() => {
      if (!operation.current) void checkFiles(() => cancelled)
    }, 200)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [
    externalSignal,
    current,
    left.index,
    right.index,
    busy,
    left.metadata,
    right.metadata,
    modal,
    manuscript,
  ])

  useLayoutEffect(() => {
    const destination = pendingScene.current
    if (destination && destination.path === current?.path && file.current) {
      pendingScene.current = null
      file.current.jumpToScene(destination.scene)
    }
    const link = pendingLink.current
    if (link && link.path === current?.path && file.current) {
      pendingLink.current = null
      jump(file.current, current, link)
    }
  }, [editorVersion, current, file, jump])

  const pendingBeat = useRef<{ path: string; beat: Beat } | null>(null)
  useLayoutEffect(() => {
    const target = pendingBeat.current
    const view = file.current?.view
    if (!target || target.path !== current?.path || !view) return
    pendingBeat.current = null
    const { beat } = target
    let occurrence = 0
    const prior = current.body.slice(0, beat.from).split(beat.raw).length - 1
    view.state.doc.forEach((node, pos) => {
      if (node.type.name !== 'beat_marker') return
      const value = String(node.attrs.value ?? '')
      if (beat.id) {
        if (readAnnotation('beat', value)?.id !== beat.id) return
      } else {
        const raw = beat.raw.replace(/\r\n/g, '\n')
        if (value !== raw.slice('<!-- beat:'.length, -4).replace(/^ /, '') || occurrence++ !== prior) return
      }
      view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos)).scrollIntoView())
      view.focus()
    })
  }, [editorVersion, current, file])

  const { open: openPane } = pane
  const { open: openOther, index: otherIndex, file: otherFile } = other
  const select = useCallback(
    (
      entry: VaultFile,
      link?: Backlink | Appearance | SearchHit,
      historyCursor?: number,
      mode?: 'split' | 'reference' | 'promote',
      beat?: Beat,
      scene?: number,
    ) => {
      if (!vault) return
      void transition(async () => {
        const next = vault.files.findIndex((file) => file.path === entry.path)
        if (next < 0) throw new Error('This file is no longer in the vault.')
        const switchPane = (mode === 'split' && !!current && next !== index) || next === otherIndex
        const target = switchPane
          ? { index: otherIndex, open: openOther, file: otherFile }
          : { index, open: openPane, file }
        const refreshed = await invoke<VaultFile | null>('refresh_file', { index: next })
        if (refreshed) replace(next, refreshed)
        if (mode) setReferencePath(mode === 'reference' ? entry.path : null)
        if (mode === 'reference') {
          openOther(null)
          if (refreshed && next === index) openPane(next, refreshed)
          setModal(null)
          return
        }
        if (historyCursor !== undefined) setNavigation((previous) => ({ ...previous, cursor: historyCursor }))
        if (switchPane) setRightActive(!rightActive)
        pendingScene.current = scene === undefined ? null : { path: entry.path, scene }
        pendingBeat.current = beat ? { path: entry.path, beat } : null
        if (beat) setEditorVersion((v) => v + 1)
        pendingLink.current = link ?? null
        if (link && 'line' in link && !link.line) {
          setProperties(true)
          setTab('properties')
        }
        if (next !== target.index || refreshed) target.open(next, refreshed ?? entry)
        else if (link && target.file.current) {
          pendingLink.current = null
          jump(target.file.current, entry, link)
        }
        setModal(null)
        if (matchMedia('(max-width: 680px)').matches) setVisible(false)
      })
    },
    [
      vault,
      transition,
      current,
      rightActive,
      index,
      otherIndex,
      openOther,
      openPane,
      otherFile,
      file,
      setVisible,
      jump,
      replace,
      setProperties,
    ],
  )

  const openBeside = useCallback((entry: VaultFile) => select(entry, undefined, undefined, 'split'), [select])

  function jumpToScene(scene: number) {
    file.current?.jumpToScene(scene)
    if (matchMedia('(max-width: 680px)').matches) setVisible(false)
  }

  function enterVault(result: VaultSnapshot, resume = true) {
    pendingLink.current = null
    pendingScene.current = null
    pendingBeat.current = null
    const next = resume ? result.resume_index : null
    right.open(null)
    setReferencePath(null)
    setRightActive(false)
    left.open(next, next === null ? undefined : result.files[next])
    setLeftPanel(null)
    setRecentFiles([])
    setNavigation({ entries: [], cursor: -1 })
    setVaultSession((id) => id + 1)
    setVault(result)
    setPickerError('')
    setModal(!resume && result.files.length && !visible ? 'files' : null)
    if (!result.files.length) setVisible(true)
  }

  const restore = useEffectEvent(enterVault)
  useEffect(() => {
    if (!desktop) return
    void invoke<VaultSnapshot | null>('restore_vault')
      .then((result) => {
        if (result) restore(result)
      })
      .catch((reason) => {
        setError(`Could not reopen the last vault. ${reason}`)
      })
      .finally(() => {
        setRestoring(false)
        setBusy(false)
      })
  }, [])

  function selectRecent(path: string, locate: boolean) {
    void transition(async () => {
      const result = await invoke<VaultSnapshot | null>(
        'open_vault',
        locate ? { locate: path } : { recent: path },
      )
      if (result) enterVault(result)
    })
  }

  async function openVault(name?: string) {
    const create = !!name
    try {
      const result = await invoke<VaultSnapshot | null>('open_vault', {
        create,
        name,
        example: modal === 'example',
      })
      if (result) enterVault(result, create)
    } catch (reason) {
      if (welcome || create || modal === 'vaults') setError(String(reason))
      else {
        setPickerError(String(reason))
        setModal('files')
      }
    }
  }

  const download = useModelDownload()
  const [settingsPage, setSettingsPage] = useState<string>()
  const hasVault = !!vault
  const inFile = !!current
  const readOnly = !!reference && referenceFocused
  useEffect(() => {
    if (!desktop) return
    const groups = desktopGroups({ desktop, hasVault, inFile, chapter, split, canSplit, readOnly })
    const enabled = [
      'palette',
      ...Object.values(groups)
        .flat()
        .map(([id]) => id),
    ]
    void invoke('enable_commands', { enabled }).catch((error) =>
      console.warn('Could not update native menu', error),
    )
  }, [hasVault, inFile, chapter, split, canSplit, device.zoom, readOnly])

  function run(action: string) {
    if (busy || (readOnly && editsManuscript(action))) return
    document.querySelector<HTMLElement>('#actions:popover-open')?.hidePopover()
    if (
      welcome &&
      ![
        'create',
        'example',
        'open',
        'quick-start',
        'support',
        'subscribe',
        'release-notes',
        'guide',
        'about',
        'settings',
        'appearance',
        'proofreading',
        'model',
        'palette',
        'help',
        'zoom-in',
        'zoom-out',
        'zoom-reset',
        'typewriter',
        'theme',
      ].includes(action)
    )
      return
    if (!current && ['diff', 'properties'].includes(action)) return
    if (action === 'typewriter') {
      savePreference({ section: 'writing', key: 'typewriter', value: !typewriter })
      return setTypewriter(!typewriter)
    }
    if (desktop && !current && action === 'focus') return
    if (action === 'focus') return setFocused((value) => !value)
    if (
      [
        'explorer',
        'properties',
        'analyze',
        'diff',
        'files',
        'vaults',
        'open',
        'create',
        'example',
        'quick-start',
        'new-chapter',
      ].includes(action)
    )
      setFocused(false)
    switch (action) {
      case 'back':
      case 'forward': {
        const cursor = navigation.cursor + (action === 'back' ? -1 : 1)
        const destination = navigation.entries[cursor]
        if (!vault || destination === undefined || modal) return
        return select(vault.files[destination], undefined, cursor)
      }
      case 'new-chapter':
        if (!vault) return setError('Open a vault to create a chapter.')
        return runManuscript((saved) =>
          createChapter(vault.files.map((file) => saved.find((entry) => entry.path === file.path) ?? file)),
        )
      case 'export':
        return setModal('export')
      case 'book':
        return vault && setModal('book')
      case 'templates':
        if (vault) setModal('templates')
        return
      case 'timeline':
        if (vault) {
          setFocused(false)
          toggleTimeline()
        }
        return
      case 'history':
        if (vault) {
          setFocused(false)
          showHistory()
        }
        return
      case 'zoom-reset':
        return changeDevice({ zoom: 100 })
      case 'zoom-in':
      case 'zoom-out': {
        const zoom = zooms[zooms.indexOf(device.zoom) + (action === 'zoom-in' ? 1 : -1)]
        if (zoom) changeDevice({ zoom })
        return
      }
      case 'add-act':
        if (vault) organize({ action: 'open' }, undefined, true)
        return
      case 'organize':
        if (vault) organize({ action: 'open' })
        return
      case 'trash':
        if (vault) {
          setError('')
          setModal('trash')
        }
        return
      case 'manuscript-trash':
        if (vault)
          return transition(() => {
            setManuscript({ operation: 'trash' })
            setModal('manuscript')
          })
        return
      case 'beat':
        if (chapter && file.current) insertBeat(file.current.view)
        return
      case 'model':
      case 'settings':
      case 'appearance':
      case 'health':
      case 'proofreading':
        setSettingsPage(action === 'settings' ? undefined : action)
        return setModal('settings')
      case 'analyze':
        if (!chapter) return
        setProperties(true)
        setTab('entities')
        return analysis.analyze()
      case 'properties-tab':
      case 'entities': {
        if (!current || (action === 'entities' && !chapter)) return
        const next = action === 'entities' ? 'entities' : 'properties'
        const close = !focused && properties && (chapter ? tab : 'properties') === next
        setFocused(false)
        setTab(next)
        setProperties(!close)
        if (close) file.current?.focus()
        return
      }
      case 'properties':
        setTab('properties')
        return inspector.cycle()
      case 'goal':
        if (!chapter) return setError('Open a chapter to set a writing goal.')
        flushSync(() => {
          setFocused(false)
          setProperties(true)
          setTab('properties')
        })
        document.querySelector<HTMLInputElement>('#goal-target')?.select()
        return
      case 'snapshot':
        if (!current) return setError('Open a vault file to save a Git snapshot.')
        return run('revision')
      case 'revision':
        if (!vault) return setError('Open a vault to save a revision.')
        return transition(() => setModal('revision'))
      case 'diff':
        if (file.current) setModal('diff')
        return
      case 'support':
        close()
        void invoke('open_support').catch(() =>
          setError('Open https://ko-fi.com/christopherdenny in your browser to support Threadmark.'),
        )
        return
      case 'subscribe':
        close()
        void invoke('open_subscription').catch(() =>
          setError('Open https://buttondown.com/threadmark in your browser to subscribe.'),
        )
        return
      case 'vaults':
      case 'release-notes':
      case 'guide':
      case 'about':
      case 'help':
      case 'palette':
        return setModal(action)
      case 'find':
        if (active.current) setFind((n) => n + 1)
        return
      case 'search':
      case 'search-selection': {
        if (!vault) return setError('Open a vault to search.')
        let seed: string | undefined
        if (action === 'search-selection') {
          const state = active.current?.view.state
          const text = state?.doc.textBetween(state.selection.from, state.selection.to, ' ', ' ')
          if (!text) return setError('Select some text to search for.')
          seed = JSON.stringify(text)
        }
        setFocused(false)
        setVisible(true)
        setLeftPanel({ seed })
        return
      }
      case 'theme':
        return toggleTheme()
      case 'explorer':
        return explorerBar.cycle()
      case 'close-vault':
        if (!vault) return
        return transition(async () => {
          await invoke('close_vault')
          clearPanes()
          pendingLink.current = null
          setVault(null)
          setVaultSession((id) => id + 1)
          setLeftPanel(null)
          setRecentFiles([])
          setNavigation({ entries: [], cursor: -1 })
          setFocused(false)
        })
      case 'create':
      case 'example':
        return setModal(action)
      case 'open':
        return transition(() => openVault())
      case 'split':
        if (!current || !canSplit) return
        setFocused(false)
        return transition(() => {
          if (reference) setReferencePath(null)
          else if (split) other.open(null)
          else setModal('split')
        })
      case 'quick-start':
        return transition(async () => enterVault(await invoke<VaultSnapshot>('quick_start')))
      case 'files':
        return transition(
          vault
            ? () => {
                setPickerError('')
                setModal('files')
              }
            : () => openVault(),
        )
      case 'save':
        if (current) return transition(() => {}, false, true)
        if (!desktop) saveDraft()
        return
      default:
        active.current?.format(action)
    }
  }

  useCommands(
    (action) => {
      if (!modal) void run(action)
    },
    () => {
      if (operation.current) {
        setPendingClose(true)
        return
      }
      void transition(() => getCurrentWindow().destroy())
    },
    setError,
  )

  useEffect(() => {
    if (!pendingClose || busy) return
    if (error) {
      setPendingClose(false)
      return
    }
    const timer = window.setTimeout(() => {
      setPendingClose(false)
      void transition(() => getCurrentWindow().destroy())
    }, 0)
    return () => window.clearTimeout(timer)
  }, [pendingClose, busy, error, current, transition])

  useEffect(() => {
    const writing = () => document.body.classList.add('writing')
    const reveal = () => document.body.classList.remove('writing')
    const area = document.getElementById('workspace')
    if (!area) return
    area.addEventListener('input', writing)
    document.addEventListener('pointermove', reveal)
    document.addEventListener('pointerdown', reveal)
    return () => {
      area.removeEventListener('input', writing)
      document.removeEventListener('pointermove', reveal)
      document.removeEventListener('pointerdown', reveal)
      reveal()
    }
  }, [welcome])

  function review(id: string) {
    setReviewRevision(id)
    void run('diff')
  }
  const [reviewRevision, setReviewRevision] = useState('')
  const close = () => {
    if (manuscript && modal === 'wiki-sheet') {
      setFieldTarget(undefined)
      setModal('manuscript')
      return
    }
    setManuscript(undefined)
    setFieldTarget(undefined)
    setEntityTarget(undefined)
    setMentions([])
    setReviewRevision('')
    setModal(null)
  }
  function openAddedSheet(sheet: VaultFile) {
    if (!vault) return
    setVault((previous) => previous && { ...previous, files: [...previous.files, sheet] })
    pane.open(vault.files.length, sheet)
    setLive({ delay: readDelay() })
    close()
    if (matchMedia('(max-width: 680px)').matches) setVisible(false)
  }
  function previewDeletion(entry: VaultFile) {
    if (busy) return
    const path = entry.path
    setError('')
    setDeletion({ path })
    setModal('delete-sheet')
    void transition(async () => {
      const counts = await invoke<SheetReferences>('sheet_references', { path })
      setDeletion({ path, counts })
    })
  }
  function removeFromPanes(removed: number, path: string) {
    // Rust removes the same slot. Keep surviving editors mounted at their new indices.
    const shift = (i: number) => (i > removed ? i - 1 : i)
    for (const target of [left, right]) {
      if (target.index === removed) target.open(null)
      else if (target.index !== null) target.setIndex(shift(target.index))
    }
    if (index === removed) setRightActive(other.index !== null && !rightActive)
    setNavigation(({ entries, cursor }) => ({
      entries: entries.filter((i) => i !== removed).map(shift),
      cursor: entries.slice(0, cursor + 1).filter((i) => i !== removed).length - 1,
    }))
    setRecentFiles((files) => files.filter((recent) => recent !== path))
  }
  function moveOutline(move: OutlineMove) {
    organize({ action: 'open' }, move)
  }
  function organize(request: OrganizeRequest, move?: OutlineMove, addAct = false) {
    if (busy || !vault) return
    void transition(async () => {
      let result = await invoke<Organization>('organize', { request, revision: organization?.revision ?? 0 })
      if (move) {
        request = resolveMove(result, move)
        result = await invoke<Organization>('organize', { request, revision: result.revision })
      }
      setOrganization(result)
      if (!move) setModal(addAct ? 'add-act' : 'organize')
      setVault(result.vault)
      if (request.action === 'open') return
      for (const target of [left, right]) {
        const i = target.index
        if (i === null) continue
        const entry = result.vault.files[i]
        if (entry.body !== vault.files[i].body || entry.frontmatter !== vault.files[i].frontmatter)
          target.open(i, entry)
      }
    })
  }
  function runManuscript(work: (saved: VaultFile[]) => Promise<Outcome>) {
    if (busy) return
    void transition(async (saved) => {
      const result = await work(saved)
      const { open, removed, scene } = result
      if (removed !== undefined && vault) {
        removeFromPanes(removed, vault.files[removed].path)
        setVaultSession((id) => id + 1)
      }
      setVault(result.vault)
      if (open !== undefined && open >= 0) {
        const entry = result.vault.files[open]
        const target = other.index === open ? other : pane
        if (target === other) setRightActive(!rightActive)
        if (scene !== undefined) pendingScene.current = { path: entry.path, scene }
        target.open(open, entry)
        if (matchMedia('(max-width: 680px)').matches) setVisible(false)
      }
      close()
    })
  }
  function moveToTrash() {
    if (!vault || !deletion?.counts || busy) return
    const removed = vault.files.findIndex((entry) => entry.path === deletion.path)
    if (removed < 0) return
    void transition(async () => {
      await invoke('trash_sheet', { path: deletion.path })
      removeFromPanes(removed, deletion.path)
      setVault(
        (previous) =>
          previous && {
            ...previous,
            resume_index: null,
            files: previous.files.filter((entry) => entry.path !== deletion.path),
          },
      )
      setVaultSession((id) => id + 1)
      setLive({ delay: readDelay() })
      close()
    })
  }
  function link(name: string, kind?: 'person' | 'place' | 'object', aliases: string[] = []) {
    if (busy) return
    const apply = () => {
      close()
      if (entityTarget && !insertEntityLink(entityTarget, name))
        setError('Chapter changed. Select the name again.')
    }
    if (!kind) return apply()
    void transition(async () => {
      if (
        entityTarget &&
        (entityTarget.view.isDestroyed || entityTarget.view.state.doc !== entityTarget.doc)
      ) {
        close()
        throw new Error('Chapter changed. Select the name again.')
      }
      if (fieldTarget && name.includes('--')) throw new Error('Avoid double hyphens in beat and scene names.')
      const created = await invoke<VaultFile>('create_sheet', { name, kind, aliases })
      if (modal === 'new-sheet') return openAddedSheet(created)
      setVault((previous) => previous && { ...previous, files: [...previous.files, created] })
      fieldTarget?.insert(name)
      apply()
      if (live.delay) setLive({ delay: readDelay() })
      else if (modal === 'entity' && !entityTarget) void analysis.analyze()
    })
  }
  const [mentions, setMentions] = useState<ReturnType<typeof findMentions>>([])
  function match(name: string, target?: EntityTarget) {
    if (!file.current) return
    const hits = findMentions(file.current, name, name)
    setMentions(
      target && (target.doc !== file.current.view.state.doc || !hits.some((hit) => hit.from === target.from))
        ? []
        : hits,
    )
    setEntityTarget(target)
    setDiscovery(name)
    setError('')
    setModal('match')
  }
  function applyMatch(path: string, title: string, alias: boolean, targets: EntityTarget[]) {
    if (!vault || busy) return
    const { view, doc } = targets[0]
    void transition(async () => {
      if (view.isDestroyed || view.state.doc !== doc)
        throw new Error('Chapter changed. Select the name again.')
      if (alias) {
        const index = vault.files.findIndex((sheet) => sheet.path === path)
        const sheet = vault.files[index]
        if (!sheet) throw new Error('Sheet unavailable.')
        const draft = [left, right].find((pane) => pane.index === index)?.metadata
        const yaml = draft?.clone() ?? parseDocument(sheet.frontmatter ?? '', { intAsBigInt: true })
        if (yaml.errors.length || yaml.warnings.length || (yaml.contents && !isMap(yaml.contents))) {
          throw new Error('Check the sheet properties before adding an alias.')
        }
        if (nameKey(sheetNames(sheet, yaml)[0]) !== nameKey(title))
          throw new Error('Sheet renamed. Match again.')
        const aliases = yaml.get('aliases')
        if (isSeq(aliases)) aliases.add(discovery)
        else if (!yaml.has('aliases')) yaml.set('aliases', yaml.createNode([discovery]))
        else throw new Error('Check the aliases in sheet properties.')
        const saved = await saveDocument(index, sheet, null, yaml)
        replace(index, saved)
      }
      if (!insertEntityLinks(targets, title)) {
        throw new Error((alias ? 'Alias saved. ' : '') + 'Chapter changed. Select the name again.')
      }
      close()
    })
  }
  function confirmRemoval() {
    if (!vault || !removal || busy) return
    const index = vault.files.findIndex((file) => file.path === removal.path)
    const sheet = vault.files[index]
    if (!sheet) return setError('This sheet is no longer available.')
    // Include pending property edits from either split pane. The transition
    // saves the latest prose before the metadata-only write.
    const draft = [left, right].find((target) => target.index === index)?.metadata
    const doc = draft?.clone() ?? parseDocument(sheet.frontmatter ?? '', { intAsBigInt: true })
    const aliases = doc.get('aliases')
    if (doc.errors.length || doc.warnings.length || !isSeq(aliases))
      return setError('Check the aliases in sheet properties.')
    const position = aliases.items.findIndex((_, i) => aliases.get(i) === removal.alias)
    if (position < 0) return setError('This alias has already changed.')
    aliases.delete(position)
    void transition(async () => {
      const saved = await saveDocument(index, sheet, null, doc)
      replace(index, saved)
      close()
    })
  }
  return (
    <>
      {preferenceError && modal !== 'settings' && (
        <button className="settings-warning" onClick={() => run('settings')}>
          Settings could not be loaded. Review settings…
        </button>
      )}
      {macTitlebar && (focused || welcome || modal === 'diff') && (
        <div id="mac-titlebar" data-tauri-drag-region="" />
      )}
      {modal === 'delete-sheet' && deletion && (
        <DeleteSheet
          busy={busy}
          close={close}
          error={error}
          name={
            vault?.files.find((entry) => entry.path === deletion.path)?.navigation.title ||
            deletion.path.split('/').pop()!.replace(/\.md$/i, '')
          }
          counts={deletion.counts}
          remove={moveToTrash}
        />
      )}
      {(modal === 'organize' || modal === 'add-act') && organization && (
        <Organizer
          key={organization.revision}
          initialAdd={modal === 'add-act'}
          state={organization}
          run={organize}
          close={close}
          busy={busy}
          error={error}
        />
      )}
      {manuscript && vault && (
        <Manuscript
          request={manuscript}
          vault={vault}
          run={runManuscript}
          busy={busy}
          error={modal === 'manuscript' ? error : ''}
          close={close}
        />
      )}
      {modal === 'trash' && (
        <SheetTrash
          busy={busy}
          close={close}
          error={error}
          restore={(id) => {
            void transition(async () => openAddedSheet(await invoke<VaultFile>('restore_sheet', { id })))
          }}
        />
      )}
      {modal === 'match' && vault && (
        <MatchDiscovery
          files={vault.files}
          name={discovery}
          mentions={mentions}
          initial={
            entityTarget && mentions.length ? mentions.findIndex((hit) => hit.from === entityTarget.from) : 0
          }
          busy={busy}
          error={error}
          close={close}
          apply={applyMatch}
        />
      )}
      {modal === 'remove-alias' && removal && (
        <Modal
          aria-label="Remove alias"
          onCancel={(event) => {
            event.preventDefault()
            if (!locked) close()
          }}
        >
          <h2>Remove “{removal.alias}”?</h2>
          <p>This removes the alias from {removal.path} across the vault. Your prose stays unchanged.</p>
          {error && <p role="alert">{error}</p>}
          <button disabled={locked} onClick={close}>
            Cancel
          </button>
          <button disabled={busy} onClick={confirmRemoval}>
            Remove alias
          </button>
        </Modal>
      )}
      {(modal === 'entity' || modal === 'wiki-sheet' || modal === 'new-sheet') && (
        <Modal
          id="entity-picker"
          aria-label={entityTarget ? 'Link entity' : 'Create sheet'}
          onCancel={(event) => {
            event.preventDefault()
            if (!locked) close()
          }}
        >
          <div className="sheet-kicker">Story Bible</div>
          <h2>
            {modal === 'new-sheet'
              ? 'New ' +
                { person: 'character', place: 'place', object: 'item', all: 'Story Bible entry' }[newKind]
              : (entityTarget ? 'Link' : 'Create sheet for') + ' “' + discovery + '”'}
          </h2>
          {error && <p role="alert">{error}</p>}
          {entityTarget?.hit.candidates?.length ? (
            <>
              <p>Choose a Story Bible entry.</p>
              {entityTarget.hit.candidates.map((name) => (
                <button key={name} disabled={busy} onClick={() => link(name)}>
                  {name}
                </button>
              ))}
            </>
          ) : (
            <>
              {modal === 'entity' &&
                entityTarget &&
                vault?.files.some((sheet) => sheet.path.startsWith('StoryBible/')) && (
                  <button disabled={busy} onClick={() => match(discovery, entityTarget)}>
                    Match to existing sheet…
                  </button>
                )}
              <SheetFields
                browser={modal === 'new-sheet' ? newKind : undefined}
                field={fieldTarget}
                fromLink={modal === 'wiki-sheet'}
                initial={discovery}
                busy={busy}
                linking={!!entityTarget}
                create={link}
              />
            </>
          )}
          <div className="sheet-footer">
            {entityTarget && !entityTarget.hit.candidates?.length && (
              <button disabled={busy} onClick={() => link(discovery)}>
                Link only
              </button>
            )}
            <button disabled={locked} onClick={close}>
              Cancel
            </button>
          </div>
        </Modal>
      )}
      {welcome ? (
        <main id="welcome">
          {restoring ? (
            <p role="status">Opening Threadmark…</p>
          ) : (
            <VaultManager busy={busy} select={selectRecent} run={run} message={error} />
          )}
        </main>
      ) : modal === 'diff' && file.current && index !== null ? (
        <DiffReview initialRevision={reviewRevision} editor={file.current} index={index} close={close} />
      ) : (
        <WriterHeader
          timeline={timeline}
          toggleTimeline={toggleTimeline}
          canBack={navigation.cursor > 0}
          canForward={navigation.cursor + 1 < navigation.entries.length}
          split={split}
          canSplit={canSplit}
          hasVault={!!vault}
          file={current}
          files={vault?.files ?? []}
          select={select}
          jumpToScene={jumpToScene}
          beat={pane.beat}
          beats={pane.beats}
          jumpToBeat={(pos) => {
            const view = file.current?.view
            if (!view || view.state.doc.nodeAt(pos)?.type.name !== 'beat_marker') return
            view.dispatch(
              view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos)).scrollIntoView(),
            )
            view.focus()
          }}
          scene={pane.scene}
          sceneTitles={pane.sceneTitles}
          sceneCount={chapter ? sceneCount : 0}
          explorer={visible}
          properties={properties}
          dark={dark}
          busy={busy}
          run={run}
        />
      )}
      {modal === 'vaults' && (
        <Modal id="vault-manager" aria-label="Switch vault" onCancel={close}>
          <VaultManager
            busy={busy}
            select={selectRecent}
            message={error}
            run={run}
            close={close}
            rename={(name) => setVault((v) => v && { ...v, name })}
          />
        </Modal>
      )}
      {(modal === 'create' || modal === 'example') && (
        <Modal
          id="create-vault"
          aria-label={modal === 'example' ? 'Start with an example' : 'Create vault'}
          onCancel={close}
        >
          <h2>{modal === 'example' ? 'Start with an example' : 'Create a vault'}</h2>
          {modal === 'example' && (
            <p>
              Explore <em>The Dead Man’s Key</em>, a five-chapter mystery with a linked Story Bible and five
              plot threads.
            </p>
          )}
          <form
            onSubmit={(event) => {
              event.preventDefault()
              const name = String(new FormData(event.currentTarget).get('name')).trim()
              if (!name) return
              void transition(() => openVault(name))
            }}
          >
            <label>
              Vault name
              <input
                name="name"
                defaultValue={modal === 'example' ? "The Dead Man's Key" : ''}
                required
                autoFocus
                pattern=".*\S.*"
                disabled={busy}
              />
            </label>
            <p>
              {modal === 'example'
                ? 'Choose a parent folder for your own editable copy. The story opens at chapter one.'
                : 'Choose a parent folder next. Threadmark will create a new folder with this name and a blank chapter inside.'}
            </p>
            {error && <p role="alert">{error}</p>}
            <button type="button" disabled={busy} onClick={close}>
              Cancel
            </button>
            <button disabled={busy}>Choose parent folder…</button>
          </form>
        </Modal>
      )}
      {modal === 'export' && <ExportDialog vault={vault} panes={[left, right]} close={close} />}
      {modal === 'book' && vault && (
        <BookProperties
          name={vault.name}
          words={manuscriptWords(vault.files)}
          close={close}
          saved={(wpm) => {
            setVault((previous) => previous && { ...previous, wpm })
            close()
          }}
        />
      )}
      {modal === 'release-notes' && (
        <Suspense
          fallback={
            <Modal aria-label="Release Notes" onCancel={close}>
              Loading release notes…
            </Modal>
          }
        >
          <ReleaseNotes close={close} />
        </Suspense>
      )}
      {modal === 'guide' && (
        <Suspense fallback={<Modal aria-label="Writer’s Guide">Loading guide…</Modal>}>
          <WritersGuide close={close} />
        </Suspense>
      )}
      {modal === 'about' && <About close={close} />}
      {modal === 'templates' && <SheetTemplates close={close} />}
      {modal === 'settings' && (
        <Settings
          initial={settingsPage}
          download={download}
          workspace={!welcome}
          typewriter={typewriter}
          theme={themeChoice}
          chooseTheme={chooseTheme}
          highlight={highlight}
          changeHighlight={setHighlight}
          run={run}
          close={close}
        />
      )}
      {modal === 'revision' && vault && <SaveRevision vault={vault.name} close={close} />}
      {(modal === 'split' || modal === 'files') && (
        <FilePicker
          vault={vault}
          current={current}
          recent={recentFiles}
          split={modal === 'split'}
          error={modal === 'files' ? pickerError : ''}
          close={close}
          select={(entry, beside, readOnly) =>
            select(entry, undefined, undefined, readOnly ? 'reference' : beside ? 'split' : undefined)
          }
        />
      )}
      {(modal === 'palette' || modal === 'help') && (
        <Palette
          readOnly={readOnly}
          showShortcuts={modal === 'help'}
          split={split}
          canSplit={canSplit}
          hasVault={!!vault}
          desktop={desktop}
          inFile={!!current}
          chapter={chapter}
          close={close}
          run={(action) => {
            flushSync(close)
            void run(action)
          }}
        />
      )}
      {vault && (
        <StoryFieldLinks
          loading={catalog.loading}
          entities={catalog.entities}
          files={vault.files}
          create={(target) => {
            restoreFocus.current = target.field
            setFieldTarget(target)
            createSheet(target.name)
          }}
        />
      )}
      {vault &&
        [left, right].map(
          (target) =>
            target.current && (
              <InlineLinks
                key={`links-${target.index}:${editorVersion}`}
                editor={target.file}
                createSheet={createSheet}
                removeAlias={removeAlias}
                focused={focused}
                highlights={target.analysis.highlights}
                choose={chooseEntity}
                entities={catalog.entities}
                files={vault.files}
                open={select}
                openBeside={target === pane ? openBeside : select}
              />
            ),
        )}
      {!focused && current && vault && (
        <LinkCompletion
          key={`${index}:${editorVersion}`}
          editor={file}
          entities={catalog.entities}
          files={vault.files}
          open={select}
          create={createLinkedSheet}
        />
      )}
      {focused && (
        <Focus
          key={`focus-${index}:${editorVersion}`}
          editor={active}
          mode={highlight}
          change={setHighlight}
          exit={() => setFocused(false)}
        />
      )}
      {!welcome && (
        <>
          <div id="workspace">
            {desktop && explorerBar.mode === 'icons' && modal !== 'diff' && (
              <Sidebar
                timeline={timeline}
                actions={{
                  Chapters: vault ? () => browseFolder('chapters') : undefined,
                  'Story Bible': vault ? () => browseFolder('bible') : undefined,
                  'Story Timeline': vault ? toggleTimeline : undefined,
                  Search: vault ? () => run('search') : undefined,
                  History: vault ? showHistory : undefined,
                  Settings: () => run('settings'),
                }}
              />
            )}
            {desktop && (
              <Explorer
                changes={revisionStatus.files}
                manuscript={{
                  move: moveOutline,
                  busy,
                  organize: () => organize({ action: 'open' }),
                  titles: pane.sceneTitles,
                  manage: (request) => {
                    if (busy) return
                    void transition(() => {
                      setManuscript(request)
                      setModal('manuscript')
                    })
                  },
                  open: (entry, scene) => {
                    if (entry === current) jumpToScene(scene)
                    else select(entry, undefined, undefined, undefined, undefined, scene)
                  },
                }}
                sheets={{
                  create: (kind) => {
                    setError('')
                    setEntityTarget(undefined)
                    setFieldTarget(undefined)
                    setDiscovery('')
                    setNewKind(kind ?? 'all')
                    setModal('new-sheet')
                  },
                  beside: (entry, readOnly) =>
                    select(entry, undefined, undefined, readOnly ? 'reference' : 'split'),
                  remove: previewDeletion,
                  trash: () => {
                    setError('')
                    setModal('trash')
                  },
                }}
                editBook={() => run('book')}
                switchVault={() => run('vaults')}
                folder={folder}
                scene={pane.scene}
                quickOpen={() => run('files')}
                mode={historyOpen ? 'history' : leftPanel ? 'search' : 'explorer'}
                history={showHistory}
                browse={() => setLeftPanel(null)}
                search={() => run('search')}
                panel={
                  vault && (
                    <>
                      <Search
                        key={vaultSession}
                        left={left}
                        right={right}
                        files={vault.files}
                        refresh={catalog.snapshot}
                        launch={historyOpen ? null : leftPanel}
                        go={select}
                      />
                      {historyOpen && visible && (
                        <RevisionHistory
                          key={'history-' + vaultSession}
                          path={current?.path}
                          saving={modal === 'revision'}
                          status={revisionStatus}
                          review={review}
                          save={() => run('revision')}
                        />
                      )}
                    </>
                  )
                }
                vault={vault}
                active={current}
                visible={visible && modal !== 'diff'}
                select={select}
                sceneCount={sceneCount}
                jumpToScene={jumpToScene}
              />
            )}
            {(swapped ? [right, left] : [left, right]).map((target) => {
              const side = target === right ? 1 : 0
              const selected = target === pane
              const reading = !selected && !!reference
              const entry = reading ? reference : target.current
              const readOnly = locked || refreshing.some((i) => i === target.index)
              const isChapter = !!entry?.path.startsWith('Chapters/')
              if (side && !entry) return null
              return (
                <main
                  key={side}
                  ref={target.scroll}
                  data-typewriter={(focused && selected && typewriter) || undefined}
                  hidden={!selected && (!entry || focused || modal === 'diff')}
                  role={selected ? undefined : 'region'}
                  aria-label={entry?.path}
                  data-active={selected}
                  onFocusCapture={(event) => {
                    setReferenceFocused(reading)
                    if (!reading && !selected && !event.target.closest('.pane-controls'))
                      setRightActive(!!side)
                  }}
                >
                  {split && !focused && modal !== 'diff' && entry && (
                    <div className="pane-title">
                      <button
                        title={entry.path}
                        onClick={() =>
                          reading
                            ? target.scroll.current?.querySelector<HTMLElement>('.ProseMirror')?.focus()
                            : target.file.current?.focus()
                        }
                      >
                        {reading && 'Read only · '}
                        {title(entry)}
                        {target.dirty || target.metadata ? ' •' : ''}
                      </button>
                      <div className="pane-controls">
                        <button
                          title="Swap sides"
                          aria-label="Swap sides"
                          disabled={readOnly}
                          onClick={() => setSwapped((value) => !value)}
                        >
                          <svg
                            width="16"
                            height="16"
                            viewBox="0 0 16 16"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.5"
                            strokeLinejoin="round"
                            aria-hidden="true"
                          >
                            <path d="M2 5h12l-3-3M14 11H2l3 3" />
                          </svg>
                        </button>
                        <button
                          title="Close pane"
                          aria-label={`Close pane: ${title(entry)}`}
                          disabled={readOnly}
                          onClick={() => {
                            if (reference) {
                              if (reading || reference === current) setReferencePath(null)
                              else select(reference, undefined, undefined, 'promote')
                              return
                            }
                            void transition(() => {
                              target.open(null)
                              setRightActive(target === left)
                            })
                          }}
                        >
                          <svg
                            width="16"
                            height="16"
                            viewBox="0 0 16 16"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.5"
                            aria-hidden="true"
                          >
                            <path d="m3 3 10 10M13 3 3 13" />
                          </svg>
                        </button>
                      </div>
                    </div>
                  )}
                  {!!find &&
                    selected &&
                    active.current &&
                    !active.current.view.isDestroyed &&
                    modal !== 'diff' && (
                      <FindBar view={active.current.view} launch={find} close={() => setFind(0)} />
                    )}
                  {desktop && !entry && (
                    <section id="vault-empty">
                      <h2>{vault?.name}</h2>
                      <p>
                        {vault?.files.length
                          ? 'Select a file to continue writing.'
                          : 'Create your first chapter to start writing.'}
                      </p>
                      {!!vault?.files.length && <button onClick={() => run('files')}>Quick Open…</button>}
                      <button onClick={() => run('new-chapter')}>New chapter</button>
                    </section>
                  )}
                  {!desktop && side === 0 && (
                    <section id="writing" aria-label="Draft">
                      <EditorPane
                        onCommand={run}
                        entities={catalog.entities}
                        ref={draft}
                        initial={initialDraft}
                        onUpdate={updateDraft}
                        onError={setError}
                      />
                    </section>
                  )}
                  {reading && (
                    <ReferencePane
                      key={entry?.path}
                      editor={file}
                      version={editorVersion}
                      liveVersion={reading && entry === current && pane.dirty ? editVersion : null}
                      body={entry === current ? undefined : entry?.body}
                    />
                  )}
                  {!reading && entry && (
                    <section
                      id={selected ? 'preview' : undefined}
                      aria-label="Vault file"
                      inert={readOnly || modal === 'diff'}
                    >
                      {(isChapter || entry.path.startsWith('StoryBible/')) && (
                        <div className="chapter-heading">
                          <input
                            className="chapter-title"
                            aria-label={isChapter ? 'Chapter title' : 'Story Bible title'}
                            placeholder={title(entry)}
                            readOnly={!canEdit(target.yaml, isChapter)}
                            value={String(target.yaml.get('title') ?? '')}
                            onChange={(event) => {
                              const next = target.yaml.clone()
                              if (event.target.value) next.set('title', event.target.value)
                              else next.delete('title')
                              target.setMetadata(next)
                              setError('')
                            }}
                            onKeyDown={(event) => {
                              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                                event.preventDefault()
                                target.file.current?.focus()
                              }
                            }}
                          />
                        </div>
                      )}
                      <EditorPane
                        onCommand={run}
                        entities={catalog.entities}
                        key={target.reloadVersion}
                        ref={target.file}
                        onAnnotations={isChapter ? target.setAnnotations : undefined}
                        onReady={editorReady}
                        createChapter={() => run('new-chapter')}
                        saveBeat={async (body, threads) => {
                          const index = target.index
                          if (index === null || operation.current)
                            throw Error('Wait for the manuscript to finish saving and try again.')
                          let failure = 'Could not save the manuscript.'
                          await transition(async (saved) => {
                            const before = saved.find((f) => f.path === entry.path)?.body ?? entry.body
                            try {
                              const [updated] = await invoke<VaultFile[]>('save_plot', {
                                chapters: [{ path: entry.path, before, body }],
                                threads,
                              })
                              replace(index, updated)
                              setPlotVersion((version) => version + 1)
                              failure = ''
                            } catch (e) {
                              failure = String(e)
                              throw e
                            }
                          })
                          if (failure) throw Error(failure)
                        }}
                        chapter={isChapter}
                        initial={entry.body}
                        onScene={target.setScene}
                        onUpdate={target.updateFile}
                        onError={setError}
                      />
                    </section>
                  )}
                </main>
              )
            })}
            {current && inspector.mode === 'icons' && modal !== 'diff' && (
              <Sidebar
                actions={{
                  Properties: () => {
                    setTab('properties')
                    setProperties(true)
                  },
                  Annotations: chapter
                    ? () => {
                        setTab('annotations')
                        setProperties(true)
                      }
                    : undefined,
                  ...(chapter &&
                    prefs?.chapter_health.enabled && {
                      Checklist: () => {
                        setTab('checklist')
                        setProperties(true)
                      },
                    }),
                  ...(vault && { 'Export manuscript': busy ? undefined : () => run('export') }),
                  Entities: chapter
                    ? () => {
                        setTab('entities')
                        setProperties(true)
                      }
                    : undefined,
                }}
              />
            )}
            {current && properties && modal !== 'diff' && (
              <Properties
                health={prefs?.chapter_health}
                settings={() => run('health')}
                entities={catalog.entities}
                wpm={vault?.wpm}
                files={vault?.files ?? []}
                editor={file}
                markers={annotations}
                key={current.path}
                file={current}
                tab={chapter && (tab !== 'checklist' || prefs?.chapter_health.enabled) ? tab : 'properties'}
                switchTab={setTab}
                open={select}
                results={
                  <Entities
                    catalog={catalog}
                    current={current}
                    editor={file}
                    files={vault?.files ?? []}
                    go={select}
                    analysis={analysis}
                    match={match}
                    create={(name) => {
                      setDiscovery(name)
                      setEntityTarget(undefined)
                      setError('')
                      setModal('entity')
                    }}
                    settings={() => run('model')}
                  />
                }
                draft={pane.linked.added ?? metadata}
                locked={pane.linked.locked}
                busy={busy}
                update={(value) => {
                  setMetadata(value)
                  setError('')
                }}
                close={() => {
                  setProperties(false)
                  file.current?.focus()
                }}
              />
            )}
          </div>
          {vault && !focused && modal !== 'diff' && (
            <TimelineHost
              settings={() => {
                setSettingsPage('timeline')
                setModal('settings')
              }}
              plotVersion={plotVersion}
              move={moveOutline}
              saved={savedVault!.files}
              preferenceKey={vault.preference_key}
              entities={catalog.entities}
              indexWarning={catalog.warning}
              nord={nord}
              dark={dark}
              expanded={timeline}
              key={vaultSession}
              files={vault.files}
              active={current}
              busy={busy || dirty}
              open={(entry, beat) => select(entry, undefined, undefined, undefined, beat)}
              create={
                chapter && !busy
                  ? () => {
                      if (file.current) insertBeat(file.current.view)
                    }
                  : undefined
              }
              refresh={() =>
                void transition(async () => {
                  for (const [i, entry] of vault.files.entries()) {
                    if (!entry.path.startsWith('Chapters/')) continue
                    const refreshed = await invoke<VaultFile | null>('refresh_file', { index: i })
                    if (!refreshed) continue
                    replace(i, refreshed)
                    for (const target of [left, right]) if (target.index === i) target.open(i, refreshed)
                  }
                })
              }
              save={(change, done, failed) => {
                if (busy || dirty) return
                void transition(async () => {
                  const saved = await invoke<VaultFile[]>('save_plot', { ...change }).catch((reason) => {
                    failed(String(reason))
                    throw reason
                  })
                  for (const entry of saved) {
                    const i = vault.files.findIndex((f) => f.path === entry.path)
                    replace(i, entry)
                    for (const target of [left, right]) if (target.index === i) target.open(i, entry)
                  }
                  done(saved)
                })
              }}
            />
          )}
          <StatusBar
            database={vault && <DatabaseStatus key={vaultSession} rebuild={catalog.rebuild} />}
            file={current}
            count={current ? fileWords : draftWords}
            metadata={metadata}
            updateGoal={
              chapter && modal !== 'diff'
                ? (value) => {
                    setMetadata(value)
                    setError('')
                  }
                : undefined
            }
            busy={busy}
            ner={
              chapter &&
              modal !== 'diff' && (
                <AnalysisStatus
                  analysis={analysis}
                  open={() => {
                    setTab('entities')
                    setProperties(true)
                  }}
                />
              )
            }
            historyIndex={modal === null ? index : null}
            review={review}
            wpm={current ? vault?.wpm : undefined}
            failed={!!error || (!current && draftStatus.startsWith('Save failed'))}
            status={
              error ||
              (!current
                ? desktop
                  ? 'No file selected'
                  : draftStatus
                : busy
                  ? 'Saving…'
                  : dirty
                    ? 'Unsaved changes'
                    : 'Saved')
            }
            discard={() => {
              const message = other.current
                ? 'Discard unsaved changes in both panes and close the files?'
                : 'Discard unsaved changes and close the files?'
              if (window.confirm(message)) {
                clearPanes()
                setFocused(false)
                setNavigation({ entries: [], cursor: -1 })
                setError('')
              }
            }}
          />
        </>
      )}
    </>
  )
}
