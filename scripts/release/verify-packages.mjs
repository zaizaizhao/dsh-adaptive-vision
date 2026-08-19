import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { entryListSchema } from '@deepseek-ai/cordis-plugin-include'
import * as yaml from 'js-yaml'
import {
  packReleasePackages,
  npmExecutable,
  pnpmExecutable,
  releasePackages,
  run,
  withTemporaryDirectory,
} from './shared.mjs'

await withTemporaryDirectory('dsh-adaptive-vision-packages-', async (temporaryRoot) => {
  const artifactsDirectory = join(temporaryRoot, 'artifacts')
  const consumerDirectory = join(temporaryRoot, 'consumer')
  await mkdir(artifactsDirectory)
  await mkdir(consumerDirectory)
  const artifacts = await packReleasePackages(artifactsDirectory)

  const dependencies = Object.fromEntries(
    releasePackages.map(({ name }) => [name, `file:${artifacts.get(name)}`]),
  )
  await writeFile(join(consumerDirectory, 'package.json'), `${JSON.stringify({
    name: 'dsh-adaptive-vision-release-consumer',
    private: true,
    version: '0.0.0',
    dependencies,
  }, null, 2)}\n`)
  await writeFile(join(consumerDirectory, 'pnpm-workspace.yaml'), [
    'packages:',
    '  - .',
    'overrides:',
    `  dsh-adaptive-vision-client: ${JSON.stringify(`file:${artifacts.get('dsh-adaptive-vision-client')}`)}`,
    `  dsh-adaptive-vision-host: ${JSON.stringify(`file:${artifacts.get('dsh-adaptive-vision-host')}`)}`,
    '',
  ].join('\n'))
  await run(pnpmExecutable, ['install', '--ignore-scripts', '--no-frozen-lockfile'], {
    cwd: consumerDirectory,
  })

  const resolveFromConsumer = createRequire(join(consumerDirectory, 'package.json'))
  const readManifest = async (name) => {
    const path = resolveFromConsumer.resolve(`${name}/package.json`)
    const text = await readFile(path, 'utf8')
    assert.equal(text.includes('workspace:'), false, `${name} leaked a workspace protocol`)
    return { path, manifest: JSON.parse(text) }
  }

  const host = await readManifest('dsh-adaptive-vision-host')
  const client = await readManifest('dsh-adaptive-vision-client')
  const bundle = await readManifest('dsh-adaptive-vision')
  const releaseVersion = host.manifest.version
  assert.equal(client.manifest.version, releaseVersion)
  assert.equal(bundle.manifest.version, releaseVersion)
  assert.deepEqual(bundle.manifest.dependencies, {
    'dsh-adaptive-vision-client': `^${releaseVersion}`,
    'dsh-adaptive-vision-host': `^${releaseVersion}`,
  })

  const patchPath = join(dirname(bundle.path), bundle.manifest.dsh.bundle.patch)
  const patchText = await readFile(patchPath, 'utf8')
  const layers = yaml.load(patchText, { schema: entryListSchema })
  const rows = layers.flatMap(layer => layer.insert ?? [])
  assert.deepEqual(rows.map(({ id, name }) => ({ id, name })), [
    { id: 'adaptive-vision', name: 'dsh-adaptive-vision-host' },
    { id: 'adaptive-vision-client', name: 'dsh-adaptive-vision-client' },
  ])

  assert.equal(client.manifest.dsh.client.platform, 'web')
  assert.equal(client.manifest.exports['./client'], './dist/client.cjs')
  const clientBundlePath = resolveFromConsumer.resolve('dsh-adaptive-vision-client/client')
  const clientBundle = await readFile(clientBundlePath, 'utf8')
  assert.match(clientBundle, /window\.__ModuleLoader__\.load\(/)
  assert.match(clientBundle, /id: "dsh-adaptive-vision-client"/)

  const hostEntry = resolveFromConsumer.resolve('dsh-adaptive-vision-host')
  const hostModule = await import(pathToFileURL(hostEntry).href)
  assert.equal(typeof hostModule.apply, 'function')
  assert.equal(typeof hostModule.Config, 'function')
  assert.equal(host.manifest.type, 'module')

  for (const { name } of releasePackages) {
    const dryRun = await run(npmExecutable, ['publish', '--dry-run', artifacts.get(name)], {
      cwd: consumerDirectory,
    })
    assert.match(
      `${dryRun.stdout}\n${dryRun.stderr}`,
      new RegExp(`\\+ ${escapeRegExp(name)}@${escapeRegExp(releaseVersion)}`),
    )
  }
})

console.log('release packages: packed, clean-installed, linted, and npm dry-run verified')

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
