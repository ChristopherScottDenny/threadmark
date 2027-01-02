import { expect, test } from './fixture'

test('typewriter centers the final line, allows review and persists', async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem('threadmark.draft', 'A long chapter.\n\n'.repeat(300) + 'End'),
  )
  await page.goto('/')
  const editor = page.locator('#writing .ProseMirror')
  const toggle = page.getByRole('checkbox', { name: 'Typewriter scrolling' })
  async function settings() {
    await page.locator('#more').click()
    await page.locator('#settings').click()
  }
  await editor.focus()
  await editor.locator('p').last().click()
  await page.keyboard.press('End')
  await page.keyboard.press('Control+Shift+t')
  await settings()
  await expect(toggle).toBeChecked()
  await page.getByText('Done', { exact: true }).click()
  await expect(editor).toBeFocused()
  await expect(page.locator('main')).not.toHaveAttribute('data-typewriter')
  await page.keyboard.press('ControlOrMeta+Shift+j')
  await expect(page.locator('main')).toHaveAttribute('data-typewriter', 'true')
  const distance = () =>
    editor
      .locator('p')
      .last()
      .evaluate((p) => {
        const main = p.closest('main')!.getBoundingClientRect()
        const line = p.getBoundingClientRect()
        return Math.abs(line.top + line.height / 2 - main.top - main.height / 2)
      })
  await expect.poll(distance).toBeLessThan(10)
  await page.setViewportSize({ width: 800, height: 560 })
  await expect.poll(distance).toBeLessThan(10)
  // Let the resize observer's scheduled centering finish before scrolling for review.
  await page.evaluate(
    () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  )
  await page.locator('main').evaluate((main) => {
    main.scrollTop = 0
  })
  await expect.poll(distance).toBeGreaterThan(500)
  await page.keyboard.press('ArrowLeft')
  await expect.poll(distance).toBeLessThan(10)
  await page.keyboard.press('Escape')
  await expect(page.locator('main')).not.toHaveAttribute('data-typewriter')
  await page.reload()
  await settings()
  await expect(toggle).toBeChecked()
  await toggle.click()
  await expect(toggle).not.toBeChecked()
})

test('settings shares theme, focus and typography controls', async ({ page }) => {
  await page.goto('/')
  await page.locator('#more').click()
  await page.locator('#settings').click()
  await page.getByLabel('Focus mode highlight').selectOption('paragraph')
  const theme = page.getByRole('combobox', { name: 'Theme' })
  await theme.selectOption('dark')
  await expect(page.locator('body')).toHaveClass(/dark/)
  await theme.selectOption('light')
  await expect(page.locator('body')).not.toHaveClass(/dark/)
  await theme.selectOption('nord-light')
  await expect(page.locator('body')).toHaveClass(/nord-light/)
  await expect(page.locator('body')).not.toHaveClass(/dark/)
  await theme.selectOption('nord-dark')
  await expect(page.locator('body')).toHaveClass(/nord/)
  await page.getByText('Writing typography…').click()
  await expect(page.locator('#appearance')).toBeVisible()
  await page.reload()
  await page.locator('#more').click()
  await page.locator('#settings').click()
  await expect(theme).toHaveValue('nord-dark')
  await expect(page.locator('body')).toHaveClass(/nord/)
  await expect(page.getByLabel('Focus mode highlight')).toHaveValue('paragraph')
})

test('saved Nord dark preference supports switching to light', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('threadmark.themeChoice', 'nord-dark'))
  await page.goto('/')
  await expect(page.locator('body')).toHaveClass(/dark/)
  await page.keyboard.press('Control+Shift+d')
  await expect(page.locator('body')).toHaveClass(/nord-light/)
})
