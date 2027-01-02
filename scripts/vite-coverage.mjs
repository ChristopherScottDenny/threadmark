import { resolve, sep } from 'node:path'
import instrument from 'istanbul-lib-instrument'

// Instrument the original TypeScript before Vite strips types and rewrites imports.
export default {
  plugins: [
    {
      name: 'threadmark-coverage',
      enforce: 'pre',
      transform(code, id) {
        if (!id.startsWith(resolve('src') + sep) || !/\.tsx?$/.test(id)) return
        const transform = instrument.createInstrumenter({
          esModules: true,
          parserPlugins: ['typescript', 'jsx'],
        })
        return transform.instrumentSync(code, id)
      },
    },
  ],
}
