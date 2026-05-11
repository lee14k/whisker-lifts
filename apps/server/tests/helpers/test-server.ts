import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import { fastifyTRPCPlugin, type FastifyTRPCPluginOptions } from '@trpc/server/adapters/fastify';
import { createTRPCClient, httpLink } from '@trpc/client';
import { appRouter, type AppRouter } from '../../src/trpc/router.js';
import { makeContextFactory } from '../../src/trpc/context.js';
import { RateLimiter } from '../../src/auth/ratelimit.js';
import type { Env } from '../../src/env.js';
import type { TestDbHandle } from './test-db.js';
import bcrypt from 'bcryptjs';

export interface TestServerHandle {
  baseUrl: string;
  fastify: FastifyInstance;
  client: ReturnType<typeof createTRPCClient<AppRouter>>;
  cookieJar: Map<string, string>;
  password: string;
  stop: () => Promise<void>;
}

export async function startTestServer(args: {
  dbHandle: TestDbHandle;
  rateLimiterMax?: number;
}): Promise<TestServerHandle> {
  const password = 'letmein123';
  const env: Env = {
    PORT: 0,
    DATABASE_URL: args.dbHandle.databaseUrl,
    APP_PASSWORD_HASH: bcrypt.hashSync(password, 4), // fast for tests
    JWT_SECRET: 'a'.repeat(48),
    JWT_VERSION: 1,
    COOKIE_SECURE: false,
    NODE_ENV: 'test',
  };
  const fastify = Fastify({ logger: false, trustProxy: true });
  await fastify.register(cookie);
  const loginRateLimiter = new RateLimiter({ max: args.rateLimiterMax ?? 100, windowMs: 60_000 });
  await fastify.register(fastifyTRPCPlugin, {
    prefix: '/trpc',
    trpcOptions: {
      router: appRouter,
      createContext: makeContextFactory({ env, db: args.dbHandle.db, loginRateLimiter }),
    } satisfies FastifyTRPCPluginOptions<AppRouter>['trpcOptions'],
  });
  fastify.get('/readyz', async (_req, reply) => {
    try {
      await args.dbHandle.client`SELECT 1`;
      return { ok: true };
    } catch (err) {
      reply.code(503);
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });
  const address = await fastify.listen({ host: '127.0.0.1', port: 0 });

  const cookieJar = new Map<string, string>();
  const client = createTRPCClient<AppRouter>({
    links: [
      httpLink({
        url: `${address}/trpc`,
        fetch: async (input, init) => {
          const headers = new Headers(init?.headers);
          if (cookieJar.size > 0) {
            headers.set(
              'cookie',
              Array.from(cookieJar.entries())
                .map(([k, v]) => `${k}=${v}`)
                .join('; '),
            );
          }
          const res = await fetch(input, { ...init, headers });
          // NOTE: this assumes a single Set-Cookie per response. Today only the `session` cookie is set;
          // if a future cookie (e.g. CSRF token) lands, switch to `res.headers.getSetCookie()` (Node 20+).
          const setCookie = res.headers.get('set-cookie');
          if (setCookie) {
            // Capture only the name=value pair from the first segment.
            const match = setCookie.match(/^([^=;]+)=([^;]*)/);
            if (match) {
              const [, name, value] = match;
              if (value === '')
                cookieJar.delete(name); // server cleared it
              else cookieJar.set(name, value);
            }
          }
          return res;
        },
      }),
    ],
  });

  return {
    baseUrl: address,
    fastify,
    client,
    cookieJar,
    password,
    async stop() {
      await fastify.close();
    },
  };
}
