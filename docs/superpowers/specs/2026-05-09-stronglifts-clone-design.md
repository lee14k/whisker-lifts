# StrongLifts Clone — Design

**Status:** Approved
**Date:** 2026-05-09
**Owner:** Kailee Kovach

A mobile-first, offline-capable PWA for tracking strength and cardio workouts with fully customizable programs and linear progression. Built as a single-user, cloud-synced app on Railway.

---

## 1. Goals

- Log workouts in the gym, fast, on a phone.
- Run any program the user defines, with linear progression for both strength (weight) and cardio (distance or duration).
- Ship StrongLifts 5×5 as a working built-in default that can be cloned and edited.
- Survive bad gym wifi: full offline reads and writes, sync when online.
- Single user, single password — no multi-tenancy, no signup flow.

## 2. Non-goals

- Multi-user, sharing, social features.
- OAuth or multi-device session management beyond a long-lived cookie.
- Backup / export.
- Exercise demos, video links, or any media attachments.
- Percentage-based programs (5/3/1), double progression, RPE/RIR.
- Apple Health / Google Fit integration.
- Push notifications.
- Real-time sync across devices (eventual consistency is fine; only one writer).
- CRDT-based offline.
- Native iOS/Android wrappers.

## 3. High-level architecture

```
Client (PWA)                                 Server (Node, Railway)
─────────────                                ──────────────────────
Vite + React + TS                            Fastify + tRPC server
TanStack Router (routing)                    Drizzle ORM
TanStack Query + tRPC client       ◀──────▶  Zod (shared schemas)
Zustand (transient UI state)                 Auth: password → JWT cookie
Dexie / IndexedDB (cache + outbox)           ──────────────────────
Service Worker (Workbox)                              │
                                                      ▼
                                           Postgres (Railway managed)
```

### Repo layout (pnpm workspaces)

```
stronglifts-clone/
├── apps/
│   ├── web/         # Vite + React PWA
│   └── server/      # Node + Fastify + tRPC
├── packages/
│   ├── api/         # tRPC router types (shared)
│   ├── db/          # Drizzle schema + migrations
│   └── core/        # Pure domain logic (shared client/server)
└── docs/
```

The `core` package is the heart of the design: progression rules, PR detection, plate calculation, warmup-set generation, unit conversion, and validation are all pure functions. Shared between server (authoritative writes) and client (instant UI without roundtrips). Identical code on both sides means no drift between optimistic UI and canonical state.

### Tech choices and rationale

| Choice | Reason |
|---|---|
| Vite + React SPA | User explicitly excluded Next.js. SPA is enough for an authenticated app. |
| TanStack Router | First-class TS, file-based routing without Next's overhead. |
| Fastify + tRPC | Lightest server with end-to-end TS type safety to the client. |
| Drizzle ORM | SQL-shaped, types flow into tRPC, no codegen step. |
| Postgres on Railway | One-click managed; relational fits the workouts→exercises→sets shape. |
| Dexie | Tiny IndexedDB wrapper; outbox + cache patterns are easy. |
| Workbox | Standard PWA service-worker tooling; precaches app shell. |
| Recharts | Mobile-friendly, single chart library covers all progress views. |
| Zustand | Trivial transient UI state (rest timer, current set), no boilerplate. |

## 4. Data model (Postgres)

Single user, so no `user_id` columns. All timestamps are `timestamptz`. Storage is canonical: weight in **kg**, distance in **km**; UI converts via `settings`.

```sql
settings                         -- exactly 1 row
  weight_unit               text not null         -- 'kg' | 'lb'
  distance_unit             text not null         -- 'km' | 'mi'
  default_warmup_scheme     jsonb not null        -- [{pct,reps}, ...]
  default_rest_seconds      int  not null
  active_program_id         uuid references programs(id)
  weekday_hints             jsonb not null        -- ['mon','wed','fri']
  plate_inventory           jsonb not null        -- [{plate, count}, ...]

exercises                        -- library (reusable across programs)
  id                        uuid pk
  name                      text not null
  kind                      text not null         -- 'strength' | 'cardio'
  equipment                 text not null         -- barbell|dumbbell|machine|bodyweight|cardio
  bar_weight                numeric               -- nullable; barbell only
  progression_increment     numeric not null      -- canonical units
  progression_target        text not null         -- 'weight' | 'distance' | 'duration'
  deload_threshold_failures int  not null default 3
  deload_pct                numeric not null default 0.10
  warmup_scheme             jsonb                 -- nullable, falls back to settings
  rest_seconds              int                   -- nullable, falls back to settings
  notes                     text
  archived                  bool not null default false

programs
  id                        uuid pk
  name                      text not null
  created_at                timestamptz not null default now()
  archived                  bool not null default false

program_workouts                 -- ordered sequence within a program
  id                        uuid pk
  program_id                uuid not null references programs(id)
  position                  int  not null
  name                      text not null         -- e.g. "Workout A"
  unique (program_id, position)

program_workout_exercises        -- planned exercises in a program workout
  id                        uuid pk
  program_workout_id        uuid not null references program_workouts(id)
  exercise_id               uuid not null references exercises(id)
  position                  int  not null
  target_sets               int                   -- e.g. 5 for strength
  target_reps               int                   -- nullable; strength
  target_distance           numeric               -- nullable; cardio (km)
  target_duration_seconds   int                   -- nullable; cardio
  starting_weight           numeric               -- nullable; strength seed (kg)
  unique (program_workout_id, position)

workout_sessions
  id                        uuid pk
  program_workout_id        uuid references program_workouts(id)  -- nullable for ad-hoc
  started_at                timestamptz not null
  completed_at              timestamptz
  notes                     text
  status                    text not null         -- 'in_progress'|'completed'|'abandoned'

session_exercises                -- one row per exercise performed in a session
  id                        uuid pk
  session_id                uuid not null references workout_sessions(id)
  exercise_id               uuid not null references exercises(id)
  position                  int  not null
  planned_weight            numeric               -- kg
  planned_distance          numeric               -- km
  planned_duration_seconds  int
  planned_reps              int
  planned_sets              int
  notes                     text
  unique (session_id, position)

session_sets                     -- one row per set logged
  id                        uuid pk
  session_exercise_id       uuid not null references session_exercises(id)
  set_index                 int  not null
  is_warmup                 bool not null default false
  weight                    numeric               -- kg
  reps                      int
  distance                  numeric               -- km
  duration_seconds          int
  completed                 bool not null         -- "did all planned reps"
  notes                     text
  logged_at                 timestamptz not null default now()
  unique (session_exercise_id, set_index)

bodyweight_entries
  id                        uuid pk
  recorded_on               date not null unique
  weight                    numeric not null      -- kg
  notes                     text

write_log                        -- server-side idempotency for sync
  id                        uuid pk               -- client-generated envelope id
  received_at               timestamptz not null default now()
  result                    jsonb not null
```

### Design notes

- **`exercises` is a library, not per-program.** Squat exists once; programs reference it. This is what makes "PRs across programs" and "progress chart per exercise" work. Cloning a program reuses the same exercises.
- **Plan vs performance.** `program_workout_exercises.target_*` is the plan; `session_sets` is what actually happened. Progression is computed from the most recent *completed* session, not from the plan.
- **Cardio and strength share `session_sets`** with nullable columns, distinguished by the exercise's `kind`. Simpler than two tables.
- **Warmup vs working sets** share `session_sets`, distinguished by `is_warmup`. Warmups are excluded from PR and progression calculations.
- **Idempotent writes.** Every client-side mutation carries a UUID envelope; `write_log` lets the server safely no-op duplicate retries.

## 5. Sync architecture

Server is canonical. IndexedDB is a cache + outbox. Approach 1 from the brainstorm — no CRDTs, no merge logic.

### Client write path

```
User action (e.g. tap-complete a set)
        ▼
1. Generate client UUID for the envelope
        ▼
2. Apply mutation locally to IndexedDB — UI updates instantly
        ▼
3. Append envelope to outbox:
   { id, type: 'logSet', payload: {...}, attempts: 0, status: 'queued' }
        ▼
4. Kick the sync worker
```

### Sync worker

Single in-tab worker (no Service Worker `sync` event — Safari iOS doesn't support it). Persistent across reloads via the IndexedDB outbox.

- Drains the outbox FIFO, one envelope at a time (sequential ordering).
- POST to `trpc.sync.apply` with `{ id, type, payload }`.
- Success → delete envelope from outbox; reconcile any returned canonical row(s) into IndexedDB.
- 4xx (validation rejected) → mark `status: 'failed'`, surface in a "Sync issues" panel, do not retry. The user must resolve.
- Network error / 5xx → exponential backoff (1s, 2s, 4s, ..., max 60s), `attempts++`.
- Triggers: app start, `online` event, mutation enqueued, every 30s while online.

### Server `sync.apply`

Single tRPC procedure that accepts a discriminated-union envelope:

```ts
type Envelope =
  | { id: string; type: 'startSession'; payload: ... }
  | { id: string; type: 'logSet'; payload: ... }
  | { id: string; type: 'finishSession'; payload: ... }
  | { id: string; type: 'updateExercise'; payload: ... }
  | { id: string; type: 'upsertProgram'; payload: ... }
  | { id: string; type: 'logBodyweight'; payload: ... }
  | { id: string; type: 'updateSettings'; payload: ... }
```

For each envelope:

1. Look up `id` in `write_log`. If found, return cached `result` unchanged.
2. Validate `payload` with the matching Zod schema.
3. Open a transaction, dispatch to handler, commit.
4. Insert into `write_log` with the result.
5. Return result to client; client reconciles its IndexedDB cache.

Single user → no per-user partitioning. Last-write-wins per row; the FIFO outbox + sequential drain means writes apply in user-intent order.

### Read path

- **App load:** `trpc.bootstrap.snapshot` returns the entire dataset (small — kilobytes). Cached in IndexedDB.
- **Subsequent queries:** TanStack Query reads from IndexedDB first (instant), revalidates against the server in the background. Stale-while-revalidate.
- **Fully offline:** serve from IndexedDB; show a discreet "offline" badge.

### Failure surfaces

- A "Sync" badge in the bottom tab area indicates queue size and any failed envelopes.
- "Sync issues" page lists failed envelopes with their error and a retry button.
- Outbox never silently drops envelopes; user must explicitly discard a failed one.

## 6. Frontend structure

Mobile-first. Bottom tab bar everywhere except the workout screen and login.

### Routes

```
/                          redirects → /home (or /login)
/login                     password entry
/home                      "today" — start next workout, weekly summary
/workout                   active workout (full-screen, no tab bar)
/workout/:id               historical session view (read-only)
/history                   list + filter past workouts
/calendar                  heatmap calendar
/programs                  list of programs
/programs/:id              program detail
/programs/:id/edit         program editor
/exercises                 exercise library
/exercises/:id             exercise detail (chart, PRs, history, edit)
/bodyweight                bodyweight log + chart
/settings                  units, defaults, sync issues, about
```

### Bottom tabs

`Home · History · Programs · Charts · Settings`

"Charts" is a hub for per-exercise weight charts, volume per workout, cardio metrics, and bodyweight.

### Key screens

**Home** — large primary "Start [next workout]" button (derived from active program + sequence position), last workout summary, this week's sessions, sync status.

**Active workout (`/workout`)** — full screen. Workout name + elapsed time + exit at top. Vertical list of exercise cards: name, planned weight/distance/duration, plate calculator strip (barbell only), warmup sets (collapsed if all done), working set rows (tap-to-complete; long-press → number-pad sheet for partial reps / actual distance / actual time), per-set + per-exercise notes. Floating rest-timer pill at the bottom, configurable per exercise. "Save & finish" → marks completed, runs progression calc, returns to home with PR celebration.

**Program editor** — program → ordered list of workouts → ordered list of exercises (target sets/reps/weight or distance/duration). Drag handles for reordering. Reuse from exercise library or create new inline. "Clone this program" duplicates structure with new IDs.

**Exercise detail** — header (name, kind, current 1RM/best), tabs: **Chart**, **PRs** (table by rep count + estimated 1RM), **History** (every set ever performed), **Edit** (progression rules, warmup, rest, deload).

### Component conventions

- Forms via `react-hook-form` + Zod schemas re-used from `packages/api`.
- Charts via Recharts.
- Long lists virtualized via `@tanstack/react-virtual`.
- Theme: dark mode default (gym lighting); light toggle in settings.
- Tap targets ≥ 44px. Custom number pad for numeric entry; never invoke the OS keyboard.

### State boundaries

- **Server state** → TanStack Query (talks to tRPC, hydrates from IndexedDB).
- **Local-only UI state** → Zustand: rest timer, current set in progress, plate calculator interaction.
- No prop drilling, no context-as-state.

## 7. Auth

Single password from env, JWT in HTTP-only cookie.

```
Server env: APP_PASSWORD_HASH (bcrypt), JWT_SECRET, JWT_VERSION

POST trpc.auth.login {password}
  ▼ bcrypt.compare(password, APP_PASSWORD_HASH)
  ▼ on match: sign JWT { v: JWT_VERSION }, no expiry
  ▼ Set-Cookie: session=<jwt>; HttpOnly; Secure; SameSite=Lax; Path=/

Any subsequent tRPC call
  ▼ middleware verifies JWT signature + version
  ▼ on fail: 401 → client redirects to /login

POST trpc.auth.logout
  ▼ Set-Cookie: session=; Max-Age=0
```

- `APP_PASSWORD_HASH` stored as bcrypt hash on Railway. Plaintext never reaches the server at rest.
- Bumping `JWT_VERSION` invalidates all sessions — kill switch if a device is compromised.
- Cookie has no expiry; effectively permanent until logout or version bump.
- `/login` and `trpc.auth.login` are the only public routes.
- Brute-force protection: rate limit `trpc.auth.login` to 5 attempts / 15 min per IP via in-memory counter.
- No "forgot password" flow. Recovery is editing the env var on Railway.

## 8. Domain logic (`packages/core`)

Pure functions, no I/O. Shared between server (canonical writes) and client (instant UI). Identical code on both sides → no drift.

### `nextPrescription(exercise, recentSessions): Prescription`

Returns what to prescribe for the next session.

```ts
type Prescription =
  | { kind: 'strength'; weight: number; sets: number; reps: number; isDeload: boolean }
  | { kind: 'cardio_distance'; distance: number; durationSeconds?: number }
  | { kind: 'cardio_duration'; durationSeconds: number; distance?: number }
```

**Strength rules:**
1. First-ever session → use `program_workout_exercises.starting_weight` (or `bar_weight` if absent).
2. Most recent session was successful (all working sets hit `target_reps`) → `weight + progression_increment`.
3. Most recent session was a failure → repeat the same weight.
4. Last `deload_threshold_failures` sessions all failed at the same weight → deload to `weight × (1 - deload_pct)`, mark `isDeload: true`, reset failure counter.

**Cardio rules** (depending on `progression_target`):
1. Most recent session completed (full distance or duration logged) → add `progression_increment` to the target metric.
2. Otherwise → repeat.
3. No deload concept for cardio.

### `detectPRs(exercise, allSessionSets): PRs`

```ts
type PRSet = { weight: number; reps: number; sessionId: string; loggedAt: Date }
type PRs = {
  byReps: Record<number, PRSet>           // 1: ..., 2: ..., 3: ..., ...
  best1RM: { value: number; source: PRSet; formula: 'epley' }
}
```

- Epley formula: `1RM = weight × (1 + reps / 30)`.
- For each rep count present in history, the heaviest weight is the PR.
- `best1RM` = max Epley estimate across all working sets.
- Warmup sets excluded.
- Cardio analog: longest distance, longest duration, fastest pace if both metrics logged.

### `calculatePlates(target, barWeight, plateInventory): PlateBreakdown`

```ts
type PlateInventory = { plate: number; count: number }[]
type PlateBreakdown = { perSide: { plate: number; count: number }[]; achievable: number }
```

- Greedy: subtract bar weight, halve, fit largest plates first within inventory limits.
- Returns `achievable` weight (may be < target if inventory is insufficient).
- Default kg inventory: `[{20,4},{15,2},{10,2},{5,2},{2.5,2},{1.25,2}]`. Imperial equivalent for lb users.

### `generateWarmups(workingWeight, scheme, barWeight, plateInventory): Warmup[]`

```ts
type Warmup = { weight: number; reps: number; isAchievable: boolean }
```

- For each `{pct, reps}` in scheme: compute `workingWeight × pct/100`, snap down to nearest achievable weight.
- Skip warmups at or below the bar.
- Returns ordered list lightest → heaviest.

### `validateSet(set, exercise): ValidationResult`

Pure check that a logged set is internally consistent (strength has weight + reps, no distance; cardio has distance and/or duration, no reps). Used at API boundaries.

### `convertWeight(value, from, to)`, `convertDistance(value, from, to)`

- Storage is canonical: kg, km.
- All UI passes through these based on `settings.weight_unit` / `settings.distance_unit`.
- Increments stored canonically; user-facing increment input is converted on save.

### Why `core` is shared

- The active workout shows "next weight" instantly when opened — no roundtrip.
- Plate calculator updates as the user changes weight — no roundtrip.
- The same code runs server-side when applying a sync envelope, so the canonical `next_weight` written to the DB matches what the client showed. No drift between optimistic and canonical state.

## 9. Built-in default program

Ship StrongLifts 5×5 as a seeded program. The seed creates:

- Exercises (strength, barbell): Squat, Bench Press, Deadlift, Overhead Press, Barbell Row.
- Each with `progression_increment` 2.5 kg (5 lb equivalent), `deload_threshold_failures` 3, `deload_pct` 0.10.
- Program "StrongLifts 5×5":
  - Workout A: Squat 5×5, Bench 5×5, Row 5×5.
  - Workout B: Squat 5×5, OHP 5×5, Deadlift 1×5.
- Sequence: A → B → A → B…
- Default starting weights: bar-weight only for upper-body lifts; user can edit before first session.
- Default warmup scheme: `[{pct:40,reps:5},{pct:60,reps:3},{pct:80,reps:2}]`.
- Default rest: 180s for all working sets (StrongLifts 5×5 lifts are all compound). Per-exercise overrides available.

User can clone+edit, build alternative programs, and switch the active program at any time.

## 10. Features in scope (v1)

- Rest timer (configurable per exercise).
- Plate calculator (barbell exercises).
- Warmup set generator (global default scheme, per-exercise override).
- Body weight tracking + chart.
- Personal records (best per rep count + Epley 1RM).
- Progress charts (weight per exercise; volume per workout; cardio metrics).
- Workout history (filter by date or exercise).
- Per-set and per-workout notes.
- Failure tracking + deload suggestion (configurable thresholds).
- Calendar view (heatmap).
- Tap-to-complete logging; long-press for partial reps.
- Programs: full CRUD, sequence-based with weekday hints, clone.
- Units toggle: kg/lb and km/mi globally, canonical kg/km storage.
- PWA install + full offline.
- Single-password auth, brute-force rate limiting.

## 11. Testing strategy

| Layer | Tooling | Coverage focus |
|---|---|---|
| `packages/core` | Vitest, table-driven | All progression branches, deload edge cases, Epley/PR detection, plate calculator with insufficient inventory, warmup generation, unit conversions. ~95% line coverage. |
| `apps/server` | Vitest + Testcontainers (real Postgres) | Per tRPC procedure: auth gating, validation, idempotency via `write_log`, transaction rollback on failure. Sync flow: duplicate envelope = no-op. |
| `apps/web` | Vitest + React Testing Library | Active-workout reducer (set state machine), outbox sync worker, plate calculator UI. |
| End-to-end | Playwright | One golden path: login → start workout → log all sets → finish → verify history shows the session. CI only. |

No snapshot tests, no visual regression tests. Manual gym testing is the primary quality gate; automated tests prevent regressions.

## 12. Risks and mitigations

| Risk | Mitigation |
|---|---|
| iOS PWA quirks (Safari restrictions). | Test install-to-home-screen, cookie persistence, IndexedDB persistence on a real iOS device early. Workbox handles most edge cases. |
| Outbox grows unbounded if user is offline for a long time. | "Sync issues" UI surfaces failed envelopes; user can review and discard. Healthy outbox auto-drains. |
| Schema migrations that change `core` logic could break recomputations. | Bump a `core` version; on next session creation, re-derive computed fields server-side. IndexedDB is just a cache — nuke and rebootstrap on incompatible client versions. |
| Drift between client-side and server-side progression math. | The `core` package is shared verbatim. CI test that runs the same fixtures against client + server bindings to catch any environment-specific differences. |
| Lost set during a sync failure. | Envelopes carry UUIDs and persist in the outbox until acked. Failed envelopes never silently drop. |

## 13. Open questions deferred to implementation

- Exact starting weights for the default StrongLifts seed (bar-only vs. user-set during first session).
- Number-pad component: build vs. reuse a library.
- Plate inventory UI: settings page vs. exercise detail.
- Calendar heatmap colour scale (volume? sessions? success rate?).

These are implementation-time decisions; none affect the architecture above.
