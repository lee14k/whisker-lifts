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
