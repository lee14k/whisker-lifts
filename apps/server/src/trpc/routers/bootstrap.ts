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
