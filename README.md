# Habit Tracker (Node + TypeScript)

A minimal backend playground for tracking daily habit goals with three statuses (`todo`, `in-progress`, `done`). Built in small “baby steps” so it’s easy to follow along, extend locally, and eventually deploy to the cloud.

## Project status

- ✅ TypeScript toolchain (`ts-node`, `tsc`) configured.
- ✅ Habit domain models with validation, progress logging, and streak tracking.
- ✅ In-memory repository plus unit tests.
- ✅ PostgreSQL repository, SQL migration, and integration test harness.
- ✅ Express API exposing habit operations plus `/stats` and `/metrics` analytics (in-memory by default, Postgres opt-in).

## Getting started

```cmd
npm install
copy .env.example .env  # adjust DATABASE_URL / HABIT_TRACKER_REPOSITORY if needed
npm run dev
```

The `dev` script runs the Express server with `ts-node`. By default it uses the in-memory repository and listens on <http://localhost:3000>. Set `HABIT_TRACKER_REPOSITORY=postgres` (and supply `DATABASE_URL`) to back the API with PostgreSQL instead.

### HTTP endpoints

The server exposes JSON endpoints you can explore with tools like `curl` or Postman:
- `GET /` – Minimal dashboard that visualizes habits, streaks, and aggregate metrics.
- `GET /habits` – List all habits with their current progress.
- `POST /habits` – Create a habit (body mirrors the fields in `HabitSeed`).
- `POST /habits/:id/progress` – Log additional units completed today.
- `POST /habits/:id/status` – Update the status (`todo`, `in-progress`, `done`).
- `PATCH /habits/:id` – Edit the habit’s name, measurement type, or daily target.
- `POST /habits/:id/reset` – Reset today’s progress to zero.
- `DELETE /habits/:id` – Permanently remove a habit.
- `POST /habits/rollover` – Zero out daily progress, updating streak counters.
- `GET /stats` – Returns per-habit analytics including streak metadata and today’s progress ratio.
- `GET /metrics` – Returns aggregate counts (by status, goals met today) and streak leaders.

### Dashboard tips

- Select your preferred time zone in the dashboard to schedule the daily rollover automatically at midnight. The manual “Rollover day” button remains available as a backup.

Once PostgreSQL is configured locally, apply the SQL migrations with:

```cmd
npm run migrate:dev
```

The script reads `.env` (specifically `DATABASE_URL`) and executes each `.sql` file under `scripts/migrations` in order.

To compile and run the emitted JavaScript:

```cmd
npm run build
npm start
```

## Testing

```cmd
npm test
npm run test:ui
```

Tests are lightweight TypeScript files executed with `ts-node`. They cover the in-memory repository behaviors and run a live PostgreSQL integration test when `RUN_POSTGRES_TESTS=1` and `DATABASE_URL` are set.
The suite also exercises the Express API end-to-end using Supertest (in-memory by default, Postgres-backed when the environment flag is enabled).

The `test:ui` script runs Vitest with a jsdom environment to validate key dashboard interactions (habit table rendering, edit panel visibility) without a browser.

## Project layout

```
src/
  habits.ts              # Domain types & helpers (validation, progress logging, streak logic)
  index.ts               # Express server entry point
  server.ts              # Server factory wiring routes to a repository
  repositories/
    index.ts             # Barrel exports
    in-memory.ts         # Working repository backed by arrays (used in tests)
    postgres.ts          # PostgreSQL-backed repository implementation
    types.ts             # Shared repository interface
  scripts/
    runMigrations.ts     # Utility for applying SQL migrations
tests/
  habits.test.ts         # Unit/integration tests (in-memory + optional Postgres)
```

Additional docs live under `docs/`.

## Next steps

1. Follow the [PostgreSQL plan](docs/postgres-plan.md) to run the API against a hosted database (RDS, Cloud SQL, etc.).
2. Add authentication and per-user habit lists.
3. Expose the API publicly (Dockerfile, deployment pipeline, CDN caching, etc.).

## License

MIT — feel free to fork, extend, and deploy.
