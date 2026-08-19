import { describe, expect, it, vi } from 'vitest'
import { resolveConfig } from '../../src/configuration/index.ts'
import { VisionCapacity } from '../../src/execution/capacity.ts'
import { VisionRunner } from '../../src/execution/runner.ts'
import type { Agent, HostContext } from '../../src/harness/contracts.ts'
import { mutableSession, png } from '../support/session.ts'

describe('configured visual child', () => {
  it('uses the configured Harness route and caches completed structured evidence', async () => {
    const session = mutableSession()
    const parent = {
      id: session.id,
      options: {},
      session,
      ctx: { get: () => undefined },
    } as Agent
    const start = vi.fn((_provider: string, _request: unknown) => Promise.resolve({
      id: 'child-1',
      result: Promise.resolve({
        stopReason: 'completed',
        output: [],
        structured: {
          answer: 'A chart',
          ocr: 'Revenue',
          observations: [{ region: 'center', fact: 'A rising line' }],
          uncertainty: [],
        },
      }),
      dispose: () => Promise.resolve(),
    }))
    const ctx = {
      llm: { resolveModelInfo: vi.fn(() => Promise.resolve({ inputModalities: ['text', 'image'] })) },
      subagents: { start },
    } as unknown as HostContext
    const config = resolveConfig({
      visionProvider: 'my-provider',
      visionModel: 'my-vision-model',
      subagentProvider: 'spawn',
    })
    const runner = new VisionRunner(ctx, config, new VisionCapacity(1))
    const asset = {
      assetId: 'vision:sha256:png',
      attachment: {
        attachmentId: 'sha256:png',
        mediaType: 'image/png' as const,
        bytes: png.byteLength,
        width: 10,
        height: 20,
      },
    }
    const signal = new AbortController().signal
    const first = await runner.analyze(parent, [asset], 'What is shown?', undefined, signal)
    const second = await runner.analyze(parent, [asset], 'What is shown?', undefined, signal)
    expect(first.evidence).toMatchObject({
      answer: 'A chart',
      provider: 'my-provider',
      model: 'my-vision-model',
      cached: false,
    })
    expect(second.evidence.cached).toBe(true)
    expect(start).toHaveBeenCalledTimes(1)
    expect(start.mock.calls[0]?.[0]).toBe('spawn')
    expect(start.mock.calls[0]?.[1]).toMatchObject({
      agentOptions: { provider: 'my-provider', model: 'my-vision-model' },
      toolFilter: { allow: [] },
    })
  })
})
