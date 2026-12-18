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

test('vault totals, cancellation and errors leave draft intact', async ({ page }) => {
  await page.addInitScript(() => {
    let calls = 0
    Object.assign(window, { isTauri: true, __TAURI_INTERNALS__: {
      metadata: { currentWindow: { label: 'main' } },
      transformCallback: () => 1,
      async invoke(command: string, args: { index: number, body: string }) {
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
  const editor = page.locator('#writing .ProseMirror')
  await editor.click()
  await page.keyboard.type('Keep this')
  await page.locator('#more').click()
  await page.locator('#open').click()
  await expect(page.locator('dialog[aria-labelledby=vault-title]')).toBeHidden()
  await page.keyboard.press('ControlOrMeta+o')
  await expect(page.locator('#total')).toHaveText('Novel · 5 words')
  await expect(page.locator('dd')).toHaveText(['0 words', '5 words'])
  await page.getByText('Chapters/b.md').click()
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
  await page.getByText('Chapters/a.md').click()
  await expect(page.locator('#count')).toHaveText('0 words')
  await expect(preview).toBeFocused()
  await page.keyboard.type('Keep my edits')
  await page.locator('#more').click()
  await page.locator('#draft').click()
  await expect(page.locator('#file-status')).toContainText('File changed')
  await expect(preview).toHaveText('Keep my edits')
  page.once('dialog', dialog => dialog.accept())
  await page.getByText('Discard edits').click()
  await expect(page.locator('#count')).toHaveText('2 words')
  await page.locator('#more').click()
  await page.locator('#open').click()
  await expect(page.locator('#total')).toHaveText('Invalid YAML')
  await expect(page.locator('dd')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(editor).toHaveText('Keep this')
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
