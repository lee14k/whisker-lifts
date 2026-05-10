import { z } from 'zod';

const Schema = z.object({
  PORT: z.coerce.number().int().positive().default(3001),
  DATABASE_URL: z.string().min(1),
  APP_PASSWORD_HASH: z.string().min(20),
  JWT_SECRET: z.string().min(32),
  JWT_VERSION: z.coerce.number().int().nonnegative().default(1),
  COOKIE_SECURE: z
    .string()
    .transform((v) => v === 'true')
    .default('true'),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('production'),
});

export type Env = z.infer<typeof Schema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = Schema.safeParse(source);
  if (!parsed.success) {
    const formatted = parsed.error.flatten().fieldErrors;
    throw new Error(`Invalid environment: ${JSON.stringify(formatted, null, 2)}`);
  }
  return parsed.data;
}
