import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { TRPCClientError } from '@trpc/client';
import { startTestDb, type TestDbHandle } from './helpers/test-db.js';
import { startTestServer } from './helpers/test-server.js';

async function rawLogin(
  baseUrl: string,
  args: { password: string; forwardedFor: string },
): Promise<unknown> {
  const res = await fetch(`${baseUrl}/trpc/auth.login`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-forwarded-for': args.forwardedFor,
    },
    body: JSON.stringify({ password: args.password }),
  });
  const body = (await res.json()) as { error?: { data?: { code?: string } } };
  if (!res.ok || body.error) {
    const code = body.error?.data?.code ?? 'UNKNOWN';
    const message = `tRPC error ${code}`;
    throw Object.assign(new Error(message), { code });
  }
  return body;
}

describe('auth', () => {
  let dbHandle: TestDbHandle;

  beforeAll(async () => {
    dbHandle = await startTestDb();
  });

  afterAll(async () => {
    await dbHandle.stop();
  });

  it('login then me reports authenticated', async () => {
    const server = await startTestServer({ dbHandle });
    try {
      const before = await server.client.auth.me.query();
      expect(before.authenticated).toBe(false);

      await server.client.auth.login.mutate({ password: server.password });

      const after = await server.client.auth.me.query();
      expect(after.authenticated).toBe(true);
    } finally {
      await server.stop();
    }
  });

  it('login with wrong password rejects', async () => {
    const server = await startTestServer({ dbHandle });
    try {
      await expect(server.client.auth.login.mutate({ password: 'nope' })).rejects.toBeInstanceOf(
        TRPCClientError,
      );
      const me = await server.client.auth.me.query();
      expect(me.authenticated).toBe(false);
    } finally {
      await server.stop();
    }
  });

  it('rate-limits per X-Forwarded-For client IP when behind a proxy', async () => {
    const server = await startTestServer({ dbHandle, rateLimiterMax: 2 });
    try {
      // 2 bad attempts from client A — both rejected as UNAUTHORIZED, but neither rate-limited.
      for (let i = 0; i < 2; i++) {
        await expect(
          rawLogin(server.baseUrl, { password: 'wrong', forwardedFor: '1.2.3.4' }),
        ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
      }
      // 3rd attempt from client A — now rate-limited.
      await expect(
        rawLogin(server.baseUrl, { password: 'wrong', forwardedFor: '1.2.3.4' }),
      ).rejects.toMatchObject({ code: 'TOO_MANY_REQUESTS' });
      // 1st attempt from client B — different IP, NOT rate-limited; just UNAUTHORIZED.
      await expect(
        rawLogin(server.baseUrl, { password: 'wrong', forwardedFor: '5.6.7.8' }),
      ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    } finally {
      await server.stop();
    }
  });

  it('logout clears the session', async () => {
    const server = await startTestServer({ dbHandle });
    try {
      await server.client.auth.login.mutate({ password: server.password });
      expect((await server.client.auth.me.query()).authenticated).toBe(true);
      await server.client.auth.logout.mutate();
      // The cookie jar drops cleared cookies on the next response, so no `session` cookie is sent on the next request.
      expect((await server.client.auth.me.query()).authenticated).toBe(false);
    } finally {
      await server.stop();
    }
  });
});
