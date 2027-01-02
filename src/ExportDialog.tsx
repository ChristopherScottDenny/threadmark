import { invoke } from '@tauri-apps/api/core'
import { useState } from 'react'
import { orderedFiles, title } from './Explorer'
import { Modal } from './Modal'
import type { ExportRequest, WordPreset } from './types/export'
import type { VaultSnapshot } from './types/vault'
import type { useFilePane } from './useFilePane'

interface Props {
  vault: VaultSnapshot | null
  panes: ReturnType<typeof useFilePane>[]
  close: () => void
}

export function ExportDialog({ vault, panes, close }: Props) {
  const [format, setFormat] = useState<ExportRequest['format']>('docx')
  const label = { docx: 'Word document', pdf: 'PDF', epub: 'EPUB' }[format]
  const [preset, setPreset] = useState<WordPreset>('standard_manuscript')
  const [cover, setCover] = useState(false)
  const [separator, setSeparator] = useState('')
  const [entire, setEntire] = useState(true)
  const [selected, setSelected] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')
  const standard = preset === 'standard_manuscript'
  const paneFor = (path: string) => panes.find((pane) => pane.current?.path === path)
  const files = orderedFiles(
    (vault?.files ?? [])
      .filter((file) => file.path.startsWith('Chapters/'))
      .map((file) => {
        const metadata = paneFor(file.path)?.metadata
        if (!metadata) return file
        const name = metadata.get('title')
        const position = metadata.get('position')
        return {
          ...file,
          navigation: {
            ...file.navigation,
            title: (typeof name === 'string' && name.trim()) || null,
            position: typeof position === 'bigint' || typeof position === 'number' ? Number(position) : null,
          },
        }
      }),
  )
  const included = entire ? files : files.filter((file) => selected.includes(file.path))

  async function save() {
    if (busy || !included.length) return
    setBusy(true)
    setError('')
    try {
      const request: ExportRequest = {
        entire,
        ...(format === 'docx'
          ? { format, preset, title_page: cover, scene_separator: separator || null }
          : { format }),
        chapters: included.map(({ path }) => {
          const pane = paneFor(path)
          const editor = pane?.file.current
          if (pane && !editor) throw Error('Wait for the chapter to finish loading and try again.')
          return {
            path,
            body: editor?.changed() ? editor.markdown() : null,
            frontmatter: pane?.metadata?.toString({ lineWidth: 0 }) ?? null,
          }
        }),
      }
      const result = await invoke<string | null>('export_manuscript', { request })
      if (result) setSaved(result)
    } catch (reason) {
      setError(String(reason))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      id="export-dialog"
      aria-label="Export manuscript"
      onCancel={(event) => (busy ? event.preventDefault() : close())}
    >
      <h2>Export manuscript</h2>
      {saved || !files.length ? (
        <>
          <p role="status">
            {saved ? (
              <>
                {label} saved to <strong>{saved}</strong>
              </>
            ) : vault ? (
              'Create a chapter before exporting your manuscript.'
            ) : (
              'Open a vault in the desktop app to export a manuscript.'
            )}
          </p>
          <button autoFocus onClick={close}>
            Close
          </button>
        </>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            void save()
          }}
        >
          <fieldset disabled={busy}>
            <label>
              Chapters
              <select
                autoFocus
                value={entire ? 'all' : 'selected'}
                onChange={(event) => setEntire(event.target.value === 'all')}
              >
                <option value="all">Entire manuscript</option>
                <option value="selected">Selected chapters</option>
              </select>
            </label>
            <ol aria-label="Export order" tabIndex={entire ? 0 : undefined}>
              {files.map((file) => (
                <li key={file.path}>
                  <label title={file.path}>
                    {!entire && (
                      <input
                        type="checkbox"
                        checked={selected.includes(file.path)}
                        onChange={(event) =>
                          setSelected(
                            event.target.checked
                              ? [...selected, file.path]
                              : selected.filter((p) => p !== file.path),
                          )
                        }
                      />
                    )}
                    {title(file)}
                  </label>
                </li>
              ))}
            </ol>
            <label>
              File format
              <select
                value={format}
                onChange={(event) => {
                  setFormat(event.target.value as ExportRequest['format'])
                  setError('')
                }}
              >
                <option value="docx">Word document (.docx)</option>
                <option value="pdf">PDF (.pdf)</option>
                <option value="epub">EPUB (.epub)</option>
              </select>
            </label>
            {format === 'docx' && (
              <>
                <label>
                  Word layout
                  <select value={preset} onChange={(event) => setPreset(event.target.value as WordPreset)}>
                    <option value="standard_manuscript">Standard Manuscript</option>
                    <option value="reading_copy">Reading Copy</option>
                  </select>
                </label>
                <small>
                  {standard
                    ? 'Times New Roman, 12 pt · Double spacing · 1″ margins'
                    : 'Georgia, 11 pt · 1.5 spacing · ¾″ margins'}
                </small>
                <label>
                  Scene separator
                  <input
                    placeholder={standard ? '#' : '* * *'}
                    value={separator}
                    onChange={(event) => setSeparator(event.target.value)}
                  />
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={cover}
                    onChange={(event) => setCover(event.target.checked)}
                  />{' '}
                  Include title page from Book Properties
                </label>
              </>
            )}
            {format === 'pdf' && (
              <small>
                Reading copy · US Letter · Page numbers and running headers. Lists and images aren’t supported
                yet.
              </small>
            )}
            {format === 'epub' && (
              <small>
                Reflowable ebook with a chapter table of contents. Link text is preserved. Images aren’t
                supported yet.
              </small>
            )}
          </fieldset>
          <small role="status">
            {busy
              ? `Exporting ${label}…`
              : included.length + (included.length === 1 ? ' chapter' : ' chapters') + ` · ${label}`}
          </small>
          {error && <p role="alert">{error}</p>}
          <div className="export-actions">
            <button type="button" disabled={busy} onClick={close}>
              Cancel
            </button>
            <button type="submit" disabled={busy || !included.length}>
              {error ? 'Retry…' : 'Export…'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  )
}
