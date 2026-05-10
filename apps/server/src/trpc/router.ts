import { router } from './trpc.js';
import { authRouter } from './routers/auth.js';
import { helloRouter } from './routers/hello.js';

export const appRouter = router({
  auth: authRouter,
  hello: helloRouter,
});

export type AppRouter = typeof appRouter;
