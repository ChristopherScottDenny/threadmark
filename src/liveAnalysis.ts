import { proseMentions, type Highlights } from './entityLinks'
import { invoke } from '@tauri-apps/api/core'
import type { Node } from '@milkdown/kit/prose/model'
import type { Analysis, Finding, ParagraphAnalysis, ParagraphMention } from './types/vault'

export const liveKey = 'threadmark.liveAnalysisDelay'
export const delays = [0, 500, 1000, 2000]
export const settingsChanged = 'threadmark-ner-changed'

export function readDelay() {
  const delay = Number(localStorage.getItem(liveKey) ?? 1000)
  return delays.includes(delay) ? delay : 1000
}

// Each pane owns one cache. Identical paragraphs share inference but count separately.
export class LiveAnalysis {
  highlights: Highlights = new WeakMap()
  private cache = new Map<string, ParagraphMention[]>()
  private gliner = false
  private warning: string | null = null

  async scan(index: number, doc: Node): Promise<Analysis> {
    const texts: string[] = []
    const blocks: Node[] = []
    doc.descendants((node) => {
      if (node.type.name !== 'paragraph') return
      const text = node.textBetween(0, node.content.size, '', '\n')
      if (text.trim()) {
        texts.push(text)
        blocks.push(node)
      }
      return false
    })
    const missing = [...new Set(texts)].filter((text) => !this.cache.has(text))
    if (missing.length) {
      const batch = await invoke<ParagraphAnalysis>('analyze_paragraphs', { index, paragraphs: missing })
      this.gliner = batch.gliner
      this.warning = batch.warning
      missing.forEach((text, i) => this.cache.set(text, batch.paragraphs[i]))
    }
    const findings = new Map<string, Finding>()
    const current = new Map<string, ParagraphMention[]>()
    const highlights: Highlights = new WeakMap()
    for (const [i, text] of texts.entries()) {
      const mentions = this.cache.get(text)!
      current.set(text, mentions)
      highlights.set(blocks[i], proseMentions(blocks[i], text, mentions))
      for (const { name, kind, known } of mentions) {
        const key = JSON.stringify([known, kind, name.normalize().toLowerCase()])
        const item = findings.get(key)
        if (item) item.count++
        else findings.set(key, { name, kind, known, count: 1 })
      }
    }
    this.highlights = highlights
    this.cache = current
    return { findings: [...findings.values()], gliner: this.gliner, warning: this.warning }
  }
}
