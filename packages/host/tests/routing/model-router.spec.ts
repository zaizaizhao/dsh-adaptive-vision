import { describe, expect, it } from 'vitest'
import type {
  Agent,
  HostContext,
  PreStepDecision,
  PreStepPayload,
  PromptAssembly,
  UserMessage,
} from '../../src/harness/contracts.ts'
import type { VisionAssetResolver } from '../../src/assets/resolver.ts'
import { resolveConfig } from '../../src/configuration/index.ts'
import {
  classifyModalities,
  ROUTING_PROMPT_SECTION,
  selectedRoute,
  VisionRouting,
} from '../../src/routing/model-router.ts'
import { renderAssetReference } from '../../src/protocol/asset-reference.ts'

const attachment = {
  attachmentId: 'sha256:asset',
  mediaType: 'image/png' as const,
  bytes: 12,
  width: 2,
  height: 3,
}

function agent(): Agent {
  return {
    id: 'session-1',
    options: { provider: 'fallback', model: 'fallback-model' },
    session: {
      id: 'session-1',
      header: {},
      events: [],
      append: () => undefined,
    },
    ctx: { get: () => undefined },
  }
}

function assembly(provider: string, model: string): PromptAssembly {
  return {
    sections: [
      { name: ROUTING_PROMPT_SECTION, text: 'delegate' },
      { name: 'other', text: 'other' },
    ],
    contexts: [],
    tools: [
      { name: 'analyze_visual_asset' },
      { name: 'other_tool' },
    ],
    variables: { provider, model },
  }
}

describe('model capability routing', () => {
  it('requires explicit text and image declarations for native routing', () => {
    expect(classifyModalities(['text', 'image'])).toBe('native')
    expect(classifyModalities(['text'])).toBe('delegate')
    expect(classifyModalities(undefined)).toBe('unknown')
  })

  it('uses the assembled step route ahead of Agent construction options', () => {
    expect(selectedRoute(assembly('selected', 'selected-model'), agent())).toEqual({
      provider: 'selected',
      model: 'selected-model',
    })
  })

  it('re-evaluates after a model switch and restores only native-step references', async () => {
    type AssemblyListener = (
      value: PromptAssembly,
      context: { agent?: Agent; signal?: AbortSignal },
      next: () => Promise<PromptAssembly>,
    ) => Promise<PromptAssembly>
    type PreStepListener = (
      payload: PreStepPayload,
      next: () => Promise<PreStepDecision>,
    ) => Promise<PreStepDecision>
    let assemblyListener: AssemblyListener | undefined
    let preStepListener: PreStepListener | undefined
    const modalities = new Map([
      ['native/model', ['text', 'image']],
      ['text/model', ['text']],
    ])
    const ctx = {
      llm: {
        resolveModelInfo: (provider: string, model: string) => Promise.resolve({
          inputModalities: modalities.get(`${provider}/${model}`),
        }),
      },
      on: (name: string, listener: AssemblyListener | PreStepListener) => {
        if (name === 'system-prompt/assemble') assemblyListener = listener as AssemblyListener
        if (name === 'agent/pre-step') preStepListener = listener as PreStepListener
        return () => true
      },
    } as unknown as HostContext
    const assets = {
      findAuthorization: (_session: unknown, assetId: string) => assetId === 'vision:sha256:asset'
        ? { assetId, attachment, source: { kind: 'upload' as const } }
        : undefined,
    } as unknown as VisionAssetResolver
    const config = resolveConfig({ visionProvider: 'child', visionModel: 'vision-child' })
    new VisionRouting(ctx, config, assets).install()
    expect(assemblyListener).toBeTypeOf('function')
    expect(preStepListener).toBeTypeOf('function')

    const currentAgent = agent()
    const text = renderAssetReference(config.toolName, 'vision:sha256:asset')
    const message: UserMessage = {
      source: { kind: 'user' },
      content: [{ type: 'text', text }],
    }

    const nativeSignal = new AbortController().signal
    const nativeAssembly = assembly('native', 'model')
    const routedNative = await assemblyListener!(nativeAssembly, {
      agent: currentAgent,
      signal: nativeSignal,
    }, () => Promise.resolve(nativeAssembly))
    expect(routedNative.tools.map(tool => tool.name)).toEqual(['other_tool'])
    expect(routedNative.sections.map(section => section.name)).toEqual(['other'])
    const nativeDecision = await preStepListener!({
      agent: currentAgent,
      messages: [message],
      turn: 1,
      step: 1,
      signal: nativeSignal,
    }, () => Promise.resolve({ kind: 'enter', messages: [message] }))
    expect(nativeDecision).toMatchObject({
      kind: 'enter',
      messages: [{ content: [{ type: 'image', attachment }] }],
    })

    const textSignal = new AbortController().signal
    const textAssembly = assembly('text', 'model')
    const routedText = await assemblyListener!(textAssembly, {
      agent: currentAgent,
      signal: textSignal,
    }, () => Promise.resolve(textAssembly))
    expect(routedText.tools.map(tool => tool.name)).toEqual(['analyze_visual_asset', 'other_tool'])
    const textDecision = await preStepListener!({
      agent: currentAgent,
      messages: [message],
      turn: 2,
      step: 1,
      signal: textSignal,
    }, () => Promise.resolve({ kind: 'enter', messages: [message] }))
    expect(textDecision).toEqual({ kind: 'enter', messages: [message] })
  })
})
