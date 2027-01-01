import { expect, test } from './fixture'
import { hasExternalBeatEnd, copyChapter, indexBeats, position, readThread, updateBeat, writeThread } from '../../src/plotting'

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
  const one = file('Start\n\n<!-- beat:\nid: lost\nlabel: Lost\ndetails: A clue\n-->\n\n~~~\n<!-- beat: Code -->\n~~~')
  const two = file('Finale', 'Chapters/two.md')
  const { beats } = indexBeats([one, two])
  expect(beats).toHaveLength(1)
  const edits = position([one, two], beats[0], 'lost', 0, 1)
  expect(edits.map(edit => edit.path)).toEqual([two.path])
  const files = [one, file(edits[0].body, two.path)]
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

async function mockPlot(page: import('@playwright/test').Page) {
  await page.context().addInitScript(() => {
    const windows = new Map<string, Window>()
    const files = JSON.parse(sessionStorage.getItem('chapters') ?? 'null') ?? ['First','Middle','Last'].map((title, i) => ({
      path: 'Chapters/' + title + '.md', navigation: { title, position: i, id: title }, words: 1, frontmatter: '',
      body: title + (i ? '' : '\n\n<!-- beat:\nid: 7fe52f3b-8cb2-4092-9108-aebd97144652\nlabel: Reveal\ndetails: Discovery\n-->\n\nAfter')
    }))
    const threads = JSON.parse(sessionStorage.getItem('arcs') ?? '{}')
    Object.assign(window, { isTauri: true, __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener() {} }, __TAURI_INTERNALS__: {
      metadata: { currentWindow: { label: window.name.startsWith('timeline-') ? window.name : 'main' } }, transformCallback: () => 1,
      async invoke(command: string, args: any) {
        if (command === 'timeline_window') {
          const label = 'timeline-' + args.session
          if (args.action === 'open') windows.set(label, window.open('/', label)!)
          const child = windows.get(label)
          if (args.action === 'close') child?.close()
          return !!child && !child.closed
        }
        if (command === 'restore_vault') return structuredClone({ preference_key: sessionStorage.getItem('vaultKey') ?? 'first', name: 'Book', files, resume_index: 0, wpm: 240 })
        if (command === 'editor_index') return { entities: JSON.parse(sessionStorage.getItem('mentions') ?? '[]'), skipped: [] }
        if (command === 'refresh_file' && sessionStorage.getItem('reordered') && args.index === 0) {
          files[0].navigation.position = 4
          return structuredClone(files[0])
        }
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
}

test('appearance heatmap uses shared chapter totals and restores row colors', async ({ page }) => {
  await mockPlot(page)
  await page.goto('/')
  await page.evaluate(() => {
    const entities = [0, 1, 2, 3, 5, 6, 9, 10, 11].map(n => ({
      kind: n % 2 ? 'person' : 'place', name: 'Name' + n, key: 'name' + n, aliases: [], links: [],
      appearances: Array.from({ length: n + 1 }, (_, ordinal) => ({
        path: ordinal ? 'Chapters/First.md' : 'Chapters/Last.md',
        scene: 1, line: 2, text: 'Name' + n, ordinal, linked: ordinal % 2 === 0, excerpt: '',
      })),
    }))
    sessionStorage.setItem('mentions', JSON.stringify(entities))
  })
  await page.reload()
  await page.getByLabel('Toggle Story Timeline').click()
  const plot = page.locator('#plot')
  const toggle = plot.getByRole('checkbox', { name: 'Appearance heatmap' })
  const cell = (n: number) => plot.getByRole('img', { name: 'Name' + n + ' — First' })
  const color = (n: number) => cell(n).evaluate(el => getComputedStyle(el).backgroundColor)
  const original = await color(3)
  await toggle.press('Space')
  await expect(plot.getByText('Mentions per chapter', { exact: false }).first()).toBeVisible()
  await expect(cell(0)).toHaveCount(0)
  await expect(cell(3)).toHaveAccessibleName(/1 linked, 2 detected — Scene 1/)
  const colors = await Promise.all([1, 3, 6, 10].map(color))
  expect(new Set(colors).size).toBe(4)
  expect(await Promise.all([2, 5, 9, 11].map(color))).toEqual(colors)
  expect(await color(3)).not.toBe(original)
  const slider = plot.getByRole('slider', { name: 'Heatmap sensitivity' })
  const auto = plot.getByRole('button', { name: 'Auto', exact: true })
  const legend = plot.locator('.heat-key b')
  await expect(auto).toHaveAttribute('aria-pressed', 'true')
  await expect(legend).toHaveText(['1–2', '3–5', '6–9', '10+'])
  await slider.press('Home')
  await expect(legend).toHaveText(['1–10', '11–25', '26–49', '50+'])
  expect(await color(10)).toBe(colors[0])
  await slider.press('End')
  await expect(legend).toHaveText(['1', '2', '3–4', '5+'])
  expect(await color(5)).toBe(colors[3])
  await expect(cell(3)).toHaveAccessibleName(/1 linked, 2 detected/)
  for (const vault of ['second', 'first']) {
    await page.evaluate(key => sessionStorage.setItem('vaultKey', key), vault)
    await page.reload()
    await page.getByLabel('Toggle Story Timeline').click()
    await toggle.check()
    await expect(legend.last()).toHaveText(vault === 'second' ? '10+' : '5+')
  }
  await auto.click()
  await expect(legend.last()).toHaveText('10+')
  await toggle.uncheck()
  expect(await color(3)).toBe(original)
})

test('detached timeline follows split panes, saves, redocks and reopens', async ({ page }) => {
  await mockPlot(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'Split view', exact: true }).click()
  await page.locator('#quick-results [title="Chapters/Middle.md"]').click()
  await page.getByLabel('Toggle Story Timeline').click()
  const plot = page.locator('#plot')
  await plot.getByLabel('Zoom in').click()
  await plot.getByRole('button', { name: /Characters/ }).click()
  await plot.getByLabel('Appearance heatmap').check()
  await plot.getByRole('slider').press('End')
  async function detach() {
    const opened = page.waitForEvent('popup')
    await plot.getByText('Detach', { exact: true }).click()
    const child = await opened
    await expect(child.getByText('Redock', { exact: true })).toBeVisible()
    await expect(child.locator('.heat-key b').last()).toHaveText('5+')
    await expect(child.locator('.ProseMirror')).toHaveCount(0)
    await expect(plot).toHaveCount(0)
    return child
  }
  const child = await detach()
  await expect(child.getByLabel('Reset timeline zoom')).toHaveText('125%')
  await expect(child.getByRole('button', { name: /Characters/ })).toHaveAttribute('aria-expanded', 'false')
  await expect(child.locator('.plot-head [aria-current=true]')).toHaveText('Middle')
  await child.locator('.plot-bar').getByText('Reveal', { exact: false }).first().click()
  await expect(child.locator('.plot-head [aria-current=true]')).toHaveText('First')
  await child.getByLabel('Create beat in Last').click()
  await child.getByLabel('Beat label').fill('Return')
  await child.locator('.plot-dialog').getByText('Save', { exact: true }).click()
  await expect(child.getByLabel('Inspect Return')).toBeVisible()
  await child.getByLabel('Zoom out').click()
  await child.getByText('Redock', { exact: true }).click()
  await expect(plot.getByLabel('Inspect Return')).toBeVisible()
  await expect(plot.getByLabel('Reset timeline zoom')).toHaveText('100%')
  await expect.poll(() => child.isClosed()).toBe(true)
  const reopened = await detach()
  await reopened.close()
  await expect(plot.getByLabel('Inspect Return')).toBeVisible()
})

test('detached timeline follows saved order and closes with its vault', async ({ page }) => {
  await mockPlot(page)
  await page.goto('/')
  await page.getByLabel('Toggle Story Timeline').click()
  const opened = page.waitForEvent('popup')
  await page.getByText('Detach', { exact: true }).click()
  const child = await opened
  const headings = child.locator('.plot-head .plot-cell')
  await expect(headings).toHaveText(['First', 'Middle', 'Last'])
  await page.evaluate(() => sessionStorage.setItem('reordered', 'yes'))
  await child.getByRole('button', { name: 'Reload', exact: true }).click()
  await expect(headings).toHaveText(['Middle', 'Last', 'First'])
  await page.getByLabel('More actions').click()
  await page.getByRole('button', { name: 'Close vault' }).click()
  await expect.poll(() => child.isClosed()).toBe(true)
  await expect(page.locator('#plot')).toHaveCount(0)
})

test('timeline groups saved mentions and follows chapter order', async ({ page }) => {
  await mockPlot(page)
  await page.goto('/')
  const path = 'Chapters/First.md'
  const hit = { path, scene: 1, line: 2, text: 'Ellie', ordinal: 0, linked: true, excerpt: 'Ellie' }
  const person = { kind: 'person', name: 'Elena', key: 'elena', aliases: ['Ellie'],
    links: [{ path, line: 2, target: 'Elena' }],
    appearances: [hit, { ...hit, ordinal: 1, linked: false }, { ...hit, text: 'Elena', scene: 2, linked: false }] }
  const place = { kind: 'place', name: 'Harbor', key: 'harbor', aliases: [], links: [],
    appearances: [{ ...hit, path: 'Chapters/Last.md', text: 'Harbor' }] }
  await page.evaluate(entities => {
    sessionStorage.setItem('mentions', JSON.stringify(entities))
    localStorage.setItem('threadmark.pill.' + JSON.stringify(['characters', 'Elena']), 'Rose')
  }, [person, place])
  await page.reload()
  const plot = page.locator('#plot')
  const toggle = page.getByLabel('Toggle Story Timeline')
  await toggle.click()
  const row = plot.locator('.mention-row').filter({ hasText: 'Elena' })
  await expect(row).toHaveAttribute('data-color', 'Rose')
  await expect(row.locator('.plot-cell').first()).toHaveAccessibleName(
    'Elena — First — 1 linked, 2 detected — Scene 1 · 1 linked, 1 detected — Scene 2 · 1 detected')
  await plot.getByRole('button', { name: /Characters/ }).click()
  await expect(row).toBeHidden()
  await expect(plot.getByRole('img', { name: /Harbor — Last/ })).toBeVisible()
  await plot.getByRole('button', { name: /Characters/ }).click()
  await page.evaluate(() => {
    const entities = JSON.parse(sessionStorage.getItem('mentions')!)
    entities[0].appearances = entities[0].appearances.slice(0, 1)
    sessionStorage.setItem('mentions', JSON.stringify(entities))
  })
  await plot.getByLabel('Create beat in Middle').click()
  await page.getByLabel('Beat label').fill('Return')
  await page.locator('.plot-dialog').getByText('Save', { exact: true }).click()
  await expect(row.locator('small')).toHaveText('1')
  await page.evaluate(() => {
    const files = JSON.parse(sessionStorage.getItem('chapters')!)
    files[0].navigation.position = 4
    sessionStorage.setItem('chapters', JSON.stringify(files))
  })
  await page.reload()
  await toggle.click()
  await expect(row.locator('.plot-cell').last()).toHaveAccessibleName(/Elena — First/)
  await plot.getByRole('button', { name: /Plot threads/ }).click()
  await expect(plot.locator('.plot-bar')).toHaveCount(0)
  await expect(row).toBeVisible()
  await page.evaluate(() => sessionStorage.setItem('chapters', '[]'))
  await page.reload()
  await toggle.click()
  await expect(plot.getByText('Create a chapter to start plotting.')).toBeVisible()
  await expect(plot.locator('.mention-row')).toHaveCount(0)
})

test('thread colors follow the theme and preserve custom values', async ({ page }) => {
  await mockPlot(page)
  await page.goto('/')
  const form = page.locator('.plot-dialog')
  const custom = form.getByLabel('Custom')
  for (const [theme, first] of [['light', '#527acf'], ['dark', '#87abf7'], ['nord-dark', '#88c0d0'], ['nord-light', '#5e81ac']]) {
    await page.evaluate(value => localStorage.setItem('threadmark.themeChoice', value), theme)
    await page.reload()
    await page.getByLabel('Toggle Story Timeline').click()
    await page.getByText('+ Thread').click()
    await expect(custom).toHaveValue(first)
    if (theme === 'nord-dark') {
      await form.getByLabel('Choose #a3be8c').click()
      await expect(custom).toHaveValue('#a3be8c')
      await custom.fill('#fefefe')
      await form.getByLabel('Thread title').fill('Winter')
      await form.getByRole('button', { name: 'Save' }).click()
      await expect(page.locator('.plot-group .plot-label')).toHaveCSS('border-left-color', 'rgb(254, 254, 254)')
    } else await form.getByText('Cancel').click()
  }
  await expect(page.locator('.plot-group .plot-label')).not.toHaveCSS('border-left-color', 'rgb(254, 254, 254)')
  await page.getByLabel('Edit Winter').click()
  await expect(custom).toHaveValue('#fefefe')
})

test('link a shared beat, extend, move, reopen, jump and unlink', async ({ page }, testInfo) => {
  await mockPlot(page)
  await page.goto('/')
  const timeline = page.locator('#plot')
  const form = page.locator('.plot-dialog')
  const save = async () => {
    await form.getByRole('button', {name:'Save'}).click()
    await expect(form).toHaveCount(0)
  }
  const toggle = page.getByRole('button', { name: 'Toggle Story Timeline' })
  const sidebar = page.getByLabel('Vault tools').getByRole('button', { name: 'Story Timeline' })
  await sidebar.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await toggle.click()
  await expect(sidebar).toHaveAttribute('aria-expanded', 'false')
  await sidebar.click()
  await expect(sidebar).toHaveAttribute('aria-expanded', 'true')
  const edge = timeline.getByRole('separator', { name: 'Timeline height' })
  const box = (await edge.boundingBox())!
  await page.mouse.move(box.x + 50, box.y + 3)
  await page.mouse.down()
  await page.mouse.move(box.x + 50, box.y + 43)
  await page.mouse.up()
  await expect(timeline.locator('.plot-scroll')).toHaveCSS('height', '210px')
  await edge.press('ArrowUp')
  await toggle.click()
  await expect(timeline).toBeHidden()
  await toggle.click()
  await expect(timeline.locator('.plot-scroll')).toHaveCSS('height', '226px')
  const viewport = page.viewportSize()!
  await page.setViewportSize({ ...viewport, height: 450 })
  await expect(edge).toHaveAttribute('aria-valuenow', '216')
  await page.setViewportSize(viewport)
  await expect(edge).toHaveAttribute('aria-valuenow', '226')
  await timeline.getByLabel('Create beat in Middle').press('Enter')
  await form.getByLabel('Beat label').fill('Unassigned beat')
  await save()
  await expect(timeline.getByText('Unassigned beat', { exact: false })).toBeVisible()
  await timeline.getByText('Undo timeline edit').click()
  await timeline.locator('.plot-bar button').click()
  await expect(page.locator('#preview [data-beat]')).toHaveClass(/ProseMirror-selectednode/)
  await timeline.getByText('+ Thread').click()
  await form.getByLabel('Thread title').fill('Investigation')
  await form.getByLabel('Link existing beat').selectOption('0')
  await form.getByLabel('Milestone').selectOption('introduction')
  await form.getByText('+ Add beat').click()
  const row = form.getByRole('group', { name: 'Beat 2' })
  await row.getByLabel('Beat label').fill('Letter')
  await row.getByLabel('Milestone').selectOption('turning-point')
  await row.getByRole('button', { name: /Edit beat details/ }).click()
  const storyBeat = page.getByRole('dialog', { name: 'Story Beat' })
  await expect(storyBeat.getByLabel('Label')).toHaveValue('Letter')
  await storyBeat.getByLabel('Characters').fill('[[Elena]]')
  await storyBeat.getByLabel('Tags').fill('clue')
  await storyBeat.getByText('Save beat').click()
  await form.getByText('+ Add beat').click()
  await form.getByLabel('Beat label').last().fill('Escape')
  await save()
  await expect(timeline.getByText('Turning point')).toBeVisible()
  const savedChapter = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('chapters')!)[0].body)
  expect(await savedChapter()).toMatch(/Reveal.*Elena.*Escape/s)
  expect(await savedChapter()).toContain('clue')
  await timeline.getByText('Undo timeline edit').click()
  await expect(timeline.getByText('Investigation')).toHaveCount(0)
  expect(await savedChapter()).toBe('First\n\n<!-- beat:\nid: 7fe52f3b-8cb2-4092-9108-aebd97144652\nlabel: Reveal\ndetails: Discovery\n-->\n\nAfter')
  for (const name of ['Mystery', 'Romance']) {
    await timeline.getByText('+ Thread').click()
    await form.getByLabel('Thread title').fill(name)
    await save()
    await timeline.getByLabel('Link beat to ' + name).click()
    await form.getByRole('combobox', { name: 'Beat' }).selectOption('0')
    await form.getByLabel('Milestone').selectOption(name === 'Mystery' ? 'development' : 'climax')
    await save()
  }
  const climax = timeline.locator('.plot-row').filter({ hasText: 'Climax' }).locator('.plot-bar b')
  await expect(climax).toHaveText('★')
  await timeline.getByText('Milestone markers').click()
  await form.getByLabel('Climax').selectOption('Triangle')
  await save()
  await expect(climax).toHaveText('▲')
  const bars = timeline.locator('.plot-bar')
  await expect(bars).toHaveCount(2)
  await timeline.getByLabel('Inspect Reveal').first().click()
  await form.getByLabel('Beat label').fill('Letters')
  await form.getByLabel('Description').fill('A clue\nA secret')
  await form.getByLabel('Status').selectOption('written')
  await form.getByLabel('Mystery').selectOption('resolution')
  await form.getByLabel('Romance').selectOption('absent')
  await save()
  expect(await savedChapter()).toContain('id: 7fe52f3b-8cb2-4092-9108-aebd97144652')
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
  await toggle.click()
  await expect(timeline.getByText('Climax')).toBeVisible()
  await expect(timeline.getByText('Development')).toBeVisible()
  await expect(climax).toHaveText('▲')
  await timeline.getByText('Milestone markers').click()
  await form.getByText('Reset to defaults').click()
  await save()
  await expect(climax).toHaveText('★')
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
  await expect(form.getByLabel('Beat label')).toHaveValue('Reveal')
  await form.getByLabel('Beat label').fill('Discovery')
  await form.getByLabel('Milestone').selectOption('introduction')
  await form.getByLabel('Edit beat details: Discovery').click()
  await expect(storyBeat.getByLabel('Label')).toHaveValue('Discovery')
  await storyBeat.getByText('Save beat').click()
  await form.getByLabel('Thread title').fill('Secret')
  await save()
  await timeline.getByText('Secret', { exact: true }).click()
  await expect(form.getByLabel('Beat label')).toHaveValue('Discovery')
  await expect(form.getByLabel('Milestone')).toHaveValue('introduction')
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
  await toggle.click()
  await expect(timeline.getByLabel('Inspect Arrival')).toBeVisible()
  await expect(page.locator('#preview [data-beat]')).toContainText('Arrival')
})

test('timeline derives beat ownership from scene boundaries independently of thread ranges', () => {
  const source = file([
    '<!-- beat:\nid: a\nlabel: Opening\n-->',
    '> ***',
    '~~~\n***\n~~~',
    '<!-- beat:\nid: b\nlabel: Still here\n-->',
    '***',
    '<!-- scene: Title: Arrival | ID: station -->',
    '<!-- beat:\nid: c\nlabel: Next\n-->',
    '<!-- beat-end: a -->',
  ].join('\n\n'))
  const { beats, errors } = indexBeats([source])
  expect(errors).toEqual([])
  expect(beats.map(b => b.scene)).toEqual([1, 1, 2])
  expect(beats[0].stop?.sceneId).toBe('station')
  expect(beats[2].sceneName).toBe('Arrival')
  expect(beats[2].sceneId).toBe('station')
  expect(indexBeats([file('<!-- beat:\nid: solo\nlabel: Solo\n-->')]).beats[0].sceneName).toBeUndefined()
  const copied = indexBeats([file(copyChapter(source))]).beats
  expect(copied[2].sceneId).not.toBe('station')
  expect(copied[2].sceneId).toBe(copied[0].stop?.sceneId)
  expect(copied[0].stop?.id).toBe(copied[0].id)
  expect(new Set(copied.map(b => b.id)).size).toBe(3)
})

test('beat removal detects a range ending in another chapter but ignores examples and local ends', () => {
  const start = file('Start')
  const end = file('<!-- beat-end: clue -->', 'Chapters/two.md')
  const example = file('~~~\n<!-- beat-end: clue -->\n~~~', 'Chapters/example.md')
  expect(hasExternalBeatEnd([start, end], start.path, 'clue')).toBe(true)
  expect(hasExternalBeatEnd([start, end, example], end.path, 'clue')).toBe(false)
})
