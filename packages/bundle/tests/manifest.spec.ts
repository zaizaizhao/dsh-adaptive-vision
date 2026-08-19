import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { entryListSchema } from '@deepseek-ai/cordis-plugin-include'
import * as yaml from 'js-yaml'
import { describe, expect, it } from 'vitest'

function read(relative: string): string {
  return readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8')
}

describe('installable bundle', () => {
  it('mounts both runtime halves without taking ownership of credentials', () => {
    const manifest = JSON.parse(read('../package.json')) as {
      readonly dependencies: Readonly<Record<string, string>>
      readonly dsh: { readonly bundle: { readonly patch: string } }
    }
    expect(manifest.dsh.bundle.patch).toBe('./cordis.patch.yml')
    expect(manifest.dependencies).toEqual({
      'dsh-adaptive-vision-client': 'workspace:^',
      'dsh-adaptive-vision-host': 'workspace:^',
    })

    const patch = read('../cordis.patch.yml')
    const parsed = yaml.load(patch, { schema: entryListSchema }) as readonly {
      readonly insert?: readonly {
        readonly id?: string
        readonly name?: string
        readonly config?: Readonly<Record<string, unknown>>
      }[]
    }[]
    const rows = parsed.flatMap(layer => layer.insert ?? [])
    expect(rows).toEqual([
      {
        id: 'adaptive-vision',
        name: 'dsh-adaptive-vision-host',
        config: {
          visionProvider: { __jsExpr: 'process.env.DSH_VISION_PROVIDER' },
          visionModel: { __jsExpr: 'process.env.DSH_VISION_MODEL' },
        },
      },
      {
        id: 'adaptive-vision-client',
        name: 'dsh-adaptive-vision-client',
      },
    ])
    expect(patch).not.toMatch(/^\s+(apiKey|apiKeyEnv|baseURL|headers|protocol|retry):/m)

    const client = JSON.parse(read('../../client/package.json')) as {
      readonly dsh: { readonly client: { readonly platform: string } }
      readonly exports: Readonly<Record<string, unknown>>
    }
    expect(client.dsh.client.platform).toBe('web')
    expect(client.exports['./client']).toBe('./dist/client.cjs')
  })
})
