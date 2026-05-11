import { db, type OutboxEnvelope } from './db';

// Envelope ids must satisfy the server's `z.string().uuid()` validator.
// `crypto.randomUUID()` is available in every browser this app targets.
function newEnvelopeId(): string {
  return crypto.randomUUID();
}

export type EnvelopeInput =
  | { type: 'updateSettings'; payload: { weightUnit?: 'kg' | 'lb'; distanceUnit?: 'km' | 'mi'; defaultRestSeconds?: number } }
  | { type: 'logBodyweight'; payload: { recordedOn: string; weight: number; notes?: string | null } };

/** Enqueue a mutation. Returns the generated envelope id. */
export async function enqueue(input: EnvelopeInput): Promise<string> {
  const envelope: OutboxEnvelope = {
    id: newEnvelopeId(),
    type: input.type,
    payload: input.payload,
    status: 'queued',
    attempts: 0,
    createdAt: Date.now(),
  };
  await db.outbox.add(envelope);
  return envelope.id;
}

/** Peek the next queued envelope (FIFO by createdAt). */
export async function peekNext(): Promise<OutboxEnvelope | undefined> {
  return db.outbox.where('status').equals('queued').sortBy('createdAt').then((rows) => rows[0]);
}

/** Mark as failed with an error (won't auto-retry). */
export async function markFailed(id: string, error: string): Promise<void> {
  await db.outbox.update(id, { status: 'failed', error });
}

/** Increment attempts (used between retries). */
export async function bumpAttempts(id: string): Promise<void> {
  const row = await db.outbox.get(id);
  if (!row) return;
  await db.outbox.update(id, { attempts: row.attempts + 1 });
}

/** Remove on successful apply. */
export async function ack(id: string): Promise<void> {
  await db.outbox.delete(id);
}

/** Count of pending + failed for UI badges. */
export async function counts(): Promise<{ queued: number; failed: number }> {
  const [queued, failed] = await Promise.all([
    db.outbox.where('status').equals('queued').count(),
    db.outbox.where('status').equals('failed').count(),
  ]);
  return { queued, failed };
}

/** All failed envelopes for the "Sync issues" UI. */
export async function listFailed(): Promise<OutboxEnvelope[]> {
  return db.outbox.where('status').equals('failed').sortBy('createdAt');
}

/** Discard a failed envelope (user-initiated). */
export async function discard(id: string): Promise<void> {
  await db.outbox.delete(id);
}
