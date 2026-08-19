import { describe, expect, it, vi } from 'vitest'
import type { ClientContext } from '@deepseek-ai/dsh-client-runtime/client'
import type { ConversationImageIntake } from '@deepseek-ai/dsh-client-ui-conversation/client'
import { apply, inject } from '../src/client/index.tsx'

describe('browser plugin surface', () => {
  it('registers intake, projection, and both message renderer shadows', async () => {
    let intake: ConversationImageIntake | undefined
    const disposeIntake = vi.fn(() => Promise.resolve())
    const disposeDefinition = vi.fn()
    const rendererKeys: string[] = []
    const ctx = {
      conversationEvents: {
        register: vi.fn(() => disposeDefinition),
      },
      conversation: {
        registerImageIntake: vi.fn((candidate: ConversationImageIntake) => {
          intake = candidate
          return disposeIntake
        }),
      },
      slots: {
        inject: vi.fn((_name: string, provider: () => Generator<() => void, void, unknown>) => {
          for (const _dispose of provider()) {
            // Registration disposal is owned by the slots injection fiber.
          }
        }),
        register: vi.fn((options: { key: string }) => {
          rendererKeys.push(options.key)
          return () => undefined
        }),
      },
    } as unknown as ClientContext

    expect(inject).toEqual(['conversation', 'conversationEvents', 'slots'])
    const dispose = apply(ctx)
    expect(rendererKeys).toEqual(['user', 'steering'])
    expect(intake).toBeDefined()
    await expect(intake!.prepare({
      files: [],
      sessionId: 'session-1',
      signal: new AbortController().signal,
    })).resolves.toEqual([])

    await dispose()
    expect(disposeIntake).toHaveBeenCalledOnce()
    expect(disposeDefinition).toHaveBeenCalledOnce()
  })
})
