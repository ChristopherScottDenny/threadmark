import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';

export default defineConfig({
  site: 'https://christopherscottdenny.github.io',
  base: process.env.DOCS_BASE ?? '/threadmark',
  vite: { build: { license: { fileName: 'frontend-licenses.json' } } },
  integrations: [
    starlight({
      title: 'Threadmark Documentation',
      description: 'Guides and references for writing with Threadmark.',
      components: { PageTitle: './src/PageTitle.astro' },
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
        {
          label: 'Guides',
          items: ['writing', 'cli', 'uninstall'],
        },
        {
          label: 'Reference',
          items: ['schema'],
        },
      ],
    }),
  ],
});
