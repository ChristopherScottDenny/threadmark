import { liveTitles } from './scenes'
import { chapterLinks, type chapterCatalog } from './chapterLinks'
import { useFrontmatter } from './WritingGoal'
import type { Node } from '@milkdown/kit/prose/model'
import type { Marker } from './annotations'
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { saveDocument } from './saveDocument'
import type { Document } from 'yaml'
import type { EditorHandle } from './EditorPane'
import { useAnalysis } from './Entities'
import type { VaultFile, VaultSnapshot } from './types/vault'

export function useFilePane(
  vault: VaultSnapshot | null,
  replace: (index: number, file: VaultFile) => void,
  live: { delay: number },
  catalog: ReturnType<typeof chapterCatalog>,
) {
  const [index, setIndex] = useState<number | null>(null)
  const saved = index === null ? undefined : vault?.files[index]
  const file = useRef<EditorHandle>(null)
  const scroll = useRef<HTMLElement>(null)
  const [metadata, setMetadata] = useState<Document | null>(null)
  const yaml = useFrontmatter(saved?.frontmatter, metadata)
  const current = useMemo(() => {
    if (!metadata || !saved) return saved
    const title = String(metadata.get('title') ?? '').trim() || null
    return { ...saved, navigation: { ...saved.navigation, title } }
  }, [saved, metadata])
  const [chapterDoc, setChapterDoc] = useState<Node>()
  const sceneTitles = useMemo(() => liveTitles(chapterDoc), [chapterDoc])
  const linked = useMemo(() => chapterLinks(chapterDoc, yaml, catalog), [chapterDoc, yaml, catalog])
  const [dirty, setDirty] = useState(false)
  const [editVersion, setEditVersion] = useState(0)
  const [reloadVersion, setReloadVersion] = useState(0)
  const analysis = useAnalysis(
    current?.path.startsWith('Chapters/') ? index : null,
    reloadVersion,
    file,
    live,
  )
  const [scene, setSceneNumber] = useState(1)
  const [beatPos, setBeatPos] = useState<number>()
  const setScene = useCallback((number: number, pos?: number) => {
    setSceneNumber(number)
    setBeatPos(pos)
  }, [])
  const [sceneCount, setSceneCount] = useState(1)
  const [fileWords, setFileWords] = useState(0)
  const [annotations, setAnnotations] = useState<Marker[]>([])

  const beats = useMemo(
    () =>
      annotations
        .filter((item) => item.kind === 'beat' && item.scene === scene)
        .map((item) => ({ pos: item.pos, label: item.fields.label })),
    [annotations, scene],
  )
  const beat = beats.find((item) => item.pos === beatPos)

  useLayoutEffect(() => {
    if (scroll.current && index !== null) scroll.current.scrollTop = 0
  }, [index])

  const open = useCallback(
    (next: number | null, entry?: VaultFile) => {
      setIndex(next)
      setChapterDoc(undefined)
      setFileWords(entry?.words ?? 0)
      setDirty(false)
      setMetadata(null)
      setScene(1)
      setSceneCount(1)
      setAnnotations([])
      setReloadVersion((value) => value + 1)
    },
    [setScene],
  )

  const check = analysis.check
  const updateFile = useCallback(
    (count: number, changed: boolean, scenes: number) => {
      check()
      if (current?.path.startsWith('Chapters/')) setChapterDoc(file.current?.view.state.doc)
      setSceneCount(scenes)
      setDirty(changed)
      if (changed) setEditVersion((version) => version + 1)
      setFileWords(changed ? count : (current?.words ?? 0))
    },
    [current, check],
  )

  const save = useCallback(
    async (explicit = false) => {
      const editor = file.current
      const changed = editor?.changed()
      if (!current || index === null || (!metadata && !changed && !explicit)) return
      // Save can run before the editor's debounced update notification.
      const doc = current.path.startsWith('Chapters/') ? editor?.view.state.doc : undefined
      const properties = chapterLinks(doc, yaml, catalog).added ?? metadata
      if (!properties && !changed) return
      const body = changed && editor ? editor.markdown() : current.body
      const saved = await saveDocument(index, current, changed ? body : null, properties)
      if (changed) editor?.markSaved(body)
      setMetadata((latest) => (latest === metadata ? null : latest))
      replace(index, saved)
      // A background write may finish after the author has typed more.
      const pending = !!editor?.changed()
      if (!pending) setFileWords(saved.words)
      setDirty(pending)
      return saved
    },
    [current, index, metadata, replace, yaml, catalog],
  )

  return {
    beats,
    beat,
    yaml,
    index,
    setIndex,
    sceneTitles,
    current,
    file,
    scroll,
    analysis,
    linked,
    metadata,
    setMetadata,
    dirty,
    editVersion,
    reloadVersion,
    scene,
    setScene,
    sceneCount,
    fileWords,
    annotations,
    setAnnotations,
    open,
    updateFile,
    save,
  }
}
