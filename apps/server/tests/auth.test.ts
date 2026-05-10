import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { TRPCClientError } from '@trpc/client';
import { startTestDb, type TestDbHandle } from './helpers/test-db.js';
import { startTestServer, type TestServerHandle } from './helpers/test-server.js';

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

  it('logout clears the session', async () => {
    const server = await startTestServer({ dbHandle });
    try {
      await server.client.auth.login.mutate({ password: server.password });
      expect((await server.client.auth.me.query()).authenticated).toBe(true);
      await server.client.auth.logout.mutate();
      // The Set-Cookie clearing leaves an "" pair in our captured cookies; the server still won't accept it.
      expect((await server.client.auth.me.query()).authenticated).toBe(false);
    } finally {
      await server.stop();
    }
  });
});
