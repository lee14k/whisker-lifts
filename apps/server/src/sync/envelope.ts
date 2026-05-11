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
