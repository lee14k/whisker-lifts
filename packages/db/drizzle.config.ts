import type { Config } from 'drizzle-kit';

export default {
  schema: './src/schema.ts',
  out: './migrations',
  dialect: 'postgresql',
  dbCredentials: {
    url:
      process.env.DATABASE_URL ?? 'postgres://stronglifts:stronglifts@localhost:5432/stronglifts',
  },
  strict: true,
} satisfies Config;
