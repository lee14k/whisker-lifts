# StrongLifts Clone

Mobile-first PWA for tracking strength + cardio workouts. Single-user, cloud-synced (Phase 2+).

## Status

**Phase 1 complete.** The architectural skeleton is in place:

- pnpm-workspace monorepo with five packages (server, web, db, core stub, api type re-export).
- Postgres 16 + Drizzle ORM with the full v1 schema (10 tables) migrated.
- Fastify 5 + tRPC 11 server with cookie-based JWT auth and brute-force rate limiting.
- Vite + React 19 + TanStack Router web app with a working login → home → logout flow.
- 16 server integration tests passing (auth, hello.ping, rate limiter, XFF proxy trust).

Subsequent phases will add: sync architecture, domain logic (`@stronglifts/core`), workout logging, programs/exercises CRUD, progress views, and PWA polish.

See [docs/superpowers/specs/2026-05-09-stronglifts-clone-design.md](docs/superpowers/specs/2026-05-09-stronglifts-clone-design.md) for the full design.

## Local development

**Prerequisites:** Node 20.18+, pnpm 9, Docker.

```bash
pnpm install
pnpm db:up                 # start Postgres in Docker
pnpm db:migrate            # apply schema migrations

# Terminal 1
pnpm --filter @stronglifts/server dev

# Terminal 2
pnpm --filter @stronglifts/web dev
```

Open http://localhost:3000.

## Environment

Copy `apps/server/.env.example` to `apps/server/.env`, then generate values:

```bash
# Generate APP_PASSWORD_HASH (replace 'your-password' with the password you want to use to sign in)
node -e "console.log(require('bcryptjs').hashSync('your-password',12))"

# Generate JWT_SECRET
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Paste the bcrypt hash into `APP_PASSWORD_HASH` and the random base64 string into `JWT_SECRET`. The other variables (`PORT`, `DATABASE_URL`, etc.) can stay at their `.env.example` defaults for local development.

## Tests

```bash
pnpm test         # runs all packages; server has integration tests via Testcontainers
pnpm typecheck    # all packages typecheck
pnpm build        # build all packages
```

## Architecture

- **Frontend** (`apps/web/`): Vite + React + TanStack Router + tRPC client + react-query.
- **Backend** (`apps/server/`): Fastify + tRPC + Drizzle ORM + jose (JWT) + bcryptjs.
- **Shared packages**: `@stronglifts/db` (Drizzle schema), `@stronglifts/api` (router type re-export), `@stronglifts/core` (pure domain logic — empty stub until Phase 2).

See [docs/superpowers/specs/2026-05-09-stronglifts-clone-design.md](docs/superpowers/specs/2026-05-09-stronglifts-clone-design.md) for design details and [docs/superpowers/plans/2026-05-09-phase-1-foundations.md](docs/superpowers/plans/2026-05-09-phase-1-foundations.md) for the Phase 1 implementation plan.

## Known issues

- **Homebrew Postgres conflict (macOS):** If you have a Homebrew-installed Postgres listening on `localhost:5432`, it will intercept connections meant for the Docker container. The `docker-compose.yml` in this repo maps Docker Postgres to `localhost:5433` (i.e. `5433:5432`) to avoid the conflict. Either stop the Homebrew service (`brew services stop postgresql@14`) and revert the port mapping to `5432:5432`, or keep the `5433` mapping and update `DATABASE_URL` in `apps/server/.env` to use port `5433`.
- **Node 20.18 engine warning:** The repo declares `engines.node >= 20.18.0`. If you're running an older minor version (e.g. 20.15), pnpm will print a warning but everything still works.
