import { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import icon from '../src-tauri/icons/128x128.png'
import license from '../LICENSE?raw'
import notices from '../THIRD_PARTY_NOTICES.md?raw'
import type { BuildInfo, Notice } from './types/about'
import { Modal } from './Modal'

type DocumentId = 'agpl' | 'summary' | Notice
const documents: Record<DocumentId, string> = {
  agpl: 'Threadmark · AGPL-3.0-only',
  summary: 'Third-party notices',
  rust: 'Rust and native libraries',
  frontend: 'Editor and fonts',
  runtime: 'ONNX Runtime',
  runtime_dependencies: 'ONNX Runtime dependencies',
}

function LicenseText({ id }: { id: DocumentId }) {
  const [text, setText] = useState('')
  useEffect(() => {
    if (id === 'agpl' || id === 'summary') return
    let active = true
    invoke<string>('read_notice', { notice: id }).then(
      (value) => {
        if (active) setText(value)
      },
      (error) => {
        if (active) setText(String(error))
      },
    )
    return () => {
      active = false
    }
  }, [id])
  return (
    <pre tabIndex={0} aria-label={documents[id]}>
      {id === 'agpl' ? license : id === 'summary' ? notices : text || 'Loading…'}
    </pre>
  )
}

function BuildDetails({ info }: { info: BuildInfo }) {
  const [status, setStatus] = useState('')
  const date = new Date(Number(info.built_at) * 1000).toISOString().slice(0, 16).replace('T', ' ')
  const rows = [
    ['Build date', date + ' UTC'],
    ['Profile', info.profile],
    ['Platform', info.target],
    ['Core version and revision', info.core],
    ['Tauri', info.tauri],
  ]
  async function copy() {
    try {
      await navigator.clipboard.writeText(
        ['Threadmark ' + info.version, ...rows.map((row) => row.join(': '))].join('\n'),
      )
      setStatus('Copied')
    } catch {
      setStatus('Select and copy the details above.')
    }
  }
  return (
    <>
      <dl>
        {rows.map(([key, value]) => (
          <div key={key}>
            <dt>{key}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <button onClick={copy}>Copy build details</button> <span role="status">{status}</span>
    </>
  )
}

export function About({ close }: { close: () => void }) {
  const [info, setInfo] = useState<BuildInfo>()
  const [failed, setFailed] = useState(false)
  const [id, setId] = useState<DocumentId>('agpl')
  useEffect(() => {
    invoke<BuildInfo>('build_info').then(setInfo, () => setFailed(true))
  }, [])
  return (
    <Modal id="about-threadmark" aria-labelledby="about-title" onCancel={close}>
      <button className="about-done" onClick={close}>
        Done
      </button>
      <div className="about-heading">
        <img src={icon} alt="" width="56" height="56" />
        <div>
          <h2 id="about-title">About Threadmark</h2>
          {info ? 'Version ' + info.version : failed ? 'Build details unavailable' : 'Loading…'}
        </div>
      </div>
      {info && <BuildDetails info={info} />}
      <h3>Licenses and notices</h3>
      <p>Threadmark is distributed under the GNU AGPL v3 only, without warranty.</p>
      <select
        aria-label="License or notice"
        value={id}
        onChange={(event) => setId(event.target.value as DocumentId)}
      >
        {Object.entries(documents).map(([key, name]) => (
          <option key={key} value={key}>
            {name}
          </option>
        ))}
      </select>
      <LicenseText key={id} id={id} />
    </Modal>
  )
}
