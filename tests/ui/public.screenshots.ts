import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'

const opening = `The first time the drowned church rang its bell, Mara Vale was halfway through drawing a coastline that no longer existed.

She lifted her pen. A drop of ink gathered at the nib and fell into the narrow channel between Greyhaven and the island. By the time the last note faded, the two were joined by a small black bridge.

“Did you hear that?”

Elias Reed stood in the doorway with a coil of wet rope over one shoulder. Behind him the morning fog had come up the steps and was feeling its way across the kitchen floor.

“Seven strokes,” she said.

“Eight. You missed the first.”

Mara looked at the chart. At low tide there were twelve fathoms of water above the steeple.

Elias laid a brass key on the table.

“Then we had better walk quickly,” he said.`

const profile = `*Cartographer of the outer islands*

Mara can draw the coast of Greyhaven from memory. She still leaves a space for the house where she grew up, a mile out to sea.

## What she wants

To finish her mother’s last chart before the winter storms close the channel.

## Relationships

**Elias Reed** taught her to read a lead line. He is the only person who knows why she stopped taking soundings at the church.

**Nell Vale** left her daughter a tin of blue ink and a map with all the depths scratched out.`

function file(folder: string, title: string, body: string) {
  return {
    path: folder + '/' + title + '.md',
    navigation: { title },
    body,
    words: body.split(/\s+/).length,
    frontmatter: 'title: ' + title,
  }
}

const files = [
  file('Chapters', 'The Bell at Low Water', opening),
  ...['A Borrowed Boat', 'The Salt Road', 'Soundings', 'The Lantern Room', 'The Last Chart'].map((title) =>
    file('Chapters', title, '# ' + title),
  ),
  file('StoryBible/Characters', 'Mara Vale', profile),
  file('StoryBible/Characters', 'Elias Reed', 'Keeper of the light.'),
  file('StoryBible/Characters', 'Nell Vale', 'Surveyor of the islands.'),
  file('StoryBible/Places', 'Greyhaven', 'A port on the western shore.'),
  file('StoryBible/Items', 'Brass Key', 'Elias brought it from the drowned church.'),
]

// Composite outside the app so framing never changes the editor layout.
async function capture(page: Page, name: string, dialog = false) {
  await page.mouse.move(0, 0)
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  const target = dialog ? page.getByRole('dialog') : page
  const png = await target.screenshot({
    animations: 'disabled',
    caret: 'hide',
    style: dialog ? 'dialog::backdrop { background: white !important }' : undefined,
  })
  const data = await page.evaluate(
    async ({ src, dark }) => {
      const image = new Image()
      image.src = 'data:image/png;base64,' + src
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = image.width + 288
      canvas.height = image.height + 216
      const ctx = canvas.getContext('2d')!
      const gradient = ctx.createLinearGradient(0, 0, canvas.width, canvas.height)
      gradient.addColorStop(0, dark ? '#49596a' : '#faf1dd')
      gradient.addColorStop(1, dark ? '#14202d' : '#ceb99e')
      ctx.fillStyle = gradient
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.roundRect(144, 108, image.width, image.height, 24)
      ctx.shadowBlur = 60
      ctx.shadowOffsetY = 24
      ctx.shadowColor = '#140e0966'
      ctx.fill()
      ctx.shadowColor = 'transparent'
      ctx.clip()
      ctx.drawImage(image, 144, 108)
      return canvas.toDataURL('image/webp', 0.94).split(',')[1]
    },
    { src: png.toString('base64'), dark: name === 'dark' },
  )
  mkdirSync('docs/screenshots', { recursive: true })
  writeFileSync('docs/screenshots/' + name + '.webp', Buffer.from(data, 'base64'))
}

for (const view of [
  'hero',
  'writing',
  'story-bible',
  'entities',
  'history',
  'dark',
  'split',
  'revision',
  'scene',
  'settings',
  'checklist',
  'organizer',
  'timeline',
  'export',
]) {
  test(view, async ({ page }) => {
    await page.addInitScript(
      ({ files, view }) => {
        localStorage.setItem('threadmark.liveAnalysisDelay', '0')
        if (view === 'scene') files[0].body = 'The tide was turning.\n\n---\n\n' + files[0].body
        localStorage.setItem('threadmark.explorer.visible', 'true')
        localStorage.setItem('threadmark.themeChoice', view === 'dark' ? 'nord-dark' : 'light')
        const beats = [
          'Eight strokes',
          'The brass key',
          'A false bearing',
          'The wreck',
          'The last signal',
          'Safe passage',
        ]
        if (view === 'timeline') {
          for (const [i, label] of beats.entries())
            files[i].body += '\n\n<!-- beat:\nid: b' + i + '\nlabel: ' + label + '\n-->'
        }
        const vault = { name: 'Tide Atlas', files, preference_key: 'atlas', wpm: 240 }
        const checks = ['title', 'status', 'summary', 'character_links']
        const prefs = {
          chapter_health: { enabled: true, checks },
          proofreading: { language: 'off' },
          layout: { explorer: 'expanded', explorer_width: 256 },
          analysis: { delay_ms: 0 },
          appearance: {
            theme: view === 'dark' ? 'nord-dark' : 'light',
            font: 'Literata',
            font_size: 20,
            line_height: 1.65,
            line_width: 68,
          },
          writing: { typewriter: false, focus_highlight: 'none' },
        }
        Object.assign(window, {
          isTauri: true,
          __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener() {} },
          __TAURI_INTERNALS__: {
            metadata: { currentWindow: { label: 'main' } },
            transformCallback: () => 1,
            async invoke(command: string) {
              switch (command) {
                case 'open_vault':
                  return vault
                case 'preferences':
                  return { application: prefs, effective: prefs, overrides: {} }
                case 'chapter_health':
                  return {
                    completed: 2,
                    total: 4,
                    checks: checks.map((field) => ({
                      field,
                      findings: ['summary', 'status'].includes(field)
                        ? [{ field, message: 'Missing value' }]
                        : [],
                    })),
                  }
                case 'plot_files':
                  return {
                    'bell.md':
                      '---\nid: bell\ntitle: The drowned bell\ncolor: "#32798b"\nbeats: [{id: b0, milestone: introduction}, {id: b3, milestone: turning-point}, {id: b4, milestone: climax}]\n---\n',
                    'chart.md':
                      '---\nid: chart\ntitle: Mara’s chart\ncolor: "#ba6636"\nbeats: [{id: b1}, {id: b2}, {id: b5, milestone: resolution}]\n---\n',
                  }
                case 'organize': {
                  const chapters = files.slice(0, 6).map(({ navigation, path }, i) => ({
                    label: navigation.title,
                    path,
                    address: String(i + 1),
                    children: [{ label: beats[i], address: i + 1 + '.1', children: [] }],
                  }))
                  return {
                    vault,
                    revision: 1,
                    undo: false,
                    outline: {
                      address: 'root',
                      label: vault.name,
                      children: [
                        { address: 'a0', label: 'Unassigned', children: [] },
                        { address: 'a1', label: 'Low water', children: chapters.slice(0, 3) },
                        { address: 'a2', label: 'The crossing', children: chapters.slice(3) },
                      ],
                    },
                  }
                }
                case 'plugin:event|listen':
                  return 1
                case 'get_db_status':
                  return { phase: 'ready', bytes: 32768, chapters: 6, entities: 5, synced: null, error: null }
                case 'editor_index':
                  return { skipped: [], entities: [] }
                case 'preview_revision':
                  return { token: 'preview', files: [{ path: files[0].path, change: 'Edited' }] }
                case 'revision_body':
                  return files[0].body.replace('black bridge', 'black path')
                case 'revision_timeline':
                  return [
                    {
                      id: 'cd824b1',
                      summary: 'Tighten the dialogue',
                      time: 1700000000,
                      tags: [],
                      files: [{ path: files[0].path, change: 'Edited' }],
                    },
                    {
                      id: '5a8c9f2',
                      summary: 'Introduce Elias',
                      time: 1699900000,
                      tags: ['First draft'],
                      files: [{ path: files[0].path, change: 'New' }],
                    },
                  ]
                case 'file_history':
                  return [
                    { id: 'cd824b1', summary: 'Tighten the dialogue' },
                    { id: '5a8c9f2', summary: 'Introduce Elias' },
                    { id: 'e235abd', summary: 'First draft' },
                  ]
                case 'analyze_chapter':
                  return {
                    gliner: true,
                    warning: null,
                    findings: [
                      { name: 'Mara Vale', kind: 'person', count: 2, known: true },
                      { name: 'Greyhaven', kind: 'place', count: 1, known: true },
                      { name: 'Elias Reed', kind: 'person', count: 2, known: true },
                    ],
                  }
                default:
                  return null
              }
            },
          },
        })
      },
      {
        files: files.map((entry, i) => ({
          ...entry,
          navigation: { ...entry.navigation, position: i + 1 },
        })),
        view,
      },
    )
    if (['organizer', 'settings', 'export'].includes(view))
      await page.setViewportSize({ width: 1280, height: view === 'organizer' ? 1250 : 1050 })
    await page.goto('/')
    await expect(page.locator('#welcome')).toBeVisible()
    await page.keyboard.press('ControlOrMeta+o')
    const sidebar = page.locator('#explorer')
    const bible = view === 'story-bible'
    if (bible) await sidebar.locator('summary').filter({ hasText: 'Story Bible' }).click()
    await sidebar
      .getByText(bible ? 'Mara Vale' : 'The Bell at Low Water', { exact: true })
      .first()
      .click()
    await expect(page.locator('#preview .ProseMirror')).toContainText(
      bible ? 'Cartographer' : 'drowned church',
    )
    await expect(page.locator('#db-status')).toHaveText('DB Ready')
    if (view === 'settings') {
      await page.keyboard.press('ControlOrMeta+,')
      await page.locator('#preferences').getByRole('button', { name: 'Writing' }).click()
      await expect(page.getByText('Reset writing preferences')).toBeVisible()
      return capture(page, view, true)
    }
    if (view === 'checklist') {
      await page.locator('#toggle-properties').click()
      await page.getByRole('button', { name: 'Checklist', exact: true }).click()
      await page.locator('.chapter-health').getByText('2 completed').click()
    }
    if (view === 'timeline') {
      await page.getByLabel('Toggle Story Timeline').click()
      await expect(page.locator('.thread-title')).toHaveCount(2)
      await page.getByLabel('Timeline height').press('End')
    }
    if (view === 'organizer' || view === 'export') {
      await page.keyboard.press('ControlOrMeta+Shift+p')
      await page.locator(view === 'organizer' ? '#command-organize' : '#command-export').click()
      if (view === 'organizer') {
        await expect(page.getByLabel('Move A Borrowed Boat')).toBeVisible()
      } else {
        const dialog = page.locator('#export-dialog')
        await dialog.getByRole('combobox', { name: 'Chapters' }).selectOption('selected')
        for (const title of ['The Bell at Low Water', 'A Borrowed Boat'])
          await dialog.getByLabel(title, { exact: true }).check()
      }
      return capture(page, view, true)
    }
    if (view === 'split') {
      await page.keyboard.press('ControlOrMeta+p')
      const picker = page.getByRole('dialog', { name: 'Quick Open' })
      await picker.getByRole('button', { name: 'Characters' }).click()
      await picker.getByRole('combobox').fill('Mara')
      await expect(picker.getByRole('option')).toContainText('Mara Vale')
      await capture(page, 'quick-open', true)
      await page.keyboard.press('Shift+Enter')
      await expect(page.locator('.pane-title')).toHaveCount(2)
      await expect(page.getByText(/Cartographer of the outer islands/).first()).toBeVisible()
    }
    if (view === 'revision') {
      await page.keyboard.press('ControlOrMeta+Shift+p')
      await page.getByLabel('Search commands').fill('revision')
      const save = page.locator('#results').getByText('Save revision')
      await expect(save).toBeVisible()
      await capture(page, 'command-palette', true)
      await save.click()
      const dialog = page.locator('#revision-dialog')
      await dialog.getByLabel('Revision name').fill('Revise the opening')
      await dialog.getByLabel('What changed?').fill('Make the ink on the chart look like a bridge.')
      await expect(dialog.getByRole('button', { name: 'Save revision' })).toBeEnabled()
      return capture(page, 'save-revision', true)
    }
    if (view === 'scene') {
      await page.getByRole('button', { name: 'Edit scene details' }).click()
      await page.getByLabel('Scene goal').fill('Reach the church before the tide turns')
      await page.getByLabel('POV', { exact: true }).fill('Mara Vale')
      await page.getByLabel('Location', { exact: true }).fill('Greyhaven')
      return capture(page, 'scene-details', true)
    }
    if (view === 'writing') await page.locator('#toggle-explorer').click()
    if (view === 'hero') await sidebar.locator('summary').filter({ hasText: 'Story Bible' }).click()
    if (view === 'entities') {
      await page.locator('#toggle-properties').click()
      await page.getByRole('button', { name: 'Entities', exact: true }).click()
      await page.getByText('Analyze chapter', { exact: true }).click()
      await expect(page.locator('#entities')).toContainText('Mara Vale')
    }
    if (view === 'history') {
      await sidebar.getByRole('button', { name: 'History', exact: true }).click()
      await expect(sidebar).toContainText('First draft')
    }
    await page.evaluate(() => {
      ;(document.activeElement as HTMLElement)?.blur()
      window.getSelection()?.removeAllRanges()
    })
    await capture(page, view)
    if (view === 'history') {
      await sidebar.getByText(/Tighten the dialogue/).click()
      await expect(page.locator('#review')).toContainText('Change 1 of 1')
      await capture(page, 'compare')
    }
  })
}
