import { expect, test } from './fixture'
import { copyChapter, indexBeats, position, readThread, updateBeat, writeThread } from '../../src/plotting'

const file = (body: string, path = 'Chapters/one.md') => ({ body, path, words: 1, frontmatter: '',
  navigation: { id: null, title: null, position: null } })
test('timeline creation preserves prose and rejects swallowed comments', () => {
  for (const body of ['', 'Ending', 'Ending\n', 'Ending\n\n']) {
    const [edit] = updateBeat(file(body), undefined, 'fresh', 'Discovery', 'A clue', 'planned')
    expect(edit.body.startsWith(body)).toBe(true)
    expect(indexBeats([file(edit.body)]).beats[0].id).toBe('fresh')
  }
  expect(() => updateBeat(file('~~~\ncode'), undefined, 'fresh', 'Clue', '', 'planned')).toThrow('unclosed')
})

test('stable markers survive reindex, duplication and overlapping ranges', () => {
  const one = file('Start\n\n<!-- beat: Lost | A clue -->\n\n~~~\n<!-- beat: Code -->\n~~~')
  const two = file('Finale', 'Chapters/two.md')
  const { beats } = indexBeats([one, two])
  expect(beats).toHaveLength(1)
  const edits = position([one, two], beats[0], 'lost', 0, 1)
  const files = edits.map(e => file(e.body, e.path))
  expect(files[0].body).toContain('A clue')
  const rebuilt = indexBeats(files)
  expect(rebuilt.beats[0].stop?.chapter).toBe(1)
  expect(indexBeats([...files].reverse()).errors).toHaveLength(1)
  expect(indexBeats([files[1]]).errors).toHaveLength(1)
  expect(indexBeats([files[0], files[0]]).errors.length).toBeGreaterThan(0)
  const paired = file(files[0].body + '\n\n' + files[1].body)
  const copied = indexBeats([file(copyChapter(paired))])
  expect(copied.beats[0].id).not.toBe('lost')
  expect(copied.beats[0].stop?.id).toBe(copied.beats[0].id)
  const overlap = file(paired.body.replace('Finale', '<!-- beat:\nid: second\nlabel: Second\n-->') + '\n\n<!-- beat-end: second -->')
  expect(indexBeats([overlap]).beats.map(b => b.stop?.id)).toEqual(['lost', 'second'])
  const reversed = () => position(files, rebuilt.beats[0], 'lost', 1, 0)
  expect(reversed).toThrow('Invalid beat range')
  const thread = '---\nid: arc\ntitle: Mystery\ncolor: "#ffeeaa"\nbeats: []\ncustom: keep\n---\nSynopsis'
  const changed = writeThread({ ...readThread(thread), beats: [{ id: 'lost' }] }, thread)
  expect(changed).toContain('custom: keep')
  expect(changed).toContain('Synopsis')
})

test('link a shared beat, extend, move, reopen, jump and unlink', async ({ page }, testInfo) => {
  await page.addInitScript(() => {
    const files = JSON.parse(sessionStorage.getItem('chapters') ?? 'null') ?? ['First','Middle','Last'].map((title, i) => ({
      path: 'Chapters/' + title + '.md', navigation: { title, position: i, id: title }, words: 1, frontmatter: '',
      body: title + (i ? '' : '\n\n<!-- beat: Reveal | Discovery -->\n\nAfter')
    }))
    const threads = JSON.parse(sessionStorage.getItem('arcs') ?? '{}')
    Object.assign(window, { isTauri: true, __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener() {} }, __TAURI_INTERNALS__: {
      metadata: { currentWindow: { label: 'main' } }, transformCallback: () => 1,
      async invoke(command: string, args: any) {
        if (command === 'restore_vault') return structuredClone({ name: 'Book', files, resume_index: 0, wpm: 240 })
        if (command === 'editor_index') return { entities: [], skipped: [] }
        if (command === 'plot_files') return structuredClone(threads)
        if (command === 'save_plot') {
          const { chapters } = args
          for (const thread of args.threads) {
            if (thread.body === null) delete threads[thread.name]
            else threads[thread.name] = thread.body
          }
          const saved = chapters.map((c: any) => {
            const f = files.find((item: any) => item.path === c.path)
            if (f.body !== c.before) throw Error('stale')
            f.body = c.body
            return f
          })
          sessionStorage.setItem('arcs', JSON.stringify(threads))
          sessionStorage.setItem('chapters', JSON.stringify(files))
          return structuredClone(saved)
        }
        return null
      },
    } })
  })
  await page.goto('/')
  const timeline = page.locator('#plot')
  const form = page.locator('.plot-dialog')
  const save = async () => {
    await form.getByRole('button', {name:'Save'}).click()
    await expect(form).toHaveCount(0)
  }
  await timeline.getByText('Story Timeline').click()
  await timeline.getByLabel('Create beat in Middle').press('Enter')
  await form.getByLabel('Beat label').fill('Unassigned beat')
  await save()
  await expect(timeline.getByText('Unassigned beat', { exact: false })).toBeVisible()
  await timeline.getByText('Undo timeline edit').click()
  await timeline.locator('.plot-bar button').click()
  await expect(page.locator('#preview [data-beat]')).toHaveClass(/ProseMirror-selectednode/)
  for (const name of ['Mystery', 'Romance']) {
    await timeline.getByText('+ Thread').click()
    await form.getByLabel('Thread title').fill(name)
    await save()
    await timeline.getByLabel('Link beat to ' + name).click()
    await form.getByRole('combobox', { name: 'Beat' }).selectOption('0')
    await form.getByLabel('Milestone').selectOption(name === 'Mystery' ? 'development' : 'climax')
    await save()
  }
  const bars = timeline.locator('.plot-bar')
  await expect(bars).toHaveCount(2)
  await timeline.getByLabel('Inspect Reveal').first().click()
  await form.getByLabel('Beat label').fill('Letters')
  await form.getByLabel('Description').fill('A clue\nA secret')
  await form.getByLabel('Status').selectOption('written')
  await form.getByLabel('Mystery').selectOption('resolution')
  await form.getByLabel('Romance').selectOption('absent')
  await save()
  await expect(bars).toHaveCount(1)
  await expect(timeline.getByText('Resolution')).toBeVisible()
  await timeline.getByLabel('Inspect Letters').click()
  await expect(form.getByLabel('Description')).toHaveValue('A clue\nA secret')
  await expect(form.getByLabel('Status')).toHaveValue('written')
  await form.getByText('Cancel').click()
  await timeline.getByText('Undo timeline edit').click()
  await expect(bars).toHaveCount(2)
  await bars.first().locator('[title="Resize end"]').dragTo(bars.first().locator('..').locator('.plot-cell').nth(1))
  await expect(form.getByLabel('End chapter')).toHaveValue('1')
  await save()
  // Grab the second column and move the entire range one chapter right.
  const rect = (await bars.first().boundingBox())!
  await page.mouse.move(rect.x + 204, rect.y + 12)
  await page.mouse.down()
  await page.mouse.move(rect.x + 348, rect.y + 12, { steps: 10 })
  await page.mouse.up()
  await expect(form.getByLabel('Start chapter')).toHaveValue('1')
  await expect(form.getByLabel('End chapter')).toHaveValue('2')
  await save()
  await page.reload()
  await timeline.getByText('Story Timeline').click()
  await expect(timeline.getByText('Climax')).toBeVisible()
  await expect(timeline.getByText('Development')).toBeVisible()
  await expect(bars.last()).toHaveCSS('width','280px')
  const colors = await bars.evaluateAll(nodes => nodes.map(node => getComputedStyle(node).borderColor))
  expect(new Set(colors).size).toBe(2)
  const chapter = timeline.getByRole('button', { name: 'First', exact: true })
  await timeline.getByLabel('Zoom out').click()
  await expect(chapter).toHaveCSS('width', '108px')
  await expect(bars.first()).toHaveCSS('width', '208px')
  await timeline.getByLabel('Zoom in').click()
  await expect(chapter).toHaveCSS('width', '144px')
  await timeline.getByText('Fit manuscript').click()
  await page.setViewportSize({ width: 900, height: 720 })
  await expect.poll(() => timeline.locator('.plot-scroll').evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0)
  await expect.poll(async () => (await chapter.boundingBox())!.width).toBeGreaterThan(200)
  await timeline.getByLabel('Reset timeline zoom').click()
  await expect(bars.last()).toHaveCSS('width', '280px')
  await timeline.screenshot({ path: testInfo.outputPath('timeline.png') })
  await bars.last().getByRole('button').click()
  await expect(page.locator('#preview [data-beat]')).toHaveClass(/ProseMirror-selectednode/)
  await timeline.getByText('Last', { exact: true }).click()
  await expect(page.locator('#preview [data-beat-end]')).toHaveCount(1)
  await expect(page.locator('#preview [data-beat-end]')).toBeHidden()
  await timeline.getByText('Climax').click()
  await form.getByText('Unlink beat').click()
  await expect(bars).toHaveCount(1)
  await timeline.getByText('Undo timeline edit').click()
  await expect(bars).toHaveCount(2)
  await timeline.getByLabel('Move or resize Reveal').first().click()
  await form.getByLabel('End chapter').selectOption('')
  await save()
  await expect(bars.first()).toHaveCSS('width', '136px')
  await timeline.getByLabel('Edit Mystery').click()
  await form.getByLabel('Thread title').fill('Secret')
  await save()
  await timeline.getByLabel('Edit Secret').click()
  page.once('dialog', async d => { await d.accept() })
  await form.getByText('Remove thread').click()
  await expect(bars).toHaveCount(1)
  await expect(timeline.getByText('Climax')).toBeVisible()
  await timeline.getByLabel('Create beat in First for Romance').dblclick()
  await expect(form.getByLabel('Romance')).toHaveValue('')
  await form.getByText('Cancel').click()
  await bars.first().locator('..').locator('.plot-cell').first().dblclick()
  await form.getByLabel('Beat label').fill('Arrival')
  await form.getByLabel('Romance').selectOption('introduction')
  await save()
  await expect(timeline.getByText('Introduction')).toBeVisible()
  await page.reload()
  await timeline.getByText('Story Timeline').click()
  await expect(timeline.getByLabel('Inspect Arrival')).toBeVisible()
  await expect(page.locator('#preview [data-beat]')).toContainText('Arrival')
})
