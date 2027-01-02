import { expect, test } from './fixture'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('threadmark.liveAnalysisDelay', '0')
    let installed = false
    let configured = null as unknown
    const managed = {
      backend: 'gliner',
      model_path: '/models/model.onnx',
      tokenizer_path: '/models/tokenizer.json',
      ort_library_path: null,
      minimum_confidence: 0.5,
      labels: ['person', 'place'],
    }
    const requests: string[] = []
    Object.assign(window, {
      requests,
      isTauri: true,
      __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener() {} },
      __TAURI_INTERNALS__: {
        metadata: { currentWindow: { label: 'main' } },
        transformCallback: () => 1,
        async invoke(command: string, args: { index: number; text: string }) {
          if (command === 'restore_vault') return null
          if (command === 'plugin:event|listen') return 1
          if (command === 'plugin:event|unlisten') return
          if (command === 'refresh_file') return null
          if (command === 'open_vault')
            return {
              name: 'Novel',
              files: [
                {
                  path: 'Chapters/a.md',
                  navigation: { title: 'Arrival' },
                  words: 2,
                  frontmatter: 'title: Arrival',
                  body: '**Ada** arrived.',
                },
                {
                  path: 'Chapters/b.md',
                  navigation: { title: 'Departure' },
                  words: 0,
                  frontmatter: '',
                  body: 'Intro\n\n[[Ada Lovelace]]',
                },
                {
                  path: 'StoryBible/Characters/ada.md',
                  navigation: { title: 'Ada Lovelace' },
                  words: 2,
                  frontmatter: 'title: Ada Lovelace\naliases: [Countess, Ada]',
                  body: 'Mathematician and writer.',
                },
              ],
            }
          if (command === 'save_properties') {
            const frontmatter = Reflect.get(args, 'frontmatter')
            if (args.index < 2) {
              const body =
                Reflect.get(args, 'body') ?? Reflect.get(window, 'saved') ?? 'Intro\n\n[[Ada Lovelace]]'
              Object.assign(window, { saved: body, chapterYaml: frontmatter })
              return {
                path: args.index ? 'Chapters/b.md' : 'Chapters/a.md',
                navigation: { title: args.index ? 'Departure' : 'Arrival' },
                words: 2,
                frontmatter,
                body,
              }
            }
            Object.assign(window, { aliasEdit: args })
            return {
              path: 'StoryBible/Characters/ada.md',
              navigation: { title: 'Ada Lovelace' },
              words: 2,
              frontmatter,
              body: 'Mathematician and writer.',
            }
          }
          if (command === 'save_file') {
            Object.assign(window, { saved: Reflect.get(args, 'body') })
            return { body: Reflect.get(args, 'body'), words: 2 }
          }
          if (command === 'editor_index')
            return {
              skipped: [],
              entities: [
                {
                  name: 'Ada Lovelace',
                  kind: 'person',
                  key: 'ada lovelace',
                  aliases: ['Countess'],
                  appearances: [
                    {
                      path: 'Chapters/a.md',
                      scene: 1,
                      line: 4,
                      text: 'Ada',
                      linked: false,
                      ordinal: 0,
                      excerpt: 'Ada arrived.',
                    },
                    {
                      path: 'Chapters/b.md',
                      scene: 1,
                      line: 3,
                      text: '[[Ada Lovelace]]',
                      linked: true,
                      ordinal: 0,
                      excerpt: '[[Ada Lovelace]]',
                    },
                  ],
                  links: [{ path: 'Chapters/b.md', target: 'Ada Lovelace', line: 3 }],
                },
              ],
            }
          if (command === 'ner_settings') return { configured, managed }
          if (command === 'save_ner_settings') {
            configured = Reflect.get(args, 'settings')
            return
          }
          if (command === 'model_status') return { runtime: true, installed }
          if (command === 'install_model') return { runtime: true, installed: (installed = true) }
          if (command === 'analyze_chapter') {
            requests.push(args.text)
            return {
              gliner: installed,
              warning: null,
              findings:
                args.index === 0
                  ? [
                      { name: 'Ada Lovelace', kind: 'person', count: 2, known: true },
                      { name: 'London', kind: 'place', count: 1, known: true },
                      { name: 'Alan Turing', kind: installed ? 'person' : 'unknown', count: 1, known: false },
                    ]
                  : [],
            }
          }
          throw 'Unexpected command: ' + command
        },
      },
    })
  })
  await page.addInitScript(() => localStorage.setItem('threadmark.explorer.visible', 'true'))
  await page.goto('/')
  await expect(page.locator('#welcome')).toBeVisible()
  await page.keyboard.press('ControlOrMeta+o')
  await page.locator('#explorer').getByText('Arrival').click()
  await expect(page.locator('#preview .ProseMirror')).toBeFocused()
})

test('manual analysis uses unsaved prose, keeps stale results and never auto-runs', async ({ page }) => {
  await expect(page.locator('#ner-status')).toHaveText('NER Manual')
  const requests = () => page.evaluate(() => Reflect.get(window, 'requests'))
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('Ada met Alan Turing in London. Ada smiled.')
  await page.locator('#toggle-properties').click()
  await page.getByRole('button', { name: 'Entities', exact: true }).click()
  await expect(page.locator('#entities')).toBeVisible()
  expect(await requests()).toEqual([])
  await page.getByText('Analyze chapter', { exact: true }).click()
  await expect(page.locator('#entities [role=status]')).toHaveAttribute('title', 'Dictionary only')
  await expect(page.locator('#entities')).toContainText('Ada Lovelace')
  await expect(page.locator('#entities')).toContainText('Discoveries')
  await page.locator('#preview .ProseMirror').click()
  await page.keyboard.type('More')
  await expect(page.locator('#entities')).toContainText('Changes since last analysis')
  expect(await requests()).toEqual(['Ada met Alan Turing in London. Ada smiled.'])
  await expect(page.locator('#file-status')).toHaveText('Unsaved changes')
  await page.getByRole('button', { name: 'Properties', exact: true }).click()
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Arrival')
})

test('model settings and command palette analyze only the selected chapter', async ({ page }) => {
  await expect(page.locator('#more, #actions')).toHaveCount(0)
  await page.keyboard.press('ControlOrMeta+,')
  await page.getByRole('button', { name: /Entity recognition/ }).click()
  await page.getByText('Download GLiNER', { exact: false }).click()
  await expect(page.locator('#model-settings')).toContainText('GLiNER installed')
  await page.locator('#preferences').getByText('Done', { exact: true }).click()
  await page.keyboard.press('ControlOrMeta+Shift+p')
  await page.keyboard.type('analyze')
  await page.keyboard.press('Enter')
  await expect(page.locator('#entities [role=status]')).toHaveAttribute('title', 'GLiNER + dictionary')
  expect(await page.evaluate(() => Reflect.get(window, 'requests'))).toEqual(['Ada arrived.'])
  await page.locator('#explorer').getByText('Departure').click()
  await expect(page.locator('#preview .ProseMirror')).toBeFocused()
  await expect(page.locator('#entities [role=status]')).toHaveCount(0)
  await page.locator('#entities').getByText('Analyze chapter', { exact: true }).click()
  await expect(page.locator('#entities')).toContainText('Analysis up to date')
})

test('download can continue with settings closed and failures allow retry', async ({ page }) => {
  await page.evaluate(() => {
    const bridge = Reflect.get(window, '__TAURI_INTERNALS__')
    const original = bridge.invoke
    bridge.invoke = (command: string, args: unknown) => {
      if (command !== 'install_model') return original(command, args)
      return new Promise((_, reject) => {
        Reflect.set(window, 'failDownload', () => reject('Could not verify model'))
      })
    }
  })
  await page.keyboard.press('ControlOrMeta+,')
  await page.getByRole('button', { name: /Entity recognition/ }).click()
  const settings = page.locator('#model-settings')
  await settings.getByText('Download GLiNER', { exact: false }).click()
  await expect(settings).toContainText('Downloading and verifying')
  await page.locator('#preferences').getByText('Done', { exact: true }).click()
  await expect(page.locator('#preview .ProseMirror')).toBeFocused()
  await page.keyboard.type('Writing')
  await page.keyboard.press('ControlOrMeta+,')
  await page.getByRole('button', { name: /Entity recognition/ }).click()
  await expect(settings).toContainText('Downloading and verifying')
  await page.evaluate(() => Reflect.get(window, 'failDownload')())
  await expect(settings.getByRole('alert')).toContainText('Could not verify model')
  await expect(settings.getByText('Download GLiNER', { exact: false })).toBeEnabled()
})

test('completes an alias, saves a wikilink and follows a backlink', async ({ page }) => {
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('[[Countess')
  await expect(page.getByRole('option', { name: 'Ada Lovelace' })).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page.locator('#preview .ProseMirror')).toHaveText('[[Ada Lovelace]]')
  await page.locator('#toggle-properties').click()
  await page.getByRole('button', { name: 'Entities', exact: true }).click()
  await page.locator('.entity-row > summary').filter({ hasText: 'Ada Lovelace' }).click()
  await page.getByText('View across vault').click()
  await page.getByText('Linked · Line 3').click()
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'saved'))).toContain('[[Ada Lovelace]]')
  await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toContain('Ada Lovelace')
})

test('opens a wikilink beside its source and reuses the other pane', async ({ page }, testInfo) => {
  await page.locator('#explorer').getByText('Departure').click()
  const source = page.locator('main[aria-label="Chapters/b.md"]')
  const link = source.locator('.wiki-person')
  await expect(link).toHaveAttribute('title', /Shift .*open beside/)
  async function checkTitleWidth() {
    await page.evaluate(() => document.fonts.ready)
    const title = await source.locator('.chapter-title').boundingBox()
    const paragraph = await source.locator('.ProseMirror p').first().boundingBox()
    expect(title!.x).toBeCloseTo(paragraph!.x, 0)
    expect(title!.width).toBeCloseTo(paragraph!.width, 0)
  }
  await checkTitleWidth()
  for (const action of ['click', 'right', 'shortcut']) {
    if (action === 'shortcut') await link.click({ modifiers: ['ControlOrMeta', 'Shift'] })
    else {
      await link.click({ button: action === 'right' ? 'right' : 'left' })
      const split = page.getByRole('button', { name: 'Open in Split View', exact: true })
      await expect(split).toBeVisible()
      if (action === 'click') await source.screenshot({ path: testInfo.outputPath('wikilink-toolbar.png') })
      await split.click()
    }
    await expect(page.locator('main[data-active=true] .ProseMirror')).toHaveText('Mathematician and writer.')
    await expect(link).toBeVisible()
    await expect(page.locator('main:visible')).toHaveCount(2)
    await checkTitleWidth()
  }
})

test('renders and edits references without exposing delimiters while reading', async ({ page }) => {
  await page.locator('#explorer').getByText('Departure').click()
  const editor = page.locator('#preview .ProseMirror')
  const link = editor.locator('.wiki-person')
  await expect(link).toHaveText('Ada Lovelace')
  await expect(editor).toHaveText('Intro Ada Lovelace', { useInnerText: true })
  await link.click()
  await page.getByRole('button', { name: 'Edit link' }).click()
  await expect(editor.locator('.wiki-syntax').first()).toBeVisible()
  await page.keyboard.press('End')
  await expect(editor.locator('.wiki-syntax').first()).toBeHidden()
  await link.click({ button: 'right' })
  await page.getByRole('button', { name: 'Remove link' }).click()
  await expect(link).toHaveCount(0)
  await expect(editor).toHaveText('IntroAda Lovelace')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(link).toBeVisible()
  await link.click({ modifiers: ['ControlOrMeta'] })
  await expect(editor).toHaveText('Mathematician and writer.')
})

test('shows captions and keeps unfinished links editable', async ({ page }) => {
  const editor = page.locator('#preview .ProseMirror')
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('Meet [[Countess#notes|Ada]] and [[London]] here. [[unfinished')
  await expect(editor).toHaveText('Meet Ada and London here. [[unfinished', { useInnerText: true })
  await expect(editor.locator('.wiki-person')).toHaveAttribute('title', /Mathematician/)
  await editor.locator('.wiki-person').click()
  await page.getByRole('button', { name: 'Edit link' }).click()
  await expect(editor).toHaveText('Meet [[Countess#notes|Ada]] and London here. [[unfinished', {
    useInnerText: true,
  })
  await page.locator('#explorer').getByText('Departure').click()
  await expect
    .poll(() => page.evaluate(() => Reflect.get(window, 'saved')))
    .toContain('[[Countess#notes|Ada]]')
})

for (const existing of [false, true]) {
  test(
    'keeps typing after a completed person ' + (existing ? 'inside brackets' : 'at paragraph end'),
    async ({ page }) => {
      const editor = page.locator('#preview .ProseMirror')
      await page.keyboard.press('ControlOrMeta+a')
      await page.keyboard.type('I saw [[Ad')
      if (existing) {
        await page.keyboard.type(']]')
        await page.keyboard.press('ArrowLeft')
        await page.keyboard.press('ArrowLeft')
      }
      await expect(page.getByRole('option', { name: 'Ada Lovelace' })).toBeVisible()
      await page.keyboard.press('Enter')
      await page.keyboard.type(' walking')
      await expect(editor).toHaveText('I saw [[Ada Lovelace]] walking')
      await expect
        .poll(() => page.evaluate(() => Reflect.get(window, 'saved')))
        .toContain('[[Ada Lovelace]] walking')
      await page.keyboard.type(' home.')
      await expect(editor).toHaveText('I saw [[Ada Lovelace]] walking home.')
    },
  )
}

test('mention shortcut respects boundaries, dismissal and exact aliases', async ({ page }) => {
  const option = page.getByRole('option', { name: 'Ada Lovelace', exact: true })
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('maya@Ada')
  await expect(option).toBeHidden()
  await page.keyboard.type(' @Ad')
  await expect(option).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(option).toBeHidden()
  await page.keyboard.type(' @Ada ')
  await expect(option).toBeHidden()
  await page.keyboard.type('@unknown (@Countess')
  await expect(option).toBeVisible()
  await page.getByRole('option', { name: 'Countess · Alias · Ada Lovelace' }).click()
  await expect
    .poll(() => page.evaluate(() => Reflect.get(window, 'saved')))
    .toContain(' @Ad @Ada @unknown ([[Ada Lovelace|Countess]]')
})

test('mentions offer matching aliases separately and expand the canonical name', async ({ page }) => {
  const editor = page.locator('#preview .ProseMirror')
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('@Cou')
  const list = page.getByRole('listbox', { name: 'Wikilinks' })
  await expect(list.getByRole('option', { selected: true })).toHaveAccessibleName(
    'Countess · Alias · Ada Lovelace',
  )
  await page.keyboard.press('Enter')
  await expect(editor).toHaveText('[[Ada Lovelace|Countess]]')
  await page.keyboard.type(' @Lovelace')
  await expect(list.getByRole('option', { name: 'Ada Lovelace', exact: true })).toBeVisible()
  await page.keyboard.press('Tab')
  await expect(list.getByRole('option', { selected: true })).toHaveAccessibleName(
    'Countess · Alias · Ada Lovelace',
  )
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowRight')
  await list.getByRole('option', { name: 'Ada · Alias · Ada Lovelace' }).click()
  await expect(editor).toHaveText('[[Ada Lovelace|Countess]] [[Ada Lovelace|Ada]]')
})

test('shared aliases show each owner even when the index omits the alias', async ({ page }) => {
  await page.evaluate(() => {
    const bridge = Reflect.get(window, '__TAURI_INTERNALS__')
    const original = bridge.invoke
    bridge.invoke = async (command: string, args: unknown) => {
      const result = await original(command, args)
      if (command === 'open_vault') {
        result.files.push({
          path: 'StoryBible/Characters/Elizabeth.md',
          navigation: { title: 'Elizabeth Montgomery' },
          frontmatter: 'title: Elizabeth Montgomery\naliases: [Liz, Lizzie, Beth]',
          body: '',
          words: 0,
        })
        for (const name of ['Alexander Bennett', 'Alexandra Reed']) {
          result.files.push({
            path: 'StoryBible/Characters/' + name + '.md',
            navigation: { title: name },
            frontmatter: 'title: ' + name + '\naliases: [Alex]',
            body: '',
            words: 0,
          })
        }
      }
      return result
    }
  })
  await page.keyboard.press('ControlOrMeta+o')
  await page.locator('#explorer').getByText('Arrival').click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('@Alex')
  await expect(page.getByRole('option', { name: 'Alex · Alias · Alexander Bennett' })).toBeVisible()
  await page.getByRole('option', { name: 'Alex · Alias · Alexandra Reed' }).click()
  const editor = page.locator('#preview .ProseMirror')
  await expect(editor).toHaveText('[[Alexandra Reed|Alex]]')
  await page.keyboard.type(' @Liz')
  const options = page.getByRole('listbox', { name: 'Wikilinks' }).getByRole('option')
  await expect(options).toHaveText([
    'LizAlias · Elizabeth Montgomery',
    'LizzieAlias · Elizabeth Montgomery',
    'Elizabeth MontgomeryCharacter · Liz',
  ])
  await options.nth(1).click()
  await expect(editor).toHaveText('[[Alexandra Reed|Alex]] [[Elizabeth Montgomery|Lizzie]]')
  await page.keyboard.type(' @Liz')
  await page.getByRole('option', { name: 'Elizabeth Montgomery', exact: true }).click()
  await expect(editor).toHaveText(
    '[[Alexandra Reed|Alex]] [[Elizabeth Montgomery|Lizzie]] [[Elizabeth Montgomery]]',
  )
})

test('creates new wikilinks from mentions and keeps literal handles on dismissal', async ({ page }) => {
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('@Mira')
  await expect(page.getByRole('option', { name: 'Link [[Mira]]' })).toBeVisible()
  await page.keyboard.press('Enter')
  await page.keyboard.type(' @handle @Adele')
  await page.getByRole('option', { name: 'Link [[Adele]]' }).click()
  await expect
    .poll(() => page.evaluate(() => Reflect.get(window, 'saved')))
    .toContain('[[Mira]] @handle [[Adele]]')
})

test('the model command and settings search open the same NER pane', async ({ page }) => {
  await page.keyboard.press('ControlOrMeta+Shift+p')
  await page.keyboard.type('entity model settings')
  await page.keyboard.press('Enter')
  const settings = page.locator('#preferences')
  await expect(settings.locator('#ner-options')).toBeVisible()
  await settings.getByRole('button', { name: 'General' }).click()
  await settings.getByLabel('Search settings').fill('gliner')
  await expect(settings.locator('#ner-options')).toBeVisible()
  await expect(page.locator('dialog[open]')).toHaveCount(1)
})

test('NER preferences round-trip through Settings', async ({ page }) => {
  await page.keyboard.press('ControlOrMeta+,')
  await page.getByRole('button', { name: /Entity recognition/ }).click()
  const form = page.locator('#preferences #ner-options')
  await form.getByLabel('Entity labels').fill('person, place, organization')
  await form.getByLabel('Minimum confidence').fill('0.72')
  await form.locator('summary').click()
  await form.getByLabel('ONNX model').fill('/custom/model.onnx')
  await form.getByLabel('Tokenizer JSON').fill('/custom/tokenizer.json')
  await form.getByLabel('ONNX Runtime library').fill('/custom/runtime.dylib')
  await form.getByText('Save NER settings').click()
  await expect(form).toContainText('Saved to settings.toml')
  await page.locator('#preferences').getByText('Done', { exact: true }).click()
  await page.keyboard.press('ControlOrMeta+,')
  await page.getByRole('button', { name: /Entity recognition/ }).click()
  await expect(form.getByLabel('Minimum confidence')).toHaveValue('0.72')
  await expect(form.getByLabel('Entity labels')).toHaveValue('person, place, organization')
  await expect(form.getByLabel('ONNX model')).toHaveValue('/custom/model.onnx')
  await expect(form.getByLabel('Tokenizer JSON')).toHaveValue('/custom/tokenizer.json')
  await expect(form.getByLabel('ONNX Runtime library')).toHaveValue('/custom/runtime.dylib')
  await form.getByLabel('NER backend').selectOption('dictionary')
  await expect(form.getByLabel('Minimum confidence')).toBeHidden()
  await form.getByText('Save NER settings').click()
  await expect(form).toContainText('Saved to settings.toml')
})

test('live analysis coalesces edits, reuses paragraphs and isolates split panes', async ({ page }) => {
  await page.evaluate(() => {
    const bridge = Reflect.get(window, '__TAURI_INTERNALS__')
    const original = bridge.invoke
    const batches: string[][] = []
    Reflect.set(window, 'batches', batches)
    bridge.invoke = async (command: string, args: { paragraphs: string[] }) => {
      if (command !== 'analyze_paragraphs') return original(command, args)
      batches.push(args.paragraphs)
      if (batches.length === 1) await new Promise((resolve) => Reflect.set(window, 'release', resolve))
      return {
        gliner: false,
        warning: null,
        paragraphs: args.paragraphs.map((name) => [
          { name, text: name, known: true, kind: 'person', start: 0, end: name.length, confidence: null },
        ]),
      }
    }
  })
  const batches = () => page.evaluate(() => Reflect.get(window, 'batches'))
  await page.keyboard.press('ControlOrMeta+,')
  await page.getByRole('button', { name: /Entity recognition/ }).click()
  await page.getByLabel('Live chapter analysis').selectOption('500')
  await page.locator('#preferences').getByText('Done', { exact: true }).click()
  await page.locator('#toggle-properties').click()
  await page.getByRole('button', { name: 'Entities', exact: true }).click()
  await expect.poll(batches).toEqual([['Ada arrived.']])
  const editor = page.locator('#preview .ProseMirror')
  await editor.click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('London')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Paris')
  await page.evaluate(() => Reflect.get(window, 'release')())
  const panel = page.locator('#entities')
  await expect(panel).not.toContainText('Ada arrived.')
  await expect(panel).toContainText('Paris')
  await page.keyboard.type(' now')
  await expect(panel).toContainText('Paris now')
  expect(await batches()).toEqual([['Ada arrived.'], ['London', 'Paris'], ['Paris now']])
  await page.getByRole('button', { name: 'Split view' }).click()
  await page.locator('#quick-results [title="Chapters/b.md"]').click()
  await expect(panel).toContainText('Intro')
  await expect(panel).not.toContainText('Paris now')
  await page.locator('main[aria-label="Chapters/a.md"] .ProseMirror:visible').click()
  await expect(panel).toContainText('Paris now')
  await expect(panel).not.toContainText('Intro')
})

async function liveNames(page: import('@playwright/test').Page) {
  await page.evaluate(() => {
    const bridge = Reflect.get(window, '__TAURI_INTERNALS__')
    const original = bridge.invoke
    bridge.invoke = async (command: string, args: { paragraphs: string[]; name: string; kind: string }) => {
      if (command === 'create_sheet') {
        Reflect.set(window, 'createdSheet', [args.name, args.kind])
        return {
          path: 'StoryBible/' + (args.kind === 'object' ? 'Items/' : 'Places/') + args.name + '.md',
          navigation: { title: args.name },
          words: 0,
          frontmatter: 'type: ' + args.kind,
          body: '',
        }
      }
      if (command !== 'analyze_paragraphs') return original(command, args)
      return {
        gliner: false,
        warning: null,
        paragraphs: args.paragraphs.map((text) =>
          [...text.matchAll(/Ada|Paris|Alex|Avalon/g)].map(({ 0: label, index }) => ({
            text: label,
            name: label === 'Ada' ? 'Ada Lovelace' : label,
            kind: label === 'Paris' ? 'place' : 'person',
            known: ['Paris', 'Ada'].includes(label),
            candidates: label === 'Alex' ? ['Alex Smith', 'Alex White'] : undefined,
            start: index,
            end: index + label.length,
            confidence: null,
          })),
        ),
      }
    }
    localStorage.setItem('threadmark.liveAnalysisDelay', '500')
    window.dispatchEvent(new Event('threadmark-ner-changed'))
  })
  return page.locator('#preview .ProseMirror')
}

test('live names preserve formatted prose, link aliases once and undo in one step', async ({ page }) => {
  const editor = await liveNames(page)
  const ada = editor.locator('.entity-person')
  await expect(ada).toHaveText('Ada')
  await expect(ada).toHaveAttribute('title', /Ada Lovelace.*Link/s)
  await expect(editor.locator('strong')).toHaveText('Ada')
  await expect(page.locator('#file-status')).toHaveText('Saved')
  await ada.click()
  await page.keyboard.press('ControlOrMeta+.')
  await expect(editor.locator('.wiki-reference')).toHaveText('Ada')
  await expect(editor.locator('strong')).toHaveText('[[Ada Lovelace|Ada]]')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(editor).toHaveText('Ada arrived.')
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await expect(editor).toHaveText('[[Ada Lovelace|Ada]] arrived.')
  await page.keyboard.press('ControlOrMeta+s')
  await expect
    .poll(() => page.evaluate(() => Reflect.get(window, 'saved')))
    .toContain('**[[Ada Lovelace|Ada]]**')
})

test('disambiguate a selected alias or cancel without changing the chapter', async ({ page }) => {
  const editor = await liveNames(page)
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('Alex')
  await expect(editor.locator('.entity-discovery')).toHaveText('Alex')
  await page.keyboard.press('Shift+Home')
  await page.keyboard.press('ControlOrMeta+.')
  const picker = page.getByRole('dialog', { name: 'Link entity' })
  await expect(picker).toContainText('Alex Smith')
  await page.keyboard.press('Escape')
  await expect(editor).toHaveText('Alex')
  await page.keyboard.press('ControlOrMeta+.')
  await picker.getByText('Alex White').click()
  await expect(editor).toHaveText('[[Alex White|Alex]]')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(editor).toHaveText('Alex')
})

test('discoveries offer independent sheet creation and link-only actions', async ({ page }) => {
  const editor = await liveNames(page)
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('Avalon')
  await expect(editor.locator('.entity-discovery')).toHaveText('Avalon')
  await page.keyboard.press('ControlOrMeta+.')
  await page.getByText('Link only', { exact: true }).click()
  await expect(editor).toHaveText('[[Avalon]]')
  expect(await page.evaluate(() => Reflect.get(window, 'createdSheet'))).toBeUndefined()
  await page.keyboard.press('ControlOrMeta+z')
  await editor.locator('.entity-discovery').click()
  await page.keyboard.press('ControlOrMeta+.')
  await page.getByRole('button', { name: 'Create place' }).click()
  await expect(editor).toHaveText('[[Avalon]]')
  expect(await page.evaluate(() => Reflect.get(window, 'createdSheet'))).toEqual(['Avalon', 'place'])
  await expect(page.locator('#explorer')).toContainText('Avalon')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(editor).toHaveText('Avalon')
})

test('live marks skip inline code, links and wikilinks and hide in focus mode', async ({ page }) => {
  const editor = await liveNames(page)
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('Paris')
  await page.keyboard.press('Shift+Home')
  await page.keyboard.press('ControlOrMeta+e')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await page.keyboard.type('[[Ada]] Paris')
  const place = editor.locator('.entity-place')
  await expect(place).toHaveCount(1)
  await expect(editor.locator('code')).toHaveText('Paris')
  await expect(editor.locator('.wiki-reference')).toHaveText('Ada')
  await expect(editor.locator('.entity-mention')).toHaveCount(1)
  await expect(place).toHaveCSS('text-decoration-line', 'underline')
  await page.keyboard.press('ControlOrMeta+Shift+j')
  await expect(place).toHaveCSS('text-decoration-line', 'none')
  await page.keyboard.press('Escape')
  await page.keyboard.press('ControlOrMeta+.')
  await expect(editor).toContainText('[[Ada]] [[Paris]]')
})

test('proofing keeps its shortcut outside an entity and existing links stay intact', async ({ page }) => {
  const editor = await liveNames(page)
  await page.evaluate(() => {
    const bridge = Reflect.get(window, '__TAURI_INTERNALS__')
    const original = bridge.invoke
    bridge.invoke = (command: string, args: { blocks: string[] }) => {
      if (command !== 'lint_range') return original(command, args)
      return Promise.resolve(
        args.blocks.map((text) =>
          [...text.matchAll(/typoo/g)].map((match) => ({
            start: match.index,
            end: match.index + 5,
            category: 'Spelling',
            message: 'Check spelling',
            replacements: ['typo'],
            rule: 'spelling',
          })),
        ),
      )
    }
    localStorage.setItem('proofing', 'American')
    window.dispatchEvent(new Event('proofing-change'))
  })
  await page.keyboard.press('ControlOrMeta+a')
  await editor.evaluate((element) => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/html', '<p><a href="https://example.org">Ada</a> Paris typoo</p>')
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
  })
  await expect(editor.locator('a')).toHaveText('Ada')
  await expect(editor.locator('.entity-mention')).toHaveText('Paris')
  await expect(editor.locator('.proof-spelling')).toHaveText('typoo')
  await page.keyboard.press('End')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ControlOrMeta+.')
  await expect(page.locator('.proof-menu')).toContainText('Check spelling')
  await page.keyboard.press('Escape')
  await expect(editor).toHaveText('Ada Paris typoo')
})

test('sidebar discovery creates a character with aliases without inserting a link', async ({ page }) => {
  await page.evaluate(() => {
    const bridge = Reflect.get(window, '__TAURI_INTERNALS__')
    const original = bridge.invoke
    bridge.invoke = async (command: string, args: unknown) => {
      if (command !== 'create_sheet') return original(command, args)
      Reflect.set(window, 'createdSheet', args)
      return {
        path: 'StoryBible/Characters/Alan Mathison Turing.md',
        navigation: { title: 'Alan Mathison Turing' },
        words: 0,
        body: '',
        frontmatter: 'type: person',
      }
    }
  })
  const editor = page.locator('#preview .ProseMirror')
  await page.locator('#toggle-properties').click()
  await page.getByRole('button', { name: 'Entities', exact: true }).click()
  await page.locator('#entities').getByText('Analyze chapter', { exact: true }).click()
  await page.getByRole('button', { name: 'Create sheet' }).click()
  await expect(page.getByLabel('Canonical name')).toHaveValue('Alan Turing')
  await page.getByLabel('Canonical name').fill('Alan Mathison Turing')
  await page.getByLabel('Aliases (one per line)').fill('Alan Turing\n Alan ')
  await page.getByRole('button', { name: 'Create character' }).click()
  await expect(page.locator('#explorer')).toContainText('Alan Mathison Turing')
  expect(await page.evaluate(() => Reflect.get(window, 'createdSheet'))).toEqual({
    name: 'Alan Mathison Turing',
    kind: 'person',
    aliases: ['Alan Turing', 'Alan'],
  })
  await expect(editor).toHaveText('Ada arrived.')
})

test('renamed place keeps the original phrase as its wikilink caption', async ({ page }) => {
  const editor = await liveNames(page)
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('Avalon')
  await expect(editor.locator('.entity-discovery')).toHaveText('Avalon')
  await page.keyboard.press('ControlOrMeta+.')
  await page.getByLabel('Canonical name').fill('Isle of Avalon')
  await page.getByLabel('Aliases (one per line)').fill('Avalon')
  await page.getByRole('button', { name: 'Create place' }).click()
  await expect(editor).toHaveText('[[Isle of Avalon|Avalon]]')
})

test('saved appearances filter by alias and jump to detected, linked and sheet destinations', async ({
  page,
}) => {
  await page.locator('#toggle-properties').click()
  await page.getByRole('button', { name: 'Entities', exact: true }).click()
  const panel = page.locator('#entities')
  await panel.getByText('Entire vault').click()
  await panel.getByLabel('Filter entities').fill('missing')
  await expect(panel).toContainText('No matching names')
  await panel.getByLabel('Filter entities').fill('countess')
  await panel.getByText('Ada Lovelace · 2').click()
  await panel.getByText('Detected · Line 4').click()
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('Ada')
  await panel.getByText('Linked · Line 3').click()
  await expect(page.locator('#document-title')).toContainText('Departure')
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toContain('Ada Lovelace')
  await panel.getByText('Ada Lovelace · 1').click()
  await panel.getByText('Open sheet').click()
  await expect(page.locator('#preview .ProseMirror')).toHaveText('Mathematician and writer.')
})

test('appearance navigation selects the second occurrence in a later scene', async ({ page }) => {
  await page.evaluate(() => {
    const bridge = Reflect.get(window, '__TAURI_INTERNALS__')
    const original = bridge.invoke
    bridge.invoke = async (command: string, args: unknown) => {
      if (command !== 'editor_index') return original(command, args)
      return {
        skipped: [],
        entities: [
          {
            name: 'Ada',
            key: 'ada',
            aliases: [],
            links: [],
            appearances: [
              {
                path: 'Chapters/a.md',
                scene: 2,
                line: 7,
                text: 'Ada',
                linked: false,
                ordinal: 1,
                excerpt: 'Ada and Ada',
              },
            ],
          },
        ],
      }
    }
  })
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('Ada')
  await page.keyboard.press('Enter')
  await page.keyboard.type('---')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Ada and Ada')
  await page.keyboard.press('ControlOrMeta+s')
  await page.locator('#toggle-properties').click()
  await page.getByRole('button', { name: 'Entities', exact: true }).click()
  const panel = page.locator('#entities')
  await panel.getByText('Ada · 1').click()
  await panel.getByText('Detected · Line 7').click()
  await expect
    .poll(() => page.evaluate(() => [getSelection()?.toString(), getSelection()?.anchorOffset]))
    .toEqual(['Ada', 8])
})

test('creates a place from an unresolved wikilink without changing its caption or heading', async ({
  page,
}) => {
  await page.evaluate(() => {
    const bridge = Reflect.get(window, '__TAURI_INTERNALS__')
    const original = bridge.invoke
    bridge.invoke = async (command: string, args: unknown) => {
      if (command !== 'create_sheet') return original(command, args)
      Reflect.set(window, 'createdSheet', args)
      return {
        path: 'StoryBible/Places/London.md',
        navigation: { title: 'London' },
        words: 0,
        body: '',
        frontmatter: 'type: place',
      }
    }
  })
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('Visit [[London#History|the city]] today.')
  const link = page.locator('#preview .wiki-reference')
  await link.click({ button: 'right' })
  await page.getByRole('button', { name: 'Create sheet…' }).click()
  await expect(page.getByLabel('Canonical name')).toHaveValue('London')
  await expect(page.getByRole('button', { name: 'Create character' })).toBeVisible()
  await page.getByRole('button', { name: 'Create place' }).click()
  await expect(page.locator('#preview .wiki-place')).toHaveText('the city')
  expect(await page.evaluate(() => Reflect.get(window, 'createdSheet'))).toEqual({
    name: 'London',
    kind: 'place',
    aliases: [],
  })
  expect(await page.evaluate(() => Reflect.get(window, 'saved'))).toContain('[[London#History|the city]]')
  await page.keyboard.press('ControlOrMeta+s')
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'chapterYaml'))).toContain('places:')
  expect(await page.evaluate(() => Reflect.get(window, 'chapterYaml'))).toContain('[[London]]')
  await link.click({ button: 'right' })
  await expect(page.getByRole('button', { name: 'Open Story Bible' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Create sheet…' })).toHaveCount(0)
})

test('chapter discoveries can be ignored, restored and linked to an existing sheet', async ({ page }) => {
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('Alan Turing met Alan Turing.')
  await page.locator('#toggle-properties').click()
  await page.getByRole('button', { name: 'Entities', exact: true }).click()
  const panel = page.locator('#entities')
  await panel.getByText('Analyze chapter').click()
  await panel.getByText('Ignore', { exact: true }).click()
  await expect(panel.locator('.discovery')).toHaveCount(0)
  await panel.getByText('Restore ignored (1)').click()
  await panel.getByText('Match to existing sheet…').click()
  await page.getByLabel('Search sheets').fill('countess')
  await page.getByRole('button', { name: 'Link mention' }).click()
  expect(await page.evaluate(() => Reflect.get(window, 'aliasEdit'))).toBeUndefined()
  await expect(page.locator('#preview .wiki-reference')).toHaveText('Alan Turing')
  await page.keyboard.press('ControlOrMeta+s')
  await expect
    .poll(() => page.evaluate(() => Reflect.get(window, 'saved')))
    .toContain('[[Ada Lovelace|Alan Turing]] met Alan Turing.')
})

test('link a detected chapter occurrence from its entity row', async ({ page }) => {
  await page.locator('#toggle-properties').click()
  await page.getByRole('button', { name: 'Entities', exact: true }).click()
  const panel = page.locator('#entities')
  await panel.getByText('Ada Lovelace · 1').click()
  await panel.getByRole('button', { name: 'Link', exact: true }).click()
  await expect(page.locator('#preview .wiki-reference')).toHaveText('Ada')
})

test('default live analysis reports progress with the inspector closed and opens results', async ({
  page,
}) => {
  const status = page.locator('#ner-status')
  await page.evaluate(() => {
    const bridge = Reflect.get(window, '__TAURI_INTERNALS__')
    const original = bridge.invoke
    bridge.invoke = async (command: string, args: { paragraphs: string[] }) => {
      if (command !== 'analyze_paragraphs') return original(command, args)
      await new Promise((resolve) => Reflect.set(window, 'finishScan', resolve))
      return { gliner: true, warning: null, paragraphs: args.paragraphs.map(() => []) }
    }
    localStorage.removeItem('threadmark.liveAnalysisDelay')
    window.dispatchEvent(new Event('threadmark-ner-changed'))
  })
  await expect(status).toHaveText('NER Pending')
  await expect(status).toHaveText('NER Analyzing…')
  await page.evaluate(() => Reflect.get(window, 'finishScan')())
  await expect(status).toHaveText('NER Ready')
  await expect(status).toHaveAttribute('title', /GLiNER/)
  await expect(page.locator('#properties')).toBeHidden()
  await status.click()
  await expect(page.locator('#entities')).toBeVisible()
  await expect(page.locator('#entities')).toContainText('Analysis up to date')
})

test('manual wikilinks can create item sheets', async ({ page }) => {
  const editor = await liveNames(page)
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('Take [[Compass')
  await page.getByRole('option', { name: 'Create “Compass”' }).click()
  const dialog = page.getByRole('dialog', { name: 'Link entity' })
  await expect(dialog.getByLabel('Canonical name')).toBeFocused()
  await page.setViewportSize({ width: 360, height: 640 })
  await expect(
    dialog.getByRole('group', { name: 'Create a Story Bible sheet' }).getByRole('button'),
  ).toHaveCount(3)
  expect(await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true)
  await page.getByRole('button', { name: 'Create item' }).click()
  await expect(editor.locator('.wiki-object')).toHaveText('Compass')
  expect(await page.evaluate(() => Reflect.get(window, 'createdSheet'))).toEqual(['Compass', 'object'])
})

test('wikilink picker creates a sheet only on confirmation and replaces the typed range', async ({
  page,
}) => {
  const editor = await liveNames(page)
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('Near [[River Vale')
  const create = page.getByRole('option', { name: 'Create “River Vale”' })
  await create.click()
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(editor).toHaveText('Near [[River Vale')
  expect(await page.evaluate(() => Reflect.get(window, 'createdSheet'))).toBeUndefined()
  await page.keyboard.type('s')
  await expect(page.getByRole('option', { name: 'Create “River Vales”' })).toBeVisible()
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Create place' }).click()
  await expect(editor).toHaveText('Near [[River Vales]]')
  expect(await page.evaluate(() => Reflect.get(window, 'createdSheet'))).toEqual(['River Vales', 'place'])
  await page.keyboard.press('ControlOrMeta+z')
  await expect(editor).toHaveText('Near [[River Vales')
  await expect(page.getByRole('button', { name: 'Open River Vales in Story Bible' })).toBeVisible()
  await expect(page.locator('.wikilinks')).not.toContainText('Create')
})

for (const keyboard of [true, false]) {
  test(
    'open a Story Bible match without inserting a link via ' + (keyboard ? 'keyboard' : 'mouse'),
    async ({ page }) => {
      const editor = page.locator('#preview .ProseMirror')
      await page.keyboard.press('ControlOrMeta+a')
      await page.keyboard.type('@Countess')
      const open = page.getByRole('button', { name: 'Open Ada Lovelace in Story Bible' })
      await expect(open).toBeVisible()
      await expect(page.locator('.wikilinks')).toContainText('Character · Countess')
      await expect(page.locator('.wikilinks')).not.toContainText('Create')
      if (keyboard) await page.keyboard.press('ControlOrMeta+Enter')
      else await open.click()
      await expect(editor).toHaveText('Mathematician and writer.')
      await page.getByRole('button', { name: 'Back', exact: true }).click()
      await expect(editor).toHaveText('@Countess')
    },
  )
}

test('alias toolbar opens a sheet or removes only the confirmed alias', async ({ page }) => {
  const editor = await liveNames(page)
  const ada = editor.locator('.entity-person')
  await ada.click()
  const toolbar = page.locator('.milkdown-toolbar')
  await expect(toolbar.getByRole('button', { name: 'Bold' })).toBeVisible()
  await toolbar.getByRole('button', { name: 'Remove alias' }).click()
  const dialog = page.getByRole('dialog', { name: 'Remove alias' })
  await dialog.getByText('Cancel').click()
  await expect(editor).toHaveText('Ada arrived.')
  expect(await page.evaluate(() => Reflect.get(window, 'aliasEdit'))).toBeUndefined()
  await ada.click()
  await toolbar.getByRole('button', { name: 'Remove alias' }).click()
  await dialog.getByRole('button', { name: 'Remove alias' }).click()
  await expect(dialog).toBeHidden()
  const edit = await page.evaluate(() => Reflect.get(window, 'aliasEdit'))
  expect(edit).toMatchObject({ index: 2, body: null })
  expect(edit.frontmatter).toContain('aliases: [ Countess ]')
  await expect(editor).toHaveText('Ada arrived.')
  await ada.click()
  await toolbar.getByRole('button', { name: 'Open Story Bible' }).click()
  await expect(editor).toHaveText('Mathematician and writer.')
})

test('link icon preserves an alias caption and keeps removal actions distinct', async ({ page }) => {
  const editor = await liveNames(page)
  await editor.locator('.entity-person').click()
  const toolbar = page.locator('.milkdown-toolbar')
  await toolbar.getByRole('button', { name: 'Link entity' }).click()
  await expect(editor).toContainText('[[Ada Lovelace|Ada]]')
  await editor.locator('.wiki-reference').click()
  await expect(toolbar.getByRole('button', { name: 'Remove alias' })).toBeVisible()
  await toolbar.getByRole('button', { name: 'Remove link' }).click()
  await expect(editor).toHaveText('Ada arrived.')
  expect(await page.evaluate(() => Reflect.get(window, 'aliasEdit'))).toBeUndefined()
})

test('discovery matching saves aliases and links only whole unlinked mentions in one undo', async ({
  page,
}) => {
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('Alan Turing met Alan Turing. Alan Turings [[Alan Turing]]')
  await page.locator('#toggle-properties').click()
  await page.getByRole('button', { name: 'Entities', exact: true }).click()
  const panel = page.locator('#entities')
  await panel.getByText('Analyze chapter').click()
  await panel.getByText('Match to existing sheet…').click()
  const dialog = page.getByRole('dialog', { name: 'Match to existing sheet' })
  const search = dialog.getByLabel('Search sheets')
  await search.fill('missing')
  await expect(dialog.getByText('No matching sheets')).toBeVisible()
  await search.fill('love')
  await dialog.getByLabel('Link in this chapter').selectOption('-1')
  await dialog.getByRole('checkbox').check()
  await dialog.getByText('Link all 2').click()
  await expect(dialog).toBeHidden()
  expect(await page.evaluate(() => Reflect.get(window, 'aliasEdit'))).toMatchObject({
    index: 2,
    body: null,
    frontmatter: expect.stringContaining('aliases: [ Countess, Ada, Alan Turing ]'),
  })
  const saved = () => page.evaluate(() => Reflect.get(window, 'saved'))
  await page.keyboard.press('ControlOrMeta+s')
  await expect
    .poll(saved)
    .toContain('[[Ada Lovelace|Alan Turing]] met [[Ada Lovelace|Alan Turing]]. Alan Turings [[Alan Turing]]')
  await page.keyboard.press('ControlOrMeta+z')
  await page.keyboard.press('ControlOrMeta+s')
  await expect.poll(saved).toContain('Alan Turing met Alan Turing. Alan Turings [[Alan Turing]]')
})

test('inline matching defaults to the discovery under the caret', async ({ page }) => {
  const editor = await liveNames(page)
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('Avalon met Avalon')
  await expect(editor.locator('.entity-discovery')).toHaveCount(2)
  await page.keyboard.press('ControlOrMeta+.')
  await page.getByText('Match to existing sheet…').click()
  await expect(page.getByLabel('Link in this chapter')).toHaveValue('1')
  await page.getByRole('button', { name: 'Link mention' }).click()
  await expect(editor).toHaveText('Avalon met [[Ada Lovelace|Avalon]]')
})

test('alias save failures leave the discovery available for retry', async ({ page }) => {
  const editor = await liveNames(page)
  await page.evaluate(() => {
    const bridge = Reflect.get(window, '__TAURI_INTERNALS__')
    const invoke = bridge.invoke
    bridge.invoke = (command: string, args: unknown) =>
      command === 'save_properties' ? Promise.reject('Sheet changed on disk') : invoke(command, args)
  })
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('Avalon')
  await expect(editor.locator('.entity-discovery')).toHaveText('Avalon')
  await page.keyboard.press('ControlOrMeta+.')
  await page.getByText('Match to existing sheet…').click()
  const dialog = page.getByRole('dialog', { name: 'Match to existing sheet' })
  await dialog.getByRole('checkbox').check()
  await dialog.getByText('Link mention').click()
  await expect(dialog.getByRole('alert')).toContainText('Sheet changed on disk')
  await expect(editor).toHaveText('Avalon')
  await dialog.getByRole('checkbox').uncheck()
  await dialog.getByText('Link mention').click()
  await expect(editor).toHaveText('[[Ada Lovelace|Avalon]]')
})

test('chapter properties lock confirmed links until the last mention is removed', async ({ page }) => {
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('[[Countess#notes|Ada]] met [[Ada Lovelace]]. [[Unknown]]')
  await page.keyboard.press('ControlOrMeta+s')
  const yaml = () => page.evaluate(() => Reflect.get(window, 'chapterYaml'))
  await expect.poll(yaml).toContain('[[Ada Lovelace]]')
  expect((await yaml()).match(/Ada Lovelace/g)).toHaveLength(1)
  await page.locator('#toggle-properties').click()
  await page.getByText('Story details', { exact: true }).click()
  const pills = page.locator('#properties .property-pill')
  await expect(pills).toHaveCount(1)
  await expect(pills.getByRole('img')).toHaveCount(1)
  await expect(pills.getByRole('button')).toHaveCount(0)
  const editor = page.locator('#preview .ProseMirror')
  await editor.focus()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('[[Countess]]')
  await expect(pills.getByRole('img')).toHaveCount(1)
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('Ada')
  await pills.getByRole('button').click()
  await page.keyboard.press('ControlOrMeta+s')
  await expect.poll(yaml).not.toContain('characters')
})

test('chapter links reuse manual aliases and keep unrelated entries editable', async ({ page }) => {
  await page.locator('#toggle-properties').click()
  const panel = page.locator('#properties')
  await panel.getByText('Story details').click()
  const characters = panel.getByLabel('Characters', { exact: true })
  await characters.fill('Countess, Ben')
  await characters.press('Enter')
  await panel.getByLabel('Point of view').fill('[[Ada Lovelace]]')
  const pills = panel.locator('.property-pill')
  await expect(pills).toHaveCount(2)
  await expect(pills.getByRole('img', { name: 'Linked to Countess' })).toBeVisible()
  await pills.getByRole('button', { name: 'Remove Ben' }).click()
  await page.keyboard.press('ControlOrMeta+s')
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'chapterYaml'))).toContain('Countess')
  await panel.getByLabel('Point of view').clear()
  await expect(pills.getByRole('button', { name: 'Remove Countess' })).toBeVisible()
})
