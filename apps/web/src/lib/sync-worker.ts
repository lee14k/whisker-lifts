import { trpcClient } from './trpc';
import { peekNext, ack, markFailed, bumpAttempts } from './outbox';

const BASE_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 60_000;
const HEARTBEAT_MS = 30_000;

let kicking = false;
let heartbeat: ReturnType<typeof setInterval> | null = null;

/** Drain the outbox one envelope at a time. Idempotent: safe to call concurrently. */
export async function drain(): Promise<void> {
  if (kicking) return;
  kicking = true;
  try {
    let consecutiveErrors = 0;
    while (true) {
      const next = await peekNext();
      if (!next) return;

      try {
        // The tRPC discriminated union accepts `{id, type, payload}` exactly.
        // Cast via `any` because the outbox stores `type` as a string, not a literal,
        // and the discriminated-union input type can't be satisfied generically here.
        // NOTE: The procedure was renamed from `apply` to `push` in Task 5 because
        // `apply` conflicts with `Function.prototype.apply` in tRPC v11.
        const result = await (trpcClient.sync.push.mutate as any)({
          id: next.id,
          type: next.type,
          payload: next.payload,
        });
        // Apply success → drop from outbox.
        await ack(next.id);
        consecutiveErrors = 0;
        // Optionally reconcile cache with returned canonical row(s).
        await reconcile(next.type, result);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        // Heuristic: tRPC's TRPCClientError contains `data.code`. UNAUTHORIZED, BAD_REQUEST,
        // PRECONDITION_FAILED, FORBIDDEN are client-side problems — mark failed, don't retry.
        const code = extractCode(err);
        if (code === 'UNAUTHORIZED' || code === 'BAD_REQUEST' || code === 'FORBIDDEN') {
          await markFailed(next.id, message);
          consecutiveErrors = 0; // continue draining other envelopes
          continue;
        }
        // Otherwise: network / 5xx → backoff and retry.
        await bumpAttempts(next.id);
        consecutiveErrors++;
        const delay = Math.min(BASE_BACKOFF_MS * 2 ** (consecutiveErrors - 1), MAX_BACKOFF_MS);
        await sleep(delay);
      }
    }
  } finally {
    kicking = false;
  }
}

function extractCode(err: unknown): string | undefined {
  if (typeof err !== 'object' || err === null) return undefined;
  const maybe = err as { data?: { code?: string } };
  return maybe.data?.code;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function reconcile(type: string, result: unknown): Promise<void> {
  // Import lazily to avoid a cycle.
  const { db } = await import('./db');
  if (type === 'updateSettings' && typeof result === 'object' && result !== null && 'settings' in result) {
    await db.settings.put((result as any).settings);
  }
  if (type === 'logBodyweight' && typeof result === 'object' && result !== null && 'bodyweight' in result) {
    await db.bodyweights.put((result as any).bodyweight);
  }
}

/** Start the heartbeat that keeps the outbox draining. Call once at app start. */
export function startSyncWorker(): void {
  if (heartbeat) return;
  // Kick once now.
  void drain();
  // Kick on online.
  window.addEventListener('online', () => void drain());
  // Heartbeat in case nothing else triggers.
  heartbeat = setInterval(() => void drain(), HEARTBEAT_MS);
}

export function stopSyncWorker(): void {
  if (heartbeat) {
    clearInterval(heartbeat);
    heartbeat = null;
  }
}
