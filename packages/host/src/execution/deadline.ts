import { VisionError, visionAbort } from '../errors/vision-error.ts'

const TIMEOUT = Symbol('adaptive-vision-timeout')

export interface Deadline {
  readonly signal: AbortSignal
  throwIfAborted(message: string, code: 'VISION_TIMEOUT' | 'VISION_URL_TIMEOUT'): void
  dispose(): void
}

/** Fuse caller cancellation with a bounded timer while retaining its classification. */
export function deadline(parent: AbortSignal, timeoutMs: number): Deadline {
  const timerController = new AbortController()
  const timer = setTimeout(() => { timerController.abort(TIMEOUT) }, timeoutMs)
  const signal = AbortSignal.any([parent, timerController.signal])
  return {
    signal,
    throwIfAborted(message, code) {
      if (!signal.aborted) return
      if (timerController.signal.aborted && !parent.aborted) {
        throw new VisionError(message, code, { cause: signal.reason })
      }
      throw visionAbort(parent.aborted ? parent : signal)
    },
    dispose() {
      clearTimeout(timer)
    },
  }
}
