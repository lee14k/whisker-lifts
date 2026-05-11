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
