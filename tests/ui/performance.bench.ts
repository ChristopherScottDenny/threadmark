import { expect, test } from '@playwright/test'

test('chapter performance', async ({ page }) => {
  test.setTimeout(120000)
  await page.goto('/')
  if (process.env.PROFILE_VISIBILITY)
    await page.addStyleTag({
      content: '.ProseMirror > p { content-visibility:auto; contain-intrinsic-size:auto 180px }',
    })
  await page.locator('.ProseMirror').first().waitFor({ state: 'attached' })
  const results = await page.evaluate(async () => {
    const load = (path: string) => import(path)
    const { EditorPane, createRoot, createElement, TextSelection } = await load('/tests/ui/profile.ts')
    const main = document.querySelector('main')!
    const host = main.appendChild(document.createElement('section'))
    const root = createRoot(host)
    const frame = () => new Promise<number>((resolve) => requestAnimationFrame(resolve))
    const rows = []
    const prose =
      'Beyond the *silent* valley [[Marin]] watched the **silver** river flowing beneath the ancient bridge. '
    let previous
    for (const words of [3000, 15000, 30000]) {
      const initial = Array.from(
        { length: words / 75 },
        (_, n) => (n % 10 === 0 ? '---\n\n## ' : n % 5 === 0 ? '> ' : '') + prose.repeat(5).trim(),
      ).join('\n\n')
      const ref = { current: null as import('../../src/EditorPane').EditorHandle | null }
      const start = performance.now()
      await new Promise((resolve, reject) =>
        root.render(
          createElement(EditorPane, {
            key: words,
            ref,
            initial,
            chapter: true,
            onReady: resolve,
            onError: reject,
            onUpdate() {},
          }),
        ),
      )
      const editor = ref.current!
      const { view } = editor
      view.dom.getBoundingClientRect()
      const mount = performance.now() - start
      if (previous && !previous.isDestroyed) throw Error('Previous editor still active')
      previous = view
      const paragraph = view.dom.querySelector('p')
      const pos = view.posAtDOM(paragraph!, 0)
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos)))
      const typing = [],
        scrolling = []
      for (let i = 0; i < 60; i++) {
        await frame()
        const before = performance.now()
        view.dispatch(view.state.tr.insertText('a').scrollIntoView())
        view.dom.getBoundingClientRect()
        typing.push(performance.now() - before)
      }
      const before = performance.now()
      const output = editor.markdown()
      const serialize = performance.now() - before
      if (!output.includes('a'.repeat(60))) throw Error('Lost edits')
      let last = await frame()
      for (let i = 0; i < 60; i++) {
        main.scrollTop += 50
        const next = await frame()
        scrolling.push(next - last)
        last = next
      }
      const p95 = (a: number[]) => a.sort((x, y) => x - y)[56]
      rows.push({ words, mount, typing: p95(typing), serialize, scrollInterval: p95(scrolling) })
    }
    root.unmount()
    await frame()
    if (!previous?.isDestroyed) throw Error('Final editor still active')
    return rows
  })
  console.table(results)
  const long = results[1]
  if (long.mount >= 150 || long.typing >= 16 || long.scrollInterval > 18)
    console.warn('15k chapter exceeds timing budget. Repeat on an idle machine.')
})

test('replaced editor views can be collected', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Use Chromium for forced collection')
  await page.goto('/')
  await page.locator('.ProseMirror').first().waitFor({ state: 'attached' })
  await page.evaluate(async () => {
    const path = '/tests/ui/profile.ts'
    const { EditorPane, createRoot, createElement } = await import(path)
    const host = document.querySelector('main')!.appendChild(document.createElement('section'))
    const root = createRoot(host)
    const views: WeakRef<object>[] = []
    for (let i = 0; i <= 12; i++) {
      const ref = { current: null as import('../../src/EditorPane').EditorHandle | null }
      await new Promise((resolve, reject) =>
        root.render(
          createElement(EditorPane, {
            key: i,
            ref,
            initial: 'A quiet chapter. '.repeat(5000),
            chapter: true,
            onReady: resolve,
            onError: reject,
            onUpdate() {},
          }),
        ),
      )
      if (i < 12) views.push(new WeakRef(ref.current!.view))
    }
    // Keep the current chapter mounted while checking the previous twelve.
    Object.assign(window, {
      liveViews: () => views.flatMap((view, i) => (view.deref() ? [i] : [])),
      closeChapter: () => root.unmount(),
    })
  })
  await expect
    .poll(async () => {
      await page.requestGC()
      return page.evaluate(() => Reflect.get(window, 'liveViews')())
    })
    .toEqual([])
  await page.evaluate(() => Reflect.get(window, 'closeChapter')())
})

test('30k live analysis resends only the edited paragraph', async ({ page }) => {
  await page.goto('/')
  await page.locator('.ProseMirror').first().waitFor({ state: 'attached' })
  const batches = await page.evaluate(async () => {
    const path = '/tests/ui/profile.ts'
    const { EditorPane, createRoot, createElement, LiveAnalysis } = await import(path)
    const root = createRoot(document.querySelector('main')!.appendChild(document.createElement('section')))
    const ref = { current: null as import('../../src/EditorPane').EditorHandle | null }
    const initial = Array.from({ length: 400 }, (_, i) => 'Éva ' + 'walked '.repeat(73) + i).join('\n\n')
    await new Promise((resolve, reject) =>
      root.render(
        createElement(EditorPane, {
          ref,
          initial,
          chapter: true,
          onReady: resolve,
          onError: reject,
          onUpdate() {},
        }),
      ),
    )
    const requests: number[] = []
    Object.assign(window, {
      __TAURI_INTERNALS__: {
        invoke(command: string, { paragraphs }: { paragraphs: string[] }) {
          if (command !== 'analyze_paragraphs') throw Error(command)
          requests.push(paragraphs.length)
          return {
            gliner: false,
            warning: null,
            paragraphs: paragraphs.map(() => [
              { text: 'Éva', name: 'Éva', kind: 'person', known: true, start: 0, end: 3, confidence: null },
            ]),
          }
        },
      },
    })
    const scanner = new LiveAnalysis()
    const { view } = ref.current!
    await scanner.scan(0, view.state.doc)
    for (let i = 0; i < 60; i++) view.dispatch(view.state.tr.insertText('x', 6))
    const result = await scanner.scan(0, view.state.doc)
    await scanner.scan(0, view.state.doc)
    root.unmount()
    return { requests, count: result.findings[0].count }
  })
  expect(batches).toEqual({ requests: [400, 1], count: 400 })
})
