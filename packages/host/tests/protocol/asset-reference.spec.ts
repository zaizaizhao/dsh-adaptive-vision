import { describe, expect, it } from 'vitest'
import { parseAssetReference, renderAssetReference } from '../../src/protocol/asset-reference.ts'

describe('asset reference protocol', () => {
  it('round-trips the exact intake text part', () => {
    const text = renderAssetReference('inspect_visual', 'vision:sha256:abc_123')
    expect(parseAssetReference(text)).toEqual({
      toolName: 'inspect_visual',
      assetId: 'vision:sha256:abc_123',
    })
  })

  it('does not parse a reference embedded in user prose', () => {
    expect(parseAssetReference('please inspect vision:sha256:abc')).toBeUndefined()
    expect(parseAssetReference('x Visual asset available through inspect_visual: asset_id=vision:a.')).toBeUndefined()
  })
})
