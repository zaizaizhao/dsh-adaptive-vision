import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { access, mkdir, readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { join, resolve } from 'node:path'
import * as yaml from 'js-yaml'
import {
  packReleasePackages,
  pnpmExecutable,
  run,
  withTemporaryDirectory,
  workspaceRoot,
} from './shared.mjs'

const dshRepository = resolve(process.env.DSH_REPO ?? join(workspaceRoot, '../deepseek-harness'))
await access(join(dshRepository, 'apps/cli/src/bin.ts'))

await withTemporaryDirectory('dsh-adaptive-vision-harness-', async (temporaryRoot) => {
  const artifactsDirectory = join(temporaryRoot, 'artifacts')
  const dshHome = join(temporaryRoot, 'home')
  await mkdir(artifactsDirectory)
  await mkdir(dshHome)
  const artifacts = await packReleasePackages(artifactsDirectory)
  const environment = {
    ...process.env,
    CI: '1',
    DSH_HOME: dshHome,
    DSH_VISION_PROVIDER: 'release-verifier',
    DSH_VISION_MODEL: 'release-verifier-vision',
    NO_COLOR: '1',
  }

  await run(pnpmExecutable, [
    'dsh',
    'plugin',
    '--profile',
    'web',
    'add',
    artifacts.get('dsh-adaptive-vision-host'),
    artifacts.get('dsh-adaptive-vision-client'),
  ], { cwd: dshRepository, env: environment })

  const profilePath = join(dshHome, 'profiles/web/package.json')
  const workspacePath = join(dshHome, 'profiles/web/pnpm-workspace.yaml')
  const workspace = yaml.load(await readFile(workspacePath, 'utf8'))
  workspace.overrides = {
    ...workspace.overrides,
    'dsh-adaptive-vision-client': `file:${artifacts.get('dsh-adaptive-vision-client')}`,
    'dsh-adaptive-vision-host': `file:${artifacts.get('dsh-adaptive-vision-host')}`,
  }
  await writeFile(workspacePath, yaml.dump(workspace, { noRefs: true }))

  await run(pnpmExecutable, [
    'dsh',
    'plugin',
    '--profile',
    'web',
    'add',
    artifacts.get('dsh-adaptive-vision'),
  ], { cwd: dshRepository, env: environment })

  const installedProfile = JSON.parse(await readFile(profilePath, 'utf8'))
  assert.equal(installedProfile.dsh.profile.bundles.includes('dsh-adaptive-vision'), true)

  const dump = await run(pnpmExecutable, ['dsh', '--profile', 'web', '--dump-config'], {
    cwd: dshRepository,
    env: environment,
  })
  assert.equal(count(dump.stdout, 'name: dsh-adaptive-vision-host'), 1)
  assert.equal(count(dump.stdout, 'name: dsh-adaptive-vision-client'), 1)

  const port = await availablePort()
  const server = spawn(pnpmExecutable, [
    'dsh',
    '--profile',
    'web',
    '--host',
    '127.0.0.1',
    '--port',
    String(port),
    '--trusted-host',
    '127.0.0.1',
  ], {
    cwd: dshRepository,
    env: environment,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const output = captureOutput(server)
  try {
    const origin = `http://127.0.0.1:${port}`
    const index = await waitForResponse(`${origin}/`, server, output)
    const html = await index.text()
    assert.match(html, /dsh-adaptive-vision-client/)

    const client = await waitForResponse(
      `${origin}/plugins/dsh-adaptive-vision-client/client.js`,
      server,
      output,
    )
    const body = await client.text()
    assert.match(body, /window\.__ModuleLoader__\.load\(/)
    assert.match(body, /id: "dsh-adaptive-vision-client"/)

    const sourceMap = await waitForResponse(
      `${origin}/plugins/dsh-adaptive-vision-client/client.js.map`,
      server,
      output,
    )
    assert.match(sourceMap.headers.get('content-type') ?? '', /application\/json/)
  } finally {
    await stop(server)
  }
})

console.log('harness release smoke: tarballs installed, both rows mounted, client served')

function count(text, pattern) {
  return text.split(pattern).length - 1
}

function availablePort() {
  return new Promise((resolvePort, reject) => {
    const probe = createServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address()
      assert.notEqual(address, null)
      assert.equal(typeof address, 'object')
      probe.close(error => {
        if (error === undefined) resolvePort(address.port)
        else reject(error)
      })
    })
  })
}

function captureOutput(child) {
  const state = { stdout: '', stderr: '' }
  child.stdout.setEncoding('utf8')
  child.stderr.setEncoding('utf8')
  child.stdout.on('data', chunk => { state.stdout = bounded(state.stdout + chunk) })
  child.stderr.on('data', chunk => { state.stderr = bounded(state.stderr + chunk) })
  return state
}

function bounded(value) {
  return value.length <= 200_000 ? value : value.slice(-200_000)
}

async function waitForResponse(url, child, output) {
  const deadline = Date.now() + 90_000
  let lastError
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Harness exited before ${url} became available\n${output.stdout}\n${output.stderr}`)
    }
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2_000) })
      if (response.ok) return response
      lastError = new Error(`${url} returned HTTP ${response.status}`)
    } catch (error) {
      lastError = error
    }
    await new Promise(resolveWait => setTimeout(resolveWait, 250))
  }
  throw new Error(
    `${url} did not become ready: ${String(lastError)}\n${output.stdout}\n${output.stderr}`,
  )
}

async function stop(child) {
  if (child.exitCode !== null) return
  child.kill('SIGTERM')
  const exited = await Promise.race([
    new Promise(resolveExit => child.once('exit', () => resolveExit(true))),
    new Promise(resolveTimeout => setTimeout(() => resolveTimeout(false), 5_000)),
  ])
  if (!exited && child.exitCode === null) child.kill('SIGKILL')
}
