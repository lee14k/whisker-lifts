import { router, protectedProcedure } from '../trpc.js';

export const helloRouter = router({
  ping: protectedProcedure.query(() => ({
    message: 'hello, gym rat',
    at: new Date().toISOString(),
  })),
});
