import { initTRPC, TRPCError } from '@trpc/server';
import type { AppContext } from './context.js';

const t = initTRPC.context<AppContext>().create();

export const router = t.router;
export const publicProcedure = t.procedure;

export const protectedProcedure = t.procedure.use(async ({ ctx, next }) => {
  if (!ctx.userAuthenticated) {
    throw new TRPCError({ code: 'UNAUTHORIZED' });
  }
  return next();
});
