# PostgreSQL Integration Plan

This document outlines the incremental steps for wiring the habit tracker to a local PostgreSQL instance (usable via tools like DBeaver today and eventually deployable to AWS).

## 1. Driver and tooling

- **Node driver**: [`pg`](https://node-postgres.com/) with pooled connections via `Pool`.
- **Environment management**: `.env` file loaded by [`dotenv`](https://www.npmjs.com/package/dotenv) during development and Jest/tests. The only required variable at first is `DATABASE_URL`.
- Optional helpers once we reach production:
  - [`pg-format`](https://www.npmjs.com/package/pg-format) for bulk inserts.
  - [`drizzle-kit`] or [`knex`] if we later choose an ORM/migration tool (not required initially).

## 2. Database schema draft

```mermaid
erDiagram
   habits {
      uuid id PK
      text name
      text measurement
      integer target_units_per_day
      integer completed_units_today
      integer current_streak_days
      integer longest_streak_days
      date last_goal_met_on
      text status
      timestamptz updated_at
      timestamptz created_at
   }
```

### SQL DDL (initial migration)

```sql
CREATE TABLE IF NOT EXISTS habits (
   id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
   name TEXT NOT NULL CHECK (char_length(trim(name)) > 0),
   measurement TEXT NOT NULL CHECK (measurement IN ('minutes', 'occurrences')),
   target_units_per_day INTEGER NOT NULL CHECK (target_units_per_day > 0),
   completed_units_today INTEGER NOT NULL DEFAULT 0 CHECK (completed_units_today >= 0),
   current_streak_days INTEGER NOT NULL DEFAULT 0 CHECK (current_streak_days >= 0),
   longest_streak_days INTEGER NOT NULL DEFAULT 0 CHECK (longest_streak_days >= 0),
   last_goal_met_on DATE,
   status TEXT NOT NULL CHECK (status IN ('todo', 'in-progress', 'done')),
   updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
   created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_habits_status ON habits (status);
```

> **Note**: `gen_random_uuid()` requires the `pgcrypto` extension. Enable it with `CREATE EXTENSION IF NOT EXISTS pgcrypto;` in the database once.

## 3. Repository method mapping

| Repository method | SQL strategy |
| --- | --- |
| `create` | `INSERT INTO habits (...) VALUES (...) RETURNING *;` |
| `findAll` | `SELECT * FROM habits ORDER BY created_at ASC;` |
| `addProgress` | `UPDATE habits SET completed_units_today = completed_units_today + $2, updated_at = NOW() WHERE id = $1 RETURNING *;` with guards to prevent negative totals. |
| `changeStatus` | `UPDATE habits SET status = $2, updated_at = NOW() WHERE id = $1 RETURNING *;` |
| `resetProgress` | `UPDATE habits SET completed_units_today = 0, updated_at = NOW() WHERE id = $1 RETURNING *;` |
| `rolloverAll` | `UPDATE habits` computing streaks via conditional expressions (increment when goal met, reset otherwise), set `last_goal_met_on` on success, zero out `completed_units_today`, `RETURNING *`. |
| `clear` | `TRUNCATE habits;` (test-only / maintenance). |

## 4. Incremental implementation plan

1. **Dependencies**
   - `npm install pg dotenv`
   - Create a `src/config/database.ts` helper with a singleton `Pool` that reads `DATABASE_URL`.
2. **Environment setup**
   - Add `.env.example` with `DATABASE_URL=postgres://postgres:postgres@localhost:5432/habit_tracker`.
   - Update README with instructions for creating the database and enabling `pgcrypto` (include DBeaver tips).
3. **Implement repository methods**
   - Translate rows to the `Habit` domain type (map snake_case columns to camelCase fields).
   - Ensure integer fields are cast to `number` and timestamps to `Date` objects.
   - Wrap mutations (`addMinutes`, `changeStatus`, `resetMinutes`, `rolloverAll`) in a transaction if executing multiple statements.
4. **Testing strategy**
   - Start with integration tests marked `describe.skip` until a local database is available.
   - Provide a script `npm run test:pg` that spins tests with `DATABASE_URL` pointing to a test database.
   - Seed fixtures with SQL inside the test run, truncating between tests.
5. **Deployment considerations**
   - When moving to AWS (RDS/ Aurora), rely on environment variables for credentials; pool size and SSL options can be read from config.
   - Later, add migration tooling (e.g., `npm run migrate` using `psql` + `.sql` files or a migration library).

## 5. Open questions / follow-ups

- Decide whether to keep UUID primary keys or switch to `SERIAL/BIGSERIAL` for simplicity.
- Evaluate whether daily rollovers should live in SQL (via `UPDATE ... WHERE updated_at < current_date`) or remain in application logic.
- Plan for audit logging/history tables once we track past completions instead of just minutes for the current day.
