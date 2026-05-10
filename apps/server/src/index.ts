import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import { loadEnv } from './env.js';
import { createDb } from './db.js';

async function main() {
  const env = loadEnv();
  const { client } = createDb(env.DATABASE_URL);

  const app = Fastify({ logger: { level: env.NODE_ENV === 'production' ? 'info' : 'debug' } });

  await app.register(cookie);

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
