import { expect, test } from './fixture'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    let initialized = false
    let saved = false
    let preview = 0
    let committed = false
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        metadata: { currentWindow: { label: 'main' } },
        transformCallback: () => 1,
        async invoke(command: string, args: Record<string, string>) {
          if (command === 'restore_vault') return null
          if (command === 'plugin:event|listen') return 1
          if (command === 'refresh_file') return null
          if (command === 'open_vault')
            return {
              name: 'Novel',
              files: [{ path: 'Chapters/a.md', navigation: { title: 'Arrival' }, words: 0, body: '' }],
            }
          if (command === 'save_file' && args.body.trim() === 'New opening') {
            saved = true
            return { body: args.body, words: 2 }
          }
          if (command === 'revision_status')
            return saved && !committed ? [{ path: 'Chapters/a.md', change: 'Edited' }] : []
          if (command === 'preview_revision') {
            if (args.initialize) initialized = true
            if (!initialized) return null
            if (!saved) throw 'Prose was not saved first'
            return {
              token: String(++preview),
              files: committed
                ? []
                : [
                    { path: 'Chapters/a.md', change: 'Edited' },
                    { path: 'StoryBible/Places/Harbor.md', change: 'New' },
                  ],
            }
          }
          if (command === 'save_revision') {
            if (args.token === '1') throw 'The vault changed. Refresh the list before saving.'
            if (args.token !== '2' || args.message !== 'Arrival rewrite\n\nA quieter beginning.')
              throw 'Unexpected revision'
            committed = true
            return '123abcd456'
          }
          throw 'Unexpected command'
        },
      },
    })
  })
  await page.goto('/')
  await expect(page.locator('#welcome')).toBeVisible()
  await page.keyboard.press('ControlOrMeta+o')
  await page.locator('#quick-results [title="Chapters/a.md"]').click()
  await expect(page.locator('#preview .ProseMirror')).toBeFocused()
})

test('save a local revision with a note, refresh stale changes and see clean history', async ({ page }) => {
  await page.keyboard.type('New opening')
  const marker = page.locator('#explorer [aria-label="Modified since last revision"]')
  await expect(marker).toHaveCount(1)
  await expect(page.locator('#file-status')).toHaveText('Saved')
  await page.keyboard.press('ControlOrMeta+Shift+p')
  await page.locator('#command-revision').click()
  const dialog = page.locator('#revision-dialog')
  await dialog.getByText('Start local history').click()
  await expect(dialog.getByRole('listitem')).toHaveCount(2)
  const submit = dialog.getByRole('button', { name: 'Save revision' })
  await expect(submit).toBeDisabled()
  await dialog.getByLabel('Revision name').fill('Arrival rewrite')
  await dialog.getByLabel('What changed?').fill('A quieter beginning.')
  await submit.click()
  await expect(dialog.getByRole('alert')).toContainText('vault changed')
  await expect(submit).toBeDisabled()
  await dialog.getByRole('button', { name: 'Refresh' }).click()
  await expect(dialog.getByLabel('Revision name')).toHaveValue('Arrival rewrite')
  await submit.click()
  await expect(dialog).toContainText('Revision saved')
  await expect(dialog).toContainText('123abcd')
  await dialog.getByText('Done').click()
  await expect(marker).toHaveCount(0)
  await expect(page.locator('#preview .ProseMirror')).toBeFocused()
  await page.keyboard.press('ControlOrMeta+Shift+p')
  await page.keyboard.type('commit')
  await page.keyboard.press('Enter')
  await expect(dialog).toContainText('up to date')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
})

test('a failed document save blocks revision creation', async ({ page }) => {
  await page.keyboard.type('Conflict')
  await page.keyboard.press('ControlOrMeta+Shift+p')
  await page.locator('#command-revision').click()
  await expect(page.locator('#file-status')).toContainText('Unexpected command')
  await expect(page.locator('#revision-dialog')).toHaveCount(0)
  await expect(page.locator('#preview .ProseMirror')).toHaveText('Conflict')
})
