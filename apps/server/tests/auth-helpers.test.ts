import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import bcrypt from 'bcryptjs';
import { SignJWT } from 'jose';
import { verifyPassword } from '../src/auth/password.js';
import { signToken, verifyToken } from '../src/auth/jwt.js';
import { RateLimiter } from '../src/auth/ratelimit.js';

const SECRET = 'a'.repeat(48);

describe('verifyPassword', () => {
  it('returns true for matching password', async () => {
    const hash = await bcrypt.hash('letmein', 4);
    expect(await verifyPassword('letmein', hash)).toBe(true);
  });

  it('returns false for non-matching password', async () => {
    const hash = await bcrypt.hash('letmein', 4);
    expect(await verifyPassword('wrong', hash)).toBe(false);
  });
});

describe('signToken / verifyToken', () => {
  it('roundtrips with matching version', async () => {
    const token = await signToken({ secret: SECRET, version: 7 });
    const result = await verifyToken({ token, secret: SECRET, expectedVersion: 7 });
    expect(result.ok).toBe(true);
  });

  it('rejects when version differs', async () => {
    const token = await signToken({ secret: SECRET, version: 1 });
    const result = await verifyToken({ token, secret: SECRET, expectedVersion: 2 });
    expect(result.ok).toBe(false);
  });

  it('rejects on tampered token', async () => {
    const token = await signToken({ secret: SECRET, version: 1 });
    const tampered = token.slice(0, -2) + 'AA';
    const result = await verifyToken({ token: tampered, secret: SECRET, expectedVersion: 1 });
    expect(result.ok).toBe(false);
  });

  it("rejects token missing the 'v' claim as invalid", async () => {
    const key = new TextEncoder().encode(SECRET);
    const token = await new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).sign(key);
    const result = await verifyToken({ token, secret: SECRET, expectedVersion: 1 });
    expect(result).toEqual({ ok: false, reason: 'invalid' });
  });
});

describe('RateLimiter', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-09T00:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('allows up to N attempts in the window', () => {
    const rl = new RateLimiter({ max: 3, windowMs: 60_000 });
    expect(rl.consume('1.2.3.4')).toBe(true);
    expect(rl.consume('1.2.3.4')).toBe(true);
    expect(rl.consume('1.2.3.4')).toBe(true);
    expect(rl.consume('1.2.3.4')).toBe(false);
  });

  it('resets after the window passes', () => {
    const rl = new RateLimiter({ max: 1, windowMs: 60_000 });
    expect(rl.consume('1.2.3.4')).toBe(true);
    expect(rl.consume('1.2.3.4')).toBe(false);
    vi.advanceTimersByTime(60_001);
    expect(rl.consume('1.2.3.4')).toBe(true);
  });

  it('isolates buckets per key', () => {
    const rl = new RateLimiter({ max: 1, windowMs: 60_000 });
    expect(rl.consume('a')).toBe(true);
    expect(rl.consume('b')).toBe(true);
    expect(rl.consume('a')).toBe(false);
  });

  it('cleans up expired buckets opportunistically', () => {
    const rl = new RateLimiter({ max: 1, windowMs: 60_000, sweepEvery: 4 });
    // 3 distinct keys, each hit twice (2nd call rejected; bucket still tracked)
    // Calls 1–6: a×2, b×2, c×2. Sweep fires at call 4 (no expired buckets yet).
    for (const k of ['a', 'b', 'c']) {
      rl.consume(k);
      rl.consume(k);
    }
    expect(rl.size()).toBe(3); // a, b, c buckets still alive

    vi.advanceTimersByTime(60_001); // window has now passed; buckets a, b, c are expired

    // callsSinceSweep is 2 after the sweep at call 4 then calls 5+6. Next sweep at call 4+4=8.
    rl.consume('d'); // call 7 → callsSinceSweep = 3
    rl.consume('e'); // call 8 → callsSinceSweep = 4, sweep fires: removes a, b, c; d and e remain
    expect(rl.size()).toBe(2); // only d and e remain
  });
});
