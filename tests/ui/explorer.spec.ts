import { expect, test } from './fixture'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const files = [
      { path: 'Chapters/a.md', navigation: { id: 'end', position: 4, title: 'Finale' }, words: 0, body: '' },
      { path: 'Chapters/b.md', navigation: { id: 'start', position: 1, title: 'Arrival' }, words: 0, body: '' },
      { path: 'Chapters/c.md', navigation: { position: 3, title: 'Night' }, words: 1, body: 'Night' },
      { path: 'Chapters/d.md', frontmatter: 'title: Morning # note\ncustom: keep\nposition: 2\n', navigation: { position: 2, title: 'Morning' }, words: 2, body: 'Day breaks' },
      { path: 'Chapters/loose.md', navigation: {}, words: 1, body: 'Loose' },
      { path: 'StoryBible/Characters/ada.md', frontmatter: 'id: ada-1\ntitle: Ada\naliases: [Countess]\ncustom: keep', navigation: { title: 'Ada' }, words: 2, body: 'A character' },
      { path: 'StoryBible/Places/harbor.md', navigation: {}, words: 1, body: 'Port' },
    ]
    const registry = { reopen: true, recent: [
      { path: '/old', name: 'Moved', unavailable: true, opened: 100 },
      { path: '/second', name: 'Second', unavailable: false, opened: 200 },
    ] }
    Object.assign(window, { isTauri: true, __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener() {} }, __TAURI_INTERNALS__: {
      metadata: { currentWindow: { label: 'main' } },
      transformCallback: () => 1,
      async invoke(command: string, args: { recent?: string, locate?: string, request: { action: string, path: string, enabled: boolean, name: string }, create?: boolean, index: number, body: string, revision: string, frontmatter: string }) {
        if (command === 'plugin:event|listen') return 1
        if (command === 'plugin:event|unlisten' || command === 'startup_theme') return null
        if (command === 'file_changed') return false
        if (command === 'refresh_file') return null
        if (command === 'vault_registry') {
          const { action, path, enabled, name } = args.request
          if (action === 'remove') registry.recent = registry.recent.filter(item => item.path !== path)
          if (action === 'reopen') registry.reopen = enabled
          if (action === 'rename') registry.recent.find(item => item.path === path)!.name = name
          return registry
        }
        if (command === 'open_vault') {
          if (args.locate === '/old' || args.recent === '/second') return { name: 'Second', files, resume_index: 4, wpm: 180 }
          if (args.create) return { name: 'New', files: [files[0]], resume_index: 0, wpm: 180 }
          sessionStorage.setItem('chosen', 'Novel')
          return { name: 'Novel', files, wpm: 180 }
        }
        if (command === 'restore_vault') {
          if (sessionStorage.getItem('chosen') === 'missing') throw 'Folder unavailable'
          return sessionStorage.getItem('chosen') ? { name: 'Novel', files, wpm: 180, resume_index: 3 } : null
        }
        if (command === 'create_chapter') return {
          path: 'Chapters/chapter-005.md', navigation: { title: 'Chapter 5', position: 5 }, words: 0, body: '',
        }
        if (command === 'save_file' && args.body.trim() === 'Unsaved') throw 'Save blocked'
        if (command === 'save_file' && args.index === 0 && args.body.trim() === 'Opening') return 1
        if (command === 'save_properties') {
          const yaml = args.frontmatter
          if (files[args.index].path.endsWith('/ada.md')) {
            if (!yaml.includes('id: ada-1') || !yaml.includes('custom: keep') || args.body !== null) throw 'Lost metadata or changed prose'
            return { ...files[args.index], frontmatter: yaml, navigation: { title: 'Ada Lovelace' } }
          }
          if (args.index !== 3 || !args.body?.includes('<!-- beat: Arrival beat -->') || !yaml.includes('title: Sunrise # note')
            || !yaml.includes('custom: keep') || !yaml.includes('words: 2400')
            || yaml.includes('beats:')) throw 'Invalid properties'
          return { ...files[3], body: args.body, frontmatter: yaml, navigation: { title: 'Sunrise', position: 2 } }
        }
        if (command === 'file_history') return args.index === 3
          ? [{ id: 'abc1234', summary: 'First light' }, { id: 'abc1235', summary: 'Earlier' }, { id: 'abc1236', summary: 'Full scene' }] : []
        if (command === 'revision_body') {
          if (args.revision === 'abc1236') return 'Day breaks\n\n**Birds** sing.'
          return args.revision === 'abc1234' ? 'Night breaks fast' : 'Day breaks'
        }
        if (command === 'save_file' && args.index === 0) {
          if (args.body.trim() !== 'First\n\n---\n\nNew Second\n\n---\n\nThird') throw JSON.stringify(args.body)
          return 4
        }
        if (command === 'save_file' && args.index === 3 && args.body.trim() === 'Day breaks slowly') return 3
        throw 'Save blocked'
      },
    } })
  })
  await page.goto('/')
  await expect(page.locator('#toggle-explorer')).toBeVisible()
})

test('explorer toggles, resizes with mouse and keyboard, and remembers preferences', async ({page}) => {
  const pane = page.locator('#explorer')
  await expect(pane).toBeHidden()
  await page.keyboard.press('ControlOrMeta+Backslash')
  await expect(pane).toBeVisible()
  const separator = page.getByRole('separator', { name: 'Explorer width' })
  await separator.focus()
  await page.keyboard.press('ArrowRight')
  await expect(pane).toHaveCSS('width','272px')
  const box = (await separator.boundingBox())!
  await page.mouse.move(box.x + 4, box.y + 12)
  await page.mouse.down()
  await page.mouse.move(320, box.y + 12)
  await page.mouse.up()
  await expect(pane).toHaveCSS('width','320px')
  await page.reload()
  await expect(pane).toBeVisible()
  await expect(pane).toHaveCSS('width','320px')
  await page.keyboard.press('ControlOrMeta+Shift+p')
  await page.keyboard.type('explorer')
  await page.keyboard.press('Enter')
  await expect(pane).toBeHidden()
})

test('ordered hierarchy opens and saves the original file, keeping reference counts separate', async ({page}) => {
  const pane = page.locator('#explorer')
  await page.locator('#toggle-explorer').click()
  await page.keyboard.press('ControlOrMeta+o')
  await expect(pane.locator('nav button span')).toHaveText(['Arrival','Morning','Night','Finale','loose','Ada','harbor'])
  await expect(pane.locator('#manuscript-total')).toHaveText('Manuscript · 4 words')
  const branch = pane.locator('summary').filter({ hasText: 'Chapters' })
  await branch.click({ position: { x: 7, y: 10 } })
  await expect(pane.getByText('Morning')).toBeHidden()
  await branch.click({ position: { x: 7, y: 10 } })
  await pane.getByText('Morning').click()
  const editor = page.locator('#preview .ProseMirror')
  await expect(editor).toBeFocused()
  await expect(editor).toHaveText('Day breaks')
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('Day breaks slowly')
  await pane.getByText('Night').click()
  await expect(editor).toHaveText('Night')
  await expect(pane.locator('[aria-current]')).toContainText('Night')
  await expect(pane.locator('#manuscript-total')).toHaveText('Manuscript · 5 words')
  await pane.getByText('Story Bible').click()
  await pane.getByText('Ada').click()
  await expect(editor).toHaveText('A character')
  await expect(page.locator('#count')).toHaveText('2 words')
  await expect(editor).toBeFocused()
  await page.keyboard.type('Edit')
  await pane.getByText('loose').click()
  await expect(page.locator('#file-status')).toHaveText('Save blocked')
  await expect(pane.locator('[aria-current]')).toContainText('Ada')
  await expect(editor).toContainText('Edit')
})

test('narrow explorer gets out of the way after opening a chapter', async ({page}) => {
  await page.setViewportSize({ width: 440, height: 600 })
  await page.locator('#toggle-explorer').click()
  await page.keyboard.press('ControlOrMeta+o')
  await page.getByRole('button', { name: /Arrival/ }).click()
  await expect(page.locator('#explorer')).toBeHidden()
  await expect(page.locator('#document-title')).toHaveText('Chapter 1 · Arrival')
  await expect(page.locator('#preview .ProseMirror')).toBeFocused()
})

test('draft selection and undo history survive shell changes and vault navigation', async ({page}) => {
  const draft = page.locator('#writing .ProseMirror')
  await expect(draft).toBeFocused()
  await page.keyboard.type('One two')
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('ControlOrMeta+b')
  await expect(draft.locator('strong')).toHaveText('One two')
  await page.keyboard.press('ControlOrMeta+Shift+d')
  await page.keyboard.press('ControlOrMeta+Backslash')
  await page.keyboard.press('ControlOrMeta+o')
  await page.locator('nav').getByText('Morning').click()
  await expect(page.locator('#preview .ProseMirror')).toBeFocused()
  await page.locator('#more').click()
  await page.locator('#draft').click()
  await expect(draft).toBeFocused()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(draft.locator('strong')).toHaveCount(0)
  await expect(draft).toHaveText('One two')
  await page.reload()
  await expect(draft).toHaveText('One two')
  await expect(draft.locator('strong')).toHaveCount(0)
})

test('saved prose survives reopening and sidebar toggles do not reset the caret', async ({page}) => {
  await page.locator('#toggle-explorer').click()
  await page.keyboard.press('ControlOrMeta+o')
  const nav = page.locator('nav')
  await nav.getByText('Morning').click()
  const editor = page.locator('#preview .ProseMirror')
  await expect(editor).toBeFocused()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('Day break slowly')
  for (let i = 0; i < 7; i++) await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ControlOrMeta+Backslash')
  await page.keyboard.press('ControlOrMeta+Backslash')
  await page.keyboard.type('s')
  await expect(editor).toHaveText('Day breaks slowly')
  await nav.getByText('Night').click()
  await expect(editor).toHaveText('Night')
  await nav.getByText('Morning').click()
  await expect(editor).toHaveText('Day breaks slowly')
  await expect(page.locator('#count')).toHaveText('3 words')
})

test('Git review compares unsaved prose, cancels safely and applies only chosen chunks', async ({page}) => {
  await page.locator('#toggle-explorer').click()
  await page.keyboard.press('ControlOrMeta+o')
  await page.getByText('Morning').click()
  const editor = page.locator('#preview .ProseMirror')
  await expect(editor).toBeFocused()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('Day breaks slowly')
  await page.locator('#more').click()
  await page.locator('#diff').click()
  const review = page.locator('#review')
  await expect(review).toContainText('Change 1 of 2')
  await expect(editor.locator('.review-old').first()).toContainText('Night')
  await review.getByText('Next').click()
  await expect(review).toContainText('Change 2 of 2')
  await review.getByText('Previous').click()
  await review.getByText('Revert').click()
  await review.getByText('Cancel').click()
  await expect(editor).toHaveText('Day breaks slowly')
  await page.keyboard.press('ControlOrMeta+Shift+p')
  await page.keyboard.type('diff')
  await page.keyboard.press('Enter')
  await review.getByText('Revert').click()
  await review.getByRole('button', {name:'Keep'}).click()
  await review.getByText('Apply 1 revert').click()
  await expect(editor).toHaveText('Night breaks slowly')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(editor).toHaveText('Day breaks slowly')
  await page.locator('#more').click()
  await page.locator('#diff').click()
  await page.getByLabel('Git revision').selectOption('abc1235')
  await expect(review).toContainText('Change 1 of 1')
  await page.keyboard.press('Escape')
  await page.locator('#more').click()
  await page.locator('#save').click()
  await expect(page.locator('#file-status')).toHaveText('Saved')
})

test('Git review handles an untracked file', async ({page}) => {
  await page.locator('#toggle-explorer').click()
  await page.keyboard.press('ControlOrMeta+o')
  await page.getByText('Night').click()
  await expect(page.locator('#preview .ProseMirror')).toBeFocused()
  await page.locator('#more').click()
  await page.locator('#diff').click()
  await expect(page.locator('#review')).toContainText('No Git history')
  await page.getByRole('button', { name: 'Close' }).click()
  await expect(page.locator('#preview .ProseMirror')).toBeFocused()
})

test('review restores a deleted paragraph with its formatting', async ({page}) => {
  await page.locator('#toggle-explorer').click()
  await page.keyboard.press('ControlOrMeta+o')
  await page.getByText('Morning').click()
  const editor = page.locator('#preview .ProseMirror')
  await expect(editor).toBeFocused()
  await page.locator('#more').click()
  await page.locator('#diff').click()
  await page.getByLabel('Git revision').selectOption('abc1235')
  await expect(page.locator('#review')).toContainText('No changes')
  await page.getByLabel('Git revision').selectOption('abc1236')
  await expect(editor.locator('.review-old')).toContainText('Birds sing.')
  await page.getByRole('button', {name: 'Revert'}).click()
  await page.getByText('Apply 1 revert').click()
  await expect(editor.locator('strong')).toHaveText('Birds')
  await expect(page.locator('#count')).toHaveText('4 words')
  await expect(page.locator('#file-status')).toHaveText('Unsaved changes')
})

test('chapter scenes navigate and save together as Markdown rules', async ({page}) => {
  await page.locator('#toggle-explorer').click()
  await page.keyboard.press('ControlOrMeta+o')
  await page.getByText('Finale').click()
  const editor = page.locator('#preview .ProseMirror')
  await expect(editor).toBeFocused()
  await page.keyboard.type('First')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await expect(editor.locator('hr')).toHaveCount(1)
  await page.keyboard.type('Second')
  await page.keyboard.press('Enter')
  await page.keyboard.type('---')
  await page.keyboard.press('Enter')
  await expect(editor.locator('hr')).toHaveCount(2)
  await page.keyboard.type('Third')
  await page.getByRole('button', {name:'Scene 2'}).click()
  await page.keyboard.type('New ')
  await expect(editor.locator('p')).toHaveText(['First','New Second','Third'])
  await expect(page.locator('#file-status')).toHaveText('Unsaved changes')
  await page.locator('#more').click()
  await page.locator('#save').click()
  await expect(page.locator('#file-status')).toHaveText('Saved')
  await expect(page.locator('#count')).toHaveText('4 words')
  await page.getByText('Morning').click()
  await page.getByText('Finale').click()
  await expect(editor.locator('hr')).toHaveCount(2)
  await expect(page.getByRole('button', {name:'Scene 3'})).toBeVisible()
})

test('document properties save goals in YAML and manage beats in prose', async ({page}) => {
  await page.locator('#toggle-explorer').click()
  await page.keyboard.press('ControlOrMeta+o')
  await page.getByText('Morning').click()
  await page.locator('#toggle-properties').click()
  const panel = page.locator('#properties')
  await expect(panel.getByLabel('Title', {exact: true})).toHaveValue('Morning')
  await expect(panel.getByLabel('ID', {exact: true})).toHaveCount(0)
  await expect(panel.getByLabel('Position', {exact: true})).toHaveCount(0)
  await panel.getByLabel('Title', {exact: true}).fill('Sunrise')
  await panel.getByLabel('Word target').fill('2400')
  await page.locator('#count').click()
  await expect(page.getByRole('progressbar')).toHaveAttribute('max', '2400')
  await expect(page.locator('#reading-time')).toHaveAttribute('title', /180 words per minute/)
  await panel.getByLabel('Tags').fill('act one, opening')
  await panel.getByLabel('Color for opening').selectOption('Rose')
  await panel.getByText('Story details').click()
  await panel.getByLabel('Characters', {exact: true}).fill('Ada, Ben')
  await panel.getByLabel('Places', {exact: true}).fill('London, Paris')
  await expect(panel.locator('.property-pill')).toHaveCount(6)
  await panel.getByText('Beats (0)').click()
  await panel.getByText('Add beat').click()
  await page.getByRole('dialog').getByLabel('Label').fill('Arrival beat')
  await page.keyboard.press('Enter')
  await expect(panel.getByText('Beats (1)')).toBeVisible()
  await expect(page.locator('#file-status')).toHaveText('Unsaved changes')
  await panel.getByRole('button', {name: 'Close properties'}).click()
  await page.keyboard.press('ControlOrMeta+s')
  await expect(page.locator('#file-status')).toHaveText('Saved')
  await expect(page.locator('#explorer [aria-current]')).toContainText('Sunrise')
  await expect(page.locator('#preview [data-beat]')).toHaveText('Arrival beat')
  await expect(page.locator('#count')).toHaveText('2 words')
  await page.locator('#count').click()
  await expect(page.locator('#writing-summary')).toContainText('2,400 words')
  await expect(page.locator('#writing-summary')).toContainText('<0.1%')
  await page.locator('#toggle-properties').click()
  await expect(panel.getByLabel('Word target')).toHaveValue('2400')
  await expect(panel.getByLabel('Color for opening')).toHaveValue('Rose')
  await expect(panel.getByLabel('Tags')).toHaveValue('act one, opening')
  await panel.getByText('Beats (1)').click()
  await panel.getByText('Arrival beat').click()
  await expect(page.locator('#preview [data-beat]')).toHaveClass(/ProseMirror-selectednode/)
  await panel.getByText('Edit beat').click()
  await page.getByRole('dialog').getByLabel('Label').fill('New beat')
  await page.keyboard.press('Enter')
  await expect(panel.getByText('New beat')).toBeVisible()
  await panel.getByText('Remove beat').click()
  await expect(panel.getByText('Beats (0)')).toBeVisible()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(panel.getByText('New beat')).toBeVisible()
  await page.keyboard.press('ControlOrMeta+z')
  await page.getByText('Story Bible').click()
  await page.locator('#explorer').getByText('Ada').click()
  await expect(panel.getByLabel('Aliases')).toBeVisible()
  await expect(panel.getByLabel('ID', {exact: true})).toHaveCount(0)
  await expect(panel.getByLabel('Word target')).toHaveCount(0)
})

test('properties stay recoverable after a failed save and reset independently of prose', async ({page}) => {
  await page.locator('#toggle-explorer').click()
  await page.keyboard.press('ControlOrMeta+o')
  await page.getByText('Night').click()
  const editor = page.locator('#preview .ProseMirror')
  await expect(editor).toBeFocused()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('Edited prose')
  await page.keyboard.press('ControlOrMeta+Shift+p')
  await page.keyboard.type('properties')
  await page.keyboard.press('Enter')
  const panel = page.locator('#properties')
  await panel.getByLabel('Summary').fill('An outline')
  await panel.getByLabel('Word target').fill('300')
  await panel.getByLabel('Word target').fill('')
  await page.locator('#more').click()
  await page.locator('#save').click()
  await expect(page.locator('#file-status')).toHaveText('Invalid properties')
  await expect(panel.getByLabel('Summary')).toHaveValue('An outline')
  await panel.getByText('Reset properties').click()
  await expect(panel.getByLabel('Summary')).toHaveValue('')
  await expect(editor).toHaveText('Edited prose')
  await expect(page.locator('#file-status')).toHaveText('Unsaved changes')
})

for (const source of ['explorer', 'palette', 'triple Enter']) {
  test('creates and opens a chapter via ' + source, async ({ page }) => {
    await page.locator('#toggle-explorer').click()
    await page.keyboard.press('ControlOrMeta+o')
    await page.getByText('Finale').click()
    const editor = page.locator('#preview .ProseMirror')
    await expect(editor).toBeFocused()
    await page.keyboard.type('Opening')
    if (source === 'explorer') await page.getByRole('button', { name: 'New chapter' }).click()
    else if (source === 'palette') {
      await page.keyboard.press('ControlOrMeta+Shift+p')
      await page.locator('dialog').getByText('New chapter').click()
    } else {
      for (let i = 0; i < 3; i++) await page.keyboard.press('Enter')
    }
    await expect(page.locator('#explorer [aria-current]').filter({ hasText: 'Chapter 5' })).toBeVisible()
    await expect(editor).toBeFocused()
    await expect(editor).toHaveText('')
    await page.getByText('Finale').click()
    await expect(editor).toHaveText('Opening')
    await expect(editor.locator('hr')).toHaveCount(0)
  })
}

test('startup restores the last vault and keeps the local draft', async ({ page }) => {
  const draft = page.locator('#writing .ProseMirror')
  await draft.click()
  await page.keyboard.insertText('Keep this draft')
  await page.keyboard.press('ControlOrMeta+s')
  await page.keyboard.press('ControlOrMeta+o')
  await expect(page.locator('#total')).toContainText('Novel')
  await page.reload()
  await expect(page.locator('#preview .ProseMirror')).toHaveText('Day breaks')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.locator('#more').click()
  await page.locator('#draft').click()
  await expect(draft).toHaveText('Keep this draft')
  await page.locator('#toggle-explorer').click()
  await page.reload()
  await expect(page.locator('#explorer')).toContainText('Novel')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('#preview .ProseMirror')).toHaveText('Day breaks')
})

test('an unavailable last vault leaves the draft usable and allows another choice', async ({ page }) => {
  await page.evaluate(() => sessionStorage.setItem('chosen', 'missing'))
  await page.reload()
  await expect(page.locator('#status')).toContainText('Could not reopen')
  await expect(page.locator('#writing .ProseMirror')).toBeEditable()
  await page.keyboard.press('ControlOrMeta+o')
  await expect(page.locator('#total')).toContainText('Novel')
})

test('first run offers both vault actions and creates directly into the editor', async ({ page }) => {
  await expect(page.locator('#welcome')).toContainText('Open vault')
  await page.locator('#welcome').getByText('Create vault').click()
  await expect(page.locator('#preview .ProseMirror')).toBeEditable()
  await expect(page.locator('#welcome')).toBeHidden()
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('New vault in the command palette opens a blank chapter', async ({ page }) => {
  await page.keyboard.press('ControlOrMeta+Shift+p')
  await page.keyboard.type('new vault')
  await page.keyboard.press('Enter')
  await expect(page.locator('#preview .ProseMirror')).toBeEditable()
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('proofing language is saved from the explorer', async ({ page }) => {
  await page.locator('#toggle-explorer').click()
  const proofing = page.locator('#explorer').getByLabel('Proofing')
  await proofing.selectOption('UK')
  await page.reload()
  await expect(proofing).toHaveValue('UK')
  await proofing.selectOption('')
  await expect(page.locator('footer select')).toHaveCount(0)
})

test('Saved lists file revisions and opens the selected comparison', async ({ page }) => {
  await page.locator('#toggle-explorer').click()
  await page.keyboard.press('ControlOrMeta+o')
  await page.getByText('Morning').click()
  await page.locator('#file-status').click()
  const history = page.getByRole('region', { name: 'Revision history' })
  await expect(history.getByRole('button')).toHaveCount(3)
  await history.getByText(/Full scene/).click()
  await expect(page.getByLabel('Git revision')).toHaveValue('abc1236')
  await expect(page.locator('#review')).toContainText('Change 1 of 1')
})

test('switching goal types converts the target and shows one progress bar', async ({ page }) => {
  await page.locator('#toggle-explorer').click()
  await page.keyboard.press('ControlOrMeta+o')
  await page.getByText('Morning').click()
  await page.locator('#toggle-properties').click()
  await page.getByLabel('Word target').fill('4')
  await page.getByLabel('Goal type').selectOption('reading_time_seconds')
  await expect(page.getByLabel('Word target')).toHaveCount(0)
  await expect(page.getByLabel('Reading time (seconds)')).toHaveValue('1')
  await page.getByLabel('Reading time (seconds)').fill('60')
  await page.locator('#count').click()
  const summary = page.getByRole('region', { name: 'Writing summary' })
  await expect(summary.getByRole('progressbar')).toHaveAttribute('max', '60')
  await expect(summary).toContainText('1 min read')
})

test('split view saves both editors and routes navigation to the focused pane', async ({ page }) => {
  await page.locator('#toggle-explorer').click()
  await page.keyboard.press('ControlOrMeta+o')
  const explorer = page.locator('#explorer')
  await explorer.getByText('Morning').click()
  await page.getByRole('button', { name: 'Split view' }).click()
  await expect(page.getByRole('dialog').getByText('Chapters/d.md')).toHaveCount(0)
  await page.getByRole('button', { name: 'Chapters/a.md' }).click()
  const morning = page.locator('main[aria-label="Chapters/d.md"] .ProseMirror:visible')
  const finale = page.locator('main[aria-label="Chapters/a.md"] .ProseMirror:visible')
  await expect(finale).toBeFocused()
  await page.keyboard.type('Opening')
  await morning.click()
  await expect(page.locator('#document-title')).toContainText('Morning')
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('Day breaks slowly')
  await expect(explorer.locator('#manuscript-total')).toHaveText('Manuscript · 6 words')
  await expect(morning).toBeFocused()
  await page.getByRole('button', { name: 'Swap sides' }).first().click()
  await expect(page.locator('.pane-title').first()).toContainText('Finale')
  await expect(finale).toHaveText('Opening')
  await expect(morning).toHaveText('Day breaks slowly')
  await explorer.getByText('Finale').click()
  await expect(finale).toBeFocused()
  await expect(morning).toHaveText('Day breaks slowly')
  await explorer.getByText('Night').click()
  await expect(page.locator('#preview .ProseMirror')).toHaveText('Night')
  await expect(morning).toHaveText('Day breaks slowly')
  await page.getByRole('button', { name: 'Close pane: Morning' }).click()
  await expect(morning).toHaveCount(0)
  await expect(page.locator('#preview .ProseMirror')).toHaveText('Night')
})

test('split view stays open when saving the inactive file fails', async ({ page }) => {
  await page.keyboard.press('ControlOrMeta+o')
  await page.getByRole('button', { name: 'Chapters/c.md' }).click()
  await page.getByRole('button', { name: 'Split view' }).click()
  await page.getByRole('button', { name: 'StoryBible/Characters/ada.md' }).click()
  const ada = page.locator('main[aria-label="StoryBible/Characters/ada.md"] .ProseMirror:visible')
  await expect(ada).toBeFocused()
  await page.keyboard.type('Unsaved ')
  await page.locator('main[aria-label="Chapters/c.md"] .ProseMirror:visible').click()
  await page.getByRole('button', { name: 'Close other pane' }).click()
  await expect(page.locator('footer')).toContainText('Save blocked')
  await expect(ada).toContainText('Unsaved')
  await expect(page.locator('#preview .ProseMirror')).toHaveText('Night')
})

test('welcome manages recents and locates a moved vault', async ({ page }) => {
  const list = page.locator('#welcome .recent-vaults')
  await expect(list).toContainText('Folder unavailable')
  await list.getByLabel('Reopen last vault at startup').uncheck()
  await expect(list.getByLabel('Reopen last vault at startup')).not.toBeChecked()
  await list.getByText('Rename').last().click()
  await list.getByLabel('Display name').fill('Notebook')
  await list.getByText('Save').click()
  await expect(list.getByText('Notebook')).toBeVisible()
  await list.getByText('Remove from list').last().click()
  await expect(list.getByText('Notebook')).toHaveCount(0)
  await list.getByText('Locate…').click()
  await expect(page.locator('#preview .ProseMirror')).toHaveText('Loose')
})

test('Switch vault preserves the current editor when a save fails', async ({ page }) => {
  await page.locator('#welcome').getByText('Create vault').click()
  await expect(page.locator('#preview .ProseMirror')).toBeFocused()
  await page.keyboard.type('Unsaved')
  await page.keyboard.press('ControlOrMeta+Shift+p')
  await page.keyboard.type('switch vault')
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Second' }).click()
  await expect(dialog).toContainText('Save blocked')
  await expect(page.locator('#preview .ProseMirror')).toHaveText('Unsaved')
  await dialog.getByText('Close').click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('Opening')
  await page.keyboard.press('ControlOrMeta+Shift+p')
  await page.keyboard.type('switch vault')
  await page.keyboard.press('Enter')
  await dialog.getByRole('button', { name: 'Second' }).click()
  await expect(page.locator('#preview .ProseMirror')).toHaveText('Loose')
})

test('searches aliases and warns about conflicting sheet names before saving', async ({ page }) => {
  await page.locator('#toggle-explorer').click()
  await page.keyboard.press('ControlOrMeta+o')
  const tree = page.locator('#explorer')
  await tree.getByText('Story Bible').click()
  const search = tree.getByLabel('Search Story Bible')
  await search.fill('countess')
  await expect(tree.getByText('harbor')).toHaveCount(0)
  await tree.getByText('Ada').click()
  await page.locator('#toggle-properties').click()
  const panel = page.locator('#properties')
  await panel.getByLabel('Title', { exact: true }).fill('Ada Lovelace')
  await panel.getByLabel('Tags').fill('inventor, mathematician')
  await expect(panel.locator('.property-pill')).toHaveCount(2)
  await expect(panel.getByLabel('Color for inventor')).toBeVisible()
  await expect(panel.getByLabel('Color for mathematician')).toBeVisible()
  await panel.getByLabel('Aliases').fill('Harbor')
  await expect(panel.getByRole('alert')).toContainText('harbor.md')
  await panel.getByLabel('Aliases').fill('Countess\nAda')
  await expect(panel.getByRole('alert')).toHaveCount(0)
  await page.keyboard.press('ControlOrMeta+s')
  await expect(tree.getByText('Ada Lovelace')).toBeVisible()
})

test('file history goes back and forward and drops a superseded destination', async ({ page }) => {
  await page.locator('#toggle-explorer').click()
  await page.keyboard.press('ControlOrMeta+o')
  const tree = page.locator('#explorer')
  const back = page.getByRole('button', { name: 'Back', exact: true })
  const forward = page.getByRole('button', { name: 'Forward', exact: true })
  const title = page.locator('#document-title')
  await tree.getByText('Morning').click()
  await expect(back).toBeDisabled()
  await tree.getByText('Finale').click()
  await back.click()
  await expect(title).toContainText('Morning')
  await forward.click()
  await expect(title).toContainText('Finale')
  await page.keyboard.press('ControlOrMeta+BracketLeft')
  await expect(title).toContainText('Morning')
  await tree.getByText('Night').click()
  await expect(title).toContainText('Night')
  await expect(forward).toBeDisabled()
  await back.click()
  await expect(title).toContainText('Morning')
  await page.keyboard.press('ControlOrMeta+BracketRight')
  await expect(title).toContainText('Night')
})
