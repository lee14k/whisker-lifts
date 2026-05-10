import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import { fastifyTRPCPlugin, type FastifyTRPCPluginOptions } from '@trpc/server/adapters/fastify';
import { loadEnv } from './env.js';
import { createDb } from './db.js';
import { appRouter, type AppRouter } from './trpc/router.js';
import { makeContextFactory } from './trpc/context.js';

async function main() {
  const env = loadEnv();
  const { db, client } = createDb(env.DATABASE_URL);

  const app = Fastify({ logger: { level: env.NODE_ENV === 'production' ? 'info' : 'debug' } });
  await app.register(cookie);

  await app.register(fastifyTRPCPlugin, {
    prefix: '/trpc',
    trpcOptions: {
      router: appRouter,
      createContext: makeContextFactory({ env, db }),
    } satisfies FastifyTRPCPluginOptions<AppRouter>['trpcOptions'],
  });

  app.get('/healthz', async () => ({ ok: true }));

  app.addHook('onClose', async () => {
    await client.end({ timeout: 5 });
  });

  await app.listen({ host: '0.0.0.0', port: env.PORT });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
