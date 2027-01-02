import { expect, test } from './fixture'
import type { SearchRequest } from '../../src/types/vault'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    // Chapter positions deliberately conflict with alphabetical path order.
    const files = [
      {
        path: 'Chapters/z.md',
        navigation: { title: 'First', position: 1 },
        words: 2,
        frontmatter: 'title: First\ntags: [Car, Train]',
        body: sessionStorage.getItem('savedChapter') ?? 'Quiet night',
      },
      {
        path: 'Chapters/b.md',
        navigation: { title: 'Second', position: 2 },
        words: 4,
        frontmatter: 'tags: [Car]\ncharacters: [Ada Lee, Ben]\nplaces: [Harbor]',
        body: '**door** slammed. door slammed.',
      },
    ]
    const requests: SearchRequest[] = []
    Object.assign(window, {
      isTauri: true,
      requests,
      __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener() {} },
      __TAURI_INTERNALS__: {
        metadata: { currentWindow: { label: 'main' } },
        transformCallback: () => 1,
        async invoke(command: string, args: { request: SearchRequest; index: number; body: string }) {
          if (command === 'restore_vault') return { name: 'Novel', files, resume_index: 0, wpm: 180 }
          if (command === 'open_vault')
            return {
              name: 'Sequel',
              resume_index: 0,
              wpm: 180,
              files: [
                {
                  ...files[0],
                  frontmatter: 'tags: [Ship]',
                  body: 'Ocean crossing',
                  navigation: { title: 'Voyage', position: 1 },
                },
              ],
            }
          if (command === 'editor_index') return { entities: [], skipped: [] }
          if (command === 'save_file') {
            if (args.index !== 0 || args.body.trim() !== 'Saved sunrise') throw 'Save blocked'
            sessionStorage.setItem('savedChapter', args.body)
            return { body: args.body, words: 2 }
          }
          if (command === 'search_vault') {
            const r = args.request
            requests.push(r)
            if (r.query === 'sunrise') {
              const text = (
                r.drafts.find((d) => d.path === files[0].path)?.body ??
                sessionStorage.getItem('savedChapter') ??
                ''
              ).trim()
              return text === 'Saved sunrise'
                ? [
                    {
                      path: files[0].path,
                      passages: [{ ordinal: 0, text, ranges: [[6, 13]], approximate: [] }],
                    },
                  ]
                : []
            }
            if (r.query === 'ordered')
              return [
                {
                  path: files[1].path,
                  passages: [
                    {
                      ordinal: 0,
                      text: 'door slammed. door slammed.',
                      ranges: [
                        [0, 12],
                        [14, 26],
                      ],
                      approximate: [],
                    },
                  ],
                },
                {
                  path: files[0].path,
                  passages: [{ ordinal: 0, text: 'Quiet night', ranges: [[0, 5]], approximate: [] }],
                },
              ]
            if (r.query === 'pending') {
              await new Promise<void>((resolve) =>
                window.addEventListener('release-search', () => resolve(), { once: true }),
              )
              return [
                {
                  path: files[0].path,
                  passages: [{ ordinal: 0, text: 'Quiet night', ranges: [[0, 5]], approximate: [] }],
                },
              ]
            }
            if (r.query === 'offline') throw { message: 'Index unavailable', offset: null }
            if (r.query === 'slamed~')
              return [
                {
                  path: files[1].path,
                  passages: [
                    { ordinal: 0, text: 'slammed', ranges: [[0, 7]], approximate: [0] },
                    { ordinal: 1, text: 'slamed', ranges: [[0, 6]], approximate: [] },
                  ],
                },
              ]
            if (r.query === 'slow') {
              await new Promise((resolve) => setTimeout(resolve, 800))
              return []
            }
            if (r.query === 'tag:') throw { message: 'Enter a word or field value', offset: 4 }
            if (r.query === 'tag:Car') return [{ path: files[1].path, passages: [] }]
            if (r.scope === 'StoryBible/') return []
            return [
              {
                path: files[1].path,
                passages: [
                  {
                    ordinal: 0,
                    text: 'door slammed. door slammed.',
                    ranges: [
                      [0, 12],
                      [14, 26],
                    ],
                    approximate: [],
                  },
                ],
              },
            ]
          }
          return null
        },
      },
    })
  })
  await page.goto('/')
  await expect(page.locator('#preview .ProseMirror')).toBeFocused()
})

test('search from the keyboard, select a repeated phrase, and keep the query across tabs', async ({
  page,
}) => {
  const kb = page.keyboard
  await kb.press('ControlOrMeta+Shift+f')
  const input = page.getByLabel('Search vault', { exact: true })
  await expect(input).toBeFocused()
  await input.fill('slow')
  await expect
    .poll(() =>
      page.evaluate(() => Reflect.get(window, 'requests').some((r: SearchRequest) => r.query === 'slow')),
    )
    .toBe(true)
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

test('split view reuses the matching pane and protects unsaved changes', async ({ page }) => {
  await page.getByRole('button', { name: 'Split view', exact: true }).click()
  await page.locator('#quick-results [title="Chapters/b.md"]').click()
  await expect(page.locator('#preview .ProseMirror')).toContainText('door')
  await page.locator('main[aria-label="Chapters/z.md"] .ProseMirror:visible').click()
  await page.keyboard.press('ControlOrMeta+Shift+f')
  const input = page.getByLabel('Search vault', { exact: true })
  await input.fill('door')
  await page.locator('.passage').first().click()
  await expect(page.locator('#document-title')).toContainText('Second')
  await expect(page.locator('.pane-title')).toHaveCount(2)
  await page.keyboard.type('new phrase')
  await expect
    .poll(() => page.evaluate(() => Reflect.get(window, 'requests').at(-1)?.drafts[0]?.body))
    .toContain('new phrase')
  await input.fill('tag:Car')
  await page.locator('.file-match').click()
  await expect(page.locator('#file-status')).toContainText('Save blocked')
  await expect(page.locator('#preview .ProseMirror')).toContainText('new phrase')
})

test('palette quotes selected text and search controls reach the backend', async ({ page }) => {
  const kb = page.keyboard
  await kb.press('ControlOrMeta+a')
  await kb.press('ControlOrMeta+Shift+p')
  await page.getByLabel('Search commands').fill('Search for selected text')
  await kb.press('Enter')
  const input = page.getByLabel('Search vault', { exact: true })
  await expect(input).toHaveValue('"Quiet night"')
  await input.press('ControlOrMeta+a')
  await input.fill('tag:')
  await expect(page.getByRole('option', { name: 'Car' })).toBeVisible()
  await expect(input).toHaveAttribute('autocapitalize', 'off')
  await input.fill('slamed')
  for (const name of ['Match case', 'Whole words', 'Fuzzy'])
    await page.getByRole('button', { name, exact: true }).click()
  await expect
    .poll(() => page.evaluate(() => Reflect.get(window, 'requests').at(-1)))
    .toMatchObject({
      query: 'slamed',
      case_sensitive: true,
      whole_word: true,
      fuzzy: true,
    })
})

test('property pills support mouse and keyboard completion in a compound search', async ({ page }) => {
  await page.keyboard.press('ControlOrMeta+Shift+f')
  const input = page.getByLabel('Search vault', { exact: true })
  await input.pressSequentially('tag:')
  await expect(page.locator('.query-caption')).toHaveText('tag values')
  await page.getByRole('option', { name: 'Car' }).click()
  await expect(page.getByRole('button', { name: 'Edit tag:Car' })).toBeVisible()
  await expect(page.locator('.file-match')).toBeVisible()
  await input.pressSequentially(' AND character:')
  await expect(page.locator('#query-options [role=option]')).toHaveText(['Ada Lee', 'Ben'])
  await input.press('ArrowDown')
  await input.press('Enter')
  await expect(page.locator('.query-chip b')).toHaveText(['tag:', 'character:'])
  await expect(page.locator('.query-op')).toHaveText('AND')
  await input.press('ControlOrMeta+a')
  await expect(input).toHaveValue('tag:Car AND character:"Ada Lee"')
  await input.fill('"some tag: text" OR place:')
  await expect(page.locator('.query-caption')).toHaveText('place values')
  await expect(page.getByRole('option', { name: 'Harbor' })).toBeVisible()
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
  await input.evaluate((el) => (el as HTMLInputElement).setSelectionRange(10, 10))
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
  await page.getByRole('button', { name: 'Split view', exact: true }).click()
  await page.locator('#quick-results [title="Chapters/b.md"]').click()
  await expect(page.locator('#preview .ProseMirror')).toContainText('door')
  for (const [path, text] of [
    ['z', 'New left'],
    ['b', 'New right'],
  ]) {
    await page.locator('main[aria-label="Chapters/' + path + '.md"] .ProseMirror:visible').click()
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.type(text)
  }
  await page.keyboard.press('ControlOrMeta+Shift+f')
  await page.getByLabel('Search vault', { exact: true }).fill('New')
  await expect
    .poll(() =>
      page.evaluate(() => {
        const request: SearchRequest | undefined = Reflect.get(window, 'requests').at(-1)
        return request?.drafts.map((d) => [d.path, d.body.trim()])
      }),
    )
    .toEqual([
      ['Chapters/z.md', 'New left'],
      ['Chapters/b.md', 'New right'],
    ])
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

test('property suggestions also offer literal prose and keep chips readable in narrow panes', async ({
  page,
}) => {
  await page.keyboard.press('ControlOrMeta+Shift+f')
  const input = page.getByLabel('Search vault', { exact: true })
  await input.pressSequentially('cha')
  await page.getByRole('option', { name: 'Search for “cha”' }).click()
  await expect(input).toHaveValue('"cha"')
  await input.fill('tag:Car AND character:"Ada Lee" AND place:')
  const box = page.locator('.query-box')
  await expect(box.locator('.query-chip')).toHaveCount(2)
  await expect(page.getByRole('option', { name: 'Harbor' })).toBeVisible()
  await page.locator('body').evaluate((el) => el.classList.add('dark'))
  await expect.poll(() => box.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
})

test('saved search hits replace live drafts and survive reloading the vault', async ({ page }) => {
  const kb = page.keyboard
  const input = page.getByLabel('Search vault', { exact: true })
  const latest = () => page.evaluate(() => Reflect.get(window, 'requests').at(-1) as SearchRequest)
  await kb.press('ControlOrMeta+a')
  await kb.type('Saved sunrise')
  await kb.press('ControlOrMeta+Shift+f')
  await input.fill('sunrise')
  await expect(page.locator('.passage mark')).toHaveText(['sunrise'])
  expect((await latest()).drafts.map((d) => d.path)).toEqual(['Chapters/z.md'])
  await kb.press('ControlOrMeta+s')
  await expect.poll(async () => (await latest()).drafts).toEqual([])
  await expect(page.locator('.passage mark')).toHaveText(['sunrise'])
  await page.reload()
  await expect(page.locator('#preview .ProseMirror')).toHaveText('Saved sunrise')
  await kb.press('ControlOrMeta+Shift+f')
  await input.fill('sunrise')
  await expect(page.locator('.passage mark')).toHaveText(['sunrise'])
  expect((await latest()).drafts).toEqual([])
})

test('search groups follow chapter positions and navigate formatted and repeated hits in both panes', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Split view', exact: true }).click()
  await page.locator('#quick-results [title="Chapters/b.md"]').click()
  await expect(page.locator('#preview .ProseMirror')).toContainText('door')
  await page.keyboard.press('ControlOrMeta+Shift+f')
  await page.getByLabel('Search vault', { exact: true }).fill('ordered')
  await expect(page.locator('.search-results summary')).toHaveText(['First (1)', 'Second (2)'])
  const hits = page.locator('.passage')
  for (const [i, title, text] of [
    [0, 'First', 'Quiet'],
    [1, 'Second', 'door slammed'],
    [2, 'Second', 'door slammed'],
  ] as const) {
    await hits.nth(i).click()
    await expect(page.locator('#document-title')).toContainText(title)
    await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe(text)
    if (i === 2) await expect.poll(() => page.evaluate(() => getSelection()?.anchorOffset)).toBe(10)
  }
  await expect(page.locator('.pane-title')).toHaveCount(2)
})

test('autocomplete deduplicates values and tracks unsaved property edits', async ({ page }) => {
  const kb = page.keyboard
  await kb.press('ControlOrMeta+Shift+Backslash')
  const title = page.locator('#properties').getByLabel('Title', { exact: true })
  await title.fill('Morning mist')
  await kb.press('ControlOrMeta+Shift+f')
  const input = page.getByLabel('Search vault', { exact: true })
  await input.fill('tag:')
  const options = page.locator('#query-options [role=option]')
  await expect(options).toHaveText(['Car', 'Train'])
  await input.fill('title:')
  await expect(options).toHaveText(['Morning mist'])
  await input.press('Tab')
  await expect
    .poll(() => page.evaluate(() => Reflect.get(window, 'requests').at(-1)?.query))
    .toBe('title:"Morning mist"')
  await expect
    .poll(() => page.evaluate(() => Reflect.get(window, 'requests').at(-1)?.drafts[0]?.frontmatter))
    .toContain('Morning mist')
})

test('switching vaults clears suggestions and ignores late results for the same path', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  const kb = page.keyboard
  const input = page.getByLabel('Search vault', { exact: true })
  await kb.press('ControlOrMeta+Shift+f')
  await input.fill('tag:')
  await expect(page.locator('#query-options [role=option]')).toHaveText(['Car', 'Train'])
  await input.fill('pending')
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'requests').at(-1)?.query)).toBe('pending')
  await kb.press('ControlOrMeta+o')
  await page.locator('nav').getByText('Voyage').click()
  await expect(page.locator('#preview .ProseMirror')).toHaveText('Ocean crossing')
  await kb.press('ControlOrMeta+Shift+f')
  await expect(input).toHaveValue('')
  await input.fill('tag:')
  await expect(page.locator('#query-options [role=option]')).toHaveText(['Ship'])
  await input.fill('sunrise')
  await expect(page.locator('.vault-search')).toContainText('No matches')
  await page.evaluate(async () => {
    window.dispatchEvent(new Event('release-search'))
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  })
  await expect(page.locator('.vault-search')).toContainText('No matches')
  await expect(page.locator('.passage')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('Find follows the active split, seeds from selection and wraps across formatting', async ({ page }) => {
  const kb = page.keyboard
  await page.getByRole('button', { name: 'Split view', exact: true }).click()
  await page.locator('#quick-results [title="Chapters/b.md"]').click()
  const editor = page.locator('#preview .ProseMirror')
  await expect(editor).toContainText('door')
  await editor.locator('strong').dblclick()
  await kb.press('ControlOrMeta+f')
  const bar = page.getByRole('search', { name: 'Find in document' })
  const input = bar.getByLabel('Find text')
  await expect(input).toBeFocused()
  await expect(input).toHaveValue(/door/)
  await input.fill('door slammed')
  const count = bar.getByRole('status')
  await expect(count).toHaveText('1 of 2')
  await expect(editor.locator('strong .find-hit, .find-hit strong')).toHaveCount(1)
  await kb.press('Shift+Enter')
  await expect(count).toHaveText('2 of 2')
  await kb.press('Enter')
  await expect(count).toHaveText('1 of 2')
  await page.locator('main[aria-label="Chapters/z.md"] .ProseMirror:visible').click()
  await expect(bar).toBeHidden()
  await expect(page.locator('.find-hit')).toHaveCount(0)
  await kb.press('ControlOrMeta+f')
  await input.fill('Quiet')
  await expect(count).toHaveText('1 of 1')
  await expect(editor.locator('.find-current')).toHaveText('Quiet')
  await kb.press('Escape')
  await expect(editor).toBeFocused()
  await expect(page.locator('.find-hit')).toHaveCount(0)
})

test('Find searches live Unicode prose, literal syntax and labels with independent options', async ({
  page,
}) => {
  const kb = page.keyboard
  const editor = page.locator('#preview .ProseMirror')
  await kb.press('ControlOrMeta+a')
  await kb.insertText('🌙 Café café cafés [[Secret|Ada Lee]] tag:Car AND door slammed')
  await kb.press('ControlOrMeta+f')
  const bar = page.getByRole('search', { name: 'Find in document' })
  const input = bar.getByLabel('Find text')
  const count = bar.getByRole('status')
  await input.fill('Café')
  await expect(count).toHaveText('1 of 3')
  await bar.getByLabel('Whole words').click()
  await expect(count).toHaveText('1 of 2')
  await bar.getByLabel('Match case').click()
  await expect(count).toHaveText('1 of 1')
  await input.fill('Secret')
  await expect(count).toHaveText('No matches')
  await input.fill('Ada Lee')
  await expect(editor.locator('.find-current')).toHaveText('Ada Lee')
  await input.fill('tag:Car AND')
  await expect(count).toHaveText('1 of 1')
  await input.fill('door slamed')
  await expect(count).toHaveText('No matches')
  await bar.getByLabel('Fuzzy').click()
  await expect(editor.locator('.find-current')).toHaveText('door slammed')
  await editor.click()
  await kb.press('ControlOrMeta+a')
  await kb.insertText('door slamed and door slammed')
  await expect(count).toHaveText('1 of 2')
  await kb.press('Escape')
  await expect(bar).toBeHidden()
  await expect(editor).toBeFocused()
  expect(await page.evaluate(() => Reflect.get(window, 'requests'))).toEqual([])
})
