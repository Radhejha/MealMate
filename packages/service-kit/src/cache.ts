/**
 * Small in-memory cache with a time-to-live, to protect external API quotas.
 * - entries expire after `ttlMs` (0 disables the cache)
 * - at most `maxEntries` entries; the oldest is dropped first
 * - concurrent loads of the same key share one request (no duplicate API calls)
 * Only successful loads are cached; a failed load is not remembered.
 */
export class TtlCache<V> {
  private readonly entries = new Map<string, { value: V; expiresAt: number }>();
  private readonly inflight = new Map<string, Promise<V>>();

  constructor(
    private readonly ttlMs: number,
    private readonly maxEntries = 500,
    private readonly now: () => number = Date.now,
  ) {}

  get enabled(): boolean {
    return this.ttlMs > 0;
  }

  get size(): number {
    return this.entries.size;
  }

  get(key: string): V | undefined {
    const e = this.entries.get(key);
    if (!e) return undefined;
    if (e.expiresAt <= this.now()) {
      this.entries.delete(key);
      return undefined;
    }
    return e.value;
  }

  set(key: string, value: V): void {
    if (!this.enabled) return;
    this.entries.delete(key);
    this.entries.set(key, { value, expiresAt: this.now() + this.ttlMs });
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }

  /** Return the cached value, or load, cache and return it. `cached` tells which happened. */
  async getOrLoad(key: string, load: () => Promise<V>): Promise<{ value: V; cached: boolean }> {
    if (this.enabled) {
      const hit = this.get(key);
      if (hit !== undefined) return { value: hit, cached: true };
      const pending = this.inflight.get(key);
      if (pending) return { value: await pending, cached: true };
    }
    const promise = load();
    if (this.enabled) this.inflight.set(key, promise);
    try {
      const value = await promise;
      this.set(key, value);
      return { value, cached: false };
    } finally {
      this.inflight.delete(key);
    }
  }
}
