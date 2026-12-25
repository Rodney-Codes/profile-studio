import { execFile, spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { readFile, realpath, stat } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { createServer, loadEnv } from 'vite'
import { browserTestEnv } from '../tests/browser/serverEnv.js'

const root = await realpath(fileURLToPath(new URL('../', import.meta.url)))
process.chdir(root)

const probePath = '/__folio_local_studio'
const probeHeader = 'x-folio-local-studio'
const testOrigins = [5191, 5192, 5193].map(port => `http://127.0.0.1:${port}`)

async function serverIdentity(forTests) {
  const hash = createHash('sha256').update(JSON.stringify([root, process.version, forTests]))
  const inputs = ['scripts/local-studio.js', 'vite.config.js', 'package.json', 'package-lock.json']
  if (forTests) inputs.push('tests/browser/serverEnv.js')
  for (const path of inputs) hash.update(await readFile(path))
  if (!forTests) {
    for (const path of ['.env', '.env.local', '.env.development', '.env.development.local']) {
      const file = await stat(path).catch(error => {
        if (error.code !== 'ENOENT') throw error
      })
      hash.update(JSON.stringify([path, file?.size, file?.mtimeMs]))
    }
  }
  return hash.digest('hex')
}

async function probeServer(origin, identity) {
  try {
    const response = await fetch(origin + probePath, {
      method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(1000),
    })
    return response.status === 204 && response.headers.get(probeHeader) === identity
  } catch {
    return null
  }
}

function reuseServer(origin) {
  console.log(`Reusing verified Folio Studio at ${origin}`)
  return { origin }
}

async function getServer(origins, command) {
  const forTests = command !== 'open'
  const reusableIdentity = await serverIdentity(forTests)
  const probes = await Promise.all(origins.map(async origin => ({ origin, match: await probeServer(origin, reusableIdentity) })))
  const reused = probes.find(({ match }) => match === true)?.origin
  if (reused) return reuseServer(reused)

  // One-shot servers can verify their own startup without advertising a reusable identity.
  const identity = command === 'test' ? `${reusableIdentity}:${randomUUID()}` : reusableIdentity
  for (const { origin, match } of probes) {
    if (match === false) continue
    const { hostname, port } = new URL(origin)
    if (forTests) Object.assign(process.env, browserTestEnv(origin), { NODE_ENV: 'development' })
    const server = await createServer({
      root,
      mode: 'development',
      envDir: forTests ? false : undefined,
      envPrefix: forTests ? [] : undefined,
      define: forTests ? {
        'import.meta.env.VITE_GOOGLE_CLIENT_ID': JSON.stringify(process.env.VITE_GOOGLE_CLIENT_ID),
      } : undefined,
      cacheDir: `node_modules/.vite-folio-${forTests ? 'test' : 'studio'}-${port}`,
      logLevel: 'warn',
      server: { host: hostname, port: Number(port || 80), strictPort: true },
      plugins: [{
        name: 'folio-local-studio',
        configureServer(vite) {
          vite.middlewares.use(probePath, (request, response, next) => {
            if (request.method !== 'HEAD') return next()
            response.writeHead(204, { [probeHeader]: identity, 'Cache-Control': 'no-store' })
            response.end()
          })
        },
      }],
    })
    try {
      await server.listen()
      if (!await probeServer(origin, identity)) throw new Error(`Could not verify Folio Studio at ${origin}.`)
      console.log(`Started Folio Studio ${forTests ? 'test server' : 'editor'} at ${origin}`)
      return { origin, server }
    } catch (error) {
      await server.close()
      if (error.code !== 'EADDRINUSE' && error.message !== `Port ${port || 80} is already in use`) throw error
      // A persistent server may have won the bind race since the initial probes.
      if (forTests && await probeServer(origin, reusableIdentity)) return reuseServer(origin)
    }
  }
  throw new Error(`No compatible Folio Studio server and no free port at ${origins.join(', ')}.`)
}

function editorOrigin() {
  const env = loadEnv('development', root, 'FOLIO_PUBLIC_ORIGIN')
  const url = new URL(env.FOLIO_PUBLIC_ORIGIN || 'http://127.0.0.1:5173')
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
    return 'http://127.0.0.1:5173'
  }
  return url.origin
}

async function openBrowser(origin) {
  if (process.platform === 'win32') {
    await promisify(execFile)('cmd.exe', ['/d', '/c', 'start', '""', origin], { windowsVerbatimArguments: true })
  } else {
    await promisify(execFile)(process.platform === 'darwin' ? 'open' : 'xdg-open', [origin])
  }
}

async function run() {
  const [command, ...args] = process.argv.slice(2)
  if (!['open', 'serve-tests', 'test'].includes(command)) throw new Error('Choose open, serve-tests, or test.')
  const forTests = command !== 'open'
  if (forTests && process.env.CI) throw new Error('Use npm run test:browser for CI browser validation.')
  if (command === 'test' && args.some(arg => arg.startsWith('-c') || arg === '--config' || arg.startsWith('--config='))) {
    throw new Error('test:browser:dev uses playwright.dev.config.js.')
  }
  const { origin, server } = await getServer(forTests ? testOrigins : [editorOrigin()], command)
  try {
    if (command === 'open') {
      await openBrowser(origin).catch(async error => {
        await server?.close()
        throw error
      })
    }
    if (command !== 'test') {
      if (server) {
        console.log('Press Ctrl+C in this terminal to stop this server.')
      }
      return
    }
    const require = createRequire(import.meta.url)
    const packagePath = require.resolve('@playwright/test/package.json')
    const cli = join(dirname(packagePath), require(packagePath).bin.playwright)
    const outputDir = `test-results-dev/${randomUUID()}`
    const child = spawn(process.execPath, [cli, 'test', '--config=playwright.dev.config.js', `--output=${outputDir}`, ...args], {
      stdio: 'inherit',
      env: { ...process.env, FOLIO_BROWSER_TEST_URL: origin },
    })
    const [code, signal] = await once(child, 'exit')
    process.exitCode = code ?? (signal === 'SIGINT' ? 130 : 1)
  } finally {
    if (command === 'test') await server?.close()
  }
}

try {
  await run()
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
