import { describe, expect, it } from 'vitest'
import { resolveConfig } from '../../src/configuration/index.ts'

describe('configuration', () => {
  it('requires an existing Harness route instead of embedding a model', () => {
    expect(() => resolveConfig({})).toThrow('visionProvider is required')
    expect(() => resolveConfig({ visionProvider: 'openai' })).toThrow('visionModel is required')
  })

  it('materializes a generic visual route without credential fields', () => {
    const config = resolveConfig({
      visionProvider: 'provider-a',
      visionModel: 'vision-model-a',
      toolName: 'inspect_visual',
    })
    expect(config).toMatchObject({
      visionProvider: 'provider-a',
      visionModel: 'vision-model-a',
      subagentProvider: 'spawn',
      toolName: 'inspect_visual',
      nativePassthrough: true,
    })
    expect(config).not.toHaveProperty('apiKey')
    expect(config).not.toHaveProperty('baseUrl')
  })

  it('normalizes only exact DNS HTTPS origins', () => {
    expect(resolveConfig({
      visionProvider: 'p',
      visionModel: 'm',
      allowedUrlOrigins: ['https://images.example.com'],
    }).allowedUrlOrigins).toEqual(['https://images.example.com'])
    expect(() => resolveConfig({
      visionProvider: 'p',
      visionModel: 'm',
      allowedUrlOrigins: ['https://127.0.0.1'],
    })).toThrow('DNS hostnames')
  })
})
