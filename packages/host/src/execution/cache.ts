/** Small process-local LRU cache for completed visual evidence. */
export class VisionCache<T> {
  private readonly entries = new Map<string, T>()

  constructor(private readonly maximum: number) {}

  get(key: string): T | undefined {
    const value = this.entries.get(key)
    if (value === undefined) return undefined
    this.entries.delete(key)
    this.entries.set(key, value)
    return value
  }

  set(key: string, value: T): void {
    this.entries.delete(key)
    this.entries.set(key, value)
    while (this.entries.size > this.maximum) {
      const oldest = this.entries.keys().next().value as string | undefined
      if (oldest === undefined) return
      this.entries.delete(oldest)
    }
  }

  clear(): void {
    this.entries.clear()
  }
}
