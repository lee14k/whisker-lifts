import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { TRPCClientError } from '@trpc/client';
import { startTestDb, type TestDbHandle } from './helpers/test-db.js';
import { startTestServer } from './helpers/test-server.js';

// Note: the plan used `sync.apply` but `apply` is a tRPC v11 reserved word
// (mirrors Function.prototype.apply). Renamed to `sync.push` to preserve the
// "push envelope to server" semantics while avoiding the reserved-word error.
describe('sync.push', () => {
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
      await expect(
        server.client.sync.push.mutate({
          id: randomUUID(),
          type: 'updateSettings',
          payload: { weightUnit: 'lb' },
        }),
      ).rejects.toBeInstanceOf(TRPCClientError);
    } finally {
      await server.stop();
    }
  });

  it('updateSettings persists and snapshot reflects the change', async () => {
    const server = await startTestServer({ dbHandle });
    try {
      await server.client.auth.login.mutate({ password: server.password });
      const before = await server.client.bootstrap.snapshot.query();
      expect(before.settings.weightUnit).toBe('kg');

      await server.client.sync.push.mutate({
        id: randomUUID(),
        type: 'updateSettings',
        payload: { weightUnit: 'lb', distanceUnit: 'mi' },
      });

      const after = await server.client.bootstrap.snapshot.query();
      expect(after.settings.weightUnit).toBe('lb');
      expect(after.settings.distanceUnit).toBe('mi');
    } finally {
      await server.stop();
    }
  });

  it('logBodyweight inserts a new entry', async () => {
    const server = await startTestServer({ dbHandle });
    try {
      await server.client.auth.login.mutate({ password: server.password });
      const result = await server.client.sync.push.mutate({
        id: randomUUID(),
        type: 'logBodyweight',
        payload: { recordedOn: '2026-05-10', weight: 82.5 },
      });
      expect(result).toMatchObject({
        bodyweight: { recordedOn: '2026-05-10' },
      });

      const snap = await server.client.bootstrap.snapshot.query();
      expect(snap.bodyweights).toHaveLength(1);
      expect(snap.bodyweights[0]!.recordedOn).toBe('2026-05-10');
    } finally {
      await server.stop();
    }
  });

  it('duplicate envelope id is idempotent (write_log dedupe)', async () => {
    const server = await startTestServer({ dbHandle });
    try {
      await server.client.auth.login.mutate({ password: server.password });
      const envelopeId = randomUUID();

      // First push: real write.
      const first = await server.client.sync.push.mutate({
        id: envelopeId,
        type: 'updateSettings',
        payload: { defaultRestSeconds: 240 },
      });

      // Second push with the same id but DIFFERENT payload — server must
      // return the cached result, not apply the new payload.
      const second = await server.client.sync.push.mutate({
        id: envelopeId,
        type: 'updateSettings',
        payload: { defaultRestSeconds: 999 },
      });

      expect(first).toEqual(second);

      const snap = await server.client.bootstrap.snapshot.query();
      expect(snap.settings.defaultRestSeconds).toBe(240);
    } finally {
      await server.stop();
    }
  });
});
