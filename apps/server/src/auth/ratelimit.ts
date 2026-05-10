type Bucket = { count: number; resetAt: number };

export interface RateLimiterOptions {
  max: number;
  windowMs: number;
}

export class RateLimiter {
  private readonly buckets = new Map<string, Bucket>();

  constructor(private readonly opts: RateLimiterOptions) {}

  /** Returns true if the request is allowed, false if it should be rejected. */
  consume(key: string): boolean {
    const now = Date.now();
    const existing = this.buckets.get(key);
    if (!existing || existing.resetAt <= now) {
      this.buckets.set(key, { count: 1, resetAt: now + this.opts.windowMs });
      return true;
    }
    if (existing.count >= this.opts.max) return false;
    existing.count += 1;
    return true;
  }
}
