import type { Session, SessionEvent } from '../../src/harness/contracts.ts'

export const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])

/** Create the smallest mutable Session needed by Host behavior tests. */
export function mutableSession(id = 'parent'): Session & { events: SessionEvent[] } {
  const events: SessionEvent[] = []
  return {
    id,
    header: { cwd: '/workspace' },
    events,
    append(type, data) {
      events.push({ type, data })
      return events.at(-1)
    },
  }
}
