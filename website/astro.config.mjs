import { existsSync, readFileSync } from 'node:fs';
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';

const manifest = (process.env.DOCS_SOURCE ?? '../docs') + '/guides.json';
const groups = existsSync(manifest) ? JSON.parse(readFileSync(manifest, 'utf8')) : [
  { label: 'Guides', items: ['guides/install', 'writing', 'cli', 'uninstall'] },
  { label: 'Reference', items: ['schema'] },
];

export default defineConfig({
  site: 'https://christopherscottdenny.github.io',
  base: process.env.DOCS_BASE ?? '/threadmark',
  vite: { build: { license: { fileName: 'frontend-licenses.json' } } },
  integrations: [
    starlight({
      title: 'Threadmark Documentation',
      favicon: '/favicon.png',
      description: 'Guides and references for writing with Threadmark.',
      components: {
        PageTitle: './src/PageTitle.astro',
        Hero: './src/Hero.astro',
        ThemeProvider: './src/ThemeProvider.astro',
      },
      customCss: ['./src/downloads.css'],
      social: [
        {
          icon: 'github',
          label: 'GitHub',
          href: 'https://github.com/ChristopherScottDenny/threadmark',
        },
      ],
      sidebar: [
        { label: 'Home', link: '/' },
        ...groups,
      ],
    }),
  ],
});
