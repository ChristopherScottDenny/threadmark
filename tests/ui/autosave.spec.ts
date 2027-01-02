import { expect, test } from './fixture'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    let disk = 'Original'
    let baseline = disk
    let failNextSave = false
    let pauseSave = false
    let releaseSave: (() => void) | undefined
    const saves: string[] = []
    const properties: string[] = []
    const destroyed: boolean[] = []
    const callbacks = new Map<number, (event: unknown) => void>()
    const listeners = new Map<string, number>()
    let id = 0
    const file = (body: string) => ({
      path: 'Chapters/a.md',
      frontmatter: '',
      navigation: { title: 'Arrival', id: null, position: null },
      words: body.trim().split(/\s+/).length,
      body,
    })
    Object.assign(window, {
      saves,
      properties,
      destroyed,
      failSave() {
        failNextSave = true
      },
      holdSave() {
        pauseSave = true
      },
      finishSave() {
        pauseSave = false
        releaseSave?.()
      },
      requestClose() {
        const handler = listeners.get('tauri://close-requested')
        if (handler !== undefined) callbacks.get(handler)?.({ event: 'tauri://close-requested', id: 1 })
      },
      externalEdit(body: string) {
        disk = body
        const handler = listeners.get('vault-changed')
        if (handler !== undefined) callbacks.get(handler)?.({ payload: null })
      },
      isTauri: true,
      __TAURI_INTERNALS__: {
        metadata: { currentWindow: { label: 'main' } },
        transformCallback(callback: (event: unknown) => void) {
          callbacks.set(++id, callback)
          return id
        },
        async invoke(
          command: string,
          args: { index: number; event: string; handler: number; body: string; frontmatter: string },
        ) {
          if (command === 'plugin:event|listen') {
            listeners.set(args.event, args.handler)
            return args.handler
          }
          if (command === 'restore_vault') return null
          if (command === 'open_vault')
            return {
              name: 'Novel',
              files: [
                file(disk),
                { ...file('Second'), path: 'Chapters/b.md', navigation: { title: 'Second' } },
              ],
              wpm: 240,
            }
          if (command === 'editor_index') {
            Object.assign(window, { indexedSaves: saves.length })
            return { entities: [], skipped: [] }
          }
          if (command === 'file_changed') return args.index === 0 && disk !== baseline
          if (command === 'refresh_file') {
            if (args.index !== 0 || disk === baseline) return null
            baseline = disk
            return file(disk)
          }
          if (command === 'save_file') {
            if (pauseSave)
              await new Promise<void>((resolve) => {
                releaseSave = resolve
              })
            if (failNextSave) {
              failNextSave = false
              throw 'Disk full'
            }
            if (disk !== baseline) throw 'File changed on disk'
            saves.push(args.body)
            disk = baseline = args.body
            return { body: args.body, words: args.body.trim().split(/\s+/).length }
          }
          if (command === 'save_properties') {
            properties.push(args.frontmatter)
            return { ...file(disk), frontmatter: args.frontmatter }
          }
          if (command === 'plugin:window|destroy') {
            Object.assign(window, { diskAtClose: disk.trim() })
            destroyed.push(true)
            return
          }
          throw `Unexpected command: ${command}`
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

test('autosave waits for editing to stop and saves the latest prose', async ({ page }) => {
  const editor = page.locator('#preview .ProseMirror')
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('First')
  await page.waitForTimeout(500)
  await page.keyboard.type(' second')
  await page.waitForTimeout(650)
  expect(await page.evaluate(() => Reflect.get(window, 'saves'))).toEqual([])
  await expect(page.locator('#file-status')).toHaveText('Saved')
  expect(await page.evaluate(() => Reflect.get(window, 'saves'))).toHaveLength(1)
  await expect(editor).toHaveText('First second')
})

test('reloads clean external edits and keeps dirty edits on conflict', async ({ page }) => {
  const editor = page.locator('#preview .ProseMirror')
  await page.evaluate(() => Reflect.get(window, 'externalEdit')('Outside'))
  await expect(editor).toHaveText('Outside')
  await expect(page.locator('#file-status')).toHaveText('Saved')
  await editor.click()
  await page.keyboard.press('End')
  await page.keyboard.type(' local')
  await page.evaluate(() => Reflect.get(window, 'externalEdit')('Another outside edit'))
  await expect(page.locator('#file-status')).toContainText('File changed on disk')
  await expect(editor).toHaveText('Outside local')
  await page.waitForTimeout(1200)
  expect(await page.evaluate(() => Reflect.get(window, 'saves'))).toEqual([])
})

test('a watcher event for an unchanged saved file is not a conflict', async ({ page }) => {
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('Saved text')
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'saves').length)).toBe(1)
  await expect(page.locator('#file-status')).toHaveText('Saved')
  const saved = await page.evaluate(() => Reflect.get(window, 'saves')[0])
  await page.keyboard.type(' again')
  await page.locator('#preview .ProseMirror').evaluate((editor) => {
    editor.addEventListener('blur', () => editor.setAttribute('data-blurred', 'true'))
  })
  await page.evaluate((body) => Reflect.get(window, 'externalEdit')(body), saved)
  await page.waitForTimeout(350)
  await expect(page.locator('#preview .ProseMirror')).not.toHaveAttribute('data-blurred', 'true')
  await expect(page.locator('#file-status')).toHaveText('Unsaved changes')
  await expect(page.locator('#file-status')).toHaveText('Saved')
  expect(await page.evaluate(() => Reflect.get(window, 'saves'))).toHaveLength(2)
})

test('autosaving properties keeps focus in the edited field', async ({ page }) => {
  await page.locator('#toggle-properties').click()
  const title = page.getByLabel('Title', { exact: true })
  await title.fill('New title')
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'properties').length)).toBe(1)
  await expect(title).toBeFocused()
})

test('a close request waits for an in-flight autosave', async ({ page }) => {
  await page.evaluate(() => Reflect.get(window, 'holdSave')())
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('Finish saving')
  await expect(page.locator('#file-status')).toHaveText('Saving…')
  await page.evaluate(() => Reflect.get(window, 'requestClose')())
  expect(await page.evaluate(() => Reflect.get(window, 'destroyed'))).toEqual([])
  await page.evaluate(() => Reflect.get(window, 'finishSave')())
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'destroyed').length)).toBe(1)
  expect(await page.evaluate(() => Reflect.get(window, 'saves'))).toHaveLength(1)
})

test('closing before autosave flushes the last keystrokes', async ({ page }) => {
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('Last line')
  await page.evaluate(() => Reflect.get(window, 'requestClose')())
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'diskAtClose'))).toBe('Last line')
})

test('close flushes edits made while the first write was pending', async ({ page }) => {
  await page.evaluate(() => Reflect.get(window, 'holdSave')())
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('First')
  await expect(page.locator('#file-status')).toHaveText('Saving…')
  await page.keyboard.type(' and second')
  await page.evaluate(() => {
    Reflect.get(window, 'requestClose')()
    Reflect.get(window, 'finishSave')()
  })
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'diskAtClose'))).toBe('First and second')
  expect(await page.evaluate(() => Reflect.get(window, 'saves').map((body: string) => body.trim()))).toEqual([
    'First',
    'First and second',
  ])
})

test('failed close keeps prose editable and manual retry restores autosave', async ({ page }) => {
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('Keep this')
  await page.evaluate(() => {
    Reflect.get(window, 'failSave')()
    Reflect.get(window, 'requestClose')()
  })
  const status = page.locator('#file-status')
  await expect(status).toContainText('Disk full')
  await expect(page.locator('#preview .ProseMirror')).toHaveText('Keep this')
  await page.keyboard.type(' too')
  await page.keyboard.press('ControlOrMeta+s')
  await expect(status).toHaveText('Saved')
  await page.keyboard.type(' please')
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'saves').length)).toBe(2)
  expect(await page.evaluate(() => Reflect.get(window, 'saves').map((body: string) => body.trim()))).toEqual([
    'Keep this too',
    'Keep this too please',
  ])
  expect(await page.evaluate(() => Reflect.get(window, 'destroyed'))).toEqual([])
})

test('sentence focus follows the replacement editor after external reload', async ({ page }) => {
  await page.keyboard.press('ControlOrMeta+Shift+j')
  await page.getByRole('combobox', { name: 'Highlight' }).selectOption('sentence')
  await page.evaluate(() => Reflect.get(window, 'externalEdit')('First. Second.'))
  const editor = page.locator('#preview .ProseMirror')
  await expect(editor).toHaveText('First. Second.')
  await expect(editor).toBeFocused()
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowRight' : 'End')
  await expect
    .poll(() =>
      page.evaluate(() =>
        Array.from(CSS.highlights.get('unfocused') ?? [], (range) => range.toString()).join(''),
      ),
    )
    .toBe('First. ')
  await page.keyboard.press('Escape')
  await expect(page.locator('#writer-header')).toBeVisible()
})

test('autosave keeps the caret after multiple links during a delayed write and reindex', async ({ page }) => {
  const editor = page.locator('#preview .ProseMirror')
  await page.evaluate(() => Reflect.get(window, 'holdSave')())
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('[[Ada]] met [[Grace]] outside.')
  await page.keyboard.press('ArrowLeft')
  await expect(page.locator('#file-status')).toHaveText('Saving…')
  await expect(editor).toBeFocused({ timeout: 500 })
  await page.keyboard.type(' the')
  await page.evaluate(() => Reflect.get(window, 'finishSave')())
  await expect(page.locator('#file-status')).toHaveText('Unsaved changes')
  await page.keyboard.type(' library')
  await expect(editor).toHaveText('[[Ada]] met [[Grace]] outside the library.')
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'indexedSaves'))).toBe(2)
  await page.keyboard.type(' today')
  await expect(editor).toHaveText('[[Ada]] met [[Grace]] outside the library today.')
})

test('reloading the other pane keeps the active selection', async ({ page }) => {
  await page.getByRole('button', { name: 'Split view' }).click()
  await page.locator('#quick-results [title="Chapters/b.md"]').click()
  const editor = page.locator('#preview .ProseMirror')
  await expect(editor).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect.poll(() => page.evaluate(() => window.getSelection()?.anchorOffset)).toBe(1)
  await editor.evaluate((element) =>
    element.addEventListener('blur', () => element.setAttribute('data-blurred', 'true')),
  )
  await page.evaluate(() => Reflect.get(window, 'externalEdit')('Updated outside'))
  await expect(page.locator('main[aria-label="Chapters/a.md"] .ProseMirror:visible')).toHaveText(
    'Updated outside',
  )
  await expect(editor).toBeFocused()
  await expect(editor).not.toHaveAttribute('data-blurred', 'true')
  await page.keyboard.type('X')
  await expect(editor).toHaveText('SXecond')
})

test('external reload discards delayed analysis and autosave writes only author edits', async ({ page }) => {
  await page.evaluate(() => {
    const bridge = Reflect.get(window, '__TAURI_INTERNALS__')
    const original = bridge.invoke
    bridge.invoke = async (command: string, args: { paragraphs: string[] }) => {
      if (command !== 'analyze_paragraphs') return original(command, args)
      if (args.paragraphs[0] === 'Original') {
        await new Promise((resolve) => Reflect.set(window, 'releaseAnalysis', resolve))
      }
      return {
        gliner: false,
        warning: null,
        paragraphs: args.paragraphs.map((text) => [
          {
            name: text,
            text,
            known: true,
            kind: text === 'Original' ? 'place' : 'person',
            start: 0,
            end: text.length,
            confidence: null,
          },
        ]),
      }
    }
    localStorage.setItem('threadmark.liveAnalysisDelay', '500')
    window.dispatchEvent(new Event('threadmark-ner-changed'))
  })
  const editor = page.locator('#preview .ProseMirror')
  const saves = () => page.evaluate(() => Reflect.get(window, 'saves').map((s: string) => s.trim()))
  await expect.poll(() => page.evaluate(() => typeof Reflect.get(window, 'releaseAnalysis'))).toBe('function')
  await page.evaluate(() => Reflect.get(window, 'externalEdit')('Éva Stone'))
  await expect(editor.locator('.entity-person')).toHaveText('Éva Stone')
  await page.evaluate(() => Reflect.get(window, 'releaseAnalysis')())
  await expect(editor.locator('.entity-person')).toHaveText('Éva Stone')
  expect(await saves()).toEqual([])
  await editor.click()
  await page.keyboard.press('End')
  await page.keyboard.type(' walked into North Port.')
  await expect(editor.locator('.entity-person')).toHaveText('Éva Stone walked into North Port.')
  await expect.poll(saves).toEqual(['Éva Stone walked into North Port.'])
  await expect(page.locator('#file-status')).toHaveText('Saved')
})
