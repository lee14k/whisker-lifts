ALTER TABLE "program_workout_exercises" DROP CONSTRAINT "program_workout_exercises_program_workout_id_program_workouts_i";
--> statement-breakpoint
ALTER TABLE "program_workout_exercises" DROP CONSTRAINT "program_workout_exercises_exercise_id_exercises_id_fk";
--> statement-breakpoint
ALTER TABLE "program_workouts" DROP CONSTRAINT "program_workouts_program_id_programs_id_fk";
--> statement-breakpoint
ALTER TABLE "session_exercises" DROP CONSTRAINT "session_exercises_session_id_workout_sessions_id_fk";
--> statement-breakpoint
ALTER TABLE "session_exercises" DROP CONSTRAINT "session_exercises_exercise_id_exercises_id_fk";
--> statement-breakpoint
ALTER TABLE "session_sets" DROP CONSTRAINT "session_sets_session_exercise_id_session_exercises_id_fk";
--> statement-breakpoint
ALTER TABLE "settings" DROP CONSTRAINT "settings_active_program_id_programs_id_fk";
--> statement-breakpoint
ALTER TABLE "workout_sessions" DROP CONSTRAINT "workout_sessions_program_workout_id_program_workouts_id_fk";
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "program_workout_exercises" ADD CONSTRAINT "pwe_workout_fk" FOREIGN KEY ("program_workout_id") REFERENCES "public"."program_workouts"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "program_workout_exercises" ADD CONSTRAINT "pwe_exercise_fk" FOREIGN KEY ("exercise_id") REFERENCES "public"."exercises"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "program_workouts" ADD CONSTRAINT "program_workouts_program_fk" FOREIGN KEY ("program_id") REFERENCES "public"."programs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "session_exercises" ADD CONSTRAINT "se_session_fk" FOREIGN KEY ("session_id") REFERENCES "public"."workout_sessions"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "session_exercises" ADD CONSTRAINT "se_exercise_fk" FOREIGN KEY ("exercise_id") REFERENCES "public"."exercises"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "session_sets" ADD CONSTRAINT "sets_session_exercise_fk" FOREIGN KEY ("session_exercise_id") REFERENCES "public"."session_exercises"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "settings" ADD CONSTRAINT "settings_active_program_fk" FOREIGN KEY ("active_program_id") REFERENCES "public"."programs"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "workout_sessions" ADD CONSTRAINT "sessions_workout_fk" FOREIGN KEY ("program_workout_id") REFERENCES "public"."program_workouts"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
