import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startTestDb, type TestDbHandle } from './helpers/test-db.js';
import { startTestServer } from './helpers/test-server.js';

describe('/readyz', () => {
  let dbHandle: TestDbHandle;

  beforeAll(async () => {
    dbHandle = await startTestDb();
  });

  afterAll(async () => {
    await dbHandle.stop();
  });

  it('returns ok when the database is reachable', async () => {
    const server = await startTestServer({ dbHandle });
    try {
      const res = await fetch(`${server.baseUrl}/readyz`);
      expect(res.status).toBe(200);
      const body = (await res.json()) as { ok: boolean };
      expect(body.ok).toBe(true);
    } finally {
      await server.stop();
    }
  });
});
