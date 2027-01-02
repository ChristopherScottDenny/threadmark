import type { Page } from '@playwright/test'
import { expect, test } from './fixture'

async function slash(page: Page, query: string, label: string) {
  await page.keyboard.type('/' + query)
  await expect(page.getByText(label, { exact: true }).first()).toBeVisible()
  await page.keyboard.press('Enter')
}

test('story commands save comments and attributed quotes without slash text', async ({ page }) => {
  await page.goto('/')
  const editor = page.locator('#writing .ProseMirror')
  await expect(editor).toBeFocused()
  await slash(page, 'scene', 'Scene break')
  await page.getByLabel('Scene goal').fill('Get home')
  await page.getByLabel('POV').fill('Marin')
  await page.keyboard.press('Enter')
  await expect(editor.locator('hr')).toHaveCount(1)
  await expect(editor).toBeFocused()
  await slash(page, 'note', 'Editorial note')
  await page.getByLabel('Text', { exact: true }).fill('Check the date')
  await page.keyboard.press('Enter')
  await expect(editor).toBeFocused()
  await slash(page, 'epigraph', 'Epigraph')
  await page.getByLabel('Quotation').fill('Listen')
  await page.getByLabel('Attribution').fill('Ava')
  await page.keyboard.press('Enter')
  await expect(editor.locator('blockquote')).toContainText('— Ava')
  await page.keyboard.type('Prose')
  await expect.poll(() => page.evaluate(() => localStorage.getItem('threadmark.draft'))).toContain('Prose')
  const md = await page.evaluate(() => localStorage.getItem('threadmark.draft'))
  expect(md).toContain('***')
  expect(md).toContain('<!-- scene: Scene goal: Get home | POV: Marin -->')
  expect(md).toContain('<!-- note: Check the date -->')
  expect(md).not.toContain('/')
  await page.reload()
  const note = editor.locator('[data-note]')
  await expect(note).toHaveText('Check the date')
  await note.getByRole('button', { name: /Minimize note/ }).click()
  await expect(note).toHaveCSS('float', 'right')
  await note.getByRole('button', { name: /Expand note/ }).click()
  await expect(note).toHaveText('Check the date')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(editor.locator('[data-scene]')).toContainText('Marin')
  await expect(editor.locator('[data-scene]')).toBeHidden()
})

test('keyboard navigation and export without a vault', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('#writing .ProseMirror')).toBeFocused()
  await page.keyboard.type('/')
  await expect(page.getByRole('heading', { name: 'Story & Vault' })).toBeAttached()
  await expect(page.locator('.milkdown-slash-menu').getByText('Advanced', { exact: true })).toHaveCount(0)
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Backspace')
  await slash(page, 'export', 'Export')
  await expect(page.getByRole('dialog')).toContainText('Open a vault in the desktop app')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('four local variable fonts keep the document and caret intact', async ({ page }) => {
  const external: string[] = []
  page.on('request', (req) => {
    if (req.resourceType() === 'font' && !req.url().startsWith('http://127.0.0.1:1438/'))
      external.push(req.url())
  })
  await page.goto('/')
  const editor = page.locator('#writing .ProseMirror')
  await expect(editor).toBeFocused()
  await page.keyboard.type('First')
  await page.keyboard.press('ControlOrMeta+Alt+1')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Second')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Third')
  await page.keyboard.press('ArrowLeft')
  await page.getByRole('button', { name: 'Writing appearance' }).click()
  for (const family of ['Literata', 'Inter', 'JetBrains Mono', 'Lora']) {
    await page.getByLabel('Font family').selectOption({ label: family })
    await expect(editor).toHaveCSS('font-family', new RegExp(family))
    await expect(editor.locator('h1')).toHaveCSS('font-weight', '700')
    await expect(editor.locator('p').last()).toHaveCSS('line-height', '33px')
    await expect(editor.locator('p').last()).toHaveCSS('text-indent', '32px')
    expect(
      await page.evaluate(
        async (name) => (await document.fonts.load('20px "' + name + ' Variable"')).length,
        family,
      ),
    ).toBeGreaterThan(0)
  }
  await page.keyboard.press('Escape')
  await editor.focus()
  await page.keyboard.type('!')
  await expect(editor.locator('p').last()).toHaveText('Thir!d')
  expect(external).toEqual([])
})

test.describe('vault tools', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      const handlers = new Map<number, (event: unknown) => void>()
      const subscriptions = new Map<string, number>()
      const status = {
        phase: 'ready',
        chapters: 1,
        entities: 2,
        bytes: 4096,
        synced: Math.floor(Date.now() / 1000),
        error: null,
      }
      const signal = (phase: string, error?: string) =>
        handlers.get(subscriptions.get('db-status-changed')!)?.({ payload: { ...status, phase, error } })
      const file = {
        path: 'Chapters/a.md',
        navigation: { title: 'Arrival' },
        words: 0,
        body: '',
        frontmatter: '',
      }
      const data = {
        chapters: 1,
        skipped: [],
        entities: [
          { kind: 'person', name: 'Ada', key: 'ada', aliases: ['Countess'], links: [] },
          { kind: 'object', name: 'Compass', key: 'compass', aliases: ['Needle'], links: [] },
          { kind: 'place', name: 'Paris', key: 'paris', aliases: ['City of Light'], links: [] },
        ],
      }
      Object.assign(window, {
        signal,
        isTauri: true,
        __TAURI_INTERNALS__: {
          metadata: { currentWindow: { label: 'main' } },
          transformCallback(callback: (event: unknown) => void) {
            const id = handlers.size + 1
            handlers.set(id, callback)
            return id
          },
          async invoke(
            command: string,
            args: { handler: number; event: string; frontmatter: string; name: string; kind: string },
          ) {
            if (command === 'plugin:event|listen') {
              subscriptions.set(args.event, args.handler)
              return args.handler
            }
            if (command === 'restore_vault')
              return {
                name: 'Novel',
                files: [
                  file,
                  {
                    ...file,
                    path: 'Chapters/b.md',
                    navigation: { title: 'Departure' },
                    body: 'Farewell',
                    words: 1,
                  },
                ],
                resume_index: 0,
              }
            if (command === 'get_db_status') return status
            if (command === 'editor_index') return data
            if (command === 'create_sheet') {
              const { name, kind } = args
              const folder = kind === 'person' ? 'Characters' : kind === 'place' ? 'Places' : 'Items'
              return {
                ...file,
                path: 'StoryBible/' + folder + '/' + name + '.md',
                navigation: { title: name },
              }
            }
            if (command === 'rebuild_db_index') {
              signal('indexing')
              if (sessionStorage.getItem('holdRebuild')) {
                await new Promise<void>((resolve) =>
                  window.addEventListener('finish-rebuild', () => resolve(), { once: true }),
                )
              }
              signal('ready')
              return data
            }
            if (command === 'save_file') return { body: Reflect.get(args, 'body'), words: 1 }
            if (command === 'save_properties') return { ...file, frontmatter: args.frontmatter }
            if (command === 'preview_revision')
              return { token: '1', files: [{ path: file.path, change: 'modified' }] }
            return null
          },
        },
      })
    })
    await page.goto('/')
    await expect(page.locator('#preview .ProseMirror')).toBeFocused()
  })

  test('edit templates across types, preview, save and restore defaults in a vault', async ({ page }) => {
    await page.evaluate(() => {
      const bridge = Reflect.get(window, '__TAURI_INTERNALS__')
      const original = bridge.invoke
      const saved = new Map<string, string>()
      bridge.invoke = async (
        command: string,
        args: { kind: string; body: string; expected: string | null },
      ) => {
        if (!['sheet_template', 'save_sheet_template'].includes(command)) return original(command, args)
        const { kind, body, expected } = args
        if (command === 'save_sheet_template') {
          if (expected !== (saved.get(kind) ?? null)) throw 'Template conflict'
          saved.set(kind, body)
        }
        return { default_body: '# {{name}}\n\n## ' + kind, custom_body: saved.get(kind) ?? null }
      }
    })
    const dialog = page.getByRole('dialog', { name: 'Story Bible templates' })
    const body = dialog.getByLabel('Markdown body')
    await page.keyboard.press('ControlOrMeta+Shift+p')
    await page.getByLabel('Search commands').fill('templates')
    await page.keyboard.press('Enter')
    await expect(body).toHaveValue(/## person/)
    await body.fill('## Friends of {{name}}')
    await dialog.getByRole('button', { name: 'Preview' }).click()
    await expect(dialog.getByRole('heading', { name: 'Friends of Ada Lovelace' })).toBeVisible()
    await dialog.getByText('Edit Markdown').click()
    await dialog.getByText('Place', { exact: true }).click()
    await body.fill('')
    await dialog.getByText('Item', { exact: true }).click()
    await body.fill('## Origin')
    await dialog.getByText('Save templates').click()
    await expect(dialog).toBeHidden()
    await page.keyboard.type('[[Rose')
    await page.getByRole('option', { name: 'Create “Rose”' }).click()
    const sheet = page.getByRole('dialog', { name: 'Link entity' })
    await sheet.getByLabel('Aliases (one per line)').fill('Rosie')
    await sheet.getByText('Edit templates…').click()
    await expect(body).toHaveValue('## Friends of {{name}}')
    await dialog.getByText('Place', { exact: true }).click()
    await expect(body).toHaveValue('')
    await dialog.getByText('Item', { exact: true }).click()
    await expect(body).toHaveValue('## Origin')
    await dialog.getByText('Restore default').click()
    await expect(body).toHaveValue(/## object/)
    await page.keyboard.press('Escape')
    await expect(dialog.getByText('Keep editing')).toBeVisible()
    await dialog.getByText('Keep editing').click()
    await dialog.getByText('Save templates').click()
    await expect(sheet.getByLabel('Canonical name')).toHaveValue('Rose')
    await expect(sheet.getByLabel('Aliases (one per line)')).toHaveValue('Rosie')
    await sheet.getByText('Create character').click()
    await expect(page.locator('#preview .ProseMirror')).toHaveText('[[Rose]]')
    await page.keyboard.press('ControlOrMeta+,')
    await page.locator('#preferences nav').getByText('Story Bible').click()
    await page.locator('#preferences').getByText('Story Bible templates…').click()
    await expect(body).toHaveValue('## Friends of {{name}}')
    await dialog.getByText('Item', { exact: true }).click()
    await expect(body).toHaveValue(/## object/)
    await dialog.getByText('Done').click()
    await expect(dialog).toBeHidden()
  })

  test('Quick Open switches files during a pending index rebuild', async ({ page }) => {
    await page.evaluate(() => sessionStorage.setItem('holdRebuild', '1'))
    const db = page.locator('#db-status')
    await expect(db).toHaveText('DB Ready')
    await db.click()
    await page.getByRole('button', { name: 'Rebuild Index' }).click()
    await expect(db).toContainText('Indexing')
    await page.keyboard.press('Escape')
    await page.keyboard.press('ControlOrMeta+p')
    await page.getByRole('combobox', { name: 'Search files' }).fill('Departuer')
    await page.keyboard.press('Enter')
    await expect(page.locator('#document-title')).toContainText('Departure')
    await expect(page.locator('#preview .ProseMirror')).toHaveText('Farewell')
    await expect(db).toContainText('Indexing')
    await page.evaluate(() => window.dispatchEvent(new Event('finish-rebuild')))
    await expect(db).toHaveText('DB Ready')
    await expect(page.locator('#document-title')).toContainText('Departure')
  })

  test('index events, diagnostics and recovery', async ({ page }) => {
    const db = page.locator('#db-status')
    await expect(db).toHaveText('DB Ready')
    await db.click()
    await expect(page.locator('#db-info')).toContainText('index.sqlite · 4 KB')
    await page.evaluate(() => Reflect.get(window, 'signal')('indexing'))
    await expect(db).toContainText('Indexing')
    const rebuild = page.getByRole('button', { name: 'Rebuild Index' })
    await expect(rebuild).toBeDisabled()
    await page.evaluate(() => Reflect.get(window, 'signal')('error', 'database locked'))
    await expect(db).toHaveText('DB Error')
    await expect(page.getByRole('alert')).toHaveText('database locked')
    await rebuild.click()
    await expect(db).toHaveText('DB Ready')
  })

  for (const [query, label, search, name] of [
    ['character', 'Character', 'cts', 'Ada'],
    ['location', 'Location', 'prs', 'Paris'],
    ['item', 'Item', 'ndl', 'Compass'],
    ['link', 'Link', 'ad', 'Ada'],
  ]) {
    test('indexed /' + query, async ({ page }) => {
      await slash(page, query, label)
      await page.getByLabel('Search Story Bible').fill(search)
      await expect(page.getByRole('button', { name, exact: true })).toBeVisible()
      await page.keyboard.press('ArrowDown')
      await page.keyboard.press('Enter')
      await expect(page.locator('#preview .ProseMirror')).toHaveText('[[' + name + ']]')
    })
  }

  test('beat fields filter by type, preserve surrounding text and save alias links', async ({ page }) => {
    await slash(page, 'beat', 'Story Beat')
    const beat = page.getByRole('dialog', { name: 'Story Beat' })
    const list = beat.getByRole('listbox', { name: 'Story Bible suggestions' })
    await beat.getByLabel('Label').fill('The crossing')
    const characters = beat.getByLabel('Characters')
    await characters.fill('[[Marin]], @')
    await expect(list.getByRole('option')).toHaveCount(1)
    await expect(list).toContainText('Ada')
    await characters.pressSequentially('Count')
    await characters.press('Enter')
    await expect(characters).toHaveValue('[[Marin]], [[Ada|Countess]]')
    const location = beat.getByLabel('Location')
    await location.fill('[[')
    await expect(list.getByRole('option')).toHaveCount(1)
    await list.getByText('Paris').click()
    await expect(location).toHaveValue('[[Paris]]')
    const details = beat.getByLabel('Details')
    await details.fill('Find  before dawn')
    await details.evaluate((node: HTMLTextAreaElement) => node.setSelectionRange(5, 5))
    await details.pressSequentially('@')
    await expect(list.getByRole('option')).toHaveCount(3)
    await details.press('ArrowDown')
    await details.press('Enter')
    await expect(details).toHaveValue('Find [[Compass]] before dawn')
    await beat.getByText('Save beat').click()
    await page.locator('#preview [data-beat]').click()
    await expect(characters).toHaveValue('[[Marin]], [[Ada|Countess]]')
    await expect(details).toHaveValue('Find [[Compass]] before dawn')
  })

  test('scene fields expand only allowed aliases and keep brackets canonical by default', async ({
    page,
  }) => {
    await slash(page, 'scene', 'Scene break')
    const scene = page.getByRole('dialog', { name: 'Scene break' })
    const pov = scene.getByLabel('POV')
    await pov.fill('[[Countess')
    await expect(scene.getByRole('option')).toContainText('Ada')
    await pov.press('Enter')
    await expect(pov).toHaveValue('[[Ada]]')
    await pov.fill('@Ada')
    await pov.press('Tab')
    await expect(scene.getByRole('option', { selected: true })).toContainText('Countess')
    await pov.press('Enter')
    await expect(pov).toHaveValue('[[Ada|Countess]]')
    const location = scene.getByLabel('Location')
    await location.fill('@Paris')
    await location.press('ArrowRight')
    await scene.getByText('City of Light', { exact: true }).click()
    await expect(location).toHaveValue('[[Paris|City of Light]]')
    await scene.getByText('Insert scene break').click()
    await page.getByRole('button', { name: 'Edit scene details' }).click()
    await expect(page.getByLabel('POV', { exact: true })).toHaveValue('[[Ada|Countess]]')
    await expect(page.getByRole('dialog').getByLabel('Location')).toHaveValue('[[Paris|City of Light]]')
  })

  test('beat creation offers the right sheet type and preserves other fields', async ({ page }) => {
    await slash(page, 'beat', 'Story Beat')
    const beat = page.getByRole('dialog', { name: 'Story Beat' })
    const label = beat.getByLabel('Label')
    await label.fill('Meet @Ada')
    await expect(beat.getByRole('option', { name: /Ada.*Character/ })).toBeVisible()
    await label.press('Enter')
    const details = beat.getByLabel('Details')
    await details.fill('Write to ada@example.org')
    await expect(beat.getByRole('listbox')).toHaveCount(0)
    const characters = beat.getByLabel('Characters')
    await characters.fill('@Paris')
    await expect(beat.getByRole('status')).toHaveText('No matching sheets')
    await characters.fill('@June')
    await characters.press('Enter')
    const sheet = page.getByRole('dialog', { name: 'Create sheet' })
    await expect(sheet.getByRole('group').getByRole('button')).toHaveCount(1)
    await sheet.getByLabel('Canonical name').fill('June Reed')
    await sheet.getByRole('button', { name: 'Create character' }).click()
    await expect(characters).toHaveValue('[[June Reed]]')
    await expect(characters).toBeFocused()
    const location = beat.getByLabel('Location')
    await location.fill('[[Pier')
    await location.press('Enter')
    await sheet.getByRole('button', { name: 'Create place' }).click()
    await expect(location).toHaveValue('[[Pier]]')
    await expect(label).toHaveValue('Meet [[Ada]]')
    await expect(details).toHaveValue('Write to ada@example.org')
  })

  test('scene links restrict creation and restore the form after creating or cancelling', async ({
    page,
  }) => {
    await slash(page, 'scene', 'Scene break')
    const scene = page.getByRole('dialog', { name: 'Scene break' })
    const list = scene.getByRole('listbox')
    const pov = scene.getByLabel('POV')
    await pov.fill('[[')
    await expect(list.getByRole('option')).toHaveCount(1)
    await expect(list).toContainText('Ada')
    await pov.press('Escape')
    await expect(scene).toBeVisible()
    await pov.fill('@Marin')
    await list.getByText('Create character “Marin”').click()
    const sheet = page.getByRole('dialog', { name: 'Create sheet' })
    await expect(sheet.getByRole('button', { name: 'Create place' })).toHaveCount(0)
    await sheet.getByRole('button', { name: 'Create character' }).click()
    await expect(pov).toHaveValue('[[Marin]]')
    await expect(pov).toBeFocused()
    const location = scene.getByLabel('Location')
    await location.fill('@Port')
    await location.press('Enter')
    await expect(sheet.getByRole('button', { name: 'Create character' })).toHaveCount(0)
    await sheet.getByRole('button', { name: 'Cancel' }).click()
    await expect(location).toHaveValue('@Port')
    await location.fill('[[Pa')
    await location.press('Enter')
    const goal = scene.getByLabel('Scene goal')
    await goal.fill('Recover @Needle')
    await goal.press('Enter')
    await expect(goal).toHaveValue('Recover [[Compass|Needle]]')
    await scene.getByText('Insert scene break').click()
    await page.getByRole('button', { name: 'Edit scene details' }).click()
    const edit = page.getByRole('dialog', { name: 'Edit scene details' })
    await expect(edit.getByLabel('Scene goal')).toHaveValue('Recover [[Compass|Needle]]')
    await expect(edit.getByLabel('Location')).toHaveValue('[[Paris]]')
    await expect(edit.getByLabel('POV')).toHaveValue('[[Marin]]')
    await edit.getByLabel('Scene goal').fill('Find [[Key')
    await edit.getByText('Create sheet “Key”').click()
    await sheet.getByRole('button', { name: 'Create item' }).click()
    await expect(edit.getByLabel('Scene goal')).toHaveValue('Find [[Key]]')
  })

  test('goal and snapshot use the existing YAML and Git workflows', async ({ page }) => {
    await slash(page, 'goal', 'Writing goal')
    const field = page.getByLabel('Word target')
    await expect(field).toBeFocused()
    await field.fill('1300')
    await page.locator('#count').click()
    await expect(page.locator('#writing-summary')).toContainText('1,300')
    await page.locator('#count').click()
    await page.locator('#preview .ProseMirror').focus()
    await slash(page, 'snapshot', 'Snapshot')
    await expect(page.getByLabel('Revision name')).toBeVisible()
  })
})

test('each three-star divider edits only its own hidden scene details', async ({ page }) => {
  const draft =
    'First\n\n***\n\n<!-- scene: Scene goal: Escape | POV: Ada | Location: Port -->\n\nSecond\n\n---\n\nThird'
  await page.addInitScript((value) => {
    if (!localStorage.getItem('threadmark.draft')) localStorage.setItem('threadmark.draft', value)
  }, draft)
  await page.goto('/')
  const editor = page.locator('#writing .ProseMirror')
  const stars = editor.getByRole('button', { name: 'Edit scene details' })
  const goal = page.getByLabel('Scene goal')
  const save = page.getByRole('button', { name: 'Save scene' })
  await expect(stars).toHaveCount(2)
  await expect(editor.locator('[data-scene]')).toBeHidden()
  await stars.first().click()
  await expect(goal).toHaveValue('Escape')
  await expect(page.getByLabel('POV')).toHaveValue('Ada')
  await expect(page.getByLabel('Location')).toHaveValue('Port')
  await goal.fill('Get away')
  await save.click()
  await stars.last().click()
  await expect(goal).toHaveValue('')
  await goal.fill('Find shelter')
  await save.click()
  await expect(stars).toHaveCount(2)
  await expect(editor.locator('[data-scene]:visible')).toHaveCount(0)
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('threadmark.draft')))
    .toContain('<!-- scene: Scene goal: Find shelter -->')
  await page.reload()
  await stars.first().click()
  await expect(goal).toHaveValue('Get away')
  await expect(page.getByLabel('Location')).toHaveValue('Port')
  await page.keyboard.press('Escape')
  await stars.last().press('Enter')
  await expect(goal).toHaveValue('Find shelter')
  await goal.fill('')
  await save.click()
  await expect(editor.locator('[data-scene]')).toHaveCount(1)
  await expect(stars).toHaveCount(2)
  await expect(editor.locator('p')).toHaveText(['First', 'Second', 'Third'])
  await page.keyboard.press('ControlOrMeta+z')
  await expect(editor.locator('[data-scene]')).toHaveCount(2)
})
