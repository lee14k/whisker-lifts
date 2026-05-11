import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import { fastifyTRPCPlugin, type FastifyTRPCPluginOptions } from '@trpc/server/adapters/fastify';
import { loadEnv } from './env.js';
import { createDb } from './db.js';
import { appRouter, type AppRouter } from './trpc/router.js';
import { makeContextFactory } from './trpc/context.js';
import { RateLimiter } from './auth/ratelimit.js';
import { seedSettings } from '@stronglifts/db';

async function main() {
  const env = loadEnv();
  const { db, client } = createDb(env.DATABASE_URL);
  const loginRateLimiter = new RateLimiter({ max: 5, windowMs: 15 * 60_000 });

  // Seed default settings row if it doesn't exist yet. Idempotent.
  await seedSettings(db);

  const app = Fastify({
    logger: { level: env.NODE_ENV === 'production' ? 'info' : 'debug' },
    trustProxy: true,
  });
  await app.register(cookie);

  await app.register(fastifyTRPCPlugin, {
    prefix: '/trpc',
    trpcOptions: {
      router: appRouter,
      createContext: makeContextFactory({ env, db, loginRateLimiter }),
    } satisfies FastifyTRPCPluginOptions<AppRouter>['trpcOptions'],
  });

  app.get('/healthz', async () => ({ ok: true }));

  app.get('/readyz', async (_req, reply) => {
    try {
      await client`SELECT 1`;
      return { ok: true };
    } catch (err) {
      reply.code(503);
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  app.addHook('onClose', async () => {
    await client.end({ timeout: 5 });
  });

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, 'shutdown requested');
    try {
      await app.close();
      process.exit(0);
    } catch (err) {
      app.log.error({ err }, 'error during shutdown');
      process.exit(1);
    }
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  await app.listen({ host: '0.0.0.0', port: env.PORT });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
