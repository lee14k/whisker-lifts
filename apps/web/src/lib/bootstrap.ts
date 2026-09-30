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
