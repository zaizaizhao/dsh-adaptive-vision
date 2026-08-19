import { spawn } from 'node:child_process'
import { access, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDirectory = dirname(fileURLToPath(import.meta.url))

/** Monorepo root containing this release verifier. */
export const workspaceRoot = resolve(scriptDirectory, '../..')

/** Packages that must be published together, in dependency order. */
export const releasePackages = Object.freeze([
  Object.freeze({ name: 'dsh-adaptive-vision-host', directory: 'packages/host' }),
  Object.freeze({ name: 'dsh-adaptive-vision-client', directory: 'packages/client' }),
  Object.freeze({ name: 'dsh-adaptive-vision', directory: 'packages/bundle' }),
])

const executable = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm'
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'

/**
 * Run one release command and retain its output for actionable failures.
 * @param {string} command executable name or path.
 * @param {readonly string[]} args command arguments.
 * @param {{ cwd?: string, env?: NodeJS.ProcessEnv }} [options] process options.
 * @returns {Promise<{ stdout: string, stderr: string }>} captured process output.
 */
export function run(command, args, options = {}) {
  return new Promise((resolveRun, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd ?? workspaceRoot,
      env: options.env ?? process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stdout = ''
    let stderr = ''
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', chunk => { stdout += chunk })
    child.stderr.on('data', chunk => { stderr += chunk })
    child.once('error', reject)
    child.once('exit', (code, signal) => {
      if (code === 0) {
        resolveRun({ stdout, stderr })
        return
      }
      const detail = [stdout.trim(), stderr.trim()].filter(Boolean).join('\n')
      reject(new Error(
        `${command} ${args.join(' ')} failed with ${signal === null ? `exit ${String(code)}` : signal}`
        + (detail === '' ? '' : `\n${detail}`),
      ))
    })
  })
}

/**
 * Build release tarballs and return their absolute paths by package name.
 * @param {string} destination existing output directory.
 * @returns {Promise<ReadonlyMap<string, string>>} package-to-tarball map.
 */
export async function packReleasePackages(destination) {
  const artifacts = new Map()
  for (const spec of releasePackages) {
    const manifest = JSON.parse(
      await readFile(join(workspaceRoot, spec.directory, 'package.json'), 'utf8'),
    )
    await run(executable, ['--filter', spec.name, 'pack', '--pack-destination', destination])
    const archive = join(destination, `${spec.name}-${manifest.version}.tgz`)
    await access(archive)
    artifacts.set(spec.name, archive)
  }
  return artifacts
}

/**
 * Own and remove one exact temporary directory around a release check.
 * @template T
 * @param {string} prefix mkdtemp prefix without a path separator.
 * @param {(directory: string) => Promise<T>} task release check body.
 * @returns {Promise<T>} task result.
 */
export async function withTemporaryDirectory(prefix, task) {
  const directory = await mkdtemp(join(tmpdir(), prefix))
  try {
    return await task(directory)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

/** pnpm executable selected for the current platform. */
export const pnpmExecutable = executable

/** npm executable selected for the current platform. */
export const npmExecutable = npm
