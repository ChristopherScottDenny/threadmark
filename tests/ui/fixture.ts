import { test as base } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

export { expect } from '@playwright/test'

export const test = base.extend({
  page: async ({ page }, providePage) => {
    const dir = process.env.UI_COVERAGE_DIR
    if (!dir) return providePage(page)
    const record = (data: unknown) => {
      if (data) writeFileSync(join(dir, randomUUID() + '.json'), JSON.stringify(data))
    }
    // Capture documents replaced by a reload as well as the final document.
    await page.exposeFunction('recordCoverage', record)
    await page.addInitScript(() => {
      const win = window as typeof window & { recordCoverage(data: unknown): void; __coverage__?: unknown }
      window.addEventListener('pagehide', () => win.recordCoverage(win.__coverage__))
    })
    await providePage(page)
    if (!page.isClosed()) record(await page.evaluate(() => Reflect.get(window, '__coverage__')))
  },
})
