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
