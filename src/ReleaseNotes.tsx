import Markdown from 'react-markdown'
import changelog from '../CHANGELOG.md?raw'
import { Modal } from './Modal'

const notes = changelog
  .replace(/^# Threadmark release notes\s*/, '')
  .replace(/^<!-- reviewed-through: .* -->$/m, '')
  .replace(/^## Unreleased\s*(?=## v)/, '')

export default function ReleaseNotes({ close }: { close: () => void }) {
  return (
    <Modal id="release-notes" aria-label="Release Notes" onCancel={close}>
      <div className="guide-heading">
        <h2>Release Notes</h2>
        <button onClick={close}>Done</button>
      </div>
      <article tabIndex={0}>
        <Markdown components={{ a: ({ children }) => <>{children}</> }}>{notes}</Markdown>
      </article>
    </Modal>
  )
}
