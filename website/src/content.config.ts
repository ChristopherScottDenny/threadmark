import { readFileSync } from 'node:fs'
import { defineCollection } from 'astro:content'
import { glob } from 'astro/loaders'
import { docsSchema } from '@astrojs/starlight/schema'

const pages = glob({
  pattern: ['CLI.md', 'WRITING.md', 'SCHEMA.md', 'INDEX.md', 'UNINSTALL.md', 'guides/*.md'],
  base: process.env.DOCS_SOURCE ?? '../docs',
  generateId: ({ entry }) => entry.replace(/\.md$/, '').toLowerCase(),
})

const docs = defineCollection({
  loader: {
    name: 'threadmark-guides',
    async load(context) {
      await pages.load(context)
      const path = (process.env.DOCS_SOURCE ?? '..') + '/CHANGELOG.md'
      const body = readFileSync(path, 'utf8')
        .replace(/^# Threadmark release notes\s*/, '')
        .replace(/^<!-- reviewed-through: .* -->$/m, '')
        .replace(/^## Unreleased\s*(?=## v)/, '')
      const id = 'changelog'
      const data = await context.parseData({
        id,
        data: { title: "What's new", description: 'Threadmark release history for writers and CLI users.' },
      })
      context.store.set({ id, data, body, rendered: await context.renderMarkdown(body) })
    },
  },
  schema: docsSchema(),
})

export const collections = { docs }
