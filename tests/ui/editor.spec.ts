import { expect, test } from './fixture'

test('draft counts, smart punctuation and theme survive reload', async ({ page }) => {
  await page.goto('/')
  const editor = page.locator('#writing .ProseMirror')
  await editor.click()
  await page.keyboard.type('"Hello" -- world...')
  await expect(editor).toHaveText('“Hello” — world…')
  await expect(page.locator('#count')).toHaveText('2 words')
  await page.locator('#more').click()
  await page.locator('#theme').click()
  await page.reload()
  await expect(editor).toHaveText('“Hello” — world…')
  await page.locator('#more').click()
  await expect(page.locator('#theme')).toContainText('Light mode')
})

test('Enter changes only the draft, from paragraph to break to chapter', async ({ page }) => {
  await page.goto('/')
  const editor = page.locator('#writing .ProseMirror')
  await editor.click()
  await page.keyboard.type('First')
  await page.keyboard.press('Enter')
  await expect(editor.locator('p')).toHaveCount(2)
  await page.keyboard.press('Enter')
  await expect(editor.locator('hr')).toHaveCount(1)
  await page.keyboard.press('Enter')
  await expect(editor.locator('hr')).toHaveCount(0)
  await expect(editor.locator('h1')).toHaveText('Chapter 2')
})

test('vault totals, cancellation and errors preserve the active workspace', async ({ page }) => {
  await page.addInitScript(() => {
    let calls = 0
    Object.assign(window, { isTauri: true, __TAURI_INTERNALS__: {
      metadata: { currentWindow: { label: 'main' } },
      transformCallback: () => 1,
      async invoke(command: string, args: { index: number, body: string }) {
        if (command === 'restore_vault') return null
        if (command === 'plugin:event|listen') return 1
        if (command === 'refresh_file') return null
        if (command === 'save_file') {
          if (args.index === 0) throw 'File changed on disk'
          if (args.index !== 1 || !args.body.includes('Today')) throw 'Wrong file or body'
          return 6
        }
        if (command !== 'open_vault') throw Error(command)
        if (++calls === 1) return null
        if (calls === 3) throw 'Invalid YAML'
        return { name: 'Novel', files: [
          { navigation: {}, path: 'Chapters/a.md', words: 0, body: '' },
          { navigation: {}, path: 'Chapters/b.md', words: 5, body: 'The **light** crossed the lake.' },
        ] }
      },
    } })
  })
  await page.goto('/')
  await page.locator('#welcome').getByText('Open vault…').click()
  await expect(page.locator('#welcome')).toBeVisible()
  await expect(page.locator('dialog[aria-labelledby=vault-title]')).toBeHidden()
  await page.keyboard.press('ControlOrMeta+o')
  await expect(page.locator('#total')).toHaveText('Novel · 5 words')
  await expect(page.locator('#quick-results .quick-detail')).toHaveText(['0 words', '5 words'])
  await page.locator('#quick-results [title="Chapters/b.md"]').click()
  const preview = page.locator('#preview .ProseMirror')
  await expect(preview).toHaveAttribute('contenteditable', 'true')
  await expect(preview.locator('strong')).toHaveText('light')
  await expect(page.locator('footer #count')).toHaveText('5 words')
  await expect(preview).toBeFocused()
  await page.keyboard.press('End')
  await page.keyboard.type(' Today')
  await expect(page.locator('#file-status')).toHaveText('Unsaved changes')
  await page.keyboard.press('Control+s')
  await expect(page.locator('#file-status')).toHaveText('Saved')
  await expect(page.locator('#count')).toHaveText('6 words')
  await page.keyboard.press('ControlOrMeta+p')
  await expect(page.locator('#total')).toHaveText('Novel · 6 words')
  await page.locator('#quick-results [title="Chapters/a.md"]').click()
  await expect(page.locator('#count')).toHaveText('0 words')
  await expect(preview).toBeFocused()
  await page.keyboard.type('Keep my edits')
  await page.keyboard.press('ControlOrMeta+o')
  await expect(page.locator('#file-status')).toContainText('File changed')
  await expect(preview).toHaveText('Keep my edits')
  page.once('dialog', dialog => dialog.accept())
  await page.getByText('Discard edits').click()
  await expect(page.locator('#vault-empty')).toBeVisible()
  await page.locator('#more').click()
  await page.locator('#open').click()
  await expect(page.locator('#total')).toHaveText('Invalid YAML')
  await expect(page.locator('#quick-results .quick-detail')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.locator('#vault-empty')).toContainText('Novel')
})

test('writing fades the bars and pointer movement reveals the menu', async ({page}) => {
  await page.goto('/')
  const editor = page.locator('#writing .ProseMirror')
  await expect(editor).toBeFocused()
  await page.mouse.move(320, 240)
  await page.keyboard.type('Prose')
  await expect(page.locator('#writer-header')).toHaveCSS('opacity', '0.32')
  await expect(page.locator('footer')).toHaveCSS('opacity', '0.32')
  await expect(page.locator('#reading-time')).toHaveText('1 min read')
  await page.mouse.move(380, 260)
  await expect(page.locator('#writer-header')).toHaveCSS('opacity', '1')
  await page.getByRole('button', {name:'More actions'}).click()
  await expect(page.locator('#commands')).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(page.locator('#theme')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.locator('#actions')).toBeHidden()
})

test('focus isolates prose and follows the caret without editing the draft', async ({ page }) => {
  await page.goto('/')
  const editor = page.locator('#writing .ProseMirror')
  await editor.click()
  await page.keyboard.insertText('Opening.')
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('First. Second.')
  await page.locator('#more').click()
  await page.locator('#focus').click()
  await expect(page.locator('#writer-header')).toBeHidden()
  await expect(page.locator('footer')).toBeHidden()
  const mode = page.getByRole('combobox', { name: 'Highlight' })
  const dimmed = () => page.evaluate(() =>
    Array.from(CSS.highlights.get('unfocused') ?? [], range => range.toString()).join(''))
  await mode.selectOption('sentence')
  await expect.poll(dimmed).toBe('Opening.First. ')
  await expect(editor).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect.poll(dimmed).toBe('First. Second.')
  await editor.locator('p').last().click()
  await mode.selectOption('paragraph')
  await expect.poll(dimmed).toBe('Opening.')
  await mode.selectOption('line')
  await page.keyboard.press('End')
  await page.keyboard.insertText(' more'.repeat(100))
  await expect.poll(dimmed).toContain('Opening.First. Second. more')
  await mode.selectOption('none')
  await expect.poll(dimmed).toBe('')
  await page.keyboard.press('Escape')
  await expect(page.locator('#writer-header')).toBeVisible()
  await expect(editor).toHaveText('Opening.First. Second.' + ' more'.repeat(100))
})

test('chapter openings use regular body type with and without a heading', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('threadmark.draft', 'Opening.\n\n# Chapter Two\n\n“Hello,” she said.'))
  await page.goto('/')
  const paragraphs = page.locator('#writing .ProseMirror > p')
  await expect(paragraphs).toHaveCount(2)
  async function checkOpenings() {
    for (const paragraph of await paragraphs.all()) {
      const first = await paragraph.evaluate(p => {
        const style = getComputedStyle(p, '::first-letter')
        return { size: style.fontSize, float: style.cssFloat }
      })
      await expect(paragraph).toHaveCSS('font-size', first.size)
      expect(first.float).toBe('none')
    }
  }
  await checkOpenings()
  await page.keyboard.press('Control+Shift+j')
  await page.getByRole('combobox', { name: 'Highlight' }).selectOption('sentence')
  await checkOpenings()
})

test('focus mode hides the floating paragraph handle until exit', async ({ page }) => {
  await page.goto('/')
  const paragraph = page.locator('#writing .ProseMirror p').first()
  await paragraph.click()
  await page.keyboard.insertText('Writing without distractions.')
  const handle = page.locator('#writing .milkdown-block-handle')
  await paragraph.hover()
  await expect(handle).toBeVisible()
  await page.keyboard.press('Control+Shift+j')
  await paragraph.hover()
  await expect(handle).toBeHidden()
  await page.keyboard.press('Escape')
  await paragraph.hover()
  await expect(handle).toBeVisible()
})

test('a failed startup module leaves a working reload link', async ({ page }) => {
  await page.route('**/src/main.tsx*', route => route.abort(), { times: 1 })
  await page.goto('/')
  await expect(page.locator('#startup')).toContainText('Threadmark could not start')
  await page.getByRole('link', { name: 'Reload Threadmark' }).click()
  await expect(page.locator('#writing .ProseMirror')).toBeVisible()
  await expect(page.locator('#startup')).toBeHidden()
})

test('story beats persist between paragraphs and can be edited', async ({ page }) => {
  await page.goto('/')
  const editor = page.locator('#writing .ProseMirror')
  await editor.click()
  await page.keyboard.type('Before')
  await page.keyboard.press('Enter')
  await page.keyboard.type('/beat')
  await page.getByText('Story Beat', { exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  await page.keyboard.type('Midpoint')
  await page.getByLabel('Note', { exact: true }).fill('Reveal')
  await page.keyboard.press('Enter')
  await page.keyboard.type('After')
  const beat = editor.locator('[data-beat]')
  await expect(beat).toHaveText('Midpoint | Reveal')
  await beat.getByRole('button', {name: /Minimize beat/}).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const after = await editor.locator('p').last().boundingBox()
  const icon = await beat.boundingBox()
  expect(icon!.x).toBeGreaterThan(after!.x + after!.width)
  await beat.getByRole('button', {name: /Expand beat/}).click()
  await expect(beat).toHaveText('Midpoint | Reveal')
  await expect.poll(() => page.evaluate(() => localStorage.getItem('threadmark.draft'))).toContain('<!-- beat: Midpoint | Reveal -->')
  await page.reload()
  await expect(editor.locator('p + [data-beat] + p')).toHaveText('After')
  await beat.click()
  await page.getByLabel('Note', { exact: true }).fill('')
  await page.keyboard.press('Enter')
  await expect(beat).toHaveText('Midpoint')
})

test('focus temporarily hides story annotations and selection tools', async ({page}) => {
  const text = 'First\n\n<!-- beat: Reveal -->\n\n<!-- note: Revise -->\n\n<!-- scene: Dawn -->\n\nLast'
  await page.addInitScript(value => localStorage.setItem('threadmark.draft', value), text)
  await page.goto('/')
  const editor = page.locator('#writing .ProseMirror')
  const markers = editor.locator('[data-beat], [data-note], [data-scene]')
  await expect(markers).toHaveCount(3)
  await editor.locator('p').first().dblclick()
  await expect(page.getByRole('button', {name:'Bold'})).toBeVisible()
  await page.keyboard.press('ControlOrMeta+Shift+j')
  await expect(page.locator('#focus-controls')).toBeVisible()
  await expect(page.locator('.milkdown-toolbar')).toBeHidden()
  for (const marker of await markers.all()) await expect(marker).toBeHidden()
  await page.keyboard.press('Escape')
  for (const marker of await markers.all()) await expect(marker).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('threadmark.draft'))).toBe(text)
})
