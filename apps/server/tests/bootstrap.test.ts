import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { TRPCClientError } from '@trpc/client';
import { startTestDb, type TestDbHandle } from './helpers/test-db.js';
import { startTestServer } from './helpers/test-server.js';

describe('bootstrap.snapshot', () => {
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
      await expect(server.client.bootstrap.snapshot.query()).rejects.toBeInstanceOf(
        TRPCClientError,
      );
    } finally {
      await server.stop();
    }
  });

  it('returns the seeded settings + empty collections', async () => {
    const server = await startTestServer({ dbHandle });
    try {
      await server.client.auth.login.mutate({ password: server.password });
      const snap = await server.client.bootstrap.snapshot.query();
      expect(snap.settings.weightUnit).toBe('kg');
      expect(snap.settings.distanceUnit).toBe('km');
      expect(snap.settings.defaultRestSeconds).toBe(180);
      expect(snap.programs).toEqual([]);
      expect(snap.exercises).toEqual([]);
      expect(snap.programWorkouts).toEqual([]);
      expect(snap.programWorkoutExercises).toEqual([]);
      expect(snap.bodyweights).toEqual([]);
    } finally {
      await server.stop();
    }
  });
});
