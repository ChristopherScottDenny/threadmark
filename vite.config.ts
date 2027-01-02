import { defineConfig } from 'vite'

export default defineConfig({
  build: { license: { fileName: 'frontend-licenses.json' } },
  plugins: [
    {
      name: 'check-prose-bundle',
      apply: 'build',
      generateBundle(_, bundle) {
        // Check rendered modules, since the dependency graph also includes tree-shaken features.
        const excluded =
          /\/node_modules\/(?:@codemirror\/|codemirror\/|katex\/|@milkdown\/(?:component-table-block\/|crepe\/lib\/esm\/feature\/(?:table|latex|code-mirror)\/))/
        for (const chunk of Object.values(bundle)) {
          if (chunk.type !== 'chunk') continue
          for (const [id, module] of Object.entries(chunk.modules)) {
            if (module.renderedLength && excluded.test(id)) this.error('Unexpected editor dependency: ' + id)
          }
        }
      },
    },
  ],
})
