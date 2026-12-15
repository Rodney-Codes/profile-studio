import { fileURLToPath } from 'node:url'
import { build, normalizePath } from 'vite'
import { strToU8, zipSync } from 'fflate'

const entry = fileURLToPath(new URL('../src/published-portfolio.jsx', import.meta.url))
const sourceDirectory = normalizePath(fileURLToPath(new URL('../src/', import.meta.url)))
const moduleId = '\0virtual:portfolio-website-assets'

export default function siteExportRuntime() {
  let pending
  let serving = false
  return {
    name: 'portfolio-website-assets',
    configResolved(config) { serving = config.command === 'serve' },
    resolveId(id) {
      return id === 'virtual:portfolio-website-assets' ? moduleId : null
    },
    handleHotUpdate({ file, server, modules }) {
      if (!file.startsWith(sourceDirectory)) return
      pending = undefined
      const module = server.moduleGraph.getModuleById(moduleId)
      if (module) return [...modules, module]
    },
    async load(id) {
      if (id !== moduleId) return
      pending ??= build({
        configFile: false,
        publicDir: false,
        plugins: [{
          name: 'portfolio-browser-directives',
          enforce: 'pre',
          transform(code, id) {
            if (!/\/node_modules\/lucide-react\/dist\/esm\/(?:context|Icon)\.js$/.test(normalizePath(id))) return
            // This runtime renders entirely in the browser and has no React Server Components boundary.
            return code.replace(/^["']use client["'];[ \t]*(?=\r?$)/m, '')
          },
        }],
        define: { 'process.env.NODE_ENV': JSON.stringify('production') },
        oxc: { jsx: { runtime: 'automatic', development: false } },
        build: {
          write: false,
          lib: { entry, name: 'FolioPortfolio', formats: ['iife'], fileName: () => 'portfolio.js', cssFileName: 'portfolio' },
          cssCodeSplit: false,
        },
      })
      try {
        const result = await pending
        const output = Array.isArray(result) ? result[0].output : result.output
        const sources = Object.fromEntries(output.map(file => [
          file.fileName, file.type === 'chunk' ? file.code : String(file.source),
        ]))
        if (serving) return 'export default { sources: ' + JSON.stringify(sources) + ' }'

        const files = Object.fromEntries(Object.entries(sources).map(([name, source]) => [name, strToU8(source)]))
        const reference = this.emitFile({ type: 'asset', name: 'portfolio-runtime.zip', source: zipSync(files) })
        return 'export default { url: import.meta.ROLLDOWN_FILE_URL_' + reference + ' }'
      } catch (error) {
        pending = undefined
        throw error
      }
    },
  }
}
