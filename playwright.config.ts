import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests/ui',
  use: { baseURL: 'http://127.0.0.1:1438', channel: process.env.PW_CHANNEL },
  webServer: {
    command:
      'pnpm exec vite --bypass-lock --host 127.0.0.1 --port 1438 --strictPort' +
      (process.env.UI_COVERAGE_DIR ? ' --config scripts/vite-coverage.mjs' : ''),
    url: 'http://127.0.0.1:1438',
  },
})
