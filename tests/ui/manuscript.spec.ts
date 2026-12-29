import { expect, test } from './fixture'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('threadmark.explorer.visible', 'true')
    const chapter = { path: 'Chapters/start.md', navigation: { id: 'start', position: 1, title: 'Opening' },
      frontmatter: 'id: start\nposition: 1\ntitle: Opening\ncustom: keep\n', words: 3,
      body: 'First\n\n<!-- beat: Escape -->\n\n***\n\n<!-- scene: POV: Ada | Title: Arrival -->\n\nSecond\n\n<!-- note: Check -->' }
    const files = [chapter]
    const removed: Record<string, unknown>[] = []
    const snapshot = () => structuredClone({ name: 'Book', files, resume_index: 0, wpm: 240 })
    Object.assign(window, { isTauri: true, files, __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener() {} }, __TAURI_INTERNALS__: {
      metadata: { currentWindow: { label: 'main' } }, transformCallback: () => 1,
      async invoke(command: string, args: {index: number, body: string, frontmatter: string, change: Record<string,any>}) {
        if (command === 'restore_vault') return snapshot()
        if (command === 'editor_index') return { entities: [], skipped: [] }
        if (command === 'save_file') { files[args.index].body = args.body; return 3 }
        if (command === 'save_properties') {
          const file = files[args.index]
          file.frontmatter = args.frontmatter
          file.navigation.title = args.frontmatter.match(/^title: (.*)$/m)![1]
          return structuredClone(file)
        }
        if (command === 'manuscript_trash') return structuredClone(removed)
        if (command === 'manage_manuscript') {
          const c = args.change
          if (c.action === 'insert') {
            for (const update of c.positions) files[update.index].navigation.position = Number(update.frontmatter.match(/^position: (.*)$/m)[1])
            files.push({ path: 'Chapters/other.md', words: 3, body: c.body, frontmatter: c.frontmatter, navigation: {
              title: c.frontmatter.match(/^title: (.*)$/m)[1], position: Number(c.frontmatter.match(/^position: (.*)$/m)[1]), id: c.frontmatter.match(/^id: (.*)$/m)[1],
            } })
          } else if (c.action === 'delete_scene') {
            removed.push({ ...c, path: chapter.path, id: 'slot', deleted_at: 1000 })
            chapter.body = c.remaining
          } else if (c.action === 'delete_chapter') {
            const file = files.splice(c.index,1)[0]
            removed.push({ file, path: file.path, title: file.navigation.title, scene: null, id: 'slot', deleted_at: 1000 })
          } else if (c.action === 'restore') {
            const item = removed.pop()!
            if (item.file) files.push(item.file as typeof chapter)
            else chapter.body = c.body
          }
          return snapshot()
        }
        return null
      },
    } })
  })
  await page.goto('/')
  await expect(page.locator('#preview .ProseMirror')).toBeFocused()
})

test('chapter rename, duplicate and recoverable deletion', async ({page}) => {
  const tree = page.locator('#explorer')
  const dialog = page.getByRole('dialog')
  await tree.getByText('Opening', { exact: true }).click({ button: 'right' })
  await dialog.getByText('Rename chapter').click()
  await dialog.getByLabel('Chapter title').fill('Departure')
  await dialog.getByRole('button', {name:'Save chapter'}).click()
  await tree.getByLabel('Actions for Departure').click()
  await dialog.getByText('Duplicate chapter').click()
  await dialog.getByLabel('Chapter title').fill('Copy')
  await dialog.getByRole('button', { name: 'Duplicate chapter' }).click()
  await expect(tree.locator('.file-row span')).toHaveText(['Departure','Copy'])
  const files = await page.evaluate(() => Reflect.get(window, 'files'))
  expect(files[1].navigation.id).not.toEqual(files[0].navigation.id)
  expect(files[1].frontmatter).toContain('custom: keep')
  expect(files[1].body).toEqual(files[0].body)
  await tree.getByLabel('Actions for Copy').click()
  await dialog.getByText('Delete…').click()
  await expect(dialog.locator('dd')).toHaveText(['3','2','1','1'])
  await dialog.getByRole('button', {name:'Move to Trash'}).click()
  await expect(tree.getByText('Copy')).toHaveCount(0)
  await tree.getByText('Manuscript Trash').click()
  await dialog.getByText('Restore').click()
  await expect(tree.locator('[aria-current=page]')).toContainText('Copy')
})

test('named scenes edit, duplicate, delete and restore with annotations', async ({page}) => {
  const tree = page.locator('#explorer')
  const dialog = page.getByRole('dialog')
  await tree.getByLabel('Actions for Arrival').click()
  await dialog.getByText('Edit scene details').click()
  await expect(dialog.getByLabel('POV')).toHaveValue('Ada')
  await dialog.getByLabel('Title').fill('Landing')
  await dialog.getByText('Save scene').click()
  await tree.getByLabel('Actions for Landing').click()
  await dialog.getByText('Duplicate scene').click()
  await dialog.getByLabel('Title').fill('Other')
  await dialog.getByRole('button', { name: 'Duplicate scene' }).click()
  await expect(tree.locator('.scene-row')).toHaveText(['Scene 1','Landing','Other'])
  await tree.getByLabel('Actions for Landing').click()
  await dialog.getByText('Delete…').click()
  await expect(dialog.locator('dd')).toHaveText(['1','0','1'])
  await dialog.getByRole('button', { name: 'Move to Trash' }).click()
  await expect(tree.locator('.scene-row')).toHaveText(['Scene 1','Other'])
  await tree.getByText('Manuscript Trash').click()
  await dialog.getByText('Restore').click()
  await expect(tree.locator('.scene-row')).toHaveText(['Scene 1','Landing','Other'])
  await expect(page.locator('#preview [data-note]')).toHaveCount(2)
})

test('new scene above opens at the new scene and accepts prose', async ({page}) => {
  const tree = page.locator('#explorer')
  const dialog = page.getByRole('dialog')
  await tree.getByLabel('Actions for Arrival').click()
  await dialog.getByText('New scene above').click()
  await dialog.getByLabel('Title').fill('Crossing')
  await dialog.getByRole('button', { name: 'Create scene' }).click()
  await expect(tree.locator('.scene-row')).toHaveText(['Scene 1','Crossing','Arrival'])
  await expect(page.locator('#preview .ProseMirror')).toBeFocused()
  await page.keyboard.type('Bridge')
  await page.keyboard.press('ControlOrMeta+s')
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'files')[0].body)).toMatch(/Crossing[\s\S]+Bridge[\s\S]+Arrival/)
})

test('inserting above shifts positions without replacing the existing chapter', async ({ page }) => {
  const tree = page.locator('#explorer')
  await tree.getByLabel('Actions for Opening').click()
  await page.getByText('New chapter above').click()
  await page.getByLabel('Chapter title').fill('Prologue')
  await page.getByRole('button', { name: 'Create chapter' }).click()
  await expect(tree.locator('.file-row span')).toHaveText(['Prologue', 'Opening'])
  const files = await page.evaluate(() => Reflect.get(window, 'files'))
  expect(files[0].navigation.position).toBe(2)
  expect(files[1].frontmatter).toContain('status: draft')
  expect(files[0].body).toContain('First')
})

test('the first scene can be named without changing the next scene', async ({page}) => {
  const tree = page.locator('#explorer')
  await tree.getByLabel('Actions for Scene 1').click()
  await page.getByRole('dialog').getByText('Edit scene details').click()
  await page.getByRole('dialog').getByLabel('Title').fill('At home')
  await page.getByText('Save scene').click()
  await expect(tree.locator('.scene-row')).toHaveText(['At home','Arrival'])
  await expect(page.locator('#scene-title')).toHaveText('At home')
  await expect(page.locator('#preview .ProseMirror > [data-scene]').first()).toBeHidden()
  await expect(page.locator('#preview [data-beat]')).toHaveCount(1)
})

test('append a scene with details and name a fresh chapter from the explorer', async ({page}) => {
  const tree = page.locator('#explorer')
  const dialog = page.getByRole('dialog')
  await tree.getByText('+ Add scene').click()
  await dialog.getByLabel('Title').fill('Last stop')
  await dialog.getByLabel('Location').fill('Station')
  await dialog.getByRole('button', {name:'Create scene'}).click()
  await expect(tree.locator('.scene-row')).toHaveText(['Scene 1', 'Arrival', 'Last stop'])
  await expect(page.locator('#scene-title')).toHaveText('Last stop')
  await tree.getByLabel('New manuscript chapter').click()
  await dialog.getByLabel('Chapter title').fill('Overnight')
  await dialog.getByRole('button', {name:'Create chapter'}).click()
  await expect(tree.locator('[aria-current=page]')).toContainText('Overnight')
  expect(await page.evaluate(() => Reflect.get(window, 'files')[0].body)).toContain('Location: Station | Title: Last stop')
})
