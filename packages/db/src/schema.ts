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

export const programs = pgTable('programs', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  archived: boolean('archived').notNull().default(false),
});

export const settings = pgTable(
  'settings',
  {
    id: integer('id').primaryKey().default(1),
    weightUnit: text('weight_unit').notNull().default('kg'),
    distanceUnit: text('distance_unit').notNull().default('km'),
    defaultWarmupScheme: jsonb('default_warmup_scheme').notNull(),
    defaultRestSeconds: integer('default_rest_seconds').notNull().default(180),
    activeProgramId: uuid('active_program_id'),
    weekdayHints: jsonb('weekday_hints').notNull(),
    plateInventory: jsonb('plate_inventory').notNull(),
  },
  (t) => ({
    activeProgramFk: foreignKey({
      name: 'settings_active_program_fk',
      columns: [t.activeProgramId],
      foreignColumns: [programs.id],
    }),
  }),
);

export const exercises = pgTable('exercises', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  kind: text('kind').notNull(), // 'strength' | 'cardio'
  equipment: text('equipment').notNull(),
  barWeight: numeric('bar_weight'),
  progressionIncrement: numeric('progression_increment').notNull(),
  progressionTarget: text('progression_target').notNull(), // 'weight' | 'distance' | 'duration'
  deloadThresholdFailures: integer('deload_threshold_failures').notNull().default(3),
  deloadPct: numeric('deload_pct').notNull().default('0.10'),
  warmupScheme: jsonb('warmup_scheme'),
  restSeconds: integer('rest_seconds'),
  notes: text('notes'),
  archived: boolean('archived').notNull().default(false),
});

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

export const programWorkoutExercises = pgTable(
  'program_workout_exercises',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    programWorkoutId: uuid('program_workout_id').notNull(),
    exerciseId: uuid('exercise_id').notNull(),
    position: integer('position').notNull(),
    targetSets: integer('target_sets'),
    targetReps: integer('target_reps'),
    targetDistance: numeric('target_distance'),
    targetDurationSeconds: integer('target_duration_seconds'),
    startingWeight: numeric('starting_weight'),
  },
  (t) => ({
    uniqueOrder: unique().on(t.programWorkoutId, t.position),
    workoutFk: foreignKey({
      name: 'pwe_workout_fk',
      columns: [t.programWorkoutId],
      foreignColumns: [programWorkouts.id],
    }).onDelete('cascade'),
    exerciseFk: foreignKey({
      name: 'pwe_exercise_fk',
      columns: [t.exerciseId],
      foreignColumns: [exercises.id],
    }),
  }),
);

export const workoutSessions = pgTable(
  'workout_sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    programWorkoutId: uuid('program_workout_id'),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    notes: text('notes'),
    status: text('status').notNull(), // 'in_progress' | 'completed' | 'abandoned'
  },
  (t) => ({
    workoutFk: foreignKey({
      name: 'sessions_workout_fk',
      columns: [t.programWorkoutId],
      foreignColumns: [programWorkouts.id],
    }),
  }),
);

export const sessionExercises = pgTable(
  'session_exercises',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sessionId: uuid('session_id').notNull(),
    exerciseId: uuid('exercise_id').notNull(),
    position: integer('position').notNull(),
    plannedWeight: numeric('planned_weight'),
    plannedDistance: numeric('planned_distance'),
    plannedDurationSeconds: integer('planned_duration_seconds'),
    plannedReps: integer('planned_reps'),
    plannedSets: integer('planned_sets'),
    notes: text('notes'),
  },
  (t) => ({
    uniqueOrder: unique().on(t.sessionId, t.position),
    sessionFk: foreignKey({
      name: 'se_session_fk',
      columns: [t.sessionId],
      foreignColumns: [workoutSessions.id],
    }).onDelete('cascade'),
    exerciseFk: foreignKey({
      name: 'se_exercise_fk',
      columns: [t.exerciseId],
      foreignColumns: [exercises.id],
    }),
  }),
);

export const sessionSets = pgTable(
  'session_sets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sessionExerciseId: uuid('session_exercise_id').notNull(),
    setIndex: integer('set_index').notNull(),
    isWarmup: boolean('is_warmup').notNull().default(false),
    weight: numeric('weight'),
    reps: integer('reps'),
    distance: numeric('distance'),
    durationSeconds: integer('duration_seconds'),
    completed: boolean('completed').notNull(),
    notes: text('notes'),
    loggedAt: timestamp('logged_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    uniqueOrder: unique().on(t.sessionExerciseId, t.setIndex),
    sessionExerciseFk: foreignKey({
      name: 'sets_session_exercise_fk',
      columns: [t.sessionExerciseId],
      foreignColumns: [sessionExercises.id],
    }).onDelete('cascade'),
  }),
);

export const bodyweightEntries = pgTable('bodyweight_entries', {
  id: uuid('id').primaryKey().defaultRandom(),
  recordedOn: date('recorded_on').notNull().unique(),
  weight: numeric('weight').notNull(),
  notes: text('notes'),
});

export const writeLog = pgTable('write_log', {
  id: uuid('id').primaryKey(), // client-generated envelope id
  receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
  result: jsonb('result').notNull(),
});
