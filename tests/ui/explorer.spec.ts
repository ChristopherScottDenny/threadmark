import { parse } from 'yaml'
import type { Page } from '@playwright/test'
import { expect, test } from './fixture'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const files = [
      { path: 'Chapters/a.md', navigation: { id: 'end', position: 4, title: 'Finale' }, words: 0, body: '' },
      {
        path: 'Chapters/b.md',
        navigation: { id: 'start', position: 1, title: 'Arrival' },
        words: 0,
        body: '',
      },
      { path: 'Chapters/c.md', navigation: { position: 3, title: 'Night' }, words: 1, body: 'Night' },
      {
        path: 'Chapters/d.md',
        frontmatter: 'title: Morning # note\ncustom: keep\nposition: 2\n',
        navigation: { position: 2, title: 'Morning' },
        words: 2,
        body: 'Day breaks',
      },
      { path: 'Chapters/loose.md', navigation: {}, words: 1, body: 'Loose' },
      {
        path: 'StoryBible/Characters/ada.md',
        frontmatter: 'id: ada-1\ntitle: Ada\naliases: [Countess]\ncustom: keep',
        navigation: { title: 'Ada' },
        words: 2,
        body: 'A character',
      },
      { path: 'StoryBible/Places/harbor.md', navigation: {}, words: 1, body: 'Port' },
    ]
    const registry = {
      reopen: true,
      recent: [
        { path: '/old', name: 'Moved', unavailable: true, opened: 100 },
        { path: '/second', name: 'Second', unavailable: false, opened: 200 },
      ],
    }
    const callbacks = new Map<number, (message: unknown) => void>()
    const listeners = new Map<number, string>()
    let nextId = 0
    Object.assign(window, {
      emitDesktop(event: string, payload?: string) {
        const ids = [...listeners].filter(([, name]) => name === event)
        if (ids.length !== 1) throw new Error(event + ' listener count ' + ids.length)
        const id = ids[0][0]
        callbacks.get(id)!({ event, id, payload })
      },
      isTauri: true,
      __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener() {} },
      __TAURI_INTERNALS__: {
        metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
        transformCallback(handler: (message: unknown) => void) {
          callbacks.set(++nextId, handler)
          return nextId
        },
        async invoke(
          command: string,
          args: {
            event: string
            handler: number
            eventId: number
            enabled?: string[]
            recent?: string
            locate?: string
            request: { action: string; path: string; enabled: boolean; name: string }
            create?: boolean
            example?: boolean
            name?: string
            index: number
            body: string
            revision: string
            frontmatter: string
          },
        ) {
          if (command === 'plugin:window|available_monitors') {
            const area = { position: { x: -1440, y: 0 }, size: { width: 1440, height: 900 } }
            return [{ ...area, scaleFactor: 1, workArea: area }]
          }
          if (command === 'plugin:window|set_position' || command === 'plugin:window|set_size') {
            sessionStorage.setItem(command, JSON.stringify(Reflect.get(args, 'value')))
            return
          }
          if (command === 'plugin:webview|set_webview_zoom')
            return Reflect.set(window, 'interfaceZoom', Reflect.get(args, 'value'))
          if (command === 'lint_range') {
            Reflect.set(window, 'allowedNames', Reflect.get(args, 'names'))
            return Reflect.get(args, 'blocks').map(() => [])
          }
          if (command === 'save_file' && sessionStorage.getItem('captureTyping')) {
            sessionStorage.setItem('captured', args.body)
            return { body: args.body, words: 3 }
          }
          if (command === 'enable_commands') {
            Reflect.set(window, 'enabledCommands', args.enabled)
            return
          }
          if (command === 'preferences') {
            if (sessionStorage.getItem('invalidSettings')) throw 'Invalid settings.toml'
            const application = JSON.parse(localStorage.getItem('application') ?? 'null') ?? {
              chapter_health: { enabled: true, checks: ['summary'] },
              proofreading: { language: 'off' },
              layout: { explorer: 'icons', explorer_width: 256 },
              analysis: { delay_ms: 1000 },
              appearance: {
                theme: 'default',
                font: 'Literata',
                font_size: 20,
                line_height: 1.65,
                line_width: 68,
              },
              writing: { typewriter: false, focus_highlight: 'none' },
            }
            const vault = Reflect.get(args, 'vaultKey')
            const overrides = JSON.parse(localStorage.getItem(vault) ?? '{}')
            const edit = Reflect.get(args, 'edit')
            if (edit) {
              const scoped = Reflect.get(args, 'scope') === 'vault'
              const target = scoped ? overrides : application
              const fields = (target[edit.section] ??= {})
              if (!edit.key) delete target[edit.section]
              else if (edit.value === undefined) delete fields[edit.key]
              else fields[edit.key] = edit.value
              localStorage.setItem(scoped ? vault : 'application', JSON.stringify(target))
            }
            const effective = structuredClone(application)
            for (const key of Object.keys(overrides)) Object.assign(effective[key], overrides[key])
            return { application, effective, overrides }
          }
          if (command === 'chapter_health') {
            const findings = args.frontmatter.includes('summary:')
              ? []
              : [{ field: 'summary', message: 'Missing value' }]
            return { completed: findings.length ? 0 : 1, total: 1, checks: [{ field: 'summary', findings }] }
          }
          if (command === 'plugin:event|listen') {
            listeners.set(args.handler, args.event)
            return args.handler
          }
          if (command === 'plugin:event|unlisten') {
            listeners.delete(args.eventId)
            callbacks.delete(args.eventId)
            return null
          }
          if (command === 'startup_theme') return null
          if (command === 'export_manuscript') {
            sessionStorage.setItem('exportRequest', JSON.stringify(args.request))
            const outcome = sessionStorage.getItem('exportOutcome')
            if (outcome === 'fail') throw 'Permission denied'
            return outcome
          }
          if (command === 'load_book' && sessionStorage.getItem('emptyBook')) return { source: null }
          if (command === 'load_book')
            return {
              source:
                'title: Dawn # keep\ncustom: [one, two]\nwriting_goals: {reading_time_seconds: 65, custom: true}\n',
              title: 'Dawn',
              reading_time_seconds: 65,
            }
          if (command === 'save_book') {
            sessionStorage.setItem('book', Reflect.get(args, 'source'))
            return 240
          }
          if (command === 'editor_index' && sessionStorage.getItem('metadata'))
            return {
              skipped: [],
              chapters: 5,
              entities: [
                {
                  name: 'Ada',
                  key: 'ada',
                  kind: 'person',
                  aliases: [],
                  links: [],
                  appearances: [files[0], files[1]].map((file) => ({ path: file.path })),
                },
              ],
            }
          if (command === 'file_changed') return false
          if (command === 'refresh_file') return null
          if (command === 'quick_start_folder')
            return Reflect.get(args, 'choose') ? '/Stories' : '/Documents/Threadmark'
          if (command === 'quick_start')
            return { name: 'Untitled Project', files: [files[0]], resume_index: 0, wpm: 180 }
          if (command === 'close_vault') return null
          if (command === 'vault_registry') {
            const { action, path, enabled, name } = args.request
            if (action === 'pin')
              Object.assign(
                registry.recent.find((item) => item.path === path)!,
                { pinned: enabled },
              )
            if (action === 'remove') registry.recent = registry.recent.filter((item) => item.path !== path)
            if (action === 'reopen') registry.reopen = enabled
            if (action === 'rename') registry.recent.find((item) => item.path === path)!.name = name
            return registry
          }
          if (command === 'open_vault') {
            if (sessionStorage.getItem('empty'))
              return { name: 'Empty', files: [], resume_index: null, wpm: 180 }
            if (args.locate === '/old' || args.recent === '/second')
              return { name: 'Second', preference_key: 'second', files, resume_index: 4, wpm: 180 }
            if (args.create && args.example) {
              sessionStorage.setItem('exampleName', args.name ?? '')
              if (sessionStorage.getItem('cancelExample')) return null
              return {
                name: args.name,
                files: [{ ...files[0], body: 'The dead rarely asked for help' }],
                resume_index: 0,
                wpm: 240,
              }
            }
            if (args.create) return { name: 'New', files: [files[0]], resume_index: 0, wpm: 180 }
            if (sessionStorage.getItem('rankTitles')) {
              files[1].navigation.title = 'Mornign'
              files[2].navigation.title = 'Morning Light'
            }
            if (sessionStorage.getItem('duplicateTitles')) files[2].navigation.title = 'Morning'
            sessionStorage.setItem('chosen', 'Novel')
            return { name: 'Novel', preference_key: 'novel', files, wpm: 180 }
          }
          if (command === 'restore_vault') {
            if (sessionStorage.getItem('chosen') === 'missing') throw 'Folder unavailable'
            return sessionStorage.getItem('chosen')
              ? { name: 'Novel', preference_key: 'novel', files, wpm: 180, resume_index: 3 }
              : null
          }
          if (command === 'plot_files') return {}
          if (command === 'manage_manuscript') {
            const change = Reflect.get(args, 'change')
            if (change.action !== 'append') throw 'Expected chapter append'
            const empty = sessionStorage.getItem('empty')
            const next = empty ? 1 : 6
            if (
              !empty &&
              !change.positions.some(
                (p: { index: number; frontmatter: string }) =>
                  p.index === 4 && p.frontmatter.includes('position: 5'),
              )
            )
              throw 'Unpositioned chapter skipped'
            const previous = empty
              ? []
              : files.map((file, index) =>
                  index === 4 ? { ...file, navigation: { ...file.navigation, position: 5 } } : file,
                )
            return {
              name: 'Novel',
              wpm: 180,
              files: [
                ...previous,
                {
                  path: 'Chapters/new.md',
                  navigation: { title: 'Chapter ' + next, position: next },
                  words: 0,
                  body: '',
                },
              ],
            }
          }
          if (command === 'save_file' && args.index === 3 && args.body.includes('<!-- note:')) {
            files[3].body = args.body
            return { body: args.body, words: 2 }
          }
          if (command === 'save_file' && args.body.trim() === 'Unsaved') throw 'Save blocked'
          if (command === 'save_file' && args.index === 0 && args.body.trim() === 'Opening') {
            files[0].body = args.body
            files[0].words = 1
            return { body: args.body, words: 1 }
          }
          if (command === 'save_properties') {
            const yaml = args.frontmatter
            if (sessionStorage.getItem('metadata')) {
              sessionStorage.setItem(files[args.index].path, yaml)
              return { ...files[args.index], frontmatter: yaml }
            }
            if (files[args.index].path.endsWith('/ada.md')) {
              if (!yaml.includes('id: ada-1') || !yaml.includes('custom: keep') || args.body !== null)
                throw 'Lost metadata or changed prose'
              return { ...files[args.index], frontmatter: yaml, navigation: { title: 'Ada Lovelace' } }
            }
            if (
              args.index !== 3 ||
              !args.body?.includes('label: Arrival beat') ||
              !/^id: [a-f0-9-]{36}$/m.test(args.body) ||
              !yaml.includes('title: Sunrise # note') ||
              !yaml.includes('custom: keep') ||
              !yaml.includes('words: 2400') ||
              yaml.includes('beats:')
            )
              throw 'Invalid properties'
            return {
              ...files[3],
              body: args.body,
              frontmatter: yaml,
              navigation: { title: 'Sunrise', position: 2 },
            }
          }
          if (command === 'revision_status')
            return sessionStorage.getItem('changes')
              ? [
                  { path: files[3].path, change: 'Edited' },
                  { path: files[0].path, change: 'New' },
                  { path: 'Chapters/old.md', change: 'Removed' },
                ]
              : []
          if (command === 'revision_timeline') {
            const name = sessionStorage.getItem('milestone')
            if (Reflect.get(args, 'tagged') && !name) return []
            return [
              {
                id: 'abc1236',
                summary: 'Full scene',
                note: 'Revised ending',
                time: 1700000000,
                tags: name ? [name] : [],
                files: [{ path: files[3].path, change: 'Edited' }],
              },
            ]
          }
          if (command === 'mark_milestone' && args.revision === 'abc1236')
            return sessionStorage.setItem('milestone', args.name ?? '')
          if (command === 'revision_patch' && args.revision === 'abc1236') return '-Before\n+After'
          if (command === 'file_history')
            return args.index === 3
              ? [
                  { id: 'abc1234', summary: 'First light' },
                  { id: 'abc1235', summary: 'Earlier' },
                  { id: 'abc1236', summary: 'Full scene' },
                ]
              : []
          if (command === 'revision_body') {
            if (args.revision === 'abc1236') return 'Day breaks\n\n**Birds** sing.'
            return args.revision === 'abc1234' ? 'Night breaks fast' : 'Day breaks'
          }
          if (command === 'save_file' && args.index === 0) {
            const ids = [...args.body.matchAll(/<!-- scene: ID: ([a-f0-9-]{36}) -->\n\n/g)]
            if (new Set(ids.map((match) => match[1])).size !== 3) throw 'Missing or duplicate scene IDs'
            if (
              args.body.replace(/<!-- scene: ID: [a-f0-9-]{36} -->\n\n/g, '').trim() !==
              'First\n\n---\n\nNew Second\n\n---\n\nThird'
            )
              throw JSON.stringify(args.body)
            return { body: args.body, words: 4 }
          }
          if (command === 'save_file' && args.index === 3 && args.body.trim() === 'Day breaks slowly')
            return { body: args.body, words: 3 }
          throw 'Save blocked'
        },
      },
    })
  })
  await page.goto('/')
  await expect(page.locator('#welcome')).toBeVisible()
})

async function openWithExplorer(page: Page) {
  await page.keyboard.press('ControlOrMeta+o')
  await expect(page.locator('#total')).toContainText('Novel')
  await page.keyboard.press('Escape')
  await page.locator('#toggle-explorer').click()
}

test('explorer toggles, resizes with mouse and keyboard, and remembers preferences', async ({ page }) => {
  await page.keyboard.press('ControlOrMeta+o')
  await expect(page.locator('#total')).toContainText('Novel')
  await page.keyboard.press('Escape')
  const pane = page.locator('#explorer')
  await expect(pane).toBeHidden()
  await expect(page.getByLabel('Vault tools')).toBeVisible()
  await page.keyboard.press('ControlOrMeta+Backslash')
  await expect(pane).toBeVisible()
  const separator = page.getByRole('separator', { name: 'Explorer width' })
  await separator.focus()
  await page.keyboard.press('ArrowRight')
  await expect(pane).toHaveCSS('width', '272px')
  const box = (await separator.boundingBox())!
  await page.mouse.move(box.x + 4, box.y + 12)
  await page.mouse.down()
  await page.mouse.move(320, box.y + 12)
  await page.mouse.up()
  await expect(pane).toHaveCSS('width', '320px')
  await page.reload()
  await expect(pane).toBeVisible()
  await expect(pane).toHaveCSS('width', '320px')
  await page.keyboard.press('ControlOrMeta+Shift+p')
  await page.keyboard.type('explorer')
  await page.keyboard.press('Enter')
  await expect(pane).toBeHidden()
})

test('ordered hierarchy opens and saves the original file, keeping reference counts separate', async ({
  page,
}) => {
  const pane = page.locator('#explorer')
  await openWithExplorer(page)
  await expect(pane.locator('nav button span')).toHaveText([
    'Arrival',
    'Morning',
    'Night',
    'Finale',
    'loose',
    'Ada',
    'harbor',
  ])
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

test('narrow explorer gets out of the way after opening a chapter', async ({ page }) => {
  await page.setViewportSize({ width: 440, height: 600 })
  await openWithExplorer(page)
  await page.getByRole('button', { name: /^Arrival/ }).click()
  await expect(page.locator('#explorer')).toBeHidden()
  await expect(page.locator('#document-title')).toHaveText('Chapter 1 · Arrival')
  await expect(page.locator('#preview .ProseMirror')).toBeFocused()
})

test('Quick Start opens a real chapter and leaves old draft storage alone', async ({ page }) => {
  await page.evaluate(() => localStorage.setItem('threadmark.draft', 'Old text'))
  await page.reload()
  await expect(page.locator('#workspace, #writer-header, footer, .ProseMirror')).toHaveCount(0)
  await page.getByText('Quick Start', { exact: true }).click()
  const editor = page.locator('#preview .ProseMirror')
  await expect(editor).toBeFocused()
  await expect(editor).toHaveText('')
  await page.keyboard.type('Opening')
  await page.keyboard.press('ControlOrMeta+s')
  await expect(page.locator('#file-status')).toHaveText('Saved')
  await expect(page.locator('#writing')).toHaveCount(0)
  expect(await page.evaluate(() => localStorage.getItem('threadmark.draft'))).toBe('Old text')
})

test('empty vault offers a first chapter without an untracked editor', async ({ page }) => {
  await page.evaluate(() => sessionStorage.setItem('empty', 'true'))
  await page.keyboard.press('ControlOrMeta+o')
  await expect(page.locator('#vault-empty')).toContainText('Empty')
  await expect(page.locator('.ProseMirror')).toHaveCount(0)
  await page.locator('#vault-empty').getByText('New chapter').click()
  await expect(page.locator('#preview .ProseMirror')).toBeFocused()
})

test('saved prose survives reopening and sidebar toggles do not reset the caret', async ({ page }) => {
  await openWithExplorer(page)
  const nav = page.locator('nav')
  await nav.getByText('Morning').click()
  const editor = page.locator('#preview .ProseMirror')
  await expect(editor).toBeFocused()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('Day break slowly')
  for (let i = 0; i < 7; i++) await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ControlOrMeta+Backslash')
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

test('Git review compares unsaved prose, cancels safely and applies only chosen chunks', async ({ page }) => {
  await openWithExplorer(page)
  await page.getByText('Morning').click()
  const editor = page.locator('#preview .ProseMirror')
  await expect(editor).toBeFocused()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('Day breaks slowly')
  await page.keyboard.press('ControlOrMeta+Shift+p')
  await page.locator('#command-diff').click()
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
  await review.getByRole('button', { name: 'Keep' }).click()
  await review.getByText('Apply 1 revert').click()
  await expect(editor).toHaveText('Night breaks slowly')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(editor).toHaveText('Day breaks slowly')
  await page.keyboard.press('ControlOrMeta+Shift+p')
  await page.locator('#command-diff').click()
  await page.getByLabel('Git revision').selectOption('abc1235')
  await expect(review).toContainText('Change 1 of 1')
  await page.keyboard.press('Escape')
  await page.keyboard.press('ControlOrMeta+s')
  await expect(page.locator('#file-status')).toHaveText('Saved')
})

test('Git review handles an untracked file', async ({ page }) => {
  await openWithExplorer(page)
  await page.getByText('Night').click()
  await expect(page.locator('#preview .ProseMirror')).toBeFocused()
  await page.keyboard.press('ControlOrMeta+Shift+p')
  await page.locator('#command-diff').click()
  await expect(page.locator('#review')).toContainText('No Git history')
  await page.getByRole('button', { name: 'Close' }).click()
  await expect(page.locator('#preview .ProseMirror')).toBeFocused()
})

test('review restores a deleted paragraph with its formatting', async ({ page }) => {
  await openWithExplorer(page)
  await page.getByText('Morning').click()
  const editor = page.locator('#preview .ProseMirror')
  await expect(editor).toBeFocused()
  await page.keyboard.press('ControlOrMeta+Shift+p')
  await page.locator('#command-diff').click()
  await page.getByLabel('Git revision').selectOption('abc1235')
  await expect(page.locator('#review')).toContainText('No changes')
  await page.getByLabel('Git revision').selectOption('abc1236')
  await expect(editor.locator('.review-old')).toContainText('Birds sing.')
  await page.getByRole('button', { name: 'Revert' }).click()
  await page.getByText('Apply 1 revert').click()
  await expect(editor.locator('strong')).toHaveText('Birds')
  await expect(page.locator('#count')).toHaveText('4 words')
  await expect(page.locator('#file-status')).toHaveText('Unsaved changes')
})

test('chapter scenes navigate and save together as Markdown rules', async ({ page }) => {
  await openWithExplorer(page)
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
  await page.locator('#explorer').getByRole('button', { name: 'Scene 2', exact: true }).click()
  await expect(page.locator('.breadcrumbs')).toContainText('Scene 2')
  await expect(page.locator('#explorer [aria-current="location"]')).toHaveText('Scene 2')
  await page.keyboard.press('ArrowRight')
  await page.locator('#scene-title').click()
  const scenes = page.locator('#scene-title-menu')
  await expect(scenes.locator('button')).toHaveText(['Scene 1', 'Scene 2', 'Scene 3'])
  await expect(scenes.locator('[aria-current]')).toHaveText('Scene 2')
  await scenes.getByText('Scene 2').click()
  await expect(editor).toBeFocused()
  await page.keyboard.type('New ')
  await expect(editor.locator('p')).toHaveText(['First', 'New Second', 'Third'])
  await page.locator('#scene-title').click()
  await scenes.getByText('Scene 1').click()
  await expect(editor).toBeFocused()
  await expect(page.locator('.breadcrumbs')).toContainText('Scene 1')
  expect(await page.evaluate(() => getSelection()?.anchorOffset)).toBe(0)
  await expect(page.locator('#file-status')).toHaveText('Unsaved changes')
  await page.keyboard.press('ControlOrMeta+s')
  await expect(page.locator('#file-status')).toHaveText('Saved')
  await expect(page.locator('#count')).toHaveText('4 words')
  await page.getByText('Morning').click()
  await page.getByText('Finale').click()
  await expect(editor.locator('hr')).toHaveCount(2)
  await expect(page.getByRole('button', { name: 'Scene 3', exact: true })).toBeVisible()
})

test('document properties save goals in YAML and manage beats in prose', async ({ page }) => {
  await openWithExplorer(page)
  await page.getByText('Morning').click()
  await page.locator('#toggle-properties').click()
  const panel = page.locator('#properties')
  await expect(panel.getByLabel('Title', { exact: true })).toHaveValue('Morning')
  await expect(panel.getByLabel('ID', { exact: true })).toHaveCount(0)
  await expect(panel.getByLabel('Position', { exact: true })).toHaveCount(0)
  const heading = page.getByRole('textbox', { name: 'Chapter title' })
  await expect(heading).toHaveValue('Morning')
  await heading.fill('Dawn')
  await expect(panel.getByLabel('Title', { exact: true })).toHaveValue('Dawn')
  await expect(page.locator('.file-row').filter({ hasText: 'Dawn' })).toHaveAttribute('aria-current', 'page')
  await expect(page.locator('#document-title')).toHaveText('Chapter 2 · Dawn')
  await panel.getByLabel('Title', { exact: true }).fill('Sunrise')
  await expect(heading).toHaveValue('Sunrise')
  await panel.getByLabel('Word target').fill('2400')
  await page.locator('#count').click()
  await expect(page.getByRole('progressbar')).toHaveAttribute('max', '2400')
  await expect(page.locator('#reading-time')).toHaveAttribute('title', /180 words per minute/)
  await panel.getByLabel('Tags').fill('act one, opening')
  await panel.getByLabel('Tags').press('Enter')
  await panel.getByLabel('Color for opening').selectOption('Rose')
  await panel.getByText('Story details').click()
  await panel.getByLabel('Characters', { exact: true }).fill('Ada, Ben')
  await panel.getByLabel('Places', { exact: true }).fill('London, Paris')
  await panel.getByLabel('Places', { exact: true }).press('Enter')
  await expect(panel.locator('.property-pill')).toHaveCount(6)
  for (const item of ['Ben', 'London', 'act one']) {
    await panel.getByRole('button', { name: 'Remove ' + item }).click()
  }
  await expect(panel.locator('.property-pill')).toHaveCount(3)
  await panel.getByText('Beats (0)').click()
  await panel.getByText('Add beat').click()
  await page.getByRole('dialog').getByLabel('Label').fill('Arrival beat')
  await page.keyboard.press('Enter')
  await expect(panel.getByText('Beats (1)')).toBeVisible()
  await expect(page.locator('#file-status')).toHaveText('Unsaved changes')
  await panel.getByRole('button', { name: 'Close properties' }).click()
  await page.keyboard.press('ControlOrMeta+s')
  await expect(page.locator('#file-status')).toHaveText('Saved')
  await expect(page.locator('#explorer [aria-current]')).toContainText('Sunrise')
  await expect(page.locator('#preview [data-beat]')).toHaveText('Arrival beatPlanned')
  await expect(page.locator('#count')).toHaveText('2 words')
  await page.locator('#count').click()
  await expect(page.locator('#writing-summary')).toContainText('2,400 words')
  await expect(page.locator('#writing-summary')).toContainText('<0.1%')
  await page.locator('#toggle-properties').click()
  await expect(panel.getByLabel('Word target')).toHaveValue('2400')
  await expect(panel.getByLabel('Color for opening')).toHaveValue('Rose')
  await panel.getByText('Story details').click()
  await expect(panel.locator('.property-pill')).toHaveCount(3)
  for (const item of ['Ada', 'Paris', 'opening']) {
    await expect(panel.getByLabel('Color for ' + item)).toBeVisible()
  }
  await panel.getByText('Beats (1)').click()
  await panel.getByText('Arrival beat').click()
  await expect(page.locator('#preview [data-beat]')).toHaveClass(/ProseMirror-selectednode/)
  await panel.getByRole('button', { name: 'Edit beat Arrival beat' }).click()
  await page.getByRole('dialog').getByLabel('Label').fill('New beat')
  await page.keyboard.press('Enter')
  await expect(panel.getByText('New beat')).toBeVisible()
  await panel.getByRole('button', { name: 'Remove beat New beat' }).click()
  await expect(panel.getByText('Beats (0)')).toBeVisible()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(panel.getByText('New beat')).toBeVisible()
  await page.keyboard.press('ControlOrMeta+z')
  await page.locator('#explorer').getByText('Story Bible').click()
  await page.locator('#explorer').getByText('Ada').click()
  await expect(panel.getByLabel('Aliases')).toBeVisible()
  await expect(panel.getByLabel('ID', { exact: true })).toHaveCount(0)
  await expect(panel.getByLabel('Word target')).toHaveCount(0)
})

test('properties stay recoverable after a failed save and reset independently of prose', async ({ page }) => {
  await openWithExplorer(page)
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
  await page.keyboard.press('ControlOrMeta+s')
  await expect(page.locator('#file-status')).toHaveText('Invalid properties')
  await expect(panel.getByLabel('Summary')).toHaveValue('An outline')
  await panel.getByText('Reset properties').click()
  await expect(panel.getByLabel('Summary')).toHaveValue('')
  await expect(editor).toHaveText('Edited prose')
  await expect(page.locator('#file-status')).toHaveText('Unsaved changes')
})

for (const source of ['palette', 'triple Enter']) {
  test('creates and opens a chapter via ' + source, async ({ page }) => {
    await openWithExplorer(page)
    await page.getByText('Finale').click()
    const editor = page.locator('#preview .ProseMirror')
    await expect(editor).toBeFocused()
    await page.keyboard.type('Opening')
    if (source === 'palette') {
      await page.keyboard.press('ControlOrMeta+Shift+p')
      await page.locator('dialog').getByText('New chapter').click()
    } else {
      for (let i = 0; i < 3; i++) await page.keyboard.press('Enter')
    }
    await expect(page.locator('#explorer [aria-current]').filter({ hasText: 'Chapter 6' })).toBeVisible()
    await expect(editor).toBeFocused()
    await expect(editor).toHaveText('')
    await page.getByText('Finale').click()
    await expect(editor).toHaveText('Opening')
    await expect(editor.locator('hr')).toHaveCount(0)
  })
}

test('startup restores the last vault and chapter', async ({ page }) => {
  await page.keyboard.press('ControlOrMeta+o')
  await expect(page.locator('#total')).toContainText('Novel')
  await page.reload()
  await expect(page.locator('#preview .ProseMirror')).toHaveText('Day breaks')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.locator('#toggle-explorer').click()
  await page.reload()
  await expect(page.locator('#explorer')).toContainText('Novel')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('#preview .ProseMirror')).toHaveText('Day breaks')
})

test('an unavailable last vault shows the manager and allows another choice', async ({ page }) => {
  await page.evaluate(() => sessionStorage.setItem('chosen', 'missing'))
  await page.reload()
  await expect(page.locator('#welcome')).toContainText('Could not reopen')
  await expect(page.locator('.ProseMirror')).toHaveCount(0)
  await page.keyboard.press('ControlOrMeta+o')
  await expect(page.locator('#total')).toContainText('Novel')
})

test('first run offers both vault actions and creates directly into the editor', async ({ page }) => {
  await expect(page.locator('#welcome')).toContainText('Open vault')
  await page.locator('#welcome').getByText('Create vault').click()
  await page.getByLabel('Vault name').fill('New')
  await page.getByText('Choose parent folder…').click()
  await expect(page.locator('#preview .ProseMirror')).toBeEditable()
  await expect(page.locator('#welcome')).toBeHidden()
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('example vault supports renaming, picker cancellation and retry', async ({ page }) => {
  await page.getByRole('button', { name: 'Start with an example' }).click()
  const name = page.getByLabel('Vault name')
  await expect(name).toHaveValue("The Dead Man's Key")
  await name.fill('My Janus')
  await page.evaluate(() => sessionStorage.setItem('cancelExample', 'yes'))
  const choose = page.getByText('Choose parent folder…')
  await choose.click()
  await expect(name).toBeEnabled()
  await expect(name).toHaveValue('My Janus')
  await page.evaluate(() => sessionStorage.removeItem('cancelExample'))
  await choose.click()
  await expect(page.locator('#preview .ProseMirror')).toHaveText('The dead rarely asked for help')
  expect(await page.evaluate(() => sessionStorage.getItem('exampleName'))).toBe('My Janus')
  await page.keyboard.press('ControlOrMeta+Shift+o')
  await page.getByRole('button', { name: 'Start with an example' }).click()
  await expect(name).toHaveValue("The Dead Man's Key")
})

test('New vault in the command palette opens a blank chapter', async ({ page }) => {
  await page.keyboard.press('ControlOrMeta+Shift+p')
  await page.keyboard.type('new vault')
  await page.keyboard.press('Enter')
  await page.getByLabel('Vault name').fill('New')
  await page.getByText('Choose parent folder…').click()
  await expect(page.locator('#preview .ProseMirror')).toBeEditable()
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('proofing language is saved from the explorer', async ({ page }) => {
  await openWithExplorer(page)
  const proofing = page.locator('#explorer').getByLabel('Proofing')
  await proofing.selectOption('UK')
  await page.reload()
  await expect(proofing).toHaveValue('UK')
  await proofing.selectOption('')
  await expect(page.locator('footer select')).toHaveCount(0)
})

test('Saved lists file revisions and opens the selected comparison', async ({ page }) => {
  await openWithExplorer(page)
  await page.getByText('Morning').click()
  await page.locator('#file-status').click()
  const history = page.getByRole('region', { name: 'Revision history' })
  await expect(history.getByRole('button')).toHaveCount(3)
  await history.getByText(/Full scene/).click()
  await expect(page.getByLabel('Git revision')).toHaveValue('abc1236')
  await expect(page.locator('#review')).toContainText('Change 1 of 1')
})

test('switching goal types converts the target and shows one progress bar', async ({ page }) => {
  await openWithExplorer(page)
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
  await openWithExplorer(page)
  const explorer = page.locator('#explorer')
  await explorer.getByText('Morning').click()
  await page.getByRole('button', { name: 'Split view' }).click()
  await expect(page.locator('#quick-results [title="Chapters/d.md"]')).toHaveCount(0)
  await page.locator('#quick-results [title="Chapters/a.md"]').click()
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
  await page.locator('#quick-results [title="Chapters/c.md"]').click()
  await page.getByRole('button', { name: 'Split view' }).click()
  await page.locator('#quick-results [title="StoryBible/Characters/ada.md"]').click()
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
  await list.getByLabel('Second', { exact: true }).press('Shift+F10')
  await list.getByText('Rename').last().click()
  await list.getByLabel('Display name').fill('Notebook')
  await list.getByText('Save').click()
  await expect(list.getByText('Notebook')).toBeVisible()
  await list.getByLabel('Notebook', { exact: true }).press('Shift+F10')
  await list.getByText('Remove from list').last().click()
  await expect(list.getByText('Notebook')).toHaveCount(0)
  await list.getByText('Locate…').click()
  await expect(page.locator('#preview .ProseMirror')).toHaveText('Loose')
})

test('Switch vault preserves the current editor when a save fails', async ({ page }) => {
  await page.locator('#welcome').getByText('Create vault').click()
  await page.getByLabel('Vault name').fill('New')
  await page.getByText('Choose parent folder…').click()
  await expect(page.locator('#preview .ProseMirror')).toBeFocused()
  await page.keyboard.type('Unsaved')
  await page.keyboard.press('ControlOrMeta+Shift+p')
  await page.keyboard.type('switch vault')
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Second', exact: true }).click()
  await expect(dialog).toContainText('Save blocked')
  await expect(page.locator('#preview .ProseMirror')).toHaveText('Unsaved')
  await dialog.getByText('Close').click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('Opening')
  await page.keyboard.press('ControlOrMeta+Shift+p')
  await page.keyboard.type('switch vault')
  await page.keyboard.press('Enter')
  await dialog.getByRole('button', { name: 'Second', exact: true }).click()
  await expect(page.locator('#preview .ProseMirror')).toHaveText('Loose')
})

test('searches aliases and warns about conflicting sheet names before saving', async ({ page }) => {
  await openWithExplorer(page)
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
  await panel.getByLabel('Tags').press('Enter')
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
  await openWithExplorer(page)
  const tree = page.locator('#explorer')
  const back = page.getByRole('button', { name: 'Back', exact: true })
  const forward = page.getByRole('button', { name: 'Forward', exact: true })
  const title = page.locator('#document-title')
  await tree.getByText('Morning').click()
  await expect(back).toBeDisabled()
  await expect(tree.getByRole('button', { name: 'New chapter' })).toHaveCount(0)
  await title.click()
  const chapters = page.locator('#document-title-menu')
  await expect(chapters.locator('button')).toHaveText([
    'Chapter 1 · Arrival',
    'Chapter 2 · Morning',
    'Chapter 3 · Night',
    'Chapter 4 · Finale',
    'loose',
  ])
  await expect(chapters.locator('[aria-current]')).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(chapters.getByText(/Night/)).toBeFocused()
  await chapters.getByText(/Finale/).click()
  await expect(title).toContainText('Finale')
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

test('sidebar icons open the selected tool and cycle independently', async ({ page }) => {
  const left = page.locator('#toggle-explorer')
  const right = page.locator('#toggle-properties')
  await openWithExplorer(page)
  await page.getByText('Finale').click()
  const exportButton = page.getByLabel('Document tools').getByRole('button', { name: 'Export manuscript' })
  await exportButton.click()
  const dialog = page.getByRole('dialog', { name: 'Export manuscript' })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(exportButton).toBeVisible()
  await left.click()
  await page.locator('.icon-rail [aria-label="Story Bible"]').click()
  await expect(page.getByLabel('Search Story Bible')).toBeVisible()
  await left.click()
  await right.click()
  await right.click()
  await page.locator('.icon-rail [aria-label="Entities"]').click()
  await expect(page.locator('#entities')).toBeVisible()
  await right.click()
  await left.click()
  await expect(page.locator('.icon-rail')).toHaveCount(1)
  await right.click()
  await expect(page.locator('.icon-rail')).toHaveCount(0)
})

test('Quick Open ranks exact and prefix titles before typos', async ({ page }) => {
  await page.evaluate(() => sessionStorage.setItem('rankTitles', '1'))
  await page.keyboard.press('ControlOrMeta+o')
  const input = page.getByRole('combobox', { name: 'Search files' })
  const names = page.locator('#quick-results .quick-name')
  await input.fill('Morning')
  await expect(names).toHaveText(['Chapter 2 · Morning', 'Chapter 3 · Morning Light', 'Chapter 1 · Mornign'])
  for (const query of ['Mornxng', 'Mornxing', 'Mornng']) {
    await input.fill(query)
    await expect(names.first()).toContainText('Morning')
  }
})

test('Quick Open distinguishes duplicate titles and Escape restores editor focus', async ({ page }) => {
  await page.evaluate(() => sessionStorage.setItem('duplicateTitles', '1'))
  const kb = page.keyboard
  await kb.press('ControlOrMeta+o')
  const input = page.getByRole('combobox', { name: 'Search files' })
  await input.fill('Arrival')
  await kb.press('Enter')
  const editor = page.locator('#preview .ProseMirror')
  await expect(editor).toBeFocused()
  await kb.press('ControlOrMeta+p')
  await input.fill('Morning')
  const rows = page.locator('#quick-results [role=option]')
  await expect(rows).toHaveCount(2)
  for (const path of ['Chapters/c.md', 'Chapters/d.md']) {
    await expect(rows.getByText(path, { exact: true })).toBeVisible()
  }
  await kb.press('ArrowDown')
  await kb.press('Escape')
  await expect(input).toBeHidden()
  await expect(editor).toBeFocused()
  await expect(page.locator('#document-title')).toContainText('Arrival')
})

test('Quick Open blocks a failed save and allows switching after a successful retry', async ({ page }) => {
  const kb = page.keyboard
  await kb.press('ControlOrMeta+o')
  const input = page.getByRole('combobox', { name: 'Search files' })
  await input.fill('Finale')
  await kb.press('Enter')
  const editor = page.locator('#preview .ProseMirror')
  await expect(editor).toBeFocused()
  await kb.type('Unsaved')
  await kb.press('ControlOrMeta+p')
  await expect(page.locator('#file-status')).toHaveText('Save blocked')
  await expect(input).toBeHidden()
  await expect(page.locator('#document-title')).toContainText('Finale')
  await expect(editor).toHaveText('Unsaved')
  await editor.click()
  await kb.press('ControlOrMeta+a')
  await kb.type('Opening')
  await kb.press('ControlOrMeta+p')
  await input.fill('Morning')
  await kb.press('Enter')
  await expect(page.locator('#document-title')).toContainText('Morning')
  await kb.press('ControlOrMeta+p')
  await input.fill('Finale')
  await kb.press('Enter')
  await expect(editor).toHaveText('Opening')
})

test('Quick Open searches titles, aliases and paths, filters files and opens a split', async ({ page }) => {
  const kb = page.keyboard
  await kb.press('ControlOrMeta+o')
  const picker = page.getByRole('dialog', { name: 'Quick Open' })
  const input = picker.getByRole('combobox')
  const rows = picker.getByRole('option')
  await expect(input).toBeFocused()
  await expect(rows.first()).toContainText('Chapter 1 · Arrival')
  await kb.press('ArrowRight')
  await expect(picker.getByRole('button', { name: 'Chapters' })).toHaveAttribute('aria-pressed', 'true')
  await input.fill('no such file')
  await kb.press('ArrowLeft')
  await kb.press('ArrowLeft')
  await expect(picker.getByRole('button', { name: 'Items' })).toHaveAttribute('aria-pressed', 'true')
  await kb.press('ArrowLeft')
  await expect(picker.getByRole('button', { name: 'Places' })).toHaveAttribute('aria-pressed', 'true')
  await expect(input).toHaveValue('no such file')
  await input.clear()
  await expect(rows).toHaveCount(1)
  await expect(rows).toContainText('harbor')
  await input.fill('countess')
  await expect(picker.getByRole('status')).toHaveText('No matching files')
  await picker.getByRole('button', { name: 'Characters' }).click()
  await expect(rows.first()).toHaveAttribute('title', 'StoryBible/Characters/ada.md')
  await picker.getByRole('button', { name: 'All' }).click()
  await input.fill('b.md')
  await expect(rows.first()).toContainText('Arrival')
  await input.fill('mrng')
  await expect(rows.first()).toContainText('Morning')
  await input.fill('2')
  await kb.press('Enter')
  await expect(page.locator('#document-title')).toContainText('Morning')
  await kb.press('ControlOrMeta+p')
  await expect(picker.locator('[aria-current]')).toContainText('Morning')
  await input.fill('countess')
  await kb.press('Shift+Enter')
  await expect(page.locator('.pane-title')).toHaveCount(2)
  await expect(page.locator('#document-title')).toContainText('Ada')
  await kb.press('ControlOrMeta+p')
  await expect(picker.locator('.quick-group').first()).toHaveText('Recent')
  await expect(rows.first()).toContainText('Morning')
  await expect(rows).toHaveCount(7)
  await kb.press('ArrowDown')
  await expect(picker.locator('[aria-selected=true]')).toContainText('Arrival')
  await kb.press('Shift+Enter')
  await expect(page.locator('#document-title')).toContainText('Arrival')
  await expect(page.locator('.pane-title')).toHaveCount(2)
  await expect(page.locator('main[aria-label="StoryBible/Characters/ada.md"]')).toBeVisible()
})

test('explorer shares file icons with Quick Open and fits the minimum width', async ({ page }) => {
  await openWithExplorer(page)
  const pane = page.locator('#explorer')
  await pane.getByText('Morning').click()
  await pane.getByText('Story Bible').click()
  await expect(pane.locator('[data-kind=Chapters]')).toHaveCount(5)
  await expect(pane.locator('[data-kind=Characters]')).toHaveCount(1)
  await expect(pane.locator('[data-kind=Places]')).toHaveCount(1)
  const resize = pane.getByRole('separator')
  for (let i = 0; i < 5; i++) await resize.press('ArrowLeft')
  await expect(pane).toHaveCSS('width', '180px')
  expect(await pane.locator('nav').evaluate((nav) => nav.scrollWidth <= nav.clientWidth)).toBe(true)
  await pane.getByRole('button', { name: 'Quick Open' }).click()
  await expect(page.getByRole('combobox', { name: 'Search files' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(pane.locator('[aria-current=page]')).toContainText('Morning')
  await pane.getByLabel('Search Story Bible').fill('nothing-here')
  await expect(pane.getByText('No matching names or aliases.')).toBeVisible()
})

test('pin, filter, switch by keyboard and close to the manager', async ({ page }) => {
  const list = page.locator('#welcome .recent-vaults')
  await list.getByLabel('Second', { exact: true }).press('Shift+F10')
  await list.getByText('Pin', { exact: true }).click()
  await expect(list.getByText('Pinned')).toBeVisible()
  await list.getByLabel('Second', { exact: true }).press('Shift+F10')
  await list.getByText('Unpin').click()
  await list.getByLabel('Search vaults').fill('/sec')
  await expect(list.getByText('Locate…')).toHaveCount(0)
  await page.keyboard.press('ArrowDown')
  await expect(list.getByRole('button', { name: 'Second', exact: true })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('#preview .ProseMirror')).toHaveText('Loose')
  await page.keyboard.press('ControlOrMeta+Shift+o')
  await expect(page.getByRole('dialog')).toContainText('Your vaults')
  await page.keyboard.press('Escape')
  await page.keyboard.press('ControlOrMeta+Shift+p')
  await page.keyboard.type('close vault')
  await page.keyboard.press('Enter')
  await expect(list).toBeVisible()
  await expect(page.locator('#workspace, .ProseMirror')).toHaveCount(0)
})

test('launcher settings can change the Quick Start destination', async ({ page }) => {
  await page.locator('#welcome').getByText('Settings').click()
  const settings = page.locator('#preferences')
  await expect(settings).toContainText('/Documents/Threadmark')
  await settings.getByText('Choose Quick Start folder…').click()
  await expect(settings).toContainText('/Stories')
  await settings.getByText('Done').click()
  await expect(page.locator('#welcome')).toBeVisible()
})

test('Book Properties saves both tabs and retains custom YAML', async ({ page }) => {
  await openWithExplorer(page)
  await page.getByRole('button', { name: 'Book Properties', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Book Properties' })
  await dialog.getByLabel('Title', { exact: true }).fill('Evening')
  await dialog.getByText('Writing Goals').click()
  await expect(dialog.getByLabel('Seconds')).toHaveValue('5')
  await dialog.getByLabel('Target word count').fill('-3')
  await expect(dialog.getByText('Save')).toBeDisabled()
  await dialog.getByLabel('Target word count').fill('1000')
  await dialog.getByText('Save').click()
  await expect(dialog).toBeHidden()
  const yaml = await page.evaluate(() => sessionStorage.getItem('book'))
  for (const part of [
    'title: Evening # keep',
    'custom: [',
    'reading_time_seconds: 65',
    'custom: true',
    'words: 1000',
  ])
    expect(yaml).toContain(part)
})

test('Book Properties creates a minimal book only on Save', async ({ page }) => {
  await openWithExplorer(page)
  await page.evaluate(() => sessionStorage.setItem('emptyBook', '1'))
  await page.keyboard.press('ControlOrMeta+Shift+p')
  await page.locator('dialog').getByText('Book Properties…').click()
  const dialog = page.getByRole('dialog', { name: 'Book Properties' })
  await dialog.getByLabel('Author').fill('Discard')
  await dialog.getByText('Cancel').click()
  expect(await page.evaluate(() => sessionStorage.getItem('book'))).toBeNull()
  await page.getByRole('button', { name: 'Book Properties', exact: true }).click()
  await dialog.getByLabel('Title', { exact: true }).fill('Moonrise')
  await dialog.getByText('Save').click()
  await expect(dialog).toBeHidden()
  expect(await page.evaluate(() => sessionStorage.getItem('book'))).toBe('title: Moonrise\n')
})

test('chapter status and custom properties save with their YAML types', async ({ page }) => {
  await page.evaluate(() => sessionStorage.setItem('metadata', '1'))
  await openWithExplorer(page)
  await page.getByText('Morning').click()
  await page.locator('#toggle-properties').click()
  const panel = page.locator('#properties')
  await panel.getByLabel('Status', { exact: true }).fill('fact-checking')
  await panel.getByText('Custom properties (1)').click()
  await panel.getByText('+ Add property').click()
  await panel.getByLabel('Property name').fill('position')
  await expect(panel.getByText('Apply')).toBeDisabled()
  await panel.getByLabel('Property name').fill('act')
  await panel.getByLabel('Value type').selectOption('Number')
  await panel.getByLabel('Property value').fill('3')
  await panel.getByText('Apply').click()
  await page.keyboard.press('ControlOrMeta+s')
  const yaml = () => page.evaluate(() => sessionStorage.getItem('Chapters/d.md'))
  await expect.poll(yaml).toContain('act: 3')
  expect(await yaml()).toContain('status: fact-checking')
  expect(await yaml()).toContain('title: Morning # note')
  await panel.getByRole('button', { name: 'Edit act' }).click()
  await panel.getByText('Remove', { exact: true }).click()
  await page.keyboard.press('ControlOrMeta+s')
  await expect.poll(yaml).not.toContain('act: 3')
})

test('Story Bible summary and custom links keep indexed first appearance out of YAML until overridden', async ({
  page,
}) => {
  await page.evaluate(() => sessionStorage.setItem('metadata', '1'))
  await openWithExplorer(page)
  await page.locator('#explorer').getByText('Story Bible').click()
  await page.locator('#explorer').getByText('Ada').click()
  await page.locator('#toggle-properties').click()
  const panel = page.locator('#properties')
  await expect(panel.getByText('First indexed appearance · Arrival')).toBeVisible()
  await panel.getByLabel('Summary').fill('A mathematician')
  await panel.getByText('Custom properties (1)').click()
  await panel.getByText('+ Add property').click()
  await panel.getByLabel('Property name').fill('home')
  await panel.getByLabel('Value type').selectOption('Wikilink')
  await panel.getByLabel('Property value').fill('Port')
  await panel.getByText('Apply').click()
  await page.keyboard.press('ControlOrMeta+s')
  const yaml = () => page.evaluate(() => sessionStorage.getItem('StoryBible/Characters/ada.md'))
  await expect.poll(yaml).toContain('[[Port]]')
  expect(await yaml()).toContain('summary: A mathematician')
  expect(await yaml()).not.toContain('first_appearance')
  await panel.getByLabel('First appearance').fill('[[Finale]]')
  await page.keyboard.press('ControlOrMeta+s')
  await expect.poll(yaml).toContain('first_appearance:')
  await expect(panel.getByText('First indexed appearance · Arrival')).toBeHidden()
})

test('left History opens a selected Git revision and returns to Explorer', async ({ page }) => {
  await openWithExplorer(page)
  await page.getByText('Morning').click()
  const sidebar = page.locator('#explorer')
  await sidebar.getByRole('button', { name: 'History', exact: true }).click()
  await sidebar.getByText(/Full scene/).click()
  await expect(page.getByLabel('Git revision')).toHaveValue('abc1236')
  await page.locator('#review').getByText('Done').click()
  await sidebar.getByRole('button', { name: 'Explorer', exact: true }).click()
  await expect(sidebar.getByText('Morning')).toBeVisible()
})

test('sidebar shortcuts switch tabs and preserve unsaved edits', async ({ page }) => {
  await openWithExplorer(page)
  await page.getByText('Morning').click()
  await page.keyboard.press('ControlOrMeta+Shift+Backslash')
  const panel = page.locator('#properties')
  await panel.getByLabel('Title', { exact: true }).fill('Daybreak')
  await page.keyboard.press('ControlOrMeta+Shift+e')
  await expect(panel.getByRole('button', { name: 'Entities', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await page.keyboard.press('ControlOrMeta+Shift+e')
  await expect(panel).toBeHidden()
  await page.keyboard.press('ControlOrMeta+Shift+Backslash')
  await expect(panel.getByLabel('Title', { exact: true })).toHaveValue('Daybreak')
  await page.keyboard.press('ControlOrMeta+Shift+Backslash')
  await expect(panel).toBeHidden()
})

test('writing summary edits and clears the chapter goal without losing metadata', async ({ page }) => {
  await page.evaluate(() => sessionStorage.setItem('metadata', 'true'))
  await openWithExplorer(page)
  await page.getByText('Morning').click()
  await page.locator('#count').click()
  const summary = page.locator('#writing-summary')
  await summary.getByLabel('Word target').fill('180')
  await summary.getByLabel('Goal type').selectOption('reading_time_seconds')
  await expect(summary.getByLabel('Reading time (seconds)')).toHaveValue('60')
  await summary.getByLabel('Reading time (seconds)').fill('90')
  const saved = () => page.evaluate(() => sessionStorage.getItem('Chapters/d.md'))
  await expect.poll(saved).toContain('reading_time_seconds: 90')
  await expect(summary.getByRole('progressbar')).toHaveAttribute('max', '90')
  await summary.getByLabel('Reading time (seconds)').fill('')
  await expect.poll(saved).not.toContain('writing_goals')
  expect(await saved()).toContain('custom: keep')
})

test('chapter annotations filter, navigate, update status, and open linked sheets', async ({ page }) => {
  await openWithExplorer(page)
  await page.getByText('Morning').click()
  await page.getByLabel('Document tools').getByLabel('Annotations').click()
  const panel = page.getByLabel('Chapter annotations')
  await panel.getByText('Add note').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Text', { exact: true }).fill('Check timeline')
  await dialog.getByLabel('Details').fill('Ask [[Countess]] about the train')
  await dialog.getByLabel('Priority').selectOption('high')
  await dialog.getByText('Save note').click()
  await expect(panel.getByText('High priority')).toBeVisible()
  await panel.getByLabel('Search annotations').fill('missing')
  await expect(panel.getByText('High priority')).toHaveCount(0)
  await panel.getByLabel('Search annotations').fill('train')
  await panel.getByLabel('Status for Check timeline').selectOption('resolved')
  await expect(panel).toContainText('0 unresolved')
  await panel.getByLabel('Filter annotations').selectOption('open')
  await expect(panel.getByText('High priority')).toHaveCount(0)
  await panel.getByLabel('Filter annotations').selectOption('resolved')
  await panel.getByText('Check timeline').click()
  await expect(page.locator('#preview [data-note]')).toHaveClass(/ProseMirror-selectednode/)
  await panel.getByRole('button', { name: 'Countess', exact: true }).click()
  await expect(page.locator('#document-title')).toHaveText('Ada')
})

test('Story Bible browser creates from a section and opens the template without a chapter', async ({
  page,
}) => {
  await page.evaluate(() => {
    sessionStorage.setItem('empty', '1')
    const bridge = Reflect.get(window, '__TAURI_INTERNALS__')
    const original = bridge.invoke
    bridge.invoke = (command: string, args: { kind: string; name: string }) => {
      if (command !== 'create_sheet') return original(command, args)
      Reflect.set(window, 'created', args)
      return {
        path: 'StoryBible/Items/Beacon.md',
        navigation: { title: args.name },
        frontmatter: 'type: object',
        words: 1,
        body: '## Origins',
      }
    }
  })
  await page.keyboard.press('ControlOrMeta+o')
  const tree = page.locator('#explorer')
  await tree.getByLabel('New Story Bible entry').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('button', { name: /^Create / })).toHaveCount(3)
  await page.keyboard.press('Escape')
  await tree.getByLabel('New item', { exact: true }).click()
  await expect(dialog.getByRole('button', { name: /^Create / })).toHaveCount(1)
  await dialog.getByLabel('Canonical name').fill('Beacon')
  await dialog.getByLabel('Aliases').fill('The Light')
  await dialog.getByRole('button', { name: 'Create item' }).click()
  await expect(page.locator('#preview .ProseMirror')).toContainText('Origins')
  await expect(tree.locator('[aria-current=page]')).toContainText('Beacon')
  expect(await page.evaluate(() => Reflect.get(window, 'created'))).toEqual({
    kind: 'object',
    name: 'Beacon',
    aliases: ['The Light'],
  })
})

test('Story Bible deletion preserves the other editor and supports restore and confirmed purge', async ({
  page,
}) => {
  await openWithExplorer(page)
  await page.evaluate(() => {
    const bridge = Reflect.get(window, '__TAURI_INTERNALS__')
    const original = bridge.invoke
    const path = 'StoryBible/Characters/ada.md'
    let trashed = false
    bridge.invoke = async (command: string, args: { index: number; path: string; id: string }) => {
      if (command === 'sheet_references' && args.path === path)
        return { chapters: 2, prose: 7, beats: 3, scenes: 1, properties: 2, sheets: 0 }
      if (command === 'trash_sheet' && args.path === path) {
        trashed = true
        return
      }
      if (command === 'list_sheet_trash')
        return trashed ? [{ id: 'slot', path, name: 'Ada', deleted_at: 1700000000 }] : []
      if (command === 'restore_sheet' && args.id === 'slot') {
        trashed = false
        return {
          path,
          navigation: { title: 'Ada' },
          words: 2,
          body: 'A character',
          frontmatter: 'title: Ada',
        }
      }
      if (command === 'purge_sheet' && args.id === 'slot') {
        trashed = false
        return
      }
      if (command === 'save_file') {
        Reflect.set(window, 'savedIndex', args.index)
        return { body: Reflect.get(args, 'body'), words: 2 }
      }
      return original(command, args)
    }
  })
  const tree = page.locator('#explorer')
  await tree.getByText('Story Bible').click()
  await tree.getByText('harbor', { exact: true }).click()
  await tree.getByText('Ada', { exact: true }).click({ button: 'right' })
  await page.getByText('Open in split view', { exact: true }).click()
  await expect(page.locator('#preview .ProseMirror')).toHaveText('A character')
  const dialog = page.getByRole('dialog')
  async function preview() {
    await tree.locator('.sheet-row button').filter({ hasText: 'Ada' }).first().press('Shift+F10')
    await dialog.getByText('Delete…').click()
    await expect(dialog).toContainText('References in 2 chapters')
    await expect(dialog.locator('dd')).toHaveText(['7', '2', '3', '1', '0'])
  }
  await preview()
  await dialog.getByText('Cancel').click()
  await preview()
  await dialog.getByText('Move to Trash', { exact: true }).click()
  await expect(tree.getByText('Ada', { exact: true })).toHaveCount(0)
  const editor = page.locator('#preview .ProseMirror')
  await expect(editor).toHaveText('Port')
  await editor.focus()
  await page.keyboard.type('More')
  await page.keyboard.press('ControlOrMeta+s')
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'savedIndex'))).toBe(5)
  await tree.getByText('Trash', { exact: true }).click()
  await dialog.getByText('Restore').click()
  await expect(editor).toHaveText('A character')
  await preview()
  await dialog.getByText('Move to Trash', { exact: true }).click()
  await tree.getByText('Trash', { exact: true }).click()
  await dialog.getByText('Delete…').click()
  await dialog.getByText('Cancel').click()
  await dialog.getByText('Delete…').click()
  await dialog.getByRole('button', { name: 'Delete permanently' }).click()
  await expect(dialog).toContainText('Trash is empty.')
})

async function exportPalette(page: Page) {
  await page.keyboard.press('ControlOrMeta+Shift+p')
  await page.keyboard.type('Export manuscript')
  await page.keyboard.press('Enter')
  return page.getByRole('dialog', { name: 'Export manuscript' })
}

test('export offers guidance in an empty vault', async ({ page }) => {
  await page.evaluate(() => sessionStorage.setItem('empty', 'true'))
  await page.keyboard.press('ControlOrMeta+o')
  await expect(page.locator('#vault-empty')).toBeVisible()
  const dialog = await exportPalette(page)
  await expect(dialog).toContainText('Create a chapter')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
})

test('export includes live prose from both panes and pending properties in explorer order', async ({
  page,
}) => {
  await openWithExplorer(page)
  await page.locator('#explorer').getByText('Morning').click()
  await page.getByRole('button', { name: 'Split view' }).click()
  await page.locator('#quick-results [title="Chapters/a.md"]').click()
  await expect(page.locator('main[aria-label="Chapters/a.md"] .ProseMirror:visible')).toBeFocused()
  await page.keyboard.type('Final text')
  await page.locator('main[aria-label="Chapters/d.md"] .ProseMirror:visible').click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('Live prose')
  await page.keyboard.press('ControlOrMeta+Shift+Backslash')
  await page.locator('#properties').getByLabel('Title', { exact: true }).fill('Daybreak')
  const dialog = await exportPalette(page)
  await expect(dialog.locator('li')).toHaveText(['Arrival', 'Daybreak', 'Night', 'Finale', 'loose'])
  await dialog.getByRole('button', { name: 'Export…' }).click()
  const request = await page.evaluate(() => JSON.parse(sessionStorage.getItem('exportRequest')!))
  expect(request.entire).toBe(true)
  expect(request.chapters.map((c: { path: string }) => c.path)).toEqual(
    ['b', 'd', 'c', 'a', 'loose'].map((id) => 'Chapters/' + id + '.md'),
  )
  expect(request.chapters[1].body).toContain('Live prose')
  expect(request.chapters[1].frontmatter).toContain('Daybreak')
  expect(request.chapters[3].body).toContain('Final text')
})

test('slash export supports keyboard selection, native cancellation and retry', async ({ page }) => {
  await openWithExplorer(page)
  await page.locator('#explorer').getByText('Finale').click()
  await expect(page.locator('#preview .ProseMirror')).toBeFocused()
  await page.keyboard.type('/export')
  await expect(page.locator('.milkdown-slash-menu').getByText('Export', { exact: true })).toBeVisible()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Export manuscript' })
  await expect(dialog.getByRole('combobox', { name: 'Chapters' })).toBeFocused()
  await page.keyboard.press('s')
  const submit = dialog.getByRole('button', { name: 'Export…' })
  await expect(submit).toBeDisabled()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Space')
  await expect(dialog.getByLabel('Arrival')).toBeChecked()
  await dialog.getByLabel('Word layout').selectOption('reading_copy')
  await dialog.getByLabel('Scene separator').fill('⁂')
  await dialog.getByLabel('Include title page').check()
  await submit.click()
  await expect(dialog).toBeVisible()
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('exportRequest')!))).toMatchObject({
    chapters: [{ path: 'Chapters/b.md' }],
    entire: false,
    format: 'docx',
    preset: 'reading_copy',
    title_page: true,
    scene_separator: '⁂',
  })
  await page.evaluate(() => sessionStorage.setItem('exportOutcome', 'fail'))
  await submit.click()
  await expect(dialog.getByRole('alert')).toContainText('Permission denied')
  await page.evaluate(() => sessionStorage.setItem('exportOutcome', '/Books/Novel.docx'))
  await dialog.getByText('Retry…').click()
  await expect(dialog.getByRole('status')).toContainText('/Books/Novel.docx')
})

test('whole vault shows pending changes, previews revisions and filters milestones without an open file', async ({
  page,
}) => {
  await page.evaluate(() => sessionStorage.setItem('changes', 'yes'))
  await openWithExplorer(page)
  const sidebar = page.locator('#explorer')
  await expect(sidebar.getByLabel('Modified since last revision')).toBeVisible()
  await expect(sidebar.getByLabel('New since last revision')).toBeVisible()
  await sidebar.getByRole('button', { name: 'History', exact: true }).click()
  await sidebar.getByText('Whole vault').click()
  await expect(sidebar).toContainText('3 changes since last revision')
  const filter = sidebar.getByLabel('Milestones only')
  await filter.check()
  await expect(sidebar).toContainText('No milestones here')
  await filter.uncheck()
  await sidebar.getByText('Full scene').click()
  await expect(sidebar).toContainText('Revised ending')
  await sidebar.getByText('Edited · Chapters/d.md').click()
  const patch = page.getByRole('dialog', { name: 'Revision comparison' })
  await expect(patch).toContainText('+After')
  await patch.getByText('Done').click()
  await sidebar.getByText('Mark as milestone').click()
  await page.getByLabel('Milestone name').fill('Beta Copy')
  await page.getByText('Create milestone').click()
  await filter.check()
  await expect(sidebar).toContainText('Beta Copy')
})

test('read-only split follows edits to the current file', async ({ page }) => {
  await openWithExplorer(page)
  await page.locator('#explorer').getByText('Morning').click()
  await page.getByRole('button', { name: 'Split view' }).click()
  await page.getByLabel('Read only').check()
  await page.locator('#quick-results [title="Chapters/d.md"]').click()
  const reference = page.locator('main[data-active=false] .ProseMirror')
  await expect(reference).toHaveAttribute('contenteditable', 'false')
  const writer = page.locator('#preview .ProseMirror')
  await writer.click()
  await page.keyboard.type('New passage')
  await expect(reference).toContainText('New passage')
  await page.locator('main[data-active=false] [title="Close pane"]').click()
  await expect(writer).toContainText('New passage')
})

test('Explorer opens a read-only reference beside the writer', async ({ page }) => {
  await openWithExplorer(page)
  const explorer = page.locator('#explorer')
  await explorer.getByText('Morning').click()
  await explorer.getByText('Night').click({ button: 'right' })
  await page.getByText('Open read-only in split view').click()
  const reference = page.locator('main[data-active=false] .ProseMirror')
  await expect(reference).toHaveText('Night')
  await reference.click()
  await page.keyboard.type('unchanged')
  await expect(reference).toHaveText('Night')
  await expect(page.locator('#preview .ProseMirror')).toHaveText('Day breaks')
  await page.locator('main[data-active=true] [title="Close pane"]').click()
  await expect(page.locator('#preview .ProseMirror')).toHaveText('Night')
  await expect(page.locator('.pane-title')).toHaveCount(0)
})

for (const format of ['pdf', 'epub']) {
  test(`export ${format} keeps selection and omits Word options`, async ({ page }) => {
    await openWithExplorer(page)
    await page.locator('#explorer').getByText('Finale').click()
    await expect(page.locator('#preview .ProseMirror')).toBeFocused()
    const dialog = await exportPalette(page)
    await dialog.getByRole('combobox', { name: 'Chapters' }).selectOption('selected')
    await dialog.getByLabel('Arrival').check()
    await dialog.getByLabel('Include title page').check()
    await dialog.getByLabel('File format').selectOption(format)
    await expect(dialog.getByLabel('Word layout')).toHaveCount(0)
    await expect(dialog.getByLabel('Include title page')).toHaveCount(0)
    await expect(dialog.getByLabel('Scene separator')).toHaveCount(0)
    const path = `/Books/Dawn.${format}`
    await page.evaluate((value) => sessionStorage.setItem('exportOutcome', value), path)
    await dialog.getByRole('button', { name: 'Export…' }).click()
    await expect(dialog.getByRole('status')).toContainText(`${format.toUpperCase()} saved to ${path}`)
    expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('exportRequest')!))).toEqual({
      format,
      entire: false,
      chapters: [{ path: 'Chapters/b.md', body: null, frontmatter: null }],
    })
  })
}

test('Story Bible title edits share the Properties field and preserve the sheet', async ({ page }) => {
  await page.evaluate(() => sessionStorage.setItem('metadata', '1'))
  await openWithExplorer(page)
  await page.locator('#explorer').getByText('Story Bible').click()
  await page.locator('#explorer').getByText('Ada').click()
  await page.locator('#toggle-properties').click()
  const heading = page.getByRole('textbox', { name: 'Story Bible title' })
  await expect(heading).toHaveValue('Ada')
  expect(
    await heading.evaluate((input) => getComputedStyle(input.parentElement!, '::after').borderBottomWidth),
  ).toBe('1px')
  await heading.fill('Ada Lovelace')
  await expect(page.locator('#properties').getByLabel('Title', { exact: true })).toHaveValue('Ada Lovelace')
  await expect(page.locator('#explorer .file-row[aria-current=page]')).toContainText('Ada Lovelace')
  await expect(page.locator('#preview .ProseMirror')).toHaveText('A character')
  const yaml = () => page.evaluate(() => sessionStorage.getItem('StoryBible/Characters/ada.md'))
  await expect
    .poll(async () => parse((await yaml()) ?? ''))
    .toEqual({
      id: 'ada-1',
      title: 'Ada Lovelace',
      aliases: ['Countess'],
      custom: 'keep',
    })
  await expect(heading).toBeFocused()
  await heading.press('Enter')
  await expect(page.locator('#preview .ProseMirror')).toBeFocused()
  await expect(heading).toHaveValue('Ada Lovelace')
})

test('chapter title autosaves independently of prose and Enter returns to writing', async ({ page }) => {
  await page.evaluate(() => sessionStorage.setItem('metadata', '1'))
  await openWithExplorer(page)
  await page.getByText('Morning').click()
  const heading = page.getByRole('textbox', { name: 'Chapter title' })
  const separator = () =>
    heading.evaluate((input) => {
      const style = getComputedStyle(input.parentElement!, '::after')
      return { width: style.borderBottomWidth, opacity: Number(style.opacity) }
    })
  await heading.fill('First Light')
  await expect(heading).toHaveCSS('outline-style', 'none')
  await expect(heading).toHaveCSS('box-shadow', 'none')
  await expect(heading).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  const focusedRule = await separator()
  expect(focusedRule.width).toBe('1px')
  await expect
    .poll(() => page.evaluate(() => sessionStorage.getItem('Chapters/d.md')))
    .toContain('title: First Light # note')
  await expect(heading).toBeFocused()
  await heading.press('Enter')
  const prose = page.locator('#preview .ProseMirror')
  await expect(prose).toBeFocused()
  await expect(prose).toHaveText('Day breaks')
  const rule = await separator()
  expect(rule.width).toBe('1px')
  expect(rule.opacity).toBeGreaterThan(0)
  expect(rule.opacity).toBeLessThan(focusedRule.opacity)
})

test('chapter health follows edits and remembers check selection when disabled', async ({ page }) => {
  await page.evaluate(() => sessionStorage.setItem('metadata', '1'))
  await openWithExplorer(page)
  await page.getByText('Morning').click()
  await page.locator('#toggle-properties').click()
  const health = page.locator('.chapter-health')
  const checklist = page.getByRole('button', { name: 'Checklist', exact: true })
  await checklist.click()
  await expect(health).toContainText('1 remaining')
  await health.getByText('Add a chapter summary').click()
  const summary = page.locator('#properties').getByLabel('Summary', { exact: true })
  await expect(summary).toBeFocused()
  await summary.fill('First light')
  await checklist.click()
  await expect(health).toContainText('Complete')
  await expect(health.getByText('Summary', { exact: true })).toBeHidden()
  await health.getByText('1 completed').click()
  await expect(health.getByText('Summary', { exact: true })).toBeVisible()
  await health.getByLabel('Chapter Checklist settings').click()
  const settings = page.locator('#preferences')
  await settings.getByLabel('Summary', { exact: true }).uncheck()
  await expect(health).toContainText('No checks selected')
  const toggle = settings.getByLabel('Enable Chapter Checklist')
  await toggle.uncheck()
  await expect(health).toHaveCount(0)
  await toggle.check()
  await expect(settings.getByLabel('Summary', { exact: true })).not.toBeChecked()
  await settings.getByText('Done').click()
  await expect(health).toContainText('No checks selected')
})

test('desktop settings search, preview and category persistence', async ({ page }) => {
  await openWithExplorer(page)
  await expect(page.locator('#more, #actions, #appearance')).toHaveCount(0)
  const enabled = () => page.evaluate(() => Reflect.get(window, 'enabledCommands'))
  await expect.poll(enabled).not.toContain('beat')
  await page.locator('#explorer').getByText('Morning', { exact: true }).click()
  await expect
    .poll(enabled)
    .toEqual(expect.arrayContaining(['organize', 'export', 'settings', 'timeline', 'revision', 'beat']))
  await page.keyboard.press('ControlOrMeta+,')
  const preferences = page.getByRole('dialog', { name: 'Settings' })
  await preferences.getByLabel('Search settings').fill('font')
  await preferences.getByRole('button', { name: 'Appearance' }).click()
  await preferences.getByLabel('Font family').selectOption('Monospace')
  await expect(preferences.locator('.type-sample')).toHaveCSS('font-family', /monospace/)
  await preferences.getByText('Done').click()
  await page.keyboard.press('ControlOrMeta+,')
  await expect(preferences.getByLabel('Font family')).toHaveValue('Monospace')
  await preferences.getByText('Reset typography').click()
  await preferences.getByRole('button', { name: 'Proofreading' }).click()
  await preferences.getByLabel('Proofing', { exact: true }).selectOption('UK')
  await preferences.getByText('Done').click()
  await expect(page.locator('#explorer').getByLabel('Proofing')).toHaveValue('UK')
})

test('vault checks inherit independently and recover after an invalid external edit', async ({ page }) => {
  await openWithExplorer(page)
  await page.keyboard.press('ControlOrMeta+,')
  const settings = page.locator('#preferences')
  await settings.getByRole('button', { name: 'Chapter Checklist' }).click()
  await settings.getByLabel('Scope').selectOption('vault')
  await settings.getByLabel('Title', { exact: true }).check()
  const enabled = settings.getByLabel('Enable Chapter Checklist')
  await enabled.uncheck()
  await settings.getByText('Inherit enabled').click()
  await expect(enabled).toBeChecked()
  await expect(settings.getByLabel('Title', { exact: true })).toBeChecked()
  await page.evaluate(() => {
    sessionStorage.setItem('invalidSettings', '1')
    window.dispatchEvent(new Event('focus'))
  })
  await expect(settings.getByRole('alert')).toContainText('Invalid settings.toml')
  await expect(settings.getByLabel('Title', { exact: true })).toBeChecked()
  await page.evaluate(() => {
    sessionStorage.removeItem('invalidSettings')
    window.dispatchEvent(new Event('focus'))
  })
  await expect(settings.getByRole('alert')).toHaveCount(0)
  await settings.getByText('Use application settings').click()
  await expect(settings.getByLabel('Title', { exact: true })).not.toBeChecked()
})

test('proofreading follows external edits and drops overrides when switching vaults', async ({ page }) => {
  await openWithExplorer(page)
  const language = page.locator('#explorer').getByLabel('Proofing')
  await language.selectOption('UK')
  await expect(language).toHaveValue('UK')
  await page.evaluate(() => {
    localStorage.setItem('novel', JSON.stringify({ proofreading: { language: 'CA' } }))
    window.dispatchEvent(new Event('focus'))
  })
  await expect(language).toHaveValue('CA')
  await page.keyboard.press('ControlOrMeta+Shift+o')
  await page.getByRole('dialog').getByRole('button', { name: 'Second', exact: true }).click()
  await expect(page.locator('#preview .ProseMirror')).toHaveText('Loose')
  await expect(language).toHaveValue('UK')
})

test('device preferences apply while writing and survive a reload', async ({ page }) => {
  await page.evaluate(() => sessionStorage.setItem('captureTyping', '1'))
  await openWithExplorer(page)
  await page.getByText('Morning').click()
  const editor = page.locator('#preview .ProseMirror')
  await expect(editor).toBeFocused()
  const settings = page.locator('#preferences')
  await page.keyboard.press('ControlOrMeta+,')
  await settings.getByLabel('Reopen last vault at startup').uncheck()
  await settings.getByLabel('Autosave delay').selectOption('500')
  await settings.getByLabel('Remember window size and position').uncheck()
  await settings.getByLabel('Remember sidebar layout').uncheck()
  await settings.getByRole('button', { name: 'Writing', exact: true }).click()
  for (const name of ['Smart quotes', 'Convert --', 'Convert ...', 'Show formatting marks'])
    await settings.getByLabel(name).check()
  await settings.getByRole('button', { name: 'Appearance' }).click()
  await settings.getByLabel('Interface zoom').selectOption('125')
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'interfaceZoom'))).toBe(1.25)
  await settings.getByLabel('Show word count').uncheck()
  await settings.getByLabel('Show estimated reading time').uncheck()
  await settings.getByText('Done', { exact: true }).click()
  await expect(page.locator('#count')).toHaveText('Writing summary')
  await expect(page.locator('#reading-time')).toHaveCount(0)
  await editor.click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('"It\'s here"--now...')
  await expect(editor).toHaveText('“It’s here”—now…')
  await expect(editor.locator('.show-space')).toHaveCount(1)
  await expect(editor.locator('.show-paragraph')).toHaveCount(1)
  await expect
    .poll(() => page.evaluate(() => sessionStorage.getItem('captured')?.trim()))
    .toBe('“It’s here”—now…')
  await page.reload()
  await expect(editor).toBeVisible()
  await expect(page.getByLabel('Vault tools')).toBeVisible()
  await page.keyboard.press('ControlOrMeta+,')
  await expect(settings.getByLabel('Interface zoom')).toHaveValue('125')
  await settings.getByRole('button', { name: 'General' }).click()
  await expect(settings.getByLabel('Autosave delay')).toHaveValue('500')
  await expect(settings.getByLabel('Remember sidebar layout')).not.toBeChecked()
  await expect(settings.getByLabel('Remember window size and position')).not.toBeChecked()
})

test('personal dictionary and Story Bible choices refresh offline proofing', async ({ page }) => {
  await page.evaluate(() => sessionStorage.setItem('metadata', '1'))
  await openWithExplorer(page)
  await page.getByText('Morning').click()
  await page.keyboard.press('ControlOrMeta+,')
  const settings = page.locator('#preferences')
  await settings.getByRole('button', { name: 'Proofreading' }).click()
  await settings.getByLabel('Proofing', { exact: true }).selectOption('UK')
  const names = () => page.evaluate(() => Reflect.get(window, 'allowedNames'))
  await expect.poll(names).toContain('Ada')
  await settings.getByText('Personal dictionary', { exact: false }).click()
  await settings.getByLabel('New dictionary word').fill('Veyra')
  await settings.getByRole('button', { name: 'Add', exact: true }).click()
  await settings.getByLabel('Ignore Story Bible names').uncheck()
  await expect.poll(names).toEqual(['Veyra'])
  await settings.getByLabel('Remove Veyra').click()
  await expect.poll(names).toEqual([])
})

test('main window restores on a connected display and skips a missing display', async ({ page }) => {
  const restore = async (x: number) => {
    await page.evaluate((left) => {
      sessionStorage.removeItem('plugin:window|set_position')
      localStorage.setItem(
        'threadmark.mainWindow',
        JSON.stringify({ x: left, y: 60, width: 1000, height: 700 }),
      )
    }, x)
    await page.reload()
    await expect(page.locator('#welcome')).toBeVisible()
    return page.evaluate(() => sessionStorage.getItem('plugin:window|set_position'))
  }
  expect(await restore(-1300)).toBe(JSON.stringify({ Physical: { x: -1300, y: 60 } }))
  expect(await page.evaluate(() => sessionStorage.getItem('plugin:window|set_size'))).toBe(
    JSON.stringify({ Physical: { width: 1000, height: 700 } }),
  )
  expect(await restore(3000)).toBeNull()
})

test('interface zoom respects bounds and persists without a vault', async ({ page }) => {
  const enabled = () => page.evaluate(() => Reflect.get(window, 'enabledCommands'))
  const zoom = async (action: string) => {
    await page.keyboard.press('ControlOrMeta+Shift+p')
    await page.locator('#command-zoom-' + action).click()
  }
  await expect.poll(enabled).toContain('zoom-in')
  await expect.poll(enabled).not.toContain('zoom-reset')
  for (let i = 0; i < 3; i++) await zoom('in')
  await expect.poll(enabled).not.toContain('zoom-in')
  await page.reload()
  await expect.poll(enabled).toContain('zoom-reset')
  await expect.poll(enabled).not.toContain('zoom-in')
  await zoom('reset')
  await expect.poll(enabled).not.toContain('zoom-reset')
  for (let i = 0; i < 2; i++) await zoom('out')
  await expect.poll(enabled).not.toContain('zoom-out')
})

function desktopEvent(page: Page, action?: string) {
  return page.evaluate((action) => {
    const emit = Reflect.get(window, 'emitDesktop') as (event: string, payload?: string) => void
    emit(action ? 'writer-action' : 'tauri://close-requested', action)
  }, action)
}

test('native command availability follows vault, chapter, sheet and read-only focus', async ({ page }) => {
  const check = async (present: string[], absent: string[]) => {
    await expect
      .poll(() => page.evaluate(() => Reflect.get(window, 'enabledCommands')))
      .toEqual(expect.arrayContaining(present))
    for (const id of absent)
      await expect.poll(() => page.evaluate(() => Reflect.get(window, 'enabledCommands'))).not.toContain(id)
  }
  await check(['open', 'settings'], ['add-act', 'export', 'save', 'bullet-list', 'beat', 'chapter', 'split'])
  await openWithExplorer(page)
  await check(['add-act', 'export'], ['save', 'bullet-list', 'beat', 'chapter', 'split'])
  const tree = page.locator('#explorer')
  await tree.getByText('Story Bible').click()
  await tree.getByText('Ada', { exact: true }).click()
  await check(['save', 'chapter', 'ordered-list', 'split'], ['beat', 'scene', 'entities'])
  await tree.getByText('Morning', { exact: true }).click()
  await check(['save', 'beat', 'scene', 'entities', 'bullet-list'], ['chapter'])
  await tree.getByText('Night', { exact: true }).click({ button: 'right' })
  await page.getByText('Open read-only in split view').click()
  const reference = page.getByLabel('Read-only text')
  await reference.focus()
  await check(['split', 'settings'], ['bold', 'ordered-list', 'beat', 'undo'])
  await desktopEvent(page, 'ordered-list')
  await expect(page.locator('main ol')).toHaveCount(0)
  await expect(reference).toHaveText('Night')
  await page.locator('#preview .ProseMirror').focus()
  await check(['ordered-list', 'beat'], ['chapter'])
})

test('native actions cannot edit behind Settings or an independent context dialog', async ({ page }) => {
  await openWithExplorer(page)
  const row = page.locator('#explorer').getByText('Morning', { exact: true })
  await row.click()
  const editor = page.locator('#preview .ProseMirror')
  await expect(editor).toBeFocused()
  await desktopEvent(page, 'settings')
  for (const selector of ['#preferences', '#sheet-menu']) {
    if (selector === '#sheet-menu') await row.click({ button: 'right' })
    const dialog = page.locator(selector)
    await expect(dialog).toBeVisible()
    await desktopEvent(page, 'bullet-list')
    await desktopEvent(page, 'export')
    await expect(dialog).toBeVisible()
    await expect(page.locator('dialog[open]')).toHaveCount(1)
    await expect(editor.locator('ul')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
  }
})

test('native formatting and lists target only the focused split pane', async ({ page }) => {
  await openWithExplorer(page)
  await page.locator('#explorer').getByText('Morning').click()
  await page.getByRole('button', { name: 'Split view' }).click()
  await page.locator('#quick-results [title="Chapters/c.md"]').click()
  const morning = page.locator('main[aria-label="Chapters/d.md"] .ProseMirror')
  const night = page.locator('main[aria-label="Chapters/c.md"] .ProseMirror')
  await expect(night).toBeFocused()
  await page.keyboard.press('ControlOrMeta+a')
  await desktopEvent(page, 'bold')
  await expect(night.locator('strong')).toHaveText('Night')
  await morning.click()
  await page.keyboard.press('ControlOrMeta+a')
  await desktopEvent(page, 'ordered-list')
  await expect(morning.locator('ol li')).toHaveText('Day breaks')
  await expect(morning.locator('strong')).toHaveCount(0)
  await expect(night.locator('ol')).toHaveCount(0)
  await night.click()
  await desktopEvent(page, 'bullet-list')
  await expect(night.locator('ul strong')).toHaveText('Night')
  await desktopEvent(page, 'undo')
  await expect(night.locator('ul')).toHaveCount(0)
  await expect(morning.locator('ol li')).toHaveText('Day breaks')
})

test('native quit waits for saved prose and leaves failed edits recoverable', async ({ page }) => {
  await openWithExplorer(page)
  await page.locator('#explorer').getByText('Morning').click()
  const editor = page.locator('#preview .ProseMirror')
  await expect(editor).toBeFocused()
  await page.evaluate(() => {
    const api = Reflect.get(window, '__TAURI_INTERNALS__') as {
      invoke: (command: string, args: { body: string }) => Promise<unknown>
    }
    const invoke = api.invoke
    const trace: string[] = []
    Reflect.set(window, 'closeTrace', trace)
    api.invoke = async (command, args) => {
      if (command === 'plugin:window|destroy') {
        trace.push('destroy')
        return
      }
      if (command === 'save_file') {
        trace.push(args.body.trim())
        if (trace.length === 1) throw 'Save blocked'
        await new Promise<void>((resolve) => Reflect.set(window, 'finishSave', resolve))
        trace.push('saved')
        return { body: args.body, words: 1 }
      }
      return invoke(command, args)
    }
  })
  const trace = () => page.evaluate(() => Reflect.get(window, 'closeTrace'))
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('Unsaved')
  await desktopEvent(page)
  await expect(page.locator('footer')).toContainText('Save blocked')
  await expect(editor).toHaveText('Unsaved')
  expect(await trace()).toEqual(['Unsaved'])
  await desktopEvent(page)
  await expect.poll(trace).toEqual(['Unsaved', 'Unsaved'])
  await page.evaluate(() => (Reflect.get(window, 'finishSave') as () => void)())
  await expect.poll(trace).toEqual(['Unsaved', 'Unsaved', 'saved', 'destroy'])
})
