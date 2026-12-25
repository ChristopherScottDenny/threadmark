import { Fragment } from 'react'
import { manuscriptWords, words } from './Explorer'
import { Modal } from './Modal'
import type { VaultFile, VaultSnapshot } from './types/vault'

interface Props {
  vault: VaultSnapshot | null
  exclude?: VaultFile
  error: string
  close: () => void
  select: (file: VaultFile) => void
}

export function FilePicker({ vault, exclude, error, close, select }: Props) {
  return <Modal aria-labelledby="vault-title" onCancel={close}>
    <form method="dialog"><button type="button" onClick={close}>Close</button></form>
    <h2 id="vault-title">{exclude ? 'Choose a file for split view' : 'Choose a manuscript file'}</h2>
    <p id="total">{error || (vault && vault.name + ' · ' + words(manuscriptWords(vault.files))
      + (vault.files.length ? '' : ' · No Markdown files found'))}</p>
    <dl>{!error && vault?.files.filter(file => file !== exclude).map(file =>
      <Fragment key={file.path}>
        <dt><button onClick={() => select(file)}>{file.path}</button></dt>
        <dd>{words(file.words)}</dd>
      </Fragment>)}</dl>
  </Modal>
}
