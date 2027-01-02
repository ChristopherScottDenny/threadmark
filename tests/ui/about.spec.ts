import { expect, test } from './fixture'

test('About shows build details and loads license texts on demand before opening a vault', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        metadata: { currentWindow: { label: 'main' } },
        transformCallback: () => 1,
        async invoke(command: string, args: { notice: string }) {
          if (command === 'plugin:event|listen') return 1
          if (command === 'build_info')
            return {
              version: '0.1.0',
              core: '0.1.0 (abc1234)',
              profile: 'release',
              target: 'aarch64-apple-darwin',
              tauri: '2.13.1',
              built_at: '1735689600',
            }
          if (command === 'read_notice') {
            if (args.notice === 'frontend') throw 'Editor notices missing'
            return 'Packaged notice for ' + args.notice
          }
          return null
        },
      },
    })
  })
  await page.goto('/')
  await expect(page.locator('#welcome')).toBeVisible()
  await page.keyboard.press('ControlOrMeta+Shift+p')
  await page.getByLabel('Search commands').fill('version')
  await page.locator('#command-about').click()
  const dialog = page.getByRole('dialog', { name: 'About Threadmark' })
  await expect(dialog).toContainText('Version 0.1.0')
  await expect(dialog).toContainText('2025-01-01 00:00 UTC')
  await expect(dialog.locator('pre')).toContainText('GNU AFFERO GENERAL PUBLIC LICENSE')
  await page.setViewportSize({ width: 420, height: 760 })
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await page.evaluate(() =>
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: (value: string) => Reflect.set(window, 'copied', value) },
    }),
  )
  await dialog.getByText('Copy build details').click()
  await expect(dialog.getByRole('status')).toHaveText('Copied')
  expect(await page.evaluate(() => Reflect.get(window, 'copied'))).toContain('0.1.0 (abc1234)')
  const picker = dialog.getByLabel('License or notice')
  await picker.selectOption('summary')
  await expect(dialog.locator('pre')).toContainText('libgit2')
  await picker.selectOption('frontend')
  await expect(dialog.locator('pre')).toContainText('Editor notices missing')
  await picker.selectOption('rust')
  await expect(dialog.locator('pre')).toHaveText('Packaged notice for rust')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await page.locator('#welcome').getByText('Settings').click()
  await page.getByRole('button', { name: /About Threadmark and third-party/ }).click()
  await expect(dialog).toContainText('Version 0.1.0')
  await dialog.getByText('Done').click()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('#welcome')).toBeVisible()
})

test('Writer’s Guide opens from More actions and the palette without leaving the editor', async ({
  page,
}) => {
  await page.goto('/')
  const editor = page.locator('#writing .ProseMirror')
  await expect(editor).toBeFocused()
  await page.keyboard.type('Unsaved draft')
  await page.locator('#more').click()
  await page.getByRole('button', { name: 'Writer’s Guide' }).click()
  const guide = page.getByRole('dialog', { name: 'Writer’s Guide' })
  await expect(guide.getByRole('heading', { name: 'Open a project' })).toBeVisible()
  await guide.getByLabel('Guide topic').selectOption({ label: 'Recommended writing workflow' })
  await expect(guide.getByRole('table')).toContainText('Act (optional)')
  await guide.getByLabel('Guide topic').selectOption({ label: 'Explore the example novel' })
  await expect(guide.locator('article')).toContainText('Two recovered alive')
  await guide.getByLabel('Guide topic').selectOption({ label: 'The editor' })
  await expect
    .poll(() =>
      guide
        .locator('img')
        .first()
        .evaluate((img) => (img as HTMLImageElement).naturalWidth),
    )
    .toBeGreaterThan(0)
  await guide.getByLabel('Search guide').fill('plot a beat')
  await expect(guide.getByRole('heading', { name: 'Beats and plot threads', exact: true })).toBeVisible()
  await guide.getByLabel('Search guide').fill('Fit manuscript')
  await expect(guide.getByRole('heading', { name: 'Story Timeline', exact: true })).toBeVisible()
  await expect(guide.locator('article')).toContainText('Fit manuscript')
  await guide.getByLabel('Search guide').fill('no-such-topic')
  await expect(guide.getByRole('status')).toBeVisible()
  await guide.getByLabel('Search guide').fill('/item')
  await expect(guide.getByRole('table').first()).toBeVisible()
  await guide.getByRole('button', { name: 'Done' }).click()
  await page.keyboard.press('ControlOrMeta+Shift+p')
  await page.getByLabel('Search commands').fill('documentation')
  await page.keyboard.press('Enter')
  await expect(guide).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(guide).toBeHidden()
  await expect(editor).toContainText('Unsaved draft')
})

test('release notes are available from the desktop welcome screen', async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        metadata: { currentWindow: { label: 'main' } },
        transformCallback: () => 1,
        invoke: async (command: string) => {
          if (command === 'open_support') document.body.dataset.support = 'opened'
          if (command === 'open_subscription') document.body.dataset.subscription = 'opened'
          return null
        },
      },
    })
  })
  await page.goto('/')
  await expect(page.locator('#welcome')).toBeVisible()
  for (const query of ['changelog', 'release notes']) {
    await page.keyboard.press('ControlOrMeta+Shift+p')
    await page.getByLabel('Search commands').fill(query)
    await page.locator('#command-release-notes').click()
    const dialog = page.getByRole('dialog', { name: 'Release Notes' })
    await expect(dialog.getByRole('heading', { name: /v0\.4\.0/ })).toBeAttached()
    await expect(dialog).not.toContainText('reviewed-through')
    await expect(dialog.locator('a')).toHaveCount(0)
    if (query === 'changelog') await page.keyboard.press('Escape')
    else await dialog.getByText('Done').click()
    await expect(dialog).toBeHidden()
    await expect(page.locator('#welcome')).toBeVisible()
  }
  await expect(page.locator('body')).not.toHaveAttribute('data-subscription', 'opened')
  await page.keyboard.press('ControlOrMeta+Shift+p')
  await page.getByLabel('Search commands').fill('subscribe')
  await page.locator('#command-subscribe').click()
  await expect(page.locator('body')).toHaveAttribute('data-subscription', 'opened')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('body')).not.toHaveAttribute('data-support', 'opened')
  await page.keyboard.press('ControlOrMeta+Shift+p')
  await page.getByLabel('Search commands').fill('donate')
  await page.locator('#command-support').click()
  await expect(page.locator('body')).toHaveAttribute('data-support', 'opened')
  await expect(page.getByRole('dialog')).toHaveCount(0)
})
