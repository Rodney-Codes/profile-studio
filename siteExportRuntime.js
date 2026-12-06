import { fileURLToPath } from 'node:url'
import { build, normalizePath } from 'vite'

const entry = fileURLToPath(new URL('./src/published-portfolio.jsx', import.meta.url))
const sourceDirectory = normalizePath(fileURLToPath(new URL('./src/', import.meta.url)))
const moduleId = '\0virtual:portfolio-website-assets'

export default function siteExportRuntime() {
  let pending
  return {
    name: 'portfolio-website-assets',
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
        const assets = Object.fromEntries(output.map(file => [
          file.fileName, file.type === 'chunk' ? file.code : String(file.source),
        ]))
        return `export default ${JSON.stringify(assets)}`
      } catch (error) {
        pending = undefined
        throw error
      }
    },
  }
}
