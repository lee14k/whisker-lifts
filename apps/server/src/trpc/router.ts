import { router } from './trpc.js';
import { authRouter } from './routers/auth.js';
import { bootstrapRouter } from './routers/bootstrap.js';
import { helloRouter } from './routers/hello.js';
import { syncRouter } from './routers/sync.js';

export const appRouter = router({
  auth: authRouter,
  bootstrap: bootstrapRouter,
  hello: helloRouter,
  sync: syncRouter,
});

export type AppRouter = typeof appRouter;
