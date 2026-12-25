import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))
const probePath = '/__folio_local_studio'

test('development browser launcher isolates temporary servers and reuses persistent servers', { timeout: 25_000 }, async t => {
  const fixture = await mkdtemp(join(tmpdir(), 'folio-launcher-'))
  const listeners = []
  const executions = []
  t.after(async () => {
    for (const { child, command } of executions) {
      child.stdin.end()
      if (command === 'serve-tests') child.kill()
    }
    await Promise.all(executions.map(({ finished }) => finished))
    await Promise.all(listeners.map(listener => new Promise(resolve => listener.close(resolve))))
    await rm(fixture, { recursive: true, force: true })
  })

  for (let index = 0; index < 3; index++) {
    const listener = createServer((request, response) => {
      response.writeHead(204, { 'x-folio-local-studio': 'incompatible' })
      response.end()
    })
    listeners.push(listener)
    listener.listen(0, '127.0.0.1')
    await once(listener, 'listening')
  }
  const ports = listeners.map(listener => listener.address().port)
  const origins = ports.map(port => `http://127.0.0.1:${port}`)
  const release = index => new Promise(resolve => listeners[index].close(resolve))
  const [occupied, firstFree, secondFree] = origins

  // Exercise the real launcher and Vite on isolated ports. The stub holds each
  // Playwright child open until the test closes its stdin, so overlap is deterministic.
  await mkdir(join(fixture, 'scripts'))
  await mkdir(join(fixture, 'tests/browser'), { recursive: true })
  const playwright = join(fixture, 'node_modules/@playwright/test')
  await mkdir(playwright, { recursive: true })
  await cp(join(root, 'tests/browser/serverEnv.js'), join(fixture, 'tests/browser/serverEnv.js'))
  const source = await readFile(join(root, 'scripts/local-studio.js'), 'utf8')
  assert.match(source, /\[5191, 5192, 5193\]/)
  await writeFile(join(fixture, 'scripts/local-studio.js'), source
    .replace('[5191, 5192, 5193]', JSON.stringify(ports))
    .replace("from 'vite'", `from ${JSON.stringify(import.meta.resolve('vite'))}`))
  await writeFile(join(fixture, 'package.json'), '{"type":"module"}')
  await writeFile(join(fixture, 'package-lock.json'), '{}')
  await writeFile(join(fixture, 'vite.config.js'), 'export default { optimizeDeps: { noDiscovery: true } }')
  await writeFile(join(playwright, 'package.json'), '{"bin":{"playwright":"cli.cjs"}}')
  await writeFile(join(playwright, 'cli.cjs'), `
    console.log('runner ' + JSON.stringify({
      origin: process.env.FOLIO_BROWSER_TEST_URL,
      output: process.argv.find(arg => arg.startsWith('--output=')),
    }))
    process.stdin.resume()
    process.stdin.on('end', () => { process.exitCode = process.argv.includes('--fail') ? 7 : 0 })
  `)

  function launch(command, ...args) {
    const env = { ...process.env }
    delete env.CI
    const child = spawn(process.execPath, ['scripts/local-studio.js', command, ...args], { cwd: fixture, env })
    let output = ''
    child.stderr.on('data', data => { output += data })
    child.stdout.on('data', data => { output += data })
    const finished = once(child, 'close').then(([code]) => ({ code, output }))
    const execution = { child, command, finished }
    executions.push(execution)
    return execution
  }

  async function ready(execution, prefix) {
    const lines = createInterface({ input: execution.child.stdout })
    for await (const line of lines) {
      if (line.startsWith(prefix)) return line.slice(prefix.length)
    }
    assert.fail(`Launcher exited before ${prefix}: ${(await execution.finished).output}`)
  }

  async function finish(execution, code = 0) {
    execution.child.stdin.end()
    const result = await execution.finished
    assert.equal(result.code, code, result.output)
    return result.output
  }

  async function identity(origin) {
    const response = await fetch(origin + probePath, { method: 'HEAD' })
    assert.equal(response.status, 204)
    return response.headers.get('x-folio-local-studio')
  }

  const unavailable = await finish(launch('test'), 1)
  assert.match(unavailable, /No compatible Folio Studio server and no free port/)
  await release(1)
  await release(2)

  const first = launch('test')
  const firstRun = JSON.parse(await ready(first, 'runner '))
  assert.equal(firstRun.origin, firstFree)
  const firstIdentity = await identity(firstFree)

  const second = launch('test', '--fail')
  const secondRun = JSON.parse(await ready(second, 'runner '))
  assert.equal(secondRun.origin, secondFree, 'a one-shot run must not borrow another run’s server')
  assert.notEqual(await identity(secondFree), firstIdentity)
  await finish(first)
  await assert.rejects(identity(firstFree), TypeError)
  assert.ok(await identity(secondFree))

  const persistent = launch('serve-tests')
  await ready(persistent, 'Press Ctrl+C')
  const persistentIdentity = await identity(firstFree)
  assert.notEqual(persistentIdentity, firstIdentity)

  await finish(second, 7)
  await assert.rejects(identity(secondFree), TypeError)
  assert.equal(await identity(firstFree), persistentIdentity)

  const borrower = launch('test')
  const borrowedRun = JSON.parse(await ready(borrower, 'runner '))
  assert.equal(borrowedRun.origin, firstFree)
  assert.match(await finish(borrower), /Reusing verified Folio Studio/)
  assert.equal(await identity(firstFree), persistentIdentity)
  assert.match(await finish(launch('serve-tests')), /Reusing verified Folio Studio/)
  assert.equal(await identity(occupied), 'incompatible')

  const outputs = [firstRun, secondRun, borrowedRun].map(({ output }) => output)
  for (const output of outputs) assert.match(output, /^--output=test-results-dev\//)
  assert.equal(new Set(outputs).size, outputs.length)
})
