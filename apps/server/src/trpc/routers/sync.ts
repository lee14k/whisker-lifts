import { eq } from 'drizzle-orm';
import { router, protectedProcedure } from '../trpc.js';
import { schema } from '@stronglifts/db';
import { Envelope } from '../../sync/envelope.js';
import { handleUpdateSettings } from '../../sync/handlers/update-settings.js';
import { handleLogBodyweight } from '../../sync/handlers/log-bodyweight.js';

export const syncRouter = router({
  // Note: 'apply' is a tRPC reserved word (mirrors Function.prototype.apply);
  // renamed to 'push' which preserves the "push envelope to server" semantics.
  push: protectedProcedure.input(Envelope).mutation(async ({ ctx, input }) => {
    // Idempotency: if we've seen this envelope id before, return the cached result.
    const [existing] = await ctx.db
      .select({ result: schema.writeLog.result })
      .from(schema.writeLog)
      .where(eq(schema.writeLog.id, input.id))
      .limit(1);
    if (existing) {
      return existing.result as Record<string, unknown>;
    }

    // Dispatch + persist write_log inside a single transaction so a crash
    // mid-handler never leaves a half-applied state with the envelope marked done.
    const result = await ctx.db.transaction(async (tx) => {
      let payloadResult: Record<string, unknown>;
      switch (input.type) {
        case 'updateSettings':
          // tx as unknown as typeof ctx.db: Drizzle's transaction type isn't
          // structurally identical to the top-level db handle, so we cast.
          payloadResult = await handleUpdateSettings(tx as unknown as typeof ctx.db, input.payload);
          break;
        case 'logBodyweight':
          payloadResult = await handleLogBodyweight(tx as unknown as typeof ctx.db, input.payload);
          break;
      }
      await tx.insert(schema.writeLog).values({ id: input.id, result: payloadResult });
      return payloadResult;
    });

    return result;
  }),
});
