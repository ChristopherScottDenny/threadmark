import { liveTitles } from './scenes'
import { chapterLinks, type chapterCatalog } from './chapterLinks'
import { useFrontmatter } from './WritingGoal'
import type { Node } from '@milkdown/kit/prose/model'
import type { Marker } from './annotations'
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import type { Document } from 'yaml'
import type { EditorHandle } from './EditorPane'
import { useAnalysis } from './Entities'
import type { VaultFile, VaultSnapshot } from './types/vault'

export function useFilePane(vault: VaultSnapshot | null, replace: (index: number, file: VaultFile) => void, live: { delay: number }, catalog: ReturnType<typeof chapterCatalog>) {
  const [index, setIndex] = useState<number | null>(null)
  const current = index === null ? undefined : vault?.files[index]
  const file = useRef<EditorHandle>(null)
  const scroll = useRef<HTMLElement>(null)
  const [metadata, setMetadata] = useState<Document | null>(null)
  const yaml = useFrontmatter(current?.frontmatter, metadata)
  const [chapterDoc, setChapterDoc] = useState<Node>()
  const sceneTitles = useMemo(() => liveTitles(chapterDoc), [chapterDoc])
  const linked = useMemo(() => chapterLinks(chapterDoc, yaml, catalog), [chapterDoc, yaml, catalog])
  const [dirty, setDirty] = useState(false)
  const [editVersion, setEditVersion] = useState(0)
  const [reloadVersion, setReloadVersion] = useState(0)
  const analysis = useAnalysis(current?.path.startsWith('Chapters/') ? index : null, reloadVersion, file, live)
  const [scene, setScene] = useState(1)
  const [sceneCount, setSceneCount] = useState(1)
  const [fileWords, setFileWords] = useState(0)
  const [annotations, setAnnotations] = useState<Marker[]>([])

  useLayoutEffect(() => {
    if (scroll.current && index !== null) scroll.current.scrollTop = 0
  }, [index])

  const open = useCallback((next: number | null, entry?: VaultFile) => {
    setIndex(next)
    setChapterDoc(undefined)
    setFileWords(entry?.words ?? 0)
    setDirty(false)
    setMetadata(null)
    setScene(1)
    setSceneCount(1)
    setAnnotations([])
    setReloadVersion(value => value + 1)
  }, [])

  const updateFile = useCallback((count: number, changed: boolean, scenes: number) => {
    analysis.check()
    if (current?.path.startsWith('Chapters/')) setChapterDoc(file.current?.view.state.doc)
    setSceneCount(scenes)
    setDirty(changed)
    if (changed) setEditVersion(version => version + 1)
    setFileWords(changed ? count : current?.words ?? 0)
  }, [current, analysis.check])

  const save = useCallback(async (explicit = false) => {
    const editor = file.current
    const changed = editor?.changed()
    if (!current || index === null || (!metadata && !changed && !explicit)) return
    // Save can run before the editor's debounced update notification.
    const doc = current.path.startsWith('Chapters/') ? editor?.view.state.doc : undefined
    const properties = chapterLinks(doc, yaml, catalog).added ?? metadata
    if (!properties && !changed) return
    const body = changed && editor ? editor.markdown() : current.body
    const saved = properties
      ? await invoke<VaultFile>('save_properties', { index, body: changed ? body : null, frontmatter: properties.toString({ lineWidth: 0 }) })
      : { ...current, body, words: await invoke<number>('save_file', { index, body }) }
    if (changed) editor?.markSaved(body)
    setMetadata(null)
    replace(index, saved)
    // A background write may finish after the author has typed more.
    const pending = !!editor?.changed()
    if (!pending) setFileWords(saved.words)
    setDirty(pending)
  }, [current, index, metadata, replace, yaml, catalog])

  return { index, setIndex, sceneTitles, current, file, scroll, analysis, linked, metadata, setMetadata, dirty, editVersion,
    reloadVersion, scene, setScene, sceneCount, fileWords, annotations, setAnnotations, open, updateFile, save }
}
