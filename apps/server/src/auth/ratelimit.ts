type Bucket = { count: number; resetAt: number };

export interface RateLimiterOptions {
  max: number;
  windowMs: number;
  /** Sweep expired buckets every N consume() calls. Defaults to 64. */
  sweepEvery?: number;
}

export class RateLimiter {
  private readonly buckets = new Map<string, Bucket>();
  private callsSinceSweep = 0;
  private readonly sweepEvery: number;

  constructor(private readonly opts: RateLimiterOptions) {
    this.sweepEvery = opts.sweepEvery ?? 64;
  }

  /** Returns true if the request is allowed, false if it should be rejected. */
  consume(key: string): boolean {
    const now = Date.now();
    this.callsSinceSweep++;
    if (this.callsSinceSweep >= this.sweepEvery) {
      this.sweep(now);
      this.callsSinceSweep = 0;
    }
    const existing = this.buckets.get(key);
    if (!existing || existing.resetAt <= now) {
      this.buckets.set(key, { count: 1, resetAt: now + this.opts.windowMs });
      return true;
    }
    if (existing.count >= this.opts.max) return false;
    existing.count += 1;
    return true;
  }

  /** Internal: visible for testing. */
  size(): number {
    return this.buckets.size;
  }

  private sweep(now: number): void {
    for (const [key, bucket] of this.buckets) {
      if (bucket.resetAt <= now) this.buckets.delete(key);
    }
  }
}
