import { describe, expect, it, vi } from 'vitest'
import { VisionAssetResolver } from '../../src/assets/resolver.ts'
import { resolveConfig } from '../../src/configuration/index.ts'
import type { Agent, HostContext } from '../../src/harness/contracts.ts'
import { VISION_ASSET_EVENT } from '../../src/protocol/constants.ts'
import { mutableSession, png } from '../support/session.ts'

describe('durable asset admission', () => {
  it('records authorization before returning the text-facing receipt', async () => {
    const session = mutableSession()
    const ref = {
      attachmentId: 'sha256:png',
      mediaType: 'image/png' as const,
      bytes: png.byteLength,
      width: 10,
      height: 20,
      name: 'shot.png',
    }
    const flush = vi.fn(() => Promise.resolve(true))
    const ctx = {
      attachments: {
        imageLimits: { maxImagesPerMessage: 4, maxImageBytes: 1024, maxMessageImageBytes: 2048 },
        validateImage: vi.fn(() => Promise.resolve()),
        saveImage: vi.fn(() => Promise.resolve(ref)),
        readImage: vi.fn(() => Promise.resolve({ data: png })),
      },
      sessions: { flush },
    } as unknown as HostContext
    const config = resolveConfig({ visionProvider: 'configured-provider', visionModel: 'configured-model' })
    const resolver = new VisionAssetResolver(ctx, config)
    const agent = {
      id: session.id,
      options: {},
      session,
      ctx: { get: () => undefined },
    } as Agent
    const result = await resolver.upload(agent, {
      sessionId: session.id,
      images: [{ data: Buffer.from(png).toString('base64'), mediaType: 'image/png', name: 'shot.png' }],
    })
    expect(result).toMatchObject({
      toolName: 'analyze_visual_asset',
      assets: [{ assetId: 'vision:sha256:png', width: 10, height: 20 }],
    })
    expect(session.events).toEqual([{
      type: VISION_ASSET_EVENT,
      data: { assetId: 'vision:sha256:png', attachment: ref, source: { kind: 'upload', name: 'shot.png' } },
    }])
    expect(flush).toHaveBeenCalledWith(session)
  })
})
