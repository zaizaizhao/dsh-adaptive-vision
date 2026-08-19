import { VisionError, visionAbort } from '../errors/vision-error.ts'

interface Waiter {
  readonly signal: AbortSignal
  readonly resolve: (release: () => void) => void
  readonly reject: (error: unknown) => void
  readonly onAbort: () => void
}

/** Bounded FIFO admission shared by foreground visual-child calls. */
export class VisionCapacity {
  private active = 0
  private readonly waiters: Waiter[] = []
  private closed = false

  constructor(private readonly maximum: number) {}

  async run<T>(signal: AbortSignal, operation: () => Promise<T>): Promise<T> {
    const release = await this.acquire(signal)
    try {
      return await operation()
    } finally {
      release()
    }
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    const error = new VisionError('adaptive vision is unloading', 'VISION_UNAVAILABLE')
    for (const waiter of this.waiters.splice(0)) {
      waiter.signal.removeEventListener('abort', waiter.onAbort)
      waiter.reject(error)
    }
  }

  private acquire(signal: AbortSignal): Promise<() => void> {
    if (this.closed) return Promise.reject(new VisionError('adaptive vision is unavailable', 'VISION_UNAVAILABLE'))
    if (signal.aborted) return Promise.reject(visionAbort(signal))
    return new Promise((resolve, reject) => {
      const waiter: Waiter = {
        signal,
        resolve,
        reject,
        onAbort: () => {
          const index = this.waiters.indexOf(waiter)
          if (index >= 0) this.waiters.splice(index, 1)
          reject(visionAbort(signal))
        },
      }
      this.waiters.push(waiter)
      signal.addEventListener('abort', waiter.onAbort, { once: true })
      this.drain()
    })
  }

  private drain(): void {
    while (!this.closed && this.active < this.maximum && this.waiters.length > 0) {
      const waiter = this.waiters.shift()
      if (waiter === undefined) return
      waiter.signal.removeEventListener('abort', waiter.onAbort)
      this.active += 1
      let released = false
      waiter.resolve(() => {
        if (released) return
        released = true
        this.active -= 1
        this.drain()
      })
    }
  }
}
