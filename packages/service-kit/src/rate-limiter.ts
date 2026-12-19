/**
 * Sliding-window rate limiter: at most `limit` calls per `windowMs`.
 * Used to stay inside an external API's published rate limits (e.g. Open Food Facts:
 * 100 product reads and 10 searches per minute). Only real API calls count; cache hits do not.
 */
export class RateLimiter {
  private readonly calls: number[] = [];

  constructor(
    readonly limit: number,
    readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  /** Record a call and return true, or return false if the limit is reached. */
  tryAcquire(): boolean {
    const t = this.now();
    while (this.calls.length && this.calls[0]! <= t - this.windowMs) this.calls.shift();
    if (this.calls.length >= this.limit) return false;
    this.calls.push(t);
    return true;
  }

  /** Milliseconds until the next call would be allowed (0 if allowed now). */
  retryAfterMs(): number {
    if (this.calls.length < this.limit) return 0;
    return Math.max(0, this.calls[0]! + this.windowMs - this.now());
  }
}
