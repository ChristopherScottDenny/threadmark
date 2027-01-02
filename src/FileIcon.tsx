import type { VaultFile } from './types/vault'

const kinds = {
  Chapters: 'M4 3h16v18H4z M9 3v18 M12 8h5 M12 12h4',
  Characters: 'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M4 21a8 7 0 0 1 16 0',
  Places: 'M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0 M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  Items: 'M12 2 22 7v10l-10 5-10-5V7z M2 7l10 5 10-5 M12 12v10',
  Files: 'M5 3h10l4 4v14H5z M9 10h6 M9 15h6',
}

export function fileKind(file: VaultFile): keyof typeof kinds {
  return file.path.startsWith('Chapters/')
    ? 'Chapters'
    : file.path.startsWith('StoryBible/Characters/')
      ? 'Characters'
      : file.path.startsWith('StoryBible/Places/')
        ? 'Places'
        : file.path.startsWith('StoryBible/Items/')
          ? 'Items'
          : 'Files'
}

export function FileIcon({ kind }: { kind: keyof typeof kinds }) {
  return (
    <svg
      className="file-icon"
      data-kind={kind}
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={kinds[kind]} />
    </svg>
  )
}
