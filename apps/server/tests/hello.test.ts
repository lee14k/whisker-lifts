import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { TRPCClientError } from '@trpc/client';
import { startTestDb, type TestDbHandle } from './helpers/test-db.js';
import { startTestServer } from './helpers/test-server.js';

describe('hello.ping', () => {
  let dbHandle: TestDbHandle;

  beforeAll(async () => {
    dbHandle = await startTestDb();
  });

  afterAll(async () => {
    await dbHandle.stop();
  });

  it('rejects unauthenticated callers', async () => {
    const server = await startTestServer({ dbHandle });
    try {
      await expect(server.client.hello.ping.query()).rejects.toBeInstanceOf(TRPCClientError);
    } finally {
      await server.stop();
    }
  });

  it('returns a message after login', async () => {
    const server = await startTestServer({ dbHandle });
    try {
      await server.client.auth.login.mutate({ password: server.password });
      const result = await server.client.hello.ping.query();
      expect(result.message).toBe('hello, gym rat');
      expect(typeof result.at).toBe('string');
    } finally {
      await server.stop();
    }
  });
});
