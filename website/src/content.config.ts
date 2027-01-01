import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { docsSchema } from '@astrojs/starlight/schema';

const docs = defineCollection({
  loader: glob({
    pattern: ['CLI.md', 'WRITING.md', 'SCHEMA.md', 'INDEX.md', 'UNINSTALL.md', 'guides/*.md'],
    base: process.env.DOCS_SOURCE ?? '../docs',
    generateId: ({ entry }) => entry.replace(/\.md$/, '').toLowerCase(),
  }),
  schema: docsSchema(),
});

export const collections = { docs };
