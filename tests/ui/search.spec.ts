import { expect, test } from './fixture'
import type { SearchRequest } from '../../src/types/vault'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const files = [
      { path: 'Chapters/a.md', navigation: { title: 'First', position: 1 }, words: 2, frontmatter: '', body: 'Quiet night' },
      { path: 'Chapters/b.md', navigation: { title: 'Second', position: 2 }, words: 4,
        frontmatter: 'tags: [Car]\ncharacters: [Ada Lee, Ben]\nplaces: [Harbor]', body: '**door** slammed. door slammed.' },
    ]
    const requests: SearchRequest[] = []
    Object.assign(window, { isTauri: true, requests, __TAURI_INTERNALS__: {
      metadata: { currentWindow: { label: 'main' } }, transformCallback: () => 1,
      async invoke(command: string, args: {request: SearchRequest}) {
        if (command === 'restore_vault') return { name: 'Novel', files, resume_index: 0, wpm: 180 }
        if (command === 'editor_index') return { entities: [], skipped: [] }
        if (command === 'save_file') throw 'Save blocked'
        if (command === 'search_vault') {
          const r = args.request
          requests.push(r)
          if (r.query === 'offline') throw { message: 'Index unavailable', offset: null }
          if (r.query === 'slamed~') return [{ path: files[1].path, passages: [
            { ordinal: 0, text: 'slammed', ranges: [[0,7]], approximate: [0] },
            { ordinal: 1, text: 'slamed', ranges: [[0,6]], approximate: [] },
          ] }]
          if (r.query === 'slow') { await new Promise(resolve => setTimeout(resolve, 800)); return [] }
          if (r.query === 'tag:') throw { message: 'Enter a word or field value', offset: 4 }
          if (r.query === 'tag:Car') return [{ path: files[1].path, passages: [] }]
          if (r.scope === 'StoryBible/') return []
          return [{ path: files[1].path, passages: [{ ordinal: 0, text: 'door slammed. door slammed.', ranges: [[0,12],[14,26]], approximate: [] }] }]
        }
        return null
      },
    } })
  })
  await page.goto('/')
  await expect(page.locator('#preview .ProseMirror')).toBeFocused()
})

test('search from the keyboard, select a repeated phrase, and keep the query across tabs', async ({page}) => {
  const kb = page.keyboard
  await kb.press('ControlOrMeta+Shift+f')
  const input = page.getByLabel('Search vault', { exact: true })
  await expect(input).toBeFocused()
  await input.fill('slow')
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'requests').some((r: SearchRequest) => r.query === 'slow'))).toBe(true)
  const query = 'tag: Car AND “door slammed”'
  await input.fill(query)
  await expect(page.locator('.passage mark')).toHaveCount(2)
  await page.waitForTimeout(850)
  await expect(page.locator('.vault-search')).toContainText('2 matches in 1 file')
  await kb.press('ArrowDown')
  await kb.press('ArrowDown')
  await expect(page.locator('.passage').last()).toBeFocused()
  await kb.press('Enter')
  await expect(page.locator('#document-title')).toContainText('Second')
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('door slammed')
  expect(await page.evaluate(() => getSelection()?.anchorOffset)).toBe(10)
  await page.getByRole('button', { name: 'Explorer', exact: true }).click()
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await expect(input).toHaveValue(query)
  await page.getByLabel('Search scope').selectOption('StoryBible/')
  await expect(page.locator('.vault-search')).toContainText('No matches')
  await input.press('ControlOrMeta+a')
  await input.fill('tag:')
  await input.press('Escape')
  await expect(page.getByRole('alert')).toContainText('Enter a word')
  await page.getByRole('button', { name: 'Go to error at position 5' }).click()
  await expect(input).toBeFocused()
  await expect(input).toHaveJSProperty('selectionStart', 4)
})

test('split view reuses the matching pane and protects unsaved changes', async ({page}) => {
  await page.getByRole('button', {name:'Split view', exact:true}).click()
  await page.locator('#quick-results [title="Chapters/b.md"]').click()
  await expect(page.locator('#preview .ProseMirror')).toContainText('door')
  await page.locator('main[aria-label="Chapters/a.md"] .ProseMirror:visible').click()
  await page.keyboard.press('ControlOrMeta+Shift+f')
  const input = page.getByLabel('Search vault', {exact:true})
  await input.fill('door')
  await page.locator('.passage').first().click()
  await expect(page.locator('#document-title')).toContainText('Second')
  await expect(page.locator('.pane-title')).toHaveCount(2)
  await page.keyboard.type('new phrase')
  await expect.poll(() => page.evaluate(() => Reflect.get(window,'requests').at(-1)?.drafts[0]?.body)).toContain('new phrase')
  await input.fill('tag:Car')
  await page.locator('.file-match').click()
  await expect(page.locator('#file-status')).toContainText('Save blocked')
  await expect(page.locator('#preview .ProseMirror')).toContainText('new phrase')
})

test('palette quotes selected text and search controls reach the backend', async ({page}) => {
  const kb = page.keyboard
  await kb.press('ControlOrMeta+a')
  await kb.press('ControlOrMeta+Shift+p')
  await page.getByLabel('Search commands').fill('Search for selected text')
  await kb.press('Enter')
  const input = page.getByLabel('Search vault', {exact:true})
  await expect(input).toHaveValue('"Quiet night"')
  await input.press('ControlOrMeta+a')
  await input.fill('tag:')
  await expect(page.getByRole('option', {name:'Car'})).toBeVisible()
  await expect(input).toHaveAttribute('autocapitalize', 'off')
  await input.fill('slamed')
  for (const name of ['Match case','Whole words','Fuzzy']) await page.getByRole('button', {name, exact:true}).click()
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'requests').at(-1))).toMatchObject({
    query:'slamed', case_sensitive:true, whole_word:true, fuzzy:true,
  })
})

test('property pills support mouse and keyboard completion in a compound search', async ({page}) => {
  await page.keyboard.press('ControlOrMeta+Shift+f')
  const input = page.getByLabel('Search vault', {exact: true})
  await input.pressSequentially('tag:')
  await expect(page.locator('.query-caption')).toHaveText('tag values')
  await page.getByRole('option', {name:'Car'}).click()
  await expect(page.getByRole('button', { name: 'Edit tag:Car' })).toBeVisible()
  await expect(page.locator('.file-match')).toBeVisible()
  await input.pressSequentially(' AND character:')
  await expect(page.locator('#query-options [role=option]')).toHaveText(['Ada Lee','Ben'])
  await input.press('ArrowDown')
  await input.press('Enter')
  await expect(page.locator('.query-chip b')).toHaveText(['tag:', 'character:'])
  await expect(page.locator('.query-op')).toHaveText('AND')
  await input.press('ControlOrMeta+a')
  await expect(input).toHaveValue('tag:Car AND character:"Ada Lee"')
  await input.fill('"some tag: text" OR place:')
  await expect(page.locator('.query-caption')).toHaveText('place values')
  await expect(page.getByRole('option', {name:'Harbor'})).toBeVisible()
  await input.press('Escape')
  await expect(page.locator('#query-options')).toHaveCount(0)
  await expect(input).toBeFocused()
})

test('completion preserves following filters and ignores quoted prose', async ({ page }) => {
  await page.keyboard.press('ControlOrMeta+Shift+f')
  const input = page.getByLabel('Search vault', { exact: true })
  await input.fill('“a character')
  await expect(input).toHaveAttribute('aria-expanded', 'false')
  await input.fill('character: AND tag:Car')
  await input.evaluate(el => (el as HTMLInputElement).setSelectionRange(10, 10))
  await input.press('A')
  await input.press('ArrowDown')
  await expect(input).toHaveAttribute('aria-activedescendant', 'suggestion-0')
  await input.press('Enter')
  await expect(input).toHaveValue('character:"Ada Lee" AND tag:Car')
  await expect(input).toHaveJSProperty('selectionStart', 19)
  await expect(input).toBeFocused()
})

test('search recovers from index errors and lists exact hits before approximate hits', async ({ page }) => {
  await page.keyboard.press('ControlOrMeta+Shift+f')
  const input = page.getByLabel('Search vault', { exact: true })
  await input.fill('offline')
  await expect(page.locator('.vault-search [role=alert]')).toHaveText('Index unavailable')
  await input.fill('slamed~')
  await expect(page.locator('.passage mark')).toHaveText(['slamed', 'slammed'])
  await expect(page.locator('.passage').first()).not.toContainText('Approximate')
  await expect(page.locator('.passage').last()).toContainText('Approximate')
  await expect(page.locator('.vault-search [role=alert]')).toHaveCount(0)
})

test('rapid edits send the latest unsaved prose from both panes once per path', async ({ page }) => {
  await page.getByRole('button', {name:'Split view', exact:true}).click()
  await page.locator('#quick-results [title="Chapters/b.md"]').click()
  await expect(page.locator('#preview .ProseMirror')).toContainText('door')
  for (const [path, text] of [['a', 'New left'], ['b', 'New right']]) {
    await page.locator('main[aria-label="Chapters/' + path + '.md"] .ProseMirror:visible').click()
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.type(text)
  }
  await page.keyboard.press('ControlOrMeta+Shift+f')
  await page.getByLabel('Search vault', { exact: true }).fill('New')
  await expect.poll(() => page.evaluate(() => {
    const request: SearchRequest | undefined = Reflect.get(window, 'requests').at(-1)
    return request?.drafts.map(d => [d.path, d.body.trim()])
  })).toEqual([['Chapters/a.md', 'New left'], ['Chapters/b.md', 'New right']])
})

test('Tab completes a property and its value, then Backspace selects before removal', async ({ page }) => {
  await page.keyboard.press('ControlOrMeta+Shift+f')
  const input = page.getByLabel('Search vault', { exact: true })
  await input.pressSequentially('chara')
  await expect(page.locator('#query-options [role=option]').first()).toContainText('character:')
  await input.press('Tab')
  await expect(input).toHaveValue('character:')
  await input.pressSequentially('Ad')
  await input.press('Tab')
  await expect(page.locator('.query-chip')).toContainText('Ada Lee')
  await input.press('Backspace')
  await expect(page.locator('.query-chip')).toHaveAttribute('data-selected', 'true')
  await input.press('Backspace')
  await expect(page.locator('.query-chip')).toHaveCount(0)
  await expect(input).toHaveValue('')
  await expect(input).toBeFocused()
})

test('edit and remove filters while keeping plain text and neighboring terms', async ({ page }) => {
  await page.keyboard.press('ControlOrMeta+Shift+f')
  const input = page.getByLabel('Search vault', { exact: true })
  await input.fill('tag:Car AND character:Ben AND "door slammed"')
  await page.getByRole('button', { name: 'Edit character:Ben' }).click()
  await page.keyboard.type('Ad')
  await input.press('Tab')
  await expect(input).toHaveValue('tag:Car AND character:"Ada Lee" AND "door slammed"')
  await input.press('Enter')
  await page.getByRole('button', { name: 'Remove tag:Car' }).click()
  await input.press('ControlOrMeta+a')
  await expect(input).toHaveValue('character:"Ada Lee" AND "door slammed"')
  await expect(input).toHaveJSProperty('selectionStart', 0)
  await expect(input).toHaveJSProperty('selectionEnd', (await input.inputValue()).length)
})

test('property suggestions also offer literal prose and keep chips readable in narrow panes', async ({ page }) => {
  await page.keyboard.press('ControlOrMeta+Shift+f')
  const input = page.getByLabel('Search vault', { exact: true })
  await input.pressSequentially('cha')
  await page.getByRole('option', {name: 'Search for “cha”'}).click()
  await expect(input).toHaveValue('"cha"')
  await input.fill('tag:Car AND character:"Ada Lee" AND place:')
  const box = page.locator('.query-box')
  await expect(box.locator('.query-chip')).toHaveCount(2)
  await expect(page.getByRole('option', { name: 'Harbor' })).toBeVisible()
  await page.locator('body').evaluate(el => el.classList.add('dark'))
  await expect.poll(() => box.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
})
