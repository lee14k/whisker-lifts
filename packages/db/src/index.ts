import * as schema from './schema.js';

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
export type InsertWriteLog = typeof schema.writeLog.$inferInsert;

export { seedSettings } from './seed.js';
