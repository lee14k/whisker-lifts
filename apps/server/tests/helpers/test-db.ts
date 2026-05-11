import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { schema, seedSettings } from '@stronglifts/db';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export interface TestDbHandle {
  databaseUrl: string;
  db: ReturnType<typeof drizzle<typeof schema>>;
  client: ReturnType<typeof postgres>;
  container: StartedPostgreSqlContainer;
  stop: () => Promise<void>;
}

export async function startTestDb(): Promise<TestDbHandle> {
  const container = await new PostgreSqlContainer('postgres:16-alpine').start();
  const databaseUrl = container.getConnectionUri();
  const client = postgres(databaseUrl, { max: 5 });
  const db = drizzle(client, { schema });
  // Apply migrations
  const migrationsFolder = path.resolve(__dirname, '../../../../packages/db/migrations');
  await migrate(db, { migrationsFolder });
  await seedSettings(db);
  return {
    databaseUrl,
    db,
    client,
    container,
    async stop() {
      await client.end({ timeout: 5 });
      await container.stop();
    },
  };
}
