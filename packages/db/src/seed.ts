import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as schema from './schema.js';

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
