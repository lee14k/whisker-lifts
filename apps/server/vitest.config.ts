import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    globals: false,
    testTimeout: 30_000, // Testcontainers cold-start
    include: ['tests/**/*.test.ts'],
    pool: 'forks', // isolate Postgres state across files
    poolOptions: { forks: { singleFork: true } },
  },
});
