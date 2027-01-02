import { expect, test } from './fixture'

test('keyboard formatting, history and block shortcuts', async ({ page }) => {
  await page.goto('/')
  const editor = page.locator('#writing .ProseMirror')
  await expect(editor).toBeFocused()
  const kb = page.keyboard
  await kb.type('Hello')
  await kb.press('ControlOrMeta+a')
  for (const [key, tag] of [
    ['b', 'strong'],
    ['i', 'em'],
    ['e', 'code'],
  ]) {
    await kb.press('ControlOrMeta+' + key)
    await expect(editor.locator(tag)).toHaveText('Hello')
    await kb.press('ControlOrMeta+' + key)
    await expect(editor.locator(tag)).toHaveCount(0)
  }
  await kb.press('ControlOrMeta+Alt+1')
  await expect(editor.locator('h1')).toHaveText('Hello')
  await kb.press('ControlOrMeta+Alt+0')
  await expect(editor.locator('p')).toHaveText('Hello')
  await kb.press('ControlOrMeta+z')
  await expect(editor.locator('h1')).toHaveText('Hello')
  await kb.press('ControlOrMeta+Shift+z')
  await expect(editor.locator('p')).toHaveText('Hello')
})

test('theme shortcut keeps focus and slash opens the block menu', async ({ page }) => {
  await page.goto('/')
  const editor = page.locator('#writing .ProseMirror')
  await expect(editor).toBeFocused()
  await page.keyboard.press('ControlOrMeta+Shift+d')
  await expect(page.locator('body')).toHaveClass('dark')
  await expect(editor).toBeFocused()
  await page.keyboard.type('/')
  await expect(page.getByText('Heading 1', { exact: true }).first()).toBeVisible()
  await expect(page.getByText('Scene break', { exact: true })).toBeVisible()
  await expect(page.getByText(/^(Table|Heading [4-6])$/)).toHaveCount(0)
  await expect(page.getByText('Code', { exact: true })).toHaveCount(0)
  await expect(page.getByText('Math', { exact: true })).toHaveCount(0)
})

test('palette filters, navigates, formats a selection and restores focus', async ({ page }) => {
  await page.goto('/')
  const editor = page.locator('#writing .ProseMirror')
  await expect(editor).toBeFocused()
  const kb = page.keyboard
  await kb.type('Hello')
  await kb.press('ControlOrMeta+a')
  await kb.press('ControlOrMeta+Shift+p')
  const input = page.getByRole('combobox')
  await expect(input).toBeFocused()
  await kb.type('tgbl')
  await expect(page.getByRole('option').first()).toContainText('Toggle bold')
  await kb.press('Enter')
  await expect(editor.locator('strong')).toHaveText('Hello')
  await expect(editor).toBeFocused()
  await page.getByRole('button', { name: 'More actions' }).click()
  await expect(page.locator('#commands')).toBeFocused()
  await kb.press('ArrowDown')
  await expect(page.locator('#find')).toBeFocused()
  await kb.press('ArrowDown')
  await expect(page.locator('#save')).toBeFocused()
  await kb.press('Home')
  await kb.press('Enter')
  await kb.type('insert')
  await kb.press('ArrowDown')
  await expect(page.getByRole('option', { selected: true })).toContainText('chapter')
  await kb.press('ArrowUp')
  await expect(page.getByRole('option', { selected: true })).toContainText('scene')
  await kb.press('Escape')
  await expect(editor).toBeFocused()
})

test('palette inserts manuscript breaks and shows shortcut help', async ({ page }) => {
  await page.goto('/')
  const editor = page.locator('#writing .ProseMirror')
  await expect(editor).toBeFocused()
  const kb = page.keyboard
  await kb.type('First')
  for (const query of ['scene', 'chapter', 'shortcuts']) {
    await kb.press('ControlOrMeta+Shift+p')
    await kb.type(query)
    await kb.press('Enter')
    if (query === 'scene') await kb.type('Second')
    if (query === 'chapter') await kb.type('Third')
  }
  await expect(page.getByRole('option').first()).toContainText('Command palette')
  await kb.press('Escape')
  await expect(editor.locator('hr')).toHaveCount(1)
  await expect(editor.locator('h1')).toHaveText('Chapter 2')
  await expect(editor.locator('p')).toHaveText(['First', 'Second', 'Third'])
})

test('scene command splits prose at the caret without losing text', async ({ page }) => {
  await page.goto('/')
  const editor = page.locator('#writing .ProseMirror')
  await expect(editor).toBeFocused()
  await page.keyboard.type('AB')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ControlOrMeta+Shift+p')
  await page.keyboard.type('scene')
  await page.keyboard.press('Enter')
  await page.keyboard.type('C')
  await expect(editor.locator('p')).toHaveText(['A', 'CB'])
})

test('block markers and pasted fences stay prose', async ({ page }) => {
  await page.goto('/')
  const editor = page.locator('#writing .ProseMirror')
  await expect(editor).toBeFocused()
  await page.keyboard.press('ControlOrMeta+Alt+c')
  for (const marker of ['```js ', '$$ ']) {
    await page.keyboard.type(marker)
    await expect(editor.locator('p').last()).toHaveText(marker.trim())
    await page.keyboard.press('Enter')
  }
  await editor.evaluate((element) => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', '**Before**\n\n```\nexample\n```')
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
  })
  await expect(editor.locator('strong')).toHaveText('Before')
  await expect(editor.locator('p')).toContainText(['example'])
  await expect(editor.locator('.milkdown-code-block, pre')).toHaveCount(0)
})

test('existing code and math blocks still load', async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem('threadmark.draft', '```js\nexample\n```\n\n$$\nx+y\n$$'),
  )
  await page.goto('/')
  await expect(page.locator('#writing pre')).toHaveText('example')
  await expect(page.locator('#writing p')).toContainText('x+y')
})

test('typography persists without changing the draft', async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('threadmark.draft')) localStorage.setItem('threadmark.draft', '_Unchanged_')
  })
  await page.goto('/')
  const paragraph = page.locator('#writing .ProseMirror > p').first()
  await page.getByRole('button', { name: 'Writing appearance' }).click()
  await page.getByLabel('Font family').selectOption('Monospace')
  for (const name of ['Font size', 'Line height', 'Line width'])
    await page.getByRole('slider', { name }).press('End')
  await expect(paragraph).toHaveCSS('font-size', '24px')
  await page.reload()
  await expect(paragraph).toHaveCSS('line-height', '48px')
  await expect(paragraph).toHaveCSS('font-family', /monospace/)
  await expect(page.locator('#writing .ProseMirror')).toHaveCSS('--threadmark-line-width', '80ch')
  expect(await page.evaluate(() => localStorage.getItem('threadmark.draft'))).toBe('_Unchanged_')
})

test('selection toolbar and revision shortcuts use Markdown', async ({ page }) => {
  await page.goto('/')
  const editor = page.locator('#writing .ProseMirror')
  await expect(editor).toBeFocused()
  await page.keyboard.type('Revision')
  await page.keyboard.press('Shift+Home')
  const toolbar = page.locator('.milkdown-toolbar')
  for (const name of ['Bold', 'Italic', 'Strikethrough', 'Link'])
    await expect(toolbar.getByRole('button', { name })).toBeVisible()
  await expect(toolbar.getByRole('button')).toHaveCount(4)
  await page.keyboard.press('ControlOrMeta+Shift+x')
  await page.keyboard.press('ControlOrMeta+Shift+Period')
  await expect(editor.locator('blockquote del')).toHaveText('Revision')
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('threadmark.draft')))
    .toMatch(/^> ~~Revision~~\s*$/)
})

test('editing a paragraph preserves neighboring Markdown verbatim', async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem('threadmark.draft', '## Opening\n\n_Unchanged_   text\n\nLast paragraph'),
  )
  await page.goto('/')
  await page.locator('#writing p').last().click()
  await page.keyboard.press('End')
  await page.keyboard.type(' revised')
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('threadmark.draft')))
    .toBe('## Opening\n\n_Unchanged_   text\n\nLast paragraph revised')
})

test('draft commands group writing preferences and omit vault-only actions', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('#writing .ProseMirror')).toBeFocused()
  await page.keyboard.press('ControlOrMeta+Shift+p')
  await expect(page.locator('#command-typewriter .category')).toHaveText('View')
  await expect(page.locator('#command-goal, #command-revision, #command-files')).toHaveCount(0)
  await page.locator('#command-typewriter').click()
  await page.keyboard.press('ControlOrMeta+Shift+p')
  await page.locator('#command-settings').click()
  await expect(page.getByLabel('Typewriter scrolling')).toBeChecked()
})

test('Settings displays the bundled AGPL without a network connection', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('#writing .ProseMirror')).toBeFocused()
  await page.context().setOffline(true)
  await page.keyboard.press('ControlOrMeta+Shift+p')
  await page.locator('#command-settings').click()
  await page.getByText('View the license', { exact: true }).click()
  const license = page.locator('#preferences pre')
  await expect(license).toBeVisible()
  await expect(license).toContainText('GNU AFFERO GENERAL PUBLIC LICENSE')
  await expect(license).toContainText('END OF TERMS AND CONDITIONS')
})

test('list commands preserve selected prose and undo as one edit', async ({ page }) => {
  await page.goto('/')
  const editor = page.locator('#writing .ProseMirror')
  await expect(editor).toBeFocused()
  await page.keyboard.type('First')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Second')
  for (const [action, tag] of [
    ['bullet-list', 'ul'],
    ['ordered-list', 'ol'],
  ]) {
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.press('ControlOrMeta+Shift+p')
    await page.locator('#command-' + action).click()
    await expect(editor.locator(tag + ' li')).toHaveCount(2)
    await expect(editor).toBeFocused()
    await page.keyboard.press('ControlOrMeta+z')
    await expect(editor.locator('p')).toHaveText(['First', 'Second'])
    await expect(editor.locator('li')).toHaveCount(0)
  }
})
