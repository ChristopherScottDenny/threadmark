import { useOutlineDrag, type OutlineMove } from './useOutlineDrag'
import { savePreference, usePreferences } from './preferences'
import type { Scope } from './types/preferences'
import type { ManuscriptAction } from './ManuscriptDialog'
import { splitScenes } from './scenes'
import { useContextActions, type ItemAction } from './ContextActions'
import { FileIcon, fileKind } from './FileIcon'
import { mod } from './commands'
import { nameKey, sheetNames } from './storySheets'
import { useDevicePreferences } from './devicePreferences'
import { refreshProofing } from './proofing'
import { memo, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import type { RevisionFile, SheetKind, VaultFile, VaultSnapshot } from './types/vault'

export function manuscriptWords(files: VaultFile[]) {
  return files.reduce((sum, file) => (file.path.startsWith('Chapters/') ? sum + file.words : sum), 0)
}

export function title(file: VaultFile) {
  return file.navigation.title ?? file.path.split('/').pop()!.replace(/\.md$/i, '')
}

export function chapterName(file: VaultFile) {
  const number = file.navigation.position
  const name = title(file)
  return number && name !== `Chapter ${number}` ? `Chapter ${number} · ${name}` : name
}

export function orderedFiles(files: VaultFile[]) {
  // Sort a copy. The original array index identifies the file in save_file.
  return [...files].sort(
    (a, b) =>
      (a.navigation.position ?? Infinity) - (b.navigation.position ?? Infinity) ||
      a.path.localeCompare(b.path, undefined, { numeric: true }),
  )
}

const outlines = new WeakMap<VaultFile, string[]>()
function savedTitles(file: VaultFile) {
  let labels = outlines.get(file)
  if (!labels) {
    const scenes = splitScenes(file.body)
    labels = scenes.length === 1 && !scenes[0].label ? [] : scenes.map((scene) => scene.name)
    outlines.set(file, labels)
  }
  return labels
}

interface Props {
  changes?: RevisionFile[]
  manuscript: {
    move: (change: OutlineMove) => void
    busy: boolean
    organize: () => void
    manage: (request: ManuscriptAction) => void
    open: (file: VaultFile, scene: number) => void
    titles: string[]
  }
  sheets: {
    create: (kind?: SheetKind) => void
    beside: (file: VaultFile, readOnly?: boolean) => void
    remove: (file: VaultFile) => void
    trash: () => void
  }
  panel: React.ReactNode
  mode: 'explorer' | 'search' | 'history'
  history: () => void
  browse: () => void
  search: () => void
  editBook: () => void
  switchVault: () => void
  quickOpen: () => void
  scene: number
  vault: VaultSnapshot | null
  active?: VaultFile
  visible: boolean
  folder?: 'chapters' | 'bible'
  sceneCount: number
  jumpToScene: (scene: number) => void
  select: (file: VaultFile) => void
}

function Tree({
  changes,
  manuscript,
  sheets,
  folder: section,
  vault,
  active,
  select,
  scene,
  sceneCount,
  jumpToScene,
}: Pick<
  Props,
  | 'changes'
  | 'manuscript'
  | 'sheets'
  | 'folder'
  | 'vault'
  | 'active'
  | 'select'
  | 'scene'
  | 'sceneCount'
  | 'jumpToScene'
>) {
  const context = useContextActions()
  const [expanded, setExpanded] = useState<string[]>([])
  const [search, setSearch] = useState('')
  const drag = useOutlineDrag(manuscript.move, manuscript.busy)
  if (!vault) return <>Open a vault to browse files.</>

  function row(file: VaultFile) {
    const change = changes?.find((item) => item.path === file.path)?.change
    const label = change === 'New' ? 'New since last revision' : 'Modified since last revision'
    return (
      <button
        className="file-row"
        key={file.path}
        title={file.path}
        aria-current={active === file ? 'page' : undefined}
        onClick={() => select(file)}
      >
        <FileIcon kind={fileKind(file)} />
        <span>{title(file)}</span>
        {change && (
          <b className="revision-marker" data-change={change} role="img" aria-label={label} title={label}>
            {change === 'New' ? '+' : '●'}
          </b>
        )}
        <small title={words(file.words)}>{file.words.toLocaleString()}</small>
      </button>
    )
  }

  function actions(file: VaultFile, content: React.ReactNode, label = title(file), number?: number) {
    const isScene = number !== undefined
    const kind = isScene ? 'scene' : 'chapter'
    const chapter = file.path.startsWith('Chapters/')
    const manage = (operation: ManuscriptAction['operation']) =>
      manuscript.manage({ operation, path: file.path, scene: number })
    const items: ItemAction[] = [
      { text: 'Open', action: () => (isScene ? manuscript.open(file, number) : select(file)) },
    ]
    if (!isScene) {
      items.push({
        text: 'Open in split view',
        enabled: !!active && active !== file,
        action: () => sheets.beside(file),
      })
      if (active)
        items.push({ text: 'Open read-only in split view', action: () => sheets.beside(file, true) })
    }
    if (chapter) {
      items.push(
        { text: 'New ' + kind + ' above', action: () => manage('above') },
        { text: 'New ' + kind + ' below', action: () => manage('below') },
      )
      if (!isScene)
        items.push(
          {
            text: 'Edit first scene',
            action: () => manuscript.manage({ operation: 'rename', path: file.path, scene: 0 }),
          },
          { text: 'Add scene', action: () => manage('add') },
        )
      items.push(
        { text: isScene ? 'Edit scene details' : 'Rename chapter', action: () => manage('rename') },
        { text: 'Duplicate ' + kind, action: () => manage('duplicate') },
      )
    }
    items.push({ text: 'Delete…', action: () => (chapter ? manage('delete') : sheets.remove(file)) })
    return (
      <div
        className="sheet-row"
        {...(file.path.startsWith('Chapters/')
          ? drag({ path: file.path, scene: number === undefined ? undefined : number + 1 })
          : {})}
        key={number ?? file.path}
        {...context.bind(label, items)}
      >
        {content}
      </div>
    )
  }
  const sorted = orderedFiles(vault.files)
  const folder = (prefix: string) => sorted.filter((file) => file.path.startsWith(prefix + '/'))
  const chapters = folder('Chapters')
  const bibleCount = folder('StoryBible').length
  const types = { Characters: 'person', Places: 'place', Items: 'object' } as const
  const groups = (Object.keys(types) as (keyof typeof types)[]).map((kind) => ({
    kind,
    items: folder('StoryBible/' + kind).filter(
      (file) => !search || sheetNames(file).some((name) => nameKey(name).includes(nameKey(search))),
    ),
  }))
  return (
    <>
      <details className="chapter-tree" open={section !== 'bible'}>
        <summary>
          Chapters<small>{chapters.length}</small>
          <button
            className="new-sheet"
            onClick={(event) => {
              event.preventDefault()
              manuscript.organize()
            }}
          >
            Organize
          </button>
          <button
            className="new-sheet"
            aria-label="New manuscript chapter"
            onClick={(event) => {
              event.preventDefault()
              event.currentTarget.closest('details')?.setAttribute('open', '')
              manuscript.manage({ operation: 'new' })
            }}
          >
            + New
          </button>
        </summary>
        {chapters.map((chapter) => {
          const selected = chapter === active
          const opened = expanded.includes(chapter.path)
          const titles = selected ? manuscript.titles : opened ? savedTitles(chapter) : []
          return (
            <details
              className="scene-tree"
              key={chapter.path}
              open={selected || opened}
              onToggle={(event) => {
                const open = event.currentTarget.open
                if (!selected && opened !== open)
                  setExpanded((previous) =>
                    open ? [...previous, chapter.path] : previous.filter((path) => path !== chapter.path),
                  )
              }}
            >
              <summary aria-label={'Toggle ' + title(chapter)}>{actions(chapter, row(chapter))}</summary>
              {titles.map((value, i) => {
                const label = value || 'Scene ' + (i + 1)
                return actions(
                  chapter,
                  <button
                    className="scene-row"
                    aria-current={selected && sceneCount > 0 && scene === i + 1 ? 'location' : undefined}
                    onClick={() => (selected ? jumpToScene(i) : manuscript.open(chapter, i))}
                  >
                    <span>{label}</span>
                  </button>,
                  label,
                  i,
                )
              })}
              <button
                className="append-scene"
                onClick={() => manuscript.manage({ operation: 'add', path: chapter.path })}
              >
                + Add scene
              </button>
            </details>
          )
        })}
        <button className="open-trash" onClick={() => manuscript.manage({ operation: 'trash' })}>
          Manuscript Trash
        </button>
      </details>
      <details className="bible-tree" open={section === 'bible' || !chapters.length}>
        <summary>
          Story Bible<small>{bibleCount}</small>
          <button
            className="new-sheet"
            aria-label="New Story Bible entry"
            onClick={(event) => {
              event.preventDefault()
              event.currentTarget.closest('details')?.setAttribute('open', '')
              setSearch('')
              sheets.create()
            }}
          >
            + New
          </button>
        </summary>
        {(bibleCount > 0 || search) && (
          <input
            type="search"
            autoCapitalize="off"
            autoCorrect="off"
            aria-label="Search Story Bible"
            placeholder="Name or alias"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        )}
        {groups.map(
          ({ kind, items }) =>
            (!search || items.length > 0) && (
              <details key={kind} open>
                <summary>
                  {kind}
                  <small>{items.length}</small>
                  <button
                    className="new-sheet"
                    aria-label={`New ${kind === 'Characters' ? 'character' : kind === 'Places' ? 'place' : 'item'}`}
                    onClick={(event) => {
                      event.preventDefault()
                      event.currentTarget.closest('details')?.setAttribute('open', '')
                      setSearch('')
                      sheets.create(types[kind])
                    }}
                  >
                    +
                  </button>
                </summary>
                {items.map((file) => actions(file, row(file)))}
              </details>
            ),
        )}
        {groups.every((group) => !group.items.length) && (
          <p className="tree-empty">
            {search ? 'No matching names or aliases.' : 'No characters, places or items yet.'}
          </p>
        )}
        <button
          className="open-trash"
          onClick={() => {
            setSearch('')
            sheets.trash()
          }}
        >
          Trash
        </button>
      </details>
      {context.dialog}
    </>
  )
}

const widthKey = 'threadmark.explorer.width'
export const Explorer = memo(function Explorer({
  changes,
  manuscript,
  sheets,
  folder,
  panel,
  mode,
  history,
  browse,
  search,
  editBook,
  switchVault,
  quickOpen,
  vault,
  visible,
  active,
  select,
  scene,
  sceneCount,
  jumpToScene,
}: Props) {
  const panelOpen = mode !== 'explorer'
  const pane = useRef<HTMLElement>(null)
  const { sidebars } = useDevicePreferences()
  const configuredWidth = usePreferences().data?.effective.layout.explorer_width
  const [width, setWidth] = useState(() => (sidebars && Number(localStorage.getItem(widthKey))) || 256)
  const total = vault && manuscriptWords(vault.files)

  useLayoutEffect(() => {
    if (sidebars && configuredWidth) setWidth(configuredWidth)
  }, [configuredWidth, sidebars])
  function resize(value: number, persist = true) {
    const next = Math.min(420, Math.max(180, value))
    setWidth(next)
    if (!sidebars) return
    if (persist) savePreference({ section: 'layout', key: 'explorer_width', value: next })
    localStorage.setItem(widthKey, String(next))
  }

  useLayoutEffect(() => {
    if (panelOpen || !visible || !active) return
    const button = pane.current?.querySelector('[aria-current="page"]')
    if (!button) return
    for (let node = button.closest('details'); node; node = node.parentElement?.closest('details') ?? null) {
      node.open = true
    }
    button.scrollIntoView({ block: 'nearest' })
  }, [active, visible, panelOpen])

  return (
    <aside
      ref={pane}
      id="explorer"
      aria-label="File explorer"
      hidden={!visible}
      style={{ '--width': width + 'px' } as CSSProperties}
    >
      <div>
        <div className="vault-heading">
          <div>
            <h2 title={vault?.name}>
              {vault ? (
                <button onClick={switchVault} title="Switch vault">
                  {vault.name}
                </button>
              ) : (
                'File explorer'
              )}
            </h2>
            {total !== null && <div id="manuscript-total">Manuscript · {words(total)}</div>}
          </div>
          {vault && (
            <button aria-label="Book Properties" title="Book Properties" onClick={editBook}>
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden="true"
              >
                <path d="M3 7h5m4 0h9M3 17h9m4 0h5" />
                <circle cx="10" cy="7" r="2" />
                <circle cx="14" cy="17" r="2" />
              </svg>
            </button>
          )}
          {vault && (
            <button aria-label="Quick Open" title={`Quick Open (${mod}P)`} onClick={quickOpen}>
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden="true"
              >
                <circle cx="10" cy="10" r="7" />
                <path d="m15 15 6 6" />
              </svg>
            </button>
          )}
        </div>
        {vault && (
          <div className="sidebar-switch">
            <button aria-pressed={!panelOpen} onClick={browse}>
              Explorer
            </button>
            <button aria-pressed={mode === 'search'} onClick={search}>
              Search
            </button>
            <button aria-pressed={mode === 'history'} onClick={history}>
              History
            </button>
          </div>
        )}
      </div>
      {panel}
      <nav aria-label="Vault files" hidden={panelOpen}>
        <Tree
          changes={changes}
          manuscript={manuscript}
          sheets={sheets}
          key={visible ? folder : undefined}
          folder={folder}
          vault={vault}
          active={active}
          select={select}
          scene={scene}
          sceneCount={sceneCount}
          jumpToScene={jumpToScene}
        />
      </nav>
      <ProofingLanguage />
      <div
        id="resize"
        role="separator"
        aria-label="Explorer width"
        aria-orientation="vertical"
        aria-valuemin={180}
        aria-valuemax={420}
        aria-valuenow={width}
        tabIndex={0}
        onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId))
            resize(Math.round(e.clientX - pane.current!.getBoundingClientRect().left), false)
        }}
        onLostPointerCapture={() => resize(width)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault()
            resize(pane.current!.offsetWidth + (e.key === 'ArrowRight' ? 16 : -16))
          }
        }}
      />
    </aside>
  )
})

export function words(n: number) {
  return n.toLocaleString() + (n === 1 ? ' word' : ' words')
}

export function ProofingLanguage({ scope }: { scope?: Scope }) {
  const { data } = usePreferences()
  const configured = (scope === 'application' ? data?.application : data?.effective)?.proofreading.language
  const [language, setLanguage] = useState(() => localStorage.getItem('proofing') ?? '')
  useLayoutEffect(() => {
    const sync = () => setLanguage(localStorage.getItem('proofing') ?? '')
    window.addEventListener('proofing-change', sync)
    return () => window.removeEventListener('proofing-change', sync)
  }, [])
  return (
    <label className="sidebar-proofing">
      Proofing
      <select
        aria-label="Proofing"
        title="Offline proofing"
        value={configured === 'off' ? '' : (configured ?? language)}
        onChange={(event) => {
          if (data)
            return savePreference(
              { section: 'proofreading', key: 'language', value: event.target.value || 'off' },
              scope ?? (data.overrides.proofreading?.language ? 'vault' : 'application'),
            )
          localStorage.setItem('proofing', event.target.value)
          refreshProofing()
        }}
      >
        <option value="">Off</option>
        {['US', 'UK', 'CA', 'AU', 'IN'].map((code) => (
          <option key={code} value={code}>
            English ({code})
          </option>
        ))}
      </select>
    </label>
  )
}
