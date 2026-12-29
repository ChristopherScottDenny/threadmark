import { defineConfig } from '@playwright/test'
import config from './playwright.config'

export default defineConfig(config, {
  testMatch: '**/*.screenshots.ts',
  workers: 1,
  use: {
    viewport: { width: 1280, height: 756 },
    deviceScaleFactor: 2,
    reducedMotion: 'reduce',
    locale: 'en-US',
  },
})
