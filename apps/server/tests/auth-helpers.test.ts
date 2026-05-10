import { describe, it, expect, beforeEach, vi } from 'vitest';
import bcrypt from 'bcryptjs';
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
});

describe('RateLimiter', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-09T00:00:00Z'));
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
});
