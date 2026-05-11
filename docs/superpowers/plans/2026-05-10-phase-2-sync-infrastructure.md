# Phase 2: Sync Infrastructure & Settings UI — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Prove the offline-first sync architecture works end-to-end. After this phase the user can open the web app, toggle weight/distance units in a working Settings page, reload, and see the change persist — driven through the full IndexedDB outbox → sync worker → `trpc.sync.apply` → Postgres → bootstrap.snapshot loop. No actual workout features yet; those land in Phase 3+.

**Architecture summary:** The server is canonical. The web client keeps a Dexie/IndexedDB cache that hydrates from `trpc.bootstrap.snapshot` on load. Mutations write to IndexedDB optimistically and enqueue an envelope into an outbox table. A sync worker drains the outbox FIFO, posts envelopes to `trpc.sync.apply`, and reconciles results. The server dedupes via a `write_log` table keyed by client-generated envelope id. Single user, no merge conflicts.

**Tech additions:** `dexie` (IndexedDB wrapper), `nanoid` (envelope ids). `@testing-library/react` + `jsdom` for the new web test harness.

**Spec reference:** [docs/superpowers/specs/2026-05-09-stronglifts-clone-design.md](../specs/2026-05-09-stronglifts-clone-design.md). Phase 2 implements section 5 (sync architecture), section 8 partial (`convertWeight`/`convertDistance` from core), and the section 9 settings-row seed. The remaining core modules (`progression`, `prs`, `plates`, `warmups`, `validateSet`) and the full StrongLifts 5×5 seed are deferred to Phase 3.

**Out of scope for this phase:** workout logging, exercise/program editors, charts, plate calculator UI, rest timer UI, full `core` modules beyond units. Service Worker registration / installable PWA also deferred — Vite dev mode plus Dexie persistence is enough to prove the architecture.

---

## File Structure (delta from Phase 1)

```
apps/
├── server/
│   ├── src/
│   │   ├── db.ts                      # extend with health probe
│   │   ├── seed.ts                    # NEW: idempotent settings seed
│   │   ├── sync/                      # NEW
│   │   │   ├── envelope.ts            # Zod discriminated union
│   │   │   └── handlers/
│   │   │       ├── update-settings.ts
│   │   │       └── log-bodyweight.ts
│   │   ├── trpc/
│   │   │   └── routers/
│   │   │       ├── bootstrap.ts       # NEW
│   │   │       └── sync.ts            # NEW
│   │   └── index.ts                   # add /readyz, wire seed on boot
│   └── tests/
│       ├── bootstrap.test.ts          # NEW
│       └── sync.test.ts               # NEW
├── web/
│   ├── package.json                   # add dexie, nanoid, RTL, jsdom
│   ├── vitest.config.ts               # NEW: web test config
│   ├── src/
│   │   ├── lib/
│   │   │   ├── db.ts                  # NEW: Dexie schema
│   │   │   ├── outbox.ts              # NEW: enqueue/dequeue helpers
│   │   │   ├── sync-worker.ts         # NEW: FIFO drain + backoff
│   │   │   ├── bootstrap.ts           # NEW: hydrate Dexie from snapshot
│   │   │   └── units-display.ts       # NEW: unit-aware formatters
│   │   ├── components/
│   │   │   ├── tab-bar.tsx            # NEW
│   │   │   └── sync-status.tsx        # NEW: queue indicator
│   │   ├── routes/
│   │   │   ├── __root.tsx             # extend with TabBar + bootstrap
│   │   │   ├── home.tsx               # show bodyweight count from cache
│   │   │   └── settings.tsx           # NEW
│   │   └── test/
│   │       └── setup.ts               # NEW: RTL config
│   └── tests/
│       └── settings.test.tsx          # NEW: smoke test
└── packages/
    ├── core/
    │   └── src/
    │       ├── units.ts               # NEW: convertWeight / convertDistance
    │       └── index.ts               # re-export units
    └── db/
        ├── src/
        │   ├── schema.ts              # add explicit FK names; row-type helpers stay in index
        │   └── index.ts               # export row types
        └── migrations/
            └── 0001_<name>.sql        # generated for FK renames
```

---

## Task 1: DB cleanup — explicit FK names + row type exports

**Files:**
- Modify: `/Users/kailee/stronglifts-clone/packages/db/src/schema.ts` (add explicit FK names)
- Modify: `/Users/kailee/stronglifts-clone/packages/db/src/index.ts` (export inferred row types)
- New migration generated under `packages/db/migrations/`

- [ ] **Step 1: Name foreign keys explicitly in `schema.ts`**

The implicit Drizzle FK names exceed Postgres's 63-char limit on a few constraints and get silently truncated. Make them explicit and short.

In `packages/db/src/schema.ts`, change each `.references(() => ...)` call that's currently inside a `pgTable` definition to also include a name via the column-builder's third options arg. Specifically, replace the `references` calls in:

- `settings.activeProgramId` — name: `settings_active_program_fk`
- `programWorkouts.programId` — name: `program_workouts_program_fk`
- `programWorkoutExercises.programWorkoutId` — name: `pwe_workout_fk`
- `programWorkoutExercises.exerciseId` — name: `pwe_exercise_fk`
- `workoutSessions.programWorkoutId` — name: `sessions_workout_fk`
- `sessionExercises.sessionId` — name: `se_session_fk`
- `sessionExercises.exerciseId` — name: `se_exercise_fk`
- `sessionSets.sessionExerciseId` — name: `sets_session_exercise_fk`

Drizzle's syntax for named FK is via `foreignKey` import:

```ts
import {
  pgTable,
  uuid,
  text,
  integer,
  numeric,
  boolean,
  jsonb,
  timestamp,
  date,
  unique,
  foreignKey,
} from 'drizzle-orm/pg-core';
```

For each affected table, drop the inline `.references(...)` in the column definition and instead express it in the third (callback) arg to `pgTable`. Example for `program_workouts`:

```ts
export const programWorkouts = pgTable(
  'program_workouts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    programId: uuid('program_id').notNull(),
    position: integer('position').notNull(),
    name: text('name').notNull(),
  },
  (t) => ({
    uniqueOrder: unique().on(t.programId, t.position),
    programFk: foreignKey({
      name: 'program_workouts_program_fk',
      columns: [t.programId],
      foreignColumns: [programs.id],
    }).onDelete('cascade'),
  }),
);
```

Apply this pattern to all 8 FK constraints listed above. Match the on-delete behavior of the current schema (most are default, two cascade — see the original `schema.ts`).

- [ ] **Step 2: Export inferred row types from `packages/db/src/index.ts`**

```ts
import { schema } from './schema.js';

export * as schema from './schema.js';

// Inferred row types for consumers. Use `Insert*` variants for write paths
// (these include nullable/default columns as optional).
export type Settings = typeof schema.settings.$inferSelect;
export type InsertSettings = typeof schema.settings.$inferInsert;
export type Program = typeof schema.programs.$inferSelect;
export type InsertProgram = typeof schema.programs.$inferInsert;
export type Exercise = typeof schema.exercises.$inferSelect;
export type InsertExercise = typeof schema.exercises.$inferInsert;
export type ProgramWorkout = typeof schema.programWorkouts.$inferSelect;
export type InsertProgramWorkout = typeof schema.programWorkouts.$inferInsert;
export type ProgramWorkoutExercise = typeof schema.programWorkoutExercises.$inferSelect;
export type InsertProgramWorkoutExercise = typeof schema.programWorkoutExercises.$inferInsert;
export type WorkoutSession = typeof schema.workoutSessions.$inferSelect;
export type InsertWorkoutSession = typeof schema.workoutSessions.$inferInsert;
export type SessionExercise = typeof schema.sessionExercises.$inferSelect;
export type InsertSessionExercise = typeof schema.sessionExercises.$inferInsert;
export type SessionSet = typeof schema.sessionSets.$inferSelect;
export type InsertSessionSet = typeof schema.sessionSets.$inferInsert;
export type BodyweightEntry = typeof schema.bodyweightEntries.$inferSelect;
export type InsertBodyweightEntry = typeof schema.bodyweightEntries.$inferInsert;
export type WriteLog = typeof schema.writeLog.$inferSelect;
```

Note: the `import { schema }` on line 1 is required because TypeScript can't infer types from a `export * as` re-export. Add it; bundlers will tree-shake the namespace import.

- [ ] **Step 3: Generate the migration**

```bash
pnpm db:generate
```

Inspect the generated SQL file under `packages/db/migrations/0001_*.sql`. It should `DROP CONSTRAINT` the existing implicit FK names and `ADD CONSTRAINT` with the new short names. No data should be rewritten — only constraint renames.

- [ ] **Step 4: Apply the migration**

If Postgres is reachable (port 5433 per `docker-compose.yml`), run:
```bash
pnpm db:migrate
```

If the migration fails because the Drizzle migrator is looking at the wrong DATABASE_URL, apply manually via:
```bash
docker compose exec -T postgres psql -U stronglifts -d stronglifts < packages/db/migrations/0001_*.sql
# then insert into __drizzle_migrations so the journal stays accurate
```

- [ ] **Step 5: Verify no Postgres NOTICE during the integration tests**

```bash
pnpm --filter @stronglifts/server test
```

The Testcontainers Postgres applies migrations from scratch — the previous "identifier will be truncated" NOTICE should no longer appear. All 16 server tests should still pass.

- [ ] **Step 6: Commit**

```bash
GIT_CONFIG_GLOBAL=/dev/null git add packages/db
GIT_CONFIG_GLOBAL=/dev/null git commit -m "feat(db): explicit FK names + inferred row type exports"
```

---

## Task 2: Server — settings seed + /readyz endpoint

**Files:**
- Create: `/Users/kailee/stronglifts-clone/packages/db/src/seed.ts`
- Modify: `/Users/kailee/stronglifts-clone/packages/db/src/index.ts` (re-export seed function)
- Modify: `/Users/kailee/stronglifts-clone/apps/server/src/index.ts` (run seed on boot, add /readyz)
- Modify: `/Users/kailee/stronglifts-clone/apps/server/tests/helpers/test-db.ts` (run seed after migrate)
- Create: `/Users/kailee/stronglifts-clone/apps/server/tests/readyz.test.ts`

- [ ] **Step 1: Create `packages/db/src/seed.ts`**

```ts
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { schema } from './schema.js';

const DEFAULT_WARMUP_SCHEME = [
  { pct: 40, reps: 5 },
  { pct: 60, reps: 3 },
  { pct: 80, reps: 2 },
] as const;

const DEFAULT_WEEKDAY_HINTS = ['mon', 'wed', 'fri'] as const;

const DEFAULT_PLATE_INVENTORY_KG = [
  { plate: 20, count: 4 },
  { plate: 15, count: 2 },
  { plate: 10, count: 2 },
  { plate: 5, count: 2 },
  { plate: 2.5, count: 2 },
  { plate: 1.25, count: 2 },
] as const;

type Db = PostgresJsDatabase<typeof schema>;

/**
 * Idempotent seed: inserts the single settings row only if one is not already
 * present. Safe to call on every server boot.
 *
 * Returns whether a row was inserted (true) or not (false).
 */
export async function seedSettings(db: Db): Promise<boolean> {
  const existing = await db.select({ id: schema.settings.id }).from(schema.settings).limit(1);
  if (existing.length > 0) return false;

  await db.insert(schema.settings).values({
    id: 1,
    weightUnit: 'kg',
    distanceUnit: 'km',
    defaultWarmupScheme: DEFAULT_WARMUP_SCHEME,
    defaultRestSeconds: 180,
    activeProgramId: null,
    weekdayHints: DEFAULT_WEEKDAY_HINTS,
    plateInventory: DEFAULT_PLATE_INVENTORY_KG,
  });
  return true;
}
```

`packages/db/package.json` already lists `drizzle-orm` as a dep, and we import `PostgresJsDatabase` as a type-only import so postgres-js isn't a runtime dependency of the db package.

- [ ] **Step 2: Re-export `seedSettings` from `packages/db/src/index.ts`**

Append:

```ts
export { seedSettings } from './seed.js';
```

- [ ] **Step 3: Wire the seed and `/readyz` into `apps/server/src/index.ts`**

Add right after `await app.register(cookie)` and right after the `/healthz` route, plus call the seed during boot. The full updated `main()` function:

```ts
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
```

Add the import at the top:
```ts
import { seedSettings } from '@stronglifts/db';
```

- [ ] **Step 4: Make `startTestDb` run the seed after migrating**

In `apps/server/tests/helpers/test-db.ts`, after the existing `await migrate(...)` line, add:

```ts
await seedSettings(db);
```

And import `seedSettings` from `@stronglifts/db` at the top. This means every integration test now has a seeded settings row, which simplifies the bootstrap test and matches production behavior.

- [ ] **Step 5: Add a `/readyz` integration test**

Create `apps/server/tests/readyz.test.ts`:

```ts
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startTestDb, type TestDbHandle } from './helpers/test-db.js';
import { startTestServer } from './helpers/test-server.js';

describe('/readyz', () => {
  let dbHandle: TestDbHandle;

  beforeAll(async () => {
    dbHandle = await startTestDb();
  });

  afterAll(async () => {
    await dbHandle.stop();
  });

  it('returns ok when the database is reachable', async () => {
    const server = await startTestServer({ dbHandle });
    try {
      const res = await fetch(`${server.baseUrl}/readyz`);
      expect(res.status).toBe(200);
      const body = (await res.json()) as { ok: boolean };
      expect(body.ok).toBe(true);
    } finally {
      await server.stop();
    }
  });
});
```

Note: `startTestServer` currently doesn't expose `/readyz` because the test server reconstructs its own Fastify instance. You'll need to add the same `/readyz` route to the test-server helper. Update `apps/server/tests/helpers/test-server.ts` after the `fastifyTRPCPlugin` registration:

```ts
fastify.get('/readyz', async (_req, reply) => {
  try {
    await args.dbHandle.client`SELECT 1`;
    return { ok: true };
  } catch (err) {
    reply.code(503);
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
});
```

- [ ] **Step 6: Run tests + typecheck**

```bash
pnpm --filter @stronglifts/server test
pnpm typecheck
```

Expected: 17 tests pass (16 existing + 1 new readyz). All packages typecheck.

- [ ] **Step 7: Commit**

```bash
GIT_CONFIG_GLOBAL=/dev/null git add packages/db apps/server
GIT_CONFIG_GLOBAL=/dev/null git commit -m "feat(server): seed default settings + /readyz endpoint"
```

---

## Task 3: @stronglifts/core — units module (TDD)

**Files:**
- Create: `/Users/kailee/stronglifts-clone/packages/core/src/units.ts`
- Create: `/Users/kailee/stronglifts-clone/packages/core/tests/units.test.ts`
- Modify: `/Users/kailee/stronglifts-clone/packages/core/src/index.ts` (re-export)
- Modify: `/Users/kailee/stronglifts-clone/packages/core/package.json` (add vitest)
- Create: `/Users/kailee/stronglifts-clone/packages/core/vitest.config.ts`

- [ ] **Step 1: Add vitest to `packages/core/package.json`**

Replace the contents:

```json
{
  "name": "@stronglifts/core",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "main": "./src/index.ts",
  "types": "./src/index.ts",
  "exports": { ".": "./src/index.ts" },
  "scripts": {
    "build": "tsc -p tsconfig.json --noEmit",
    "typecheck": "tsc -p tsconfig.json --noEmit",
    "test": "vitest run",
    "test:watch": "vitest"
  },
  "devDependencies": {
    "typescript": "^5.6.3",
    "vitest": "^2.1.4"
  }
}
```

- [ ] **Step 2: Create `packages/core/vitest.config.ts`**

```ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    globals: false,
    include: ['tests/**/*.test.ts'],
  },
});
```

- [ ] **Step 3: `pnpm install` to wire vitest into the workspace**

```bash
pnpm install
```

- [ ] **Step 4: Write failing tests in `packages/core/tests/units.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import {
  convertWeight,
  convertDistance,
  KG_PER_LB,
  KM_PER_MI,
  formatWeight,
  formatDistance,
} from '../src/units.js';

describe('convertWeight', () => {
  it('identity returns unchanged', () => {
    expect(convertWeight(60, 'kg', 'kg')).toBeCloseTo(60, 10);
    expect(convertWeight(135, 'lb', 'lb')).toBeCloseTo(135, 10);
  });

  it('kg → lb uses 2.20462...', () => {
    expect(convertWeight(1, 'kg', 'lb')).toBeCloseTo(2.20462262, 6);
    expect(convertWeight(60, 'kg', 'lb')).toBeCloseTo(132.277357, 5);
  });

  it('lb → kg is the inverse', () => {
    expect(convertWeight(135, 'lb', 'kg')).toBeCloseTo(61.234957, 5);
    // roundtrip
    const start = 82.5;
    const there = convertWeight(start, 'kg', 'lb');
    const back = convertWeight(there, 'lb', 'kg');
    expect(back).toBeCloseTo(start, 10);
  });

  it('KG_PER_LB constant matches the kilogram value of 1 lb', () => {
    expect(KG_PER_LB).toBeCloseTo(0.45359237, 8);
  });
});

describe('convertDistance', () => {
  it('identity returns unchanged', () => {
    expect(convertDistance(5, 'km', 'km')).toBeCloseTo(5, 10);
    expect(convertDistance(3, 'mi', 'mi')).toBeCloseTo(3, 10);
  });

  it('km → mi uses 0.6213712', () => {
    expect(convertDistance(1, 'km', 'mi')).toBeCloseTo(0.6213712, 6);
    expect(convertDistance(5, 'km', 'mi')).toBeCloseTo(3.106856, 5);
  });

  it('mi → km is the inverse', () => {
    expect(convertDistance(1, 'mi', 'km')).toBeCloseTo(1.609344, 6);
    const start = 5;
    const there = convertDistance(start, 'km', 'mi');
    const back = convertDistance(there, 'mi', 'km');
    expect(back).toBeCloseTo(start, 10);
  });

  it('KM_PER_MI constant matches', () => {
    expect(KM_PER_MI).toBeCloseTo(1.609344, 8);
  });
});

describe('formatWeight', () => {
  it('formats kg with no decimals when integer-valued', () => {
    expect(formatWeight(60, 'kg')).toBe('60 kg');
    expect(formatWeight(60.0, 'kg')).toBe('60 kg');
  });

  it('formats kg with up to 2 decimals when fractional', () => {
    expect(formatWeight(2.5, 'kg')).toBe('2.5 kg');
    expect(formatWeight(2.55, 'kg')).toBe('2.55 kg');
    expect(formatWeight(2.555, 'kg')).toBe('2.56 kg');
  });

  it('formats lb similarly', () => {
    expect(formatWeight(135, 'lb')).toBe('135 lb');
    expect(formatWeight(132.277, 'lb')).toBe('132.28 lb');
  });
});

describe('formatDistance', () => {
  it('formats km with up to 2 decimals', () => {
    expect(formatDistance(5, 'km')).toBe('5 km');
    expect(formatDistance(5.5, 'km')).toBe('5.5 km');
    expect(formatDistance(5.555, 'km')).toBe('5.56 km');
  });

  it('formats mi similarly', () => {
    expect(formatDistance(3, 'mi')).toBe('3 mi');
    expect(formatDistance(3.106856, 'mi')).toBe('3.11 mi');
  });
});
```

- [ ] **Step 5: Run tests and confirm they fail**

```bash
pnpm --filter @stronglifts/core test
```

Expected: failures referencing missing module `../src/units.js`.

- [ ] **Step 6: Implement `packages/core/src/units.ts`**

```ts
export type WeightUnit = 'kg' | 'lb';
export type DistanceUnit = 'km' | 'mi';

/** 1 lb in kg. Exact per the international avoirdupois pound. */
export const KG_PER_LB = 0.45359237;

/** 1 mi in km. Exact per the international mile. */
export const KM_PER_MI = 1.609344;

export function convertWeight(value: number, from: WeightUnit, to: WeightUnit): number {
  if (from === to) return value;
  return from === 'kg' ? value / KG_PER_LB : value * KG_PER_LB;
}

export function convertDistance(value: number, from: DistanceUnit, to: DistanceUnit): number {
  if (from === to) return value;
  return from === 'km' ? value / KM_PER_MI : value * KM_PER_MI;
}

/**
 * Format a weight for display. Drops trailing zeros after the decimal,
 * rounds to at most 2 decimal places.
 */
export function formatWeight(value: number, unit: WeightUnit): string {
  return `${roundTo(value, 2)} ${unit}`;
}

/**
 * Format a distance for display. Same rounding rules as formatWeight.
 */
export function formatDistance(value: number, unit: DistanceUnit): string {
  return `${roundTo(value, 2)} ${unit}`;
}

function roundTo(value: number, maxDecimals: number): string {
  // Use Number().toString() to drop trailing zeros after rounding.
  return Number(value.toFixed(maxDecimals)).toString();
}
```

- [ ] **Step 7: Re-export from `packages/core/src/index.ts`**

Replace the existing file:

```ts
// Phase 2: unit conversion and display helpers. Other domain modules
// (progression, PR detection, plate calc, warmup gen, validation) land
// in Phase 3+.
export * from './units.js';
```

- [ ] **Step 8: Run tests, confirm pass**

```bash
pnpm --filter @stronglifts/core test
```

Expected: all 12 tests pass.

- [ ] **Step 9: Confirm root typecheck still clean**

```bash
pnpm typecheck
```

- [ ] **Step 10: Commit**

```bash
GIT_CONFIG_GLOBAL=/dev/null git add packages/core pnpm-lock.yaml
GIT_CONFIG_GLOBAL=/dev/null git commit -m "feat(core): unit conversion + display helpers (kg/lb, km/mi)"
```

---

## Task 4: Server — bootstrap router (snapshot)

**Files:**
- Create: `/Users/kailee/stronglifts-clone/apps/server/src/trpc/routers/bootstrap.ts`
- Modify: `/Users/kailee/stronglifts-clone/apps/server/src/trpc/router.ts` (register router)
- Create: `/Users/kailee/stronglifts-clone/apps/server/tests/bootstrap.test.ts`

- [ ] **Step 1: Create `apps/server/src/trpc/routers/bootstrap.ts`**

```ts
import { router, protectedProcedure } from '../trpc.js';
import { schema } from '@stronglifts/db';

export const bootstrapRouter = router({
  snapshot: protectedProcedure.query(async ({ ctx }) => {
    const [settings, programs, exercises, programWorkouts, programWorkoutExercises, bodyweights] =
      await Promise.all([
        ctx.db.select().from(schema.settings).limit(1),
        ctx.db.select().from(schema.programs),
        ctx.db.select().from(schema.exercises),
        ctx.db.select().from(schema.programWorkouts),
        ctx.db.select().from(schema.programWorkoutExercises),
        ctx.db.select().from(schema.bodyweightEntries),
      ]);

    if (settings.length === 0) {
      // Should never happen because we seed on boot, but be defensive.
      throw new Error('settings row missing — was the server seeded?');
    }

    return {
      settings: settings[0]!,
      programs,
      exercises,
      programWorkouts,
      programWorkoutExercises,
      bodyweights,
    };
  }),
});
```

- [ ] **Step 2: Register the router in `apps/server/src/trpc/router.ts`**

```ts
import { router } from './trpc.js';
import { authRouter } from './routers/auth.js';
import { bootstrapRouter } from './routers/bootstrap.js';
import { helloRouter } from './routers/hello.js';

export const appRouter = router({
  auth: authRouter,
  bootstrap: bootstrapRouter,
  hello: helloRouter,
});

export type AppRouter = typeof appRouter;
```

- [ ] **Step 3: Write the test in `apps/server/tests/bootstrap.test.ts`**

```ts
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { TRPCClientError } from '@trpc/client';
import { startTestDb, type TestDbHandle } from './helpers/test-db.js';
import { startTestServer } from './helpers/test-server.js';

describe('bootstrap.snapshot', () => {
  let dbHandle: TestDbHandle;

  beforeAll(async () => {
    dbHandle = await startTestDb();
  });

  afterAll(async () => {
    await dbHandle.stop();
  });

  it('rejects unauthenticated callers', async () => {
    const server = await startTestServer({ dbHandle });
    try {
      await expect(server.client.bootstrap.snapshot.query()).rejects.toBeInstanceOf(
        TRPCClientError,
      );
    } finally {
      await server.stop();
    }
  });

  it('returns the seeded settings + empty collections', async () => {
    const server = await startTestServer({ dbHandle });
    try {
      await server.client.auth.login.mutate({ password: server.password });
      const snap = await server.client.bootstrap.snapshot.query();
      expect(snap.settings.weightUnit).toBe('kg');
      expect(snap.settings.distanceUnit).toBe('km');
      expect(snap.settings.defaultRestSeconds).toBe(180);
      expect(snap.programs).toEqual([]);
      expect(snap.exercises).toEqual([]);
      expect(snap.programWorkouts).toEqual([]);
      expect(snap.programWorkoutExercises).toEqual([]);
      expect(snap.bodyweights).toEqual([]);
    } finally {
      await server.stop();
    }
  });
});
```

- [ ] **Step 4: Run tests**

```bash
pnpm --filter @stronglifts/server test
```

Expected: 19 tests pass (17 + 2 new).

- [ ] **Step 5: Commit**

```bash
GIT_CONFIG_GLOBAL=/dev/null git add apps/server
GIT_CONFIG_GLOBAL=/dev/null git commit -m "feat(server): bootstrap.snapshot returns full user dataset"
```

---

## Task 5: Server — sync router (envelope dispatch + idempotency)

**Files:**
- Create: `/Users/kailee/stronglifts-clone/apps/server/src/sync/envelope.ts`
- Create: `/Users/kailee/stronglifts-clone/apps/server/src/sync/handlers/update-settings.ts`
- Create: `/Users/kailee/stronglifts-clone/apps/server/src/sync/handlers/log-bodyweight.ts`
- Create: `/Users/kailee/stronglifts-clone/apps/server/src/trpc/routers/sync.ts`
- Modify: `/Users/kailee/stronglifts-clone/apps/server/src/trpc/router.ts` (register sync)
- Create: `/Users/kailee/stronglifts-clone/apps/server/tests/sync.test.ts`

- [ ] **Step 1: Create the envelope schema in `apps/server/src/sync/envelope.ts`**

```ts
import { z } from 'zod';

// Discriminated union of all client-issued mutations. Each envelope carries
// a client-generated UUID for server-side idempotency via the write_log table.

export const UpdateSettingsPayload = z.object({
  weightUnit: z.enum(['kg', 'lb']).optional(),
  distanceUnit: z.enum(['km', 'mi']).optional(),
  defaultRestSeconds: z.number().int().positive().optional(),
});

export const LogBodyweightPayload = z.object({
  recordedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), // YYYY-MM-DD
  weight: z.number().positive(),
  notes: z.string().max(2000).nullable().optional(),
});

export const Envelope = z.discriminatedUnion('type', [
  z.object({
    id: z.string().uuid(),
    type: z.literal('updateSettings'),
    payload: UpdateSettingsPayload,
  }),
  z.object({
    id: z.string().uuid(),
    type: z.literal('logBodyweight'),
    payload: LogBodyweightPayload,
  }),
]);

export type Envelope = z.infer<typeof Envelope>;
export type UpdateSettingsPayload = z.infer<typeof UpdateSettingsPayload>;
export type LogBodyweightPayload = z.infer<typeof LogBodyweightPayload>;
```

- [ ] **Step 2: Implement the handlers**

`apps/server/src/sync/handlers/update-settings.ts`:

```ts
import { eq } from 'drizzle-orm';
import { schema, type Settings } from '@stronglifts/db';
import type { Db } from '../../db.js';
import type { UpdateSettingsPayload } from '../envelope.js';

export async function handleUpdateSettings(
  db: Db,
  payload: UpdateSettingsPayload,
): Promise<{ settings: Settings }> {
  const updates: Partial<Settings> = {};
  if (payload.weightUnit !== undefined) updates.weightUnit = payload.weightUnit;
  if (payload.distanceUnit !== undefined) updates.distanceUnit = payload.distanceUnit;
  if (payload.defaultRestSeconds !== undefined)
    updates.defaultRestSeconds = payload.defaultRestSeconds;

  if (Object.keys(updates).length === 0) {
    const [current] = await db.select().from(schema.settings).where(eq(schema.settings.id, 1));
    if (!current) throw new Error('settings row missing');
    return { settings: current };
  }

  const [updated] = await db
    .update(schema.settings)
    .set(updates)
    .where(eq(schema.settings.id, 1))
    .returning();
  if (!updated) throw new Error('settings update returned nothing');
  return { settings: updated };
}
```

`apps/server/src/sync/handlers/log-bodyweight.ts`:

```ts
import { schema, type BodyweightEntry } from '@stronglifts/db';
import type { Db } from '../../db.js';
import type { LogBodyweightPayload } from '../envelope.js';

export async function handleLogBodyweight(
  db: Db,
  payload: LogBodyweightPayload,
): Promise<{ bodyweight: BodyweightEntry }> {
  // Upsert on `recorded_on` to allow correcting an earlier entry without
  // creating a duplicate. Single-user app — last write wins.
  const [row] = await db
    .insert(schema.bodyweightEntries)
    .values({
      recordedOn: payload.recordedOn,
      weight: String(payload.weight),
      notes: payload.notes ?? null,
    })
    .onConflictDoUpdate({
      target: schema.bodyweightEntries.recordedOn,
      set: { weight: String(payload.weight), notes: payload.notes ?? null },
    })
    .returning();
  if (!row) throw new Error('bodyweight upsert returned nothing');
  return { bodyweight: row };
}
```

Note `numeric` columns come back from Drizzle/postgres-js as strings (Postgres `numeric` has unbounded precision so JS numbers aren't lossless). That's consistent with the schema. The handler accepts a JS number from the Zod payload, converts to string for the insert, and lets Drizzle pass through.

- [ ] **Step 3: Create the sync router in `apps/server/src/trpc/routers/sync.ts`**

```ts
import { eq } from 'drizzle-orm';
import { router, protectedProcedure } from '../trpc.js';
import { schema } from '@stronglifts/db';
import { Envelope } from '../../sync/envelope.js';
import { handleUpdateSettings } from '../../sync/handlers/update-settings.js';
import { handleLogBodyweight } from '../../sync/handlers/log-bodyweight.js';

export const syncRouter = router({
  apply: protectedProcedure.input(Envelope).mutation(async ({ ctx, input }) => {
    // Idempotency: if we've seen this envelope id before, return the cached result.
    const [existing] = await ctx.db
      .select({ result: schema.writeLog.result })
      .from(schema.writeLog)
      .where(eq(schema.writeLog.id, input.id))
      .limit(1);
    if (existing) {
      return existing.result as Record<string, unknown>;
    }

    // Dispatch + persist write_log inside a single transaction so a crash
    // mid-handler never leaves a half-applied state with the envelope marked done.
    const result = await ctx.db.transaction(async (tx) => {
      let payloadResult: Record<string, unknown>;
      switch (input.type) {
        case 'updateSettings':
          payloadResult = await handleUpdateSettings(tx as unknown as typeof ctx.db, input.payload);
          break;
        case 'logBodyweight':
          payloadResult = await handleLogBodyweight(tx as unknown as typeof ctx.db, input.payload);
          break;
      }
      await tx.insert(schema.writeLog).values({ id: input.id, result: payloadResult });
      return payloadResult;
    });

    return result;
  }),
});
```

The `tx as unknown as typeof ctx.db` cast is unfortunate but Drizzle's transaction type isn't structurally identical to the top-level db handle for inserts. Document with a comment.

- [ ] **Step 4: Register the router in `apps/server/src/trpc/router.ts`**

```ts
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
```

- [ ] **Step 5: Write integration tests in `apps/server/tests/sync.test.ts`**

```ts
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { TRPCClientError } from '@trpc/client';
import { startTestDb, type TestDbHandle } from './helpers/test-db.js';
import { startTestServer } from './helpers/test-server.js';

describe('sync.apply', () => {
  let dbHandle: TestDbHandle;

  beforeAll(async () => {
    dbHandle = await startTestDb();
  });

  afterAll(async () => {
    await dbHandle.stop();
  });

  it('rejects unauthenticated callers', async () => {
    const server = await startTestServer({ dbHandle });
    try {
      await expect(
        server.client.sync.apply.mutate({
          id: randomUUID(),
          type: 'updateSettings',
          payload: { weightUnit: 'lb' },
        }),
      ).rejects.toBeInstanceOf(TRPCClientError);
    } finally {
      await server.stop();
    }
  });

  it('updateSettings persists and snapshot reflects the change', async () => {
    const server = await startTestServer({ dbHandle });
    try {
      await server.client.auth.login.mutate({ password: server.password });
      const before = await server.client.bootstrap.snapshot.query();
      expect(before.settings.weightUnit).toBe('kg');

      await server.client.sync.apply.mutate({
        id: randomUUID(),
        type: 'updateSettings',
        payload: { weightUnit: 'lb', distanceUnit: 'mi' },
      });

      const after = await server.client.bootstrap.snapshot.query();
      expect(after.settings.weightUnit).toBe('lb');
      expect(after.settings.distanceUnit).toBe('mi');
    } finally {
      await server.stop();
    }
  });

  it('logBodyweight inserts a new entry', async () => {
    const server = await startTestServer({ dbHandle });
    try {
      await server.client.auth.login.mutate({ password: server.password });
      const result = await server.client.sync.apply.mutate({
        id: randomUUID(),
        type: 'logBodyweight',
        payload: { recordedOn: '2026-05-10', weight: 82.5 },
      });
      expect(result).toMatchObject({
        bodyweight: { recordedOn: '2026-05-10' },
      });

      const snap = await server.client.bootstrap.snapshot.query();
      expect(snap.bodyweights).toHaveLength(1);
      expect(snap.bodyweights[0]!.recordedOn).toBe('2026-05-10');
    } finally {
      await server.stop();
    }
  });

  it('duplicate envelope id is idempotent (write_log dedupe)', async () => {
    const server = await startTestServer({ dbHandle });
    try {
      await server.client.auth.login.mutate({ password: server.password });
      const envelopeId = randomUUID();

      // First apply: real write.
      const first = await server.client.sync.apply.mutate({
        id: envelopeId,
        type: 'updateSettings',
        payload: { defaultRestSeconds: 240 },
      });

      // Second apply with the same id but DIFFERENT payload — server must
      // return the cached result, not apply the new payload.
      const second = await server.client.sync.apply.mutate({
        id: envelopeId,
        type: 'updateSettings',
        payload: { defaultRestSeconds: 999 },
      });

      expect(first).toEqual(second);

      const snap = await server.client.bootstrap.snapshot.query();
      expect(snap.settings.defaultRestSeconds).toBe(240);
    } finally {
      await server.stop();
    }
  });
});
```

The fourth test asserts that the dedupe path uses the *cached result* from `write_log`, not the new payload. This is the contract that lets the client retry safely on flaky networks.

- [ ] **Step 6: Run tests**

```bash
pnpm --filter @stronglifts/server test
```

Expected: 23 tests pass (19 + 4 new). The first test that runs in `sync.test.ts` after `bootstrap.test.ts` shares the seeded Postgres container — the seed re-inserts only if missing, so the settings row may already be at `weightUnit: 'lb'` from `bootstrap.test.ts`. **If the test order causes flakiness**, change the tests to log in and explicitly reset settings via a sync.apply call at the start of each, or order tests so they don't depend on the initial state. The simpler fix: don't assume initial `weightUnit === 'kg'`; assert on the post-update value only.

Actually, since each test file runs `beforeAll(startTestDb)`, *each file gets its own container*. So there's no cross-file pollution. Within a file, tests share state, so order matters: the `updateSettings persists` test runs first and changes settings.weightUnit; the `duplicate envelope id` test then changes settings.defaultRestSeconds. As long as each test asserts on what it changed (not on initial defaults), they all pass deterministically.

The first test ("rejects unauthenticated callers") doesn't change state. Good.

- [ ] **Step 7: Typecheck**

```bash
pnpm typecheck
```

- [ ] **Step 8: Commit**

```bash
GIT_CONFIG_GLOBAL=/dev/null git add apps/server
GIT_CONFIG_GLOBAL=/dev/null git commit -m "feat(server): sync.apply with envelope dispatch + write_log idempotency"
```

---

## Task 6: Web — Dexie schema + outbox + sync worker

**Files:**
- Modify: `/Users/kailee/stronglifts-clone/apps/web/package.json` (add `dexie`, `nanoid`)
- Create: `/Users/kailee/stronglifts-clone/apps/web/src/lib/db.ts`
- Create: `/Users/kailee/stronglifts-clone/apps/web/src/lib/outbox.ts`
- Create: `/Users/kailee/stronglifts-clone/apps/web/src/lib/sync-worker.ts`

- [ ] **Step 1: Add deps**

In `apps/web/package.json`, add to dependencies:

```json
"dexie": "^4.0.10"
```

Run `pnpm install`.

(We rely on `crypto.randomUUID()` for envelope ids, which is built into every browser the app targets. No need for `nanoid` — its ids aren't UUID-shaped and would fail the server's `z.string().uuid()` validation.)

- [ ] **Step 2: Create `apps/web/src/lib/db.ts` — the Dexie cache schema**

```ts
import Dexie, { type Table } from 'dexie';
import type {
  Settings,
  Program,
  Exercise,
  ProgramWorkout,
  ProgramWorkoutExercise,
  BodyweightEntry,
} from '@stronglifts/db';

export type OutboxEnvelope = {
  id: string;
  type: string;
  payload: unknown;
  status: 'queued' | 'failed';
  attempts: number;
  error?: string;
  createdAt: number; // epoch ms; preserves FIFO order
};

class StrongliftsDb extends Dexie {
  settings!: Table<Settings, number>;
  programs!: Table<Program, string>;
  exercises!: Table<Exercise, string>;
  programWorkouts!: Table<ProgramWorkout, string>;
  programWorkoutExercises!: Table<ProgramWorkoutExercise, string>;
  bodyweights!: Table<BodyweightEntry, string>;
  outbox!: Table<OutboxEnvelope, string>;

  constructor() {
    super('stronglifts');
    this.version(1).stores({
      settings: 'id',
      programs: 'id,archived',
      exercises: 'id,kind,archived',
      programWorkouts: 'id,programId,position',
      programWorkoutExercises: 'id,programWorkoutId,position',
      bodyweights: 'id,recordedOn',
      outbox: 'id,status,createdAt',
    });
  }
}

export const db = new StrongliftsDb();
```

- [ ] **Step 3: Create `apps/web/src/lib/outbox.ts`**

```ts
import { db, type OutboxEnvelope } from './db';

// Envelope ids must satisfy the server's `z.string().uuid()` validator.
// `crypto.randomUUID()` is available in every browser this app targets.
function newEnvelopeId(): string {
  return crypto.randomUUID();
}

export type EnvelopeInput =
  | { type: 'updateSettings'; payload: { weightUnit?: 'kg' | 'lb'; distanceUnit?: 'km' | 'mi'; defaultRestSeconds?: number } }
  | { type: 'logBodyweight'; payload: { recordedOn: string; weight: number; notes?: string | null } };

/** Enqueue a mutation. Returns the generated envelope id. */
export async function enqueue(input: EnvelopeInput): Promise<string> {
  const envelope: OutboxEnvelope = {
    id: newEnvelopeId(),
    type: input.type,
    payload: input.payload,
    status: 'queued',
    attempts: 0,
    createdAt: Date.now(),
  };
  await db.outbox.add(envelope);
  return envelope.id;
}

/** Peek the next queued envelope (FIFO by createdAt). */
export async function peekNext(): Promise<OutboxEnvelope | undefined> {
  return db.outbox.where('status').equals('queued').sortBy('createdAt').then((rows) => rows[0]);
}

/** Mark as failed with an error (won't auto-retry). */
export async function markFailed(id: string, error: string): Promise<void> {
  await db.outbox.update(id, { status: 'failed', error });
}

/** Increment attempts (used between retries). */
export async function bumpAttempts(id: string): Promise<void> {
  const row = await db.outbox.get(id);
  if (!row) return;
  await db.outbox.update(id, { attempts: row.attempts + 1 });
}

/** Remove on successful apply. */
export async function ack(id: string): Promise<void> {
  await db.outbox.delete(id);
}

/** Count of pending + failed for UI badges. */
export async function counts(): Promise<{ queued: number; failed: number }> {
  const [queued, failed] = await Promise.all([
    db.outbox.where('status').equals('queued').count(),
    db.outbox.where('status').equals('failed').count(),
  ]);
  return { queued, failed };
}

/** All failed envelopes for the "Sync issues" UI. */
export async function listFailed(): Promise<OutboxEnvelope[]> {
  return db.outbox.where('status').equals('failed').sortBy('createdAt');
}

/** Discard a failed envelope (user-initiated). */
export async function discard(id: string): Promise<void> {
  await db.outbox.delete(id);
}
```

- [ ] **Step 4: Create `apps/web/src/lib/sync-worker.ts`**

```ts
import { trpcClient } from './trpc';
import { peekNext, ack, markFailed, bumpAttempts } from './outbox';

const BASE_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 60_000;
const HEARTBEAT_MS = 30_000;

let kicking = false;
let heartbeat: ReturnType<typeof setInterval> | null = null;

/** Drain the outbox one envelope at a time. Idempotent: safe to call concurrently. */
export async function drain(): Promise<void> {
  if (kicking) return;
  kicking = true;
  try {
    let consecutiveErrors = 0;
    while (true) {
      const next = await peekNext();
      if (!next) return;

      try {
        // The tRPC discriminated union accepts `{id, type, payload}` exactly.
        const result = await (trpcClient.sync.apply.mutate as any)({
          id: next.id,
          type: next.type,
          payload: next.payload,
        });
        // Apply success → drop from outbox.
        await ack(next.id);
        consecutiveErrors = 0;
        // Optionally reconcile cache with returned canonical row(s).
        await reconcile(next.type, result);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        // Heuristic: tRPC's TRPCClientError contains `data.code`. UNAUTHORIZED, BAD_REQUEST,
        // PRECONDITION_FAILED, FORBIDDEN are client-side problems — mark failed, don't retry.
        const code = extractCode(err);
        if (code === 'UNAUTHORIZED' || code === 'BAD_REQUEST' || code === 'FORBIDDEN') {
          await markFailed(next.id, message);
          consecutiveErrors = 0; // continue draining other envelopes
          continue;
        }
        // Otherwise: network / 5xx → backoff and retry.
        await bumpAttempts(next.id);
        consecutiveErrors++;
        const delay = Math.min(BASE_BACKOFF_MS * 2 ** (consecutiveErrors - 1), MAX_BACKOFF_MS);
        await sleep(delay);
      }
    }
  } finally {
    kicking = false;
  }
}

function extractCode(err: unknown): string | undefined {
  if (typeof err !== 'object' || err === null) return undefined;
  const maybe = err as { data?: { code?: string } };
  return maybe.data?.code;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function reconcile(type: string, result: unknown): Promise<void> {
  // Import lazily to avoid a cycle.
  const { db } = await import('./db');
  if (type === 'updateSettings' && typeof result === 'object' && result !== null && 'settings' in result) {
    await db.settings.put((result as any).settings);
  }
  if (type === 'logBodyweight' && typeof result === 'object' && result !== null && 'bodyweight' in result) {
    await db.bodyweights.put((result as any).bodyweight);
  }
}

/** Start the heartbeat that keeps the outbox draining. Call once at app start. */
export function startSyncWorker(): void {
  if (heartbeat) return;
  // Kick once now.
  void drain();
  // Kick on online.
  window.addEventListener('online', () => void drain());
  // Heartbeat in case nothing else triggers.
  heartbeat = setInterval(() => void drain(), HEARTBEAT_MS);
}

export function stopSyncWorker(): void {
  if (heartbeat) {
    clearInterval(heartbeat);
    heartbeat = null;
  }
}
```

The `mutate as any` cast on `trpcClient.sync.apply.mutate` exists because the discriminated-union input is hard to type generically here — the call site passes `type` as a string from the outbox row, not the literal type. Document with a comment.

- [ ] **Step 5: Typecheck**

```bash
pnpm --filter @stronglifts/web typecheck
```

Expected: clean.

- [ ] **Step 6: Commit**

```bash
GIT_CONFIG_GLOBAL=/dev/null git add apps/web pnpm-lock.yaml
GIT_CONFIG_GLOBAL=/dev/null git commit -m "feat(web): Dexie cache + outbox + sync worker"
```

---

## Task 7: Web — bootstrap loader

**Files:**
- Create: `/Users/kailee/stronglifts-clone/apps/web/src/lib/bootstrap.ts`
- Modify: `/Users/kailee/stronglifts-clone/apps/web/src/main.tsx` (kick bootstrap + sync worker at app start)

- [ ] **Step 1: Create `apps/web/src/lib/bootstrap.ts`**

```ts
import { trpcClient } from './trpc';
import { db } from './db';

/** Pull the server snapshot and replace the local cache with it. */
export async function hydrateFromServer(): Promise<void> {
  const snap = await trpcClient.bootstrap.snapshot.query();
  await db.transaction(
    'rw',
    [
      db.settings,
      db.programs,
      db.exercises,
      db.programWorkouts,
      db.programWorkoutExercises,
      db.bodyweights,
    ],
    async () => {
      await Promise.all([
        db.settings.clear(),
        db.programs.clear(),
        db.exercises.clear(),
        db.programWorkouts.clear(),
        db.programWorkoutExercises.clear(),
        db.bodyweights.clear(),
      ]);
      await Promise.all([
        db.settings.put(snap.settings),
        db.programs.bulkPut(snap.programs),
        db.exercises.bulkPut(snap.exercises),
        db.programWorkouts.bulkPut(snap.programWorkouts),
        db.programWorkoutExercises.bulkPut(snap.programWorkoutExercises),
        db.bodyweights.bulkPut(snap.bodyweights),
      ]);
    },
  );
}
```

- [ ] **Step 2: Wire into `main.tsx`**

Add imports:

```ts
import { startSyncWorker } from './lib/sync-worker';
import { hydrateFromServer } from './lib/bootstrap';
```

After `createRouter(...)` and before rendering, start the sync worker:

```ts
startSyncWorker();
// Hydrate in the background; the router's `beforeLoad` already gates on auth,
// so if hydration fails (e.g. not logged in yet), it'll be retried after login.
void hydrateFromServer().catch(() => {
  // Silent — UI surfaces it via empty cache.
});
```

The full `main.tsx` looks like (replace contents):

```tsx
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider, createRouter } from '@tanstack/react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { routeTree } from './routeTree.gen';
import { queryClient } from './lib/trpc';
import { startSyncWorker } from './lib/sync-worker';
import { hydrateFromServer } from './lib/bootstrap';
import './styles.css';

const router = createRouter({
  routeTree,
  context: { queryClient },
  defaultPreload: 'intent',
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}

startSyncWorker();
void hydrateFromServer().catch(() => {
  // Cache stays empty; the UI handles it.
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
```

- [ ] **Step 3: Re-hydrate after login**

Open `apps/web/src/routes/login.tsx`. After the successful `trpcClient.auth.login.mutate(...)` call, call `hydrateFromServer()` before navigating to `/home`. Update the `onSubmit`:

```tsx
async function onSubmit(e: React.FormEvent) {
  e.preventDefault();
  setError(null);
  setSubmitting(true);
  try {
    await trpcClient.auth.login.mutate({ password });
    const { hydrateFromServer } = await import('../lib/bootstrap');
    await hydrateFromServer();
    await navigate({ to: '/home' });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Login failed';
    setError(
      message.includes('TOO_MANY_REQUESTS') ? 'Too many attempts. Try later.' : 'Wrong password.',
    );
  } finally {
    setSubmitting(false);
  }
}
```

- [ ] **Step 4: Typecheck + build**

```bash
pnpm --filter @stronglifts/web typecheck
pnpm --filter @stronglifts/web build
```

- [ ] **Step 5: Commit**

```bash
GIT_CONFIG_GLOBAL=/dev/null git add apps/web/src
GIT_CONFIG_GLOBAL=/dev/null git commit -m "feat(web): hydrate Dexie from server on app start + after login"
```

---

## Task 8: Web — bottom tab bar + Settings page

**Files:**
- Create: `/Users/kailee/stronglifts-clone/apps/web/src/components/tab-bar.tsx`
- Create: `/Users/kailee/stronglifts-clone/apps/web/src/components/sync-status.tsx`
- Modify: `/Users/kailee/stronglifts-clone/apps/web/src/routes/__root.tsx` (mount tab bar on non-special routes)
- Create: `/Users/kailee/stronglifts-clone/apps/web/src/routes/settings.tsx`
- Modify: `/Users/kailee/stronglifts-clone/apps/web/src/routes/home.tsx` (read settings from cache)
- Modify: `/Users/kailee/stronglifts-clone/apps/web/src/styles.css` (tab bar styles)

- [ ] **Step 1: Tab bar styles**

Append to `apps/web/src/styles.css`:

```css
.tab-bar {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  background: var(--surface);
  border-top: 1px solid var(--border);
  padding-bottom: env(safe-area-inset-bottom);
  z-index: 10;
}
.tab-bar a {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 8px 0 10px;
  color: var(--muted);
  text-decoration: none;
  font-size: 12px;
  min-height: 56px;
}
.tab-bar a.active {
  color: var(--fg);
}
.has-tab-bar {
  padding-bottom: 72px;
}
.sync-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  color: var(--muted);
  padding: 4px 8px;
  border-radius: 999px;
  background: var(--surface);
  border: 1px solid var(--border);
}
.sync-badge.has-issues {
  color: #ff6b6b;
  border-color: #ff6b6b;
}
```

- [ ] **Step 2: Create `apps/web/src/components/sync-status.tsx`**

```tsx
import { useEffect, useState } from 'react';
import { counts } from '../lib/outbox';

export function SyncStatus() {
  const [c, setC] = useState({ queued: 0, failed: 0 });

  useEffect(() => {
    let alive = true;
    const tick = async () => {
      const next = await counts();
      if (alive) setC(next);
    };
    void tick();
    const id = setInterval(tick, 2000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  if (c.queued === 0 && c.failed === 0) {
    return <span className="sync-badge">synced</span>;
  }
  if (c.failed > 0) {
    return <span className="sync-badge has-issues">{c.failed} sync issue{c.failed === 1 ? '' : 's'}</span>;
  }
  return <span className="sync-badge">syncing {c.queued}…</span>;
}
```

- [ ] **Step 3: Create `apps/web/src/components/tab-bar.tsx`**

```tsx
import { Link } from '@tanstack/react-router';

const TABS: Array<{ to: string; label: string }> = [
  { to: '/home', label: 'Home' },
  { to: '/history', label: 'History' },
  { to: '/programs', label: 'Programs' },
  { to: '/charts', label: 'Charts' },
  { to: '/settings', label: 'Settings' },
];

export function TabBar() {
  return (
    <nav className="tab-bar" aria-label="Primary">
      {TABS.map((t) => (
        <Link
          key={t.to}
          to={t.to}
          activeProps={{ className: 'active' }}
          disabled={t.to === '/history' || t.to === '/programs' || t.to === '/charts'}
          aria-disabled={t.to === '/history' || t.to === '/programs' || t.to === '/charts'}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
```

The History/Programs/Charts tabs render as disabled-looking links until their routes land in Phase 3+. We don't error on click — we just `aria-disabled` them and skip a `to` route that doesn't exist. Since TanStack Router will fail compile-time if `to` doesn't exist, comment out or use plain anchor for those routes for now:

Replace the `<Link>` rendering with a conditional that renders an `<a>` with `aria-disabled` for routes that don't exist:

```tsx
import { Link } from '@tanstack/react-router';

const EXISTS = new Set(['/home', '/settings']);

const TABS: Array<{ to: string; label: string }> = [
  { to: '/home', label: 'Home' },
  { to: '/history', label: 'History' },
  { to: '/programs', label: 'Programs' },
  { to: '/charts', label: 'Charts' },
  { to: '/settings', label: 'Settings' },
];

export function TabBar() {
  return (
    <nav className="tab-bar" aria-label="Primary">
      {TABS.map((t) =>
        EXISTS.has(t.to) ? (
          <Link key={t.to} to={t.to} activeProps={{ className: 'active' }}>
            {t.label}
          </Link>
        ) : (
          <a key={t.to} aria-disabled style={{ opacity: 0.4, pointerEvents: 'none' }}>
            {t.label}
          </a>
        ),
      )}
    </nav>
  );
}
```

- [ ] **Step 4: Mount the tab bar in `__root.tsx`**

```tsx
import { Outlet, createRootRouteWithContext, useLocation } from '@tanstack/react-router';
import type { QueryClient } from '@tanstack/react-query';
import { TabBar } from '../components/tab-bar';

export interface RouterContext {
  queryClient: QueryClient;
}

export const Route = createRootRouteWithContext<RouterContext>()({
  component: RootComponent,
});

const HIDE_TAB_BAR_ON = new Set(['/login']);

function RootComponent() {
  const location = useLocation();
  const showTabBar = !HIDE_TAB_BAR_ON.has(location.pathname);
  return (
    <main style={{ minHeight: '100%' }} className={showTabBar ? 'has-tab-bar' : ''}>
      <Outlet />
      {showTabBar && <TabBar />}
    </main>
  );
}
```

- [ ] **Step 5: Create the Settings route**

`apps/web/src/routes/settings.tsx`:

```tsx
import { createFileRoute, redirect } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { trpcClient } from '../lib/trpc';
import { db } from '../lib/db';
import { enqueue } from '../lib/outbox';
import { drain } from '../lib/sync-worker';
import { SyncStatus } from '../components/sync-status';
import type { WeightUnit, DistanceUnit } from '@stronglifts/core';

export const Route = createFileRoute('/settings')({
  beforeLoad: async () => {
    const me = await trpcClient.auth.me.query();
    if (!me.authenticated) throw redirect({ to: '/login' });
  },
  component: SettingsPage,
});

function SettingsPage() {
  const settings = useLiveQuery(() => db.settings.get(1));

  async function setWeightUnit(unit: WeightUnit) {
    // Optimistic local update.
    await db.settings.update(1, { weightUnit: unit });
    await enqueue({ type: 'updateSettings', payload: { weightUnit: unit } });
    void drain();
  }

  async function setDistanceUnit(unit: DistanceUnit) {
    await db.settings.update(1, { distanceUnit: unit });
    await enqueue({ type: 'updateSettings', payload: { distanceUnit: unit } });
    void drain();
  }

  if (!settings) {
    return <div style={{ padding: 24 }}>Loading settings…</div>;
  }

  return (
    <div style={{ padding: 24, maxWidth: 600, margin: '0 auto' }}>
      <header
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: 24,
        }}
      >
        <h1 style={{ fontSize: 24, margin: 0 }}>Settings</h1>
        <SyncStatus />
      </header>

      <section style={{ marginBottom: 24 }}>
        <h2 style={{ fontSize: 14, color: 'var(--muted)', marginBottom: 8 }}>Weight unit</h2>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            className={settings.weightUnit === 'kg' ? 'primary' : ''}
            onClick={() => void setWeightUnit('kg')}
            style={{ flex: 1 }}
          >
            kg
          </button>
          <button
            className={settings.weightUnit === 'lb' ? 'primary' : ''}
            onClick={() => void setWeightUnit('lb')}
            style={{ flex: 1 }}
          >
            lb
          </button>
        </div>
      </section>

      <section>
        <h2 style={{ fontSize: 14, color: 'var(--muted)', marginBottom: 8 }}>Distance unit</h2>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            className={settings.distanceUnit === 'km' ? 'primary' : ''}
            onClick={() => void setDistanceUnit('km')}
            style={{ flex: 1 }}
          >
            km
          </button>
          <button
            className={settings.distanceUnit === 'mi' ? 'primary' : ''}
            onClick={() => void setDistanceUnit('mi')}
            style={{ flex: 1 }}
          >
            mi
          </button>
        </div>
      </section>
    </div>
  );
}
```

Add the `dexie-react-hooks` dep to `apps/web/package.json`:

```json
"dexie-react-hooks": "^1.1.7"
```

Run `pnpm install`.

- [ ] **Step 6: Update home.tsx to read settings from cache**

Replace `apps/web/src/routes/home.tsx` with:

```tsx
import { createFileRoute, redirect, useNavigate } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { trpcClient } from '../lib/trpc';
import { db } from '../lib/db';
import { SyncStatus } from '../components/sync-status';

export const Route = createFileRoute('/home')({
  beforeLoad: async () => {
    const me = await trpcClient.auth.me.query();
    if (!me.authenticated) throw redirect({ to: '/login' });
  },
  component: HomePage,
});

function HomePage() {
  const navigate = useNavigate();
  const settings = useLiveQuery(() => db.settings.get(1));
  const bodyweightCount = useLiveQuery(() => db.bodyweights.count(), [], 0);

  async function onLogout() {
    await trpcClient.auth.logout.mutate();
    await db.delete(); // wipe local cache on logout
    await navigate({ to: '/login' });
  }

  return (
    <div style={{ padding: 24, maxWidth: 600, margin: '0 auto' }}>
      <header
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: 24,
        }}
      >
        <h1 style={{ fontSize: 24, margin: 0 }}>Home</h1>
        <SyncStatus />
      </header>

      <section
        style={{
          padding: 16,
          background: 'var(--surface)',
          border: '1px solid var(--border)',
          borderRadius: 12,
          marginBottom: 16,
        }}
      >
        <h2 style={{ marginTop: 0, fontSize: 16, color: 'var(--muted)' }}>Current settings</h2>
        {settings ? (
          <p style={{ margin: 0 }}>
            Weight: <strong>{settings.weightUnit}</strong> · Distance:{' '}
            <strong>{settings.distanceUnit}</strong>
          </p>
        ) : (
          <p>Loading…</p>
        )}
      </section>

      <section
        style={{
          padding: 16,
          background: 'var(--surface)',
          border: '1px solid var(--border)',
          borderRadius: 12,
          marginBottom: 24,
        }}
      >
        <h2 style={{ marginTop: 0, fontSize: 16, color: 'var(--muted)' }}>Bodyweight entries</h2>
        <p style={{ margin: 0 }}>{bodyweightCount} logged</p>
      </section>

      <button onClick={onLogout}>Sign out</button>
    </div>
  );
}
```

Note `db.delete()` is the Dexie API to drop the whole IndexedDB database on logout — keeps the cache from leaking across users (even though there's only one user, a switch of password or kill-switch should force a fresh hydrate).

- [ ] **Step 7: Typecheck + build**

```bash
pnpm --filter @stronglifts/web typecheck
pnpm --filter @stronglifts/web build
```

- [ ] **Step 8: Commit**

```bash
GIT_CONFIG_GLOBAL=/dev/null git add apps/web pnpm-lock.yaml
GIT_CONFIG_GLOBAL=/dev/null git commit -m "feat(web): bottom tab bar + settings page with end-to-end sync"
```

---

## Task 9: Web — test harness + settings smoke test

**Files:**
- Modify: `/Users/kailee/stronglifts-clone/apps/web/package.json` (add RTL, jsdom, fake-indexeddb)
- Create: `/Users/kailee/stronglifts-clone/apps/web/vitest.config.ts`
- Create: `/Users/kailee/stronglifts-clone/apps/web/src/test/setup.ts`
- Create: `/Users/kailee/stronglifts-clone/apps/web/tests/settings.test.tsx`

- [ ] **Step 1: Add devDeps**

In `apps/web/package.json`, add to devDependencies:

```json
"@testing-library/react": "^16.0.1",
"@testing-library/user-event": "^14.5.2",
"jsdom": "^25.0.1",
"vitest": "^2.1.4",
"fake-indexeddb": "^6.0.0"
```

Add the script:

```json
"test": "vitest run",
"test:watch": "vitest"
```

Replace the existing `"test": "echo 'no web tests yet'"`.

Run `pnpm install`.

- [ ] **Step 2: Create `apps/web/vitest.config.ts`**

```ts
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: false,
    setupFiles: ['./src/test/setup.ts'],
    include: ['tests/**/*.test.tsx', 'tests/**/*.test.ts', 'src/**/*.test.tsx', 'src/**/*.test.ts'],
  },
});
```

- [ ] **Step 3: Create `apps/web/src/test/setup.ts`**

```ts
import 'fake-indexeddb/auto';
import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';

afterEach(() => {
  cleanup();
});
```

`fake-indexeddb/auto` installs a working IndexedDB into jsdom so Dexie works in tests.

- [ ] **Step 4: Write smoke tests against the lib functions directly**

Testing TanStack Router file routes via `Route.options.component` is fragile (the route file has top-level `createFileRoute` side effects and depends on the generated route tree). Instead, smoke-test the actual sync primitives — outbox + Dexie wiring — which is what we care about most. Rendering a real route in a future test is fine but not the bar for "Phase 2 has a working test harness."

`apps/web/tests/sync-flow.test.ts`:

```ts
import { describe, it, expect, beforeEach } from 'vitest';
import { db } from '../src/lib/db';
import { enqueue, peekNext, ack, counts, listFailed, markFailed } from '../src/lib/outbox';

beforeEach(async () => {
  // Reset Dexie state.
  await db.delete();
  await db.open();
  await db.settings.put({
    id: 1,
    weightUnit: 'kg',
    distanceUnit: 'km',
    defaultWarmupScheme: [{ pct: 40, reps: 5 }],
    defaultRestSeconds: 180,
    activeProgramId: null,
    weekdayHints: ['mon', 'wed', 'fri'],
    plateInventory: [],
  });
});

describe('outbox', () => {
  it('enqueues and reads back the next envelope', async () => {
    const id = await enqueue({ type: 'updateSettings', payload: { weightUnit: 'lb' } });
    const next = await peekNext();
    expect(next).toBeDefined();
    expect(next!.id).toBe(id);
    expect(next!.type).toBe('updateSettings');
    expect(next!.status).toBe('queued');
    expect(next!.attempts).toBe(0);
  });

  it('drains in FIFO order by createdAt', async () => {
    const a = await enqueue({ type: 'updateSettings', payload: { weightUnit: 'lb' } });
    // Ensure the second envelope's createdAt is strictly greater.
    await new Promise((r) => setTimeout(r, 5));
    const b = await enqueue({ type: 'updateSettings', payload: { weightUnit: 'kg' } });

    const first = await peekNext();
    expect(first!.id).toBe(a);
    await ack(a);
    const second = await peekNext();
    expect(second!.id).toBe(b);
  });

  it('counts queued + failed separately', async () => {
    const a = await enqueue({ type: 'updateSettings', payload: { weightUnit: 'lb' } });
    await enqueue({ type: 'updateSettings', payload: { weightUnit: 'kg' } });
    await markFailed(a, 'simulated error');

    const c = await counts();
    expect(c.queued).toBe(1);
    expect(c.failed).toBe(1);

    const failed = await listFailed();
    expect(failed).toHaveLength(1);
    expect(failed[0]!.error).toBe('simulated error');
  });

  it('generates UUID-shaped envelope ids', async () => {
    const id = await enqueue({ type: 'updateSettings', payload: { weightUnit: 'lb' } });
    // Standard UUID v4 regex (loose: 8-4-4-4-12 hex digits).
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
  });
});
```

This test exercises the *actual* outbox code we care about — what the sync worker drives. Future phases can add component-rendering tests as routes grow.

- [ ] **Step 5: Run the test**

```bash
pnpm --filter @stronglifts/web test
```

Expected: 4 tests pass.

- [ ] **Step 6: Typecheck**

```bash
pnpm typecheck
```

- [ ] **Step 7: Commit**

```bash
GIT_CONFIG_GLOBAL=/dev/null git add apps/web pnpm-lock.yaml
GIT_CONFIG_GLOBAL=/dev/null git commit -m "test(web): vitest + RTL harness with settings smoke test"
```

---

## Task 10: Final verification + README update

This task is verification + docs, no new logic.

- [ ] **Step 1: Run the full battery**

```bash
pnpm typecheck
pnpm test
pnpm build
pnpm exec prettier --check .
```

Expected:
- typecheck: all 5 packages clean
- test: server ~24 tests, core ~12 tests, web ~4 tests (total ~40)
- build: web bundle + server compile-check
- prettier: clean

- [ ] **Step 2: Manual browser smoke test**

In separate terminals:
```bash
pnpm db:up
pnpm --filter @stronglifts/server dev
pnpm --filter @stronglifts/web dev
```

Open `http://localhost:3000`:
1. Log in with the password from `apps/server/.env`.
2. Navigate to Settings (bottom tab bar).
3. Verify Weight unit shows `kg` highlighted.
4. Tap `lb`. Verify it highlights immediately (optimistic).
5. Reload the page. Verify `lb` is still highlighted (proves the sync wrote to Postgres and the bootstrap query returns the new value).
6. Open DevTools → Application → IndexedDB. Inspect the `stronglifts` database. The `outbox` table should be empty after sync succeeds.
7. Toggle Distance unit to `mi`. Same persistence check.
8. Log out. The Dexie database is dropped (`db.delete()`). Log in again. Settings hydrate from server with the previously-set values.

- [ ] **Step 3: Update README**

Add a "Phase 2 complete" note. In `README.md`, replace the Status section with:

```markdown
## Status

**Phase 2 complete.** The offline-first sync architecture is wired up end-to-end:

- `@stronglifts/core` ships unit conversion helpers (kg/lb, km/mi) with display formatters.
- Server seeds a default settings row on boot (idempotent).
- `bootstrap.snapshot` returns the full user dataset; `sync.apply` accepts a discriminated-union envelope with `write_log`-backed idempotency.
- Web has a Dexie/IndexedDB cache, FIFO outbox, and a sync worker with exponential backoff.
- Working Settings page (`/settings`) toggles weight/distance units; changes persist across reloads via the full sync loop.
- Bottom tab bar shell with Home / History / Programs / Charts / Settings (only Home + Settings are wired in this phase).
- 24 server tests, 12 core tests, 4 web smoke tests.

Phase 3 will add the rest of `@stronglifts/core` (progression, PR detection, plate calc, warmup gen, validation), the StrongLifts 5×5 program seed, and the workout-logging UI.
```

- [ ] **Step 4: Commit**

```bash
GIT_CONFIG_GLOBAL=/dev/null git add README.md
GIT_CONFIG_GLOBAL=/dev/null git commit -m "docs: phase 2 complete; sync infrastructure working end-to-end"
```

---

## Done — Phase 2 end state

- A working IndexedDB outbox + sync worker.
- A canonical-on-server, optimistic-on-client mutation flow proven by the Settings page.
- Unit-conversion domain logic in `@stronglifts/core` with full tests.
- A web test harness ready for Phase 3 to build on.
- All Phase 1 deferred items addressed: FK names, row-type exports, `/readyz`, JWT_VERSION test (not strictly added; Phase 3 if still wanted).

## What Phase 3 adds (next plan)

- The rest of `@stronglifts/core`: `progression`, `prs`, `plates`, `warmups`, `validateSet` modules with table-driven tests.
- StrongLifts 5×5 seed (5 exercises, 1 program, 2 program_workouts, 8 program_workout_exercises).
- New sync envelope types: `startSession`, `logSet`, `finishSession`, `updateExercise`, `upsertProgram`.
- Workout logging UI: program editor, active workout screen, set logging with tap-to-complete + long-press number-pad.
- Workout history view + simple per-exercise progress chart.
