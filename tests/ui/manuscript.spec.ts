import { expect, test } from './fixture'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('threadmark.explorer.visible', 'true')
    const chapter = {
      path: 'Chapters/start.md',
      navigation: { id: 'start', position: 1, title: 'Opening' },
      frontmatter: 'id: start\nposition: 1\ntitle: Opening\ncustom: keep\n',
      words: 3,
      body:
        sessionStorage.getItem('chapterBody') ??
        'First\n\n<!-- beat: Escape -->\n\n***\n\n<!-- scene: POV: Ada | Title: Arrival -->\n\nSecond\n\n<!-- note: Check -->',
    }
    const files = [chapter]
    if (sessionStorage.getItem('secondChapter'))
      files.push({
        ...chapter,
        path: 'Chapters/end.md',
        navigation: { id: 'end', title: 'Ending', position: 2 },
        body: '<!-- beat: Finale -->',
      })
    if (sessionStorage.getItem('withSheets')) {
      files.push({
        ...chapter,
        path: 'StoryBible/Characters/ada.md',
        body: '',
        frontmatter: 'title: Ada\ntype: person\naliases: [Countess]',
        navigation: { id: 'ada', title: 'Ada', position: 0 },
      })
      files.push({
        ...chapter,
        path: 'StoryBible/Places/port.md',
        body: '',
        frontmatter: 'title: Port\ntype: place',
        navigation: { id: 'port', title: 'Port', position: 0 },
      })
    }
    const removed: Record<string, unknown>[] = []
    const snapshot = () => structuredClone({ name: 'Book', files, resume_index: 0, wpm: 240 })
    Object.assign(window, {
      isTauri: true,
      files,
      __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener() {} },
      __TAURI_INTERNALS__: {
        metadata: { currentWindow: { label: 'main' } },
        transformCallback: () => 1,
        async invoke(
          command: string,
          args: {
            index: number
            body: string
            frontmatter: string
            change: import('../../src/types/vault').ManuscriptChange
            revision: number
            request: { source: string; target: string; after: boolean; action: string }
          },
        ) {
          if (command === 'organize') {
            const { request, revision } = args
            sessionStorage.setItem('lastMove', JSON.stringify(request))
            type Item = { address: string; label: string; path?: string; children: Item[] }
            const node = (address: string, label: string, children: Item[] = []): Item => ({
              address,
              label,
              children,
            })
            const outline = node('root', 'Book', [
              node('a0', 'Unassigned', [
                node('1', 'Opening', [
                  node('1.1', 'Start', [node('1.1.1', 'Escape')]),
                  node('1.2', 'Arrival'),
                ]),
              ]),
            ])
            const chapters = outline.children[0].children
            chapters[0].path = files[0].path
            if (sessionStorage.getItem('secondChapter'))
              chapters.push({
                ...node('2', 'Ending', [node('2.1', 'End', [node('2.1.1', 'Finale')])]),
                path: files[1].path,
              })
            if (request.source === '1' && request.target === '2' && request.after) {
              files[0].navigation.position = 2
              files[1].navigation.position = 1
            }
            if (request.source === '1.1.1' && request.target === '2.1.1') {
              const marker = '<!-- beat: Escape -->'
              files[0].body = files[0].body.replace(marker + '\n\n', '')
              files[1].body = marker + '\n\n' + files[1].body
            }
            return { vault: snapshot(), outline, revision: revision + 1, undo: request.action === 'move' }
          }
          if (command === 'restore_vault') return snapshot()
          if (command === 'editor_index') return { entities: [], skipped: [] }
          if (command === 'save_file') {
            files[args.index].body = args.body
            return { body: args.body, words: 3 }
          }
          if (command === 'save_properties') {
            const file = files[args.index]
            if (args.body !== null) file.body = args.body
            file.frontmatter = args.frontmatter
            file.navigation.title = args.frontmatter.match(/^title: (.*)$/m)![1]
            return structuredClone(file)
          }
          if (command === 'plot_files')
            return sessionStorage.getItem('withThread')
              ? {
                  'arc.md': '---\nid: arc\ntitle: Mystery\ncolor: "#123456"\nbeats: [{id: ring}]\n---\n',
                }
              : {}
          if (command === 'manuscript_trash') return structuredClone(removed)
          if (command === 'manage_manuscript') {
            const c = args.change
            if (c.action === 'append') {
              const title = c.title ?? 'Chapter 2'
              files.push({
                ...chapter,
                path: 'Chapters/new.md',
                words: 0,
                body: '',
                frontmatter: 'id: new\nposition: 2\ntitle: ' + title,
                navigation: { id: 'new', title, position: 2 },
              })
            } else if (c.action === 'insert') {
              for (const update of c.positions)
                files[update.index].navigation.position = Number(
                  update.frontmatter.match(/^position: (.*)$/m)![1],
                )
              files.push({
                path: 'Chapters/other.md',
                words: 3,
                body: c.body,
                frontmatter: c.frontmatter,
                navigation: {
                  title: c.frontmatter.match(/^title: (.*)$/m)![1],
                  position: Number(c.frontmatter.match(/^position: (.*)$/m)![1]),
                  id: c.frontmatter.match(/^id: (.*)$/m)![1],
                },
              })
            } else if (c.action === 'delete_scene') {
              removed.push({ ...c, path: chapter.path, id: 'slot', deleted_at: 1000 })
              chapter.body = c.remaining
            } else if (c.action === 'delete_chapter') {
              const file = files.splice(c.index, 1)[0]
              removed.push({
                file,
                path: file.path,
                title: file.navigation.title,
                scene: null,
                id: 'slot',
                deleted_at: 1000,
              })
            } else if (c.action === 'restore') {
              const item = removed.pop()!
              if (item.file) files.push(item.file as typeof chapter)
              else if (c.body !== null) chapter.body = c.body
            }
            return snapshot()
          }
          return null
        },
      },
    })
  })
  await page.goto('/')
  await expect(page.locator('#preview .ProseMirror')).toBeFocused()
})

test('chapter rename, duplicate and recoverable deletion', async ({ page }) => {
  const tree = page.locator('#explorer')
  const dialog = page.getByRole('dialog')
  await tree.getByText('Opening', { exact: true }).click({ button: 'right' })
  await dialog.getByText('Rename chapter').click()
  await dialog.getByLabel('Chapter title').fill('Departure')
  await dialog.getByRole('button', { name: 'Save chapter' }).click()
  await tree.locator('.sheet-row button').filter({ hasText: 'Departure' }).first().press('Shift+F10')
  await dialog.getByText('Duplicate chapter').click()
  await dialog.getByLabel('Chapter title').fill('Copy')
  await dialog.getByRole('button', { name: 'Duplicate chapter' }).click()
  await expect(tree.locator('.file-row span')).toHaveText(['Departure', 'Copy'])
  const files = await page.evaluate(() => Reflect.get(window, 'files'))
  expect(files[1].navigation.id).not.toEqual(files[0].navigation.id)
  expect(files[1].frontmatter).toContain('custom: keep')
  expect(files[1].body).toContain('label: Escape')
  expect(files[1].body).toContain('POV: Ada | Title: Arrival')
  expect(files[1].body.match(/[a-f0-9-]{36}/g)).toHaveLength(3)
  expect(files[0].body).toContain('<!-- beat: Escape -->')
  await tree.locator('.sheet-row button').filter({ hasText: 'Copy' }).first().press('Shift+F10')
  await dialog.getByText('Delete…').click()
  await expect(dialog.locator('dd')).toHaveText(['3', '2', '1', '1'])
  await dialog.getByRole('button', { name: 'Move to Trash' }).click()
  await expect(tree.getByText('Copy')).toHaveCount(0)
  await tree.getByText('Manuscript Trash').click()
  await dialog.getByText('Restore').click()
  await expect(tree.locator('[aria-current=page]')).toContainText('Copy')
})

test('named scenes edit, duplicate, delete and restore with annotations', async ({ page }) => {
  const tree = page.locator('#explorer')
  const dialog = page.getByRole('dialog')
  await tree.locator('.sheet-row button').filter({ hasText: 'Arrival' }).first().press('Shift+F10')
  await dialog.getByText('Edit scene details').click()
  await expect(dialog.getByLabel('POV')).toHaveValue('Ada')
  await dialog.getByLabel('Title').fill('Landing')
  await dialog.getByText('Save scene').click()
  const ids = () =>
    page.evaluate(() => [...Reflect.get(window, 'files')[0].body.matchAll(/ID: ([\w-]+)/g)].map((m) => m[1]))
  await tree.locator('.sheet-row button').filter({ hasText: 'Landing' }).first().press('Shift+F10')
  const [landing] = await ids()
  expect(landing).toMatch(/^[a-f0-9-]{36}$/)
  await dialog.getByText('Duplicate scene').click()
  await dialog.getByLabel('Title').fill('Other')
  await dialog.getByRole('button', { name: 'Duplicate scene' }).click()
  await expect(tree.locator('.scene-row')).toHaveText(['Scene 1', 'Landing', 'Other'])
  await tree.locator('.sheet-row button').filter({ hasText: 'Landing' }).first().press('Shift+F10')
  const copied = await ids()
  expect(new Set(copied).size).toBe(3)
  expect(copied[1]).toBe(landing)
  await dialog.getByText('Delete…').click()
  await expect(dialog.locator('dd')).toHaveText(['1', '0', '1'])
  await dialog.getByRole('button', { name: 'Move to Trash' }).click()
  await expect(tree.locator('.scene-row')).toHaveText(['Scene 1', 'Other'])
  await tree.getByText('Manuscript Trash').click()
  await dialog.getByText('Restore').click()
  await expect(tree.locator('.scene-row')).toHaveText(['Scene 1', 'Landing', 'Other'])
  await expect(page.locator('#preview [data-note]')).toHaveCount(2)
  expect(await ids()).toEqual(copied)
})

test('new scene above opens at the new scene and accepts prose', async ({ page }) => {
  const tree = page.locator('#explorer')
  const dialog = page.getByRole('dialog')
  await tree.locator('.sheet-row button').filter({ hasText: 'Arrival' }).first().press('Shift+F10')
  await dialog.getByText('New scene above').click()
  await dialog.getByLabel('Title').fill('Crossing')
  await dialog.getByRole('button', { name: 'Create scene' }).click()
  await expect(tree.locator('.scene-row')).toHaveText(['Scene 1', 'Crossing', 'Arrival'])
  await expect(page.locator('#preview .ProseMirror')).toBeFocused()
  await page.keyboard.type('Bridge')
  await page.keyboard.press('ControlOrMeta+s')
  await expect
    .poll(() => page.evaluate(() => Reflect.get(window, 'files')[0].body))
    .toMatch(/Crossing[\s\S]+Bridge[\s\S]+Arrival/)
})

test('inserting above shifts positions without replacing the existing chapter', async ({ page }) => {
  const tree = page.locator('#explorer')
  await tree.locator('.sheet-row button').filter({ hasText: 'Opening' }).first().press('Shift+F10')
  await page.getByText('New chapter above').click()
  await page.getByRole('dialog').getByLabel('Chapter title').fill('Prologue')
  await page.getByRole('button', { name: 'Create chapter' }).click()
  await expect(tree.locator('.file-row span')).toHaveText(['Prologue', 'Opening'])
  const files = await page.evaluate(() => Reflect.get(window, 'files'))
  expect(files[0].navigation.position).toBe(2)
  expect(files[1].frontmatter).toContain('status: draft')
  expect(files[0].body).toContain('First')
})

test('the first scene can be named without changing the next scene', async ({ page }) => {
  const tree = page.locator('#explorer')
  await tree.locator('.sheet-row button').filter({ hasText: 'Scene 1' }).first().press('Shift+F10')
  await page.getByRole('dialog').getByText('Edit scene details').click()
  await page.getByRole('dialog').getByLabel('Title').fill('At home')
  await page.getByText('Save scene').click()
  await expect(tree.locator('.scene-row')).toHaveText(['At home', 'Arrival'])
  await expect(page.locator('#scene-title')).toHaveText('At home')
  await expect(page.locator('#preview .ProseMirror > [data-scene]').first()).toBeHidden()
  await expect(page.locator('#preview [data-beat]')).toHaveCount(1)
})

test('append a scene with details and name a fresh chapter from the explorer', async ({ page }) => {
  const tree = page.locator('#explorer')
  const dialog = page.getByRole('dialog')
  await tree.getByText('+ Add scene').click()
  await dialog.getByLabel('Title').fill('Last stop')
  await dialog.getByLabel('Location').fill('Station')
  await dialog.getByRole('button', { name: 'Create scene' }).click()
  await expect(tree.locator('.scene-row')).toHaveText(['Scene 1', 'Arrival', 'Last stop'])
  await expect(page.locator('#scene-title')).toHaveText('Last stop')
  await tree.getByLabel('New manuscript chapter').click()
  await dialog.getByLabel('Chapter title').fill('Overnight')
  await dialog.getByRole('button', { name: 'Create chapter' }).click()
  await expect(tree.locator('[aria-current=page]')).toContainText('Overnight')
  expect(await page.evaluate(() => Reflect.get(window, 'files')[0].body)).toContain(
    'Location: Station | Title: Last stop',
  )
})

test('implicit scene stays hidden while the beat menu follows the caret', async ({ page }) => {
  const body =
    'Intro\n\n<!-- beat: Dawn -->\n\nOne\n\n<!-- note: Check -->\n\nTwo\n\n<!-- beat: Dusk -->\n\nThree'
  await page.evaluate((value) => sessionStorage.setItem('chapterBody', value), body)
  await page.reload()
  const editor = page.locator('#preview .ProseMirror')
  const beat = page.locator('#beat-title')
  await editor.getByText('Intro').click()
  await expect(page.locator('#scene-title, .scene-row, #beat-title')).toHaveCount(0)
  await editor.getByText('Two').click()
  await expect(beat).toHaveText('Dawn')
  await beat.click()
  const menu = page.locator('#beat-title-menu')
  await expect(menu.locator('button')).toHaveText(['Dawn', 'Dusk'])
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(beat).toHaveText('Dusk')
  await expect(editor).toBeFocused()
  await expect(editor.locator('.ProseMirror-selectednode')).toContainText('Dusk')
  await editor.getByText('Intro').click()
  await expect(beat).toHaveCount(0)
  expect(await page.evaluate(() => Reflect.get(window, 'files')[0].body)).toBe(body)
  await page.locator('.sheet-row button').filter({ hasText: 'Opening' }).first().press('Shift+F10')
  await page.getByText('Edit first scene').click()
  await page.getByRole('dialog').getByLabel('POV').fill('Ada')
  await page.getByText('Save scene').click()
  await expect(page.locator('#scene-title')).toHaveText('Scene 1')
  await expect(page.locator('.scene-row')).toHaveText('Scene 1')
})

test('beat scope ends at a divider and ignores legacy end markers', async ({ page }) => {
  const body =
    'Intro\n\n<!-- beat: First -->\n\nBefore\n\n***\n\nAfter\n\n<!-- beat:\nid: last\nlabel: Last\n-->\n\nDuring\n\n<!-- beat-end: last -->\n\nOutside'
  await page.evaluate((value) => sessionStorage.setItem('chapterBody', value), body)
  await page.reload()
  const editor = page.locator('#preview .ProseMirror')
  const beat = page.locator('#beat-title')
  await editor.getByText('Before').click()
  await expect(beat).toHaveText('First')
  await editor.getByText('After').click()
  await expect(page.locator('#scene-title')).toHaveText('Scene 2')
  await expect(beat).toHaveCount(0)
  await editor.getByText('During').click()
  await expect(beat).toHaveText('Last')
  await beat.click()
  await expect(page.locator('#beat-title-menu button')).toHaveText(['Last'])
  await page.keyboard.press('Escape')
  await editor.getByText('Outside').click()
  await expect(beat).toHaveText('Last')
})

test('split, merge and undo preserve scene identities and beat ownership', async ({ page }) => {
  const body =
    '<!-- scene: Title: Old | ID: original -->\n\nAB\n\n<!-- beat:\nid: existing\nlabel: Reveal\n-->\n\nEnd'
  await page.evaluate((value) => sessionStorage.setItem('chapterBody', value), body)
  await page.reload()
  const editor = page.locator('#preview .ProseMirror')
  await editor.getByText('AB').click()
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ControlOrMeta+Shift+p')
  await page.keyboard.type('scene')
  await page.keyboard.press('Enter')
  const markers = editor.locator('[data-scene]')
  await expect(markers).toHaveCount(2)
  await expect(markers.first()).toHaveAttribute('data-scene', 'Title: Old | ID: original')
  const second = await markers.last().getAttribute('data-scene')
  expect(second).toMatch(/^ID: [a-f0-9-]{36}$/)
  await expect(editor.locator('p')).toHaveText(['A', 'B', 'End'])
  await editor.getByText('End').click()
  await expect(page.locator('#beat-title')).toHaveText('Reveal')
  await expect(page.locator('#scene-title')).toHaveText('Scene 2')
  await page.locator('#explorer').getByRole('button', { name: 'Scene 2', exact: true }).click()
  await expect(editor).toBeFocused()
  await page.keyboard.press('Backspace')
  await expect(editor.locator('hr')).toHaveCount(0)
  await expect(markers).toHaveCount(1)
  await expect(editor.locator('[data-beat]')).toHaveAttribute('data-beat', /id: existing/)
  await expect(page.locator('#scene-title')).toHaveText('Old')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(markers).toHaveCount(2)
  await expect(markers.last()).toHaveAttribute('data-scene', second!)
})

test('cut preserves scene and beat IDs while a second paste creates independent copies', async ({ page }) => {
  const body =
    '<!-- scene: Title: Noon | ID: noon -->\n\nBefore\n\n<!-- beat:\nid: bell\nlabel: Ring\n-->\n\nAfter\n\n<!-- beat-end: bell -->\n\nFinish'
  await page.evaluate((value) => sessionStorage.setItem('chapterBody', value), body)
  await page.reload()
  const editor = page.locator('#preview .ProseMirror')
  await expect(editor).toBeFocused()
  await page.keyboard.press('ControlOrMeta+a')
  await editor.evaluate((element) => {
    const clipboardData = new DataTransfer()
    Reflect.set(window, 'testClip', clipboardData)
    element.dispatchEvent(new ClipboardEvent('cut', { clipboardData, bubbles: true, cancelable: true }))
  })
  await expect(editor.locator('[data-scene]')).toHaveCount(0)
  const paste = () =>
    editor.evaluate((element) => {
      element.dispatchEvent(
        new ClipboardEvent('paste', {
          clipboardData: Reflect.get(window, 'testClip'),
          bubbles: true,
          cancelable: true,
        }),
      )
    })
  await paste()
  await expect(editor.locator('[data-scene]')).toHaveAttribute('data-scene', 'Title: Noon | ID: noon')
  await expect(editor.locator('[data-beat]')).toHaveAttribute('data-beat', /id: bell/)
  await expect(editor.locator('[data-beat-end]')).toHaveAttribute('data-beat-end', 'bell')
  await paste()
  await expect(editor.locator('[data-scene]')).toHaveCount(2)
  await expect(editor.locator('[data-scene]').last()).toHaveAttribute(
    'data-scene',
    /^Title: Noon \| ID: [a-f0-9-]{36}$/,
  )
  const id = await editor.locator('[data-beat-end]').last().getAttribute('data-beat-end')
  expect(id).toMatch(/^[a-f0-9-]{36}$/)
  await expect(editor.locator('[data-beat]').last()).toHaveAttribute('data-beat', new RegExp('id: ' + id))
  await expect(editor.locator('hr')).toHaveCount(1)
})

test('Explorer scene links update saved properties atomically and preserve the scene ID on rename', async ({
  page,
}) => {
  await page.evaluate(() => sessionStorage.setItem('withSheets', '1'))
  await page.reload()
  const tree = page.locator('#explorer')
  const dialog = page.getByRole('dialog')
  await tree.locator('.sheet-row button').filter({ hasText: 'Arrival' }).first().press('Shift+F10')
  await dialog.getByText('Edit scene details').click()
  await dialog.getByLabel('POV').fill('[[Countess]]')
  await dialog.getByLabel('Location').fill('[[Port]]')
  await dialog.getByText('Save scene').click()
  await expect(dialog).toHaveCount(0)
  const saved = () => page.evaluate(() => Reflect.get(window, 'files')[0])
  const first = await saved()
  expect(first.frontmatter).toContain('[[Ada]]')
  expect(first.frontmatter).toContain('[[Port]]')
  expect(first.frontmatter).toContain('custom: keep')
  expect(first.body).toContain('POV: [[Countess]]')
  const id = first.body.match(/ID: ([\w-]+)/)[1]
  await tree.locator('.sheet-row button').filter({ hasText: 'Arrival' }).first().press('Shift+F10')
  await dialog.getByText('Edit scene details').click()
  await dialog.getByLabel('Title').fill('Unloading')
  await dialog.getByText('Save scene').click()
  await expect(page.locator('#scene-title')).toHaveText('Unloading')
  const renamed = await saved()
  expect(renamed.body).toContain('Title: Unloading | ID: ' + id)
  expect(renamed.frontmatter).toEqual(first.frontmatter)
})

test('deleting a chapter in split view keeps the surviving editor bound to its shifted file', async ({
  page,
}) => {
  const tree = page.locator('#explorer')
  const dialog = page.getByRole('dialog')
  await tree.getByLabel('New manuscript chapter').click()
  await dialog.getByLabel('Chapter title').fill('Second chapter')
  await dialog.getByRole('button', { name: 'Create chapter' }).click()
  await tree.locator('.sheet-row button').filter({ hasText: 'Opening' }).first().press('Shift+F10')
  await dialog.getByText('Open in split view', { exact: true }).click()
  await expect(page.locator('#document-title')).toContainText('Opening')
  await page.getByRole('textbox', { name: 'Chapter title' }).filter({ visible: true }).last().fill('Revised')
  await tree.locator('.sheet-row button').filter({ hasText: 'Revised' }).first().press('Shift+F10')
  await dialog.getByText('Delete…').click()
  await dialog.getByRole('button', { name: 'Move to Trash' }).click()
  await expect(page.locator('#document-title')).toContainText('Second chapter')
  const editor = page.locator('#preview .ProseMirror')
  await editor.click()
  await page.keyboard.type('Surviving text')
  await page.keyboard.press('ControlOrMeta+s')
  await expect
    .poll(() => page.evaluate(() => Reflect.get(window, 'files')[0].body.trim()))
    .toBe('Surviving text')
  await tree.getByText('Manuscript Trash').click()
  await dialog.getByText('Restore').click()
  await expect(page.locator('#document-title')).toContainText('Revised')
  await expect(editor).toContainText('First')
  await tree.getByText('Second chapter', { exact: true }).click()
  await expect(editor).toHaveText('Surviving text')
})

test('beat removal respects thread links and preserves prose on undo', async ({ page }) => {
  await page.evaluate(() => {
    sessionStorage.setItem(
      'chapterBody',
      'Start\n\n<!-- beat:\nid: ring\nlabel: Bell\n-->\n\nKeep me\n\n<!-- beat-end: ring -->\n\nEnd',
    )
    sessionStorage.setItem('withThread', '1')
  })
  await page.reload()
  await page.getByLabel('Document tools').getByLabel('Annotations').click()
  const remove = page.getByRole('button', { name: 'Remove beat Bell' })
  const editor = page.locator('#preview .ProseMirror')
  await remove.click()
  await expect(page.getByRole('alert')).toContainText('Mystery')
  await expect(editor.locator('[data-beat], [data-beat-end]')).toHaveCount(2)
  await page.evaluate(() => sessionStorage.removeItem('withThread'))
  await remove.click()
  await expect(editor.locator('[data-beat]')).toHaveCount(0)
  await expect(editor.locator('p')).toHaveText(['Start', 'Keep me', 'End'])
  await page.keyboard.press('ControlOrMeta+z')
  await expect(editor.locator('[data-beat], [data-beat-end]')).toHaveCount(2)
})

test('Organizer offers the same beat transfer by keyboard and drag', async ({ page }) => {
  await page.getByRole('button', { name: 'Organize', exact: true }).click()
  const modal = page.getByRole('dialog', { name: 'Organize manuscript' })
  await modal.getByLabel('Move Escape').press('Enter')
  await modal.getByRole('combobox').selectOption('Into 1.2')
  await modal.getByRole('button', { name: 'Move', exact: true }).press('Enter')
  const last = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('lastMove')!))
  const move = { action: 'move', source: '1.1.1', target: '1.2', after: false }
  await expect.poll(last).toEqual(move)
  await modal.getByText('Undo').click()
  await expect.poll(last).toEqual({ action: 'undo' })
  await modal.locator('.organize-row').filter({ hasText: 'Escape' }).dragTo(modal.getByText('Arrival'))
  await expect.poll(last).toEqual(move)
})

test('Explorer and timeline move manuscript rows without opening Organize', async ({ page }) => {
  await page.evaluate(() => sessionStorage.setItem('secondChapter', 'true'))
  await page.reload()
  const last = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('lastMove')!))
  const chapters = page.locator('.chapter-tree .file-row')
  await chapters.last().dragTo(chapters.first(), { targetPosition: { x: 10, y: 3 } })
  await expect.poll(last).toEqual({ action: 'move', source: '2', target: '1', after: false })
  await page.locator('.scene-row').first().dragTo(chapters.last())
  await expect.poll(last).toEqual({ action: 'move', source: '1.1', target: '2', after: false })
  await page.getByLabel('Toggle Story Timeline').click()
  const bars = page.locator('.plot-bar button')
  await bars.first().dragTo(page.locator('.plot-head .plot-cell').last())
  await expect.poll(last).toEqual({ action: 'move', source: '1.1.1', target: '2.1', after: false })
  await bars.first().dragTo(bars.last(), { targetPosition: { x: 12, y: 3 } })
  await expect.poll(last).toEqual({ action: 'move', source: '1.1.1', target: '2.1.1', after: false })
  const positions = () => bars.evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().left))
  await expect
    .poll(async () => {
      const [escape, finale] = await positions()
      return escape - finale
    })
    .toBe(0)
  await expect(bars).toHaveText(['Escape', 'Finale'])
  await expect(page.locator('#organizer')).toHaveCount(0)
})

test('dragging a timeline chapter right updates both views and carries beats', async ({ page }) => {
  await page.evaluate(() => sessionStorage.setItem('secondChapter', 'true'))
  await page.reload()
  await page.getByLabel('Toggle Story Timeline').click()
  const headings = page.locator('.plot-head .plot-cell')
  await expect(headings).toHaveText(['Opening', 'Ending'])
  await headings.first().dragTo(headings.last(), { targetPosition: { x: 120, y: 5 } })
  await expect(headings).toHaveText(['Ending', 'Opening'])
  await expect(page.locator('.chapter-tree .file-row span')).toHaveText(['Ending', 'Opening'])
  await expect(page.locator('.plot-bar button')).toHaveText(['Finale', 'Escape'])
  await expect(page.locator('#organizer')).toHaveCount(0)
})

test('Add act opens the organizer directly in creation mode', async ({ page }) => {
  await page.keyboard.press('ControlOrMeta+Shift+p')
  await page.locator('#command-add-act').click()
  const title = page.getByLabel('Act title')
  await expect(title).toBeFocused()
  await title.fill('Departure')
  await page.getByText('Create act').click()
  await expect
    .poll(() => page.evaluate(() => JSON.parse(sessionStorage.getItem('lastMove')!)))
    .toEqual({ action: 'add', title: 'Departure', description: '' })
})

test('native chapter menu releases cancelled popups and dispatches only the final selection', async ({
  page,
}) => {
  await page.evaluate(() => {
    const api = Reflect.get(window, '__TAURI_INTERNALS__') as {
      invoke: (command: string, args: unknown) => Promise<unknown>
    }
    const invoke = api.invoke
    type Item = { text: string; enabled?: boolean; handler: { onmessage: () => void } }
    let items: Item[] = []
    const closed: number[] = []
    let opened = 0
    api.invoke = async (command, args) => {
      if (command === 'plugin:menu|new') {
        items = (args as { options: { items: Item[] } }).options.items
        return [++opened, 'chapter-menu']
      }
      if (command === 'plugin:menu|popup') {
        if (items.find((i) => i.text === 'Open in split view')?.enabled !== false)
          throw new Error('Active chapter must be disabled')
        if (opened === 3) items.find((i) => i.text === 'Rename chapter')!.handler.onmessage()
        return
      }
      if (command === 'plugin:resources|close') {
        closed.push((args as { rid: number }).rid)
        sessionStorage.setItem('closedMenu', JSON.stringify(closed))
        return
      }
      return invoke(command, args)
    }
  })
  const row = page.locator('#explorer .file-row').first()
  const closed = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('closedMenu') ?? '[]'))
  for (const expected of [[1], [1, 2]]) {
    await row.press('Shift+F10')
    await expect.poll(closed).toEqual(expected)
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(row).toBeFocused()
  }
  await row.click({ button: 'right' })
  await expect(page.getByRole('dialog', { name: 'Rename chapter' }).getByLabel('Chapter title')).toHaveValue(
    'Opening',
  )
  await expect(page.locator('#sheet-menu')).toHaveCount(0)
  await expect.poll(closed).toEqual([1, 2, 3])
})
