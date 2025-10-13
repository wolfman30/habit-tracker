import { Pool } from "pg";
import { getDatabasePool } from "../config/database";
import {
  Habit,
  HabitDetailsUpdate,
  HabitMeasurement,
  HabitSeed,
  HabitStatus,
  applyHabitDetailsPatch,
  sanitizeNotes,
} from "../habits";
import { HabitRepository } from "./types";

export interface PostgresHabitRepositoryConfig {
  /** Optional explicit pool for tests; defaults to the shared pool resolved from environment. */
  pool?: Pool;
}

type HabitRow = {
  id: string;
  name: string;
  measurement: HabitMeasurement;
  target_units_per_day: number;
  completed_units_today: number;
  current_streak_days: number;
  longest_streak_days: number;
  last_goal_met_on: Date | null;
  status: HabitStatus;
  updated_at: Date;
  notes: string;
  archived_at: Date | null;
  created_at: Date;
};

function normalizeSeed(seed: HabitSeed): Required<NormalizedSeed> {
  const trimmedName = seed.name.trim();
  if (!trimmedName) {
    throw new Error("Habit name must not be empty");
  }

  const measurement: HabitMeasurement = seed.measurement ?? "minutes";

  let targetUnitsPerDay: number;
  if (measurement === "minutes") {
    if (!Number.isFinite(seed.targetUnitsPerDay) || (seed.targetUnitsPerDay ?? 0) <= 0) {
      throw new Error("targetUnitsPerDay must be a positive number of minutes for time-based habits");
    }
    targetUnitsPerDay = Math.trunc(seed.targetUnitsPerDay!);
  } else {
    const rawTarget = seed.targetUnitsPerDay ?? 1;
    if (!Number.isFinite(rawTarget) || rawTarget <= 0) {
      throw new Error("targetUnitsPerDay must be a positive count when provided for occurrence-based habits");
    }
    targetUnitsPerDay = Math.trunc(rawTarget);
  }

  const completed = seed.completedUnitsToday ?? 0;
  if (!Number.isFinite(completed) || completed < 0) {
    throw new Error("completedUnitsToday must be a non-negative number of units");
  }

  if (seed.status && !["todo", "in-progress", "done"].includes(seed.status)) {
    throw new Error(`Unsupported habit status: ${seed.status}`);
  }

  const currentStreakDays = seed.currentStreakDays ?? 0;
  if (!Number.isInteger(currentStreakDays) || currentStreakDays < 0) {
    throw new Error("currentStreakDays must be a non-negative integer");
  }

  const longestStreakDays = seed.longestStreakDays ?? currentStreakDays;
  if (!Number.isInteger(longestStreakDays) || longestStreakDays < 0) {
    throw new Error("longestStreakDays must be a non-negative integer");
  }

  if (longestStreakDays < currentStreakDays) {
    throw new Error("longestStreakDays cannot be less than currentStreakDays");
  }

  let lastGoalMetOn: Date | null = null;
  if (seed.lastGoalMetOn !== undefined && seed.lastGoalMetOn !== null) {
    const parsed = new Date(seed.lastGoalMetOn);
    if (Number.isNaN(parsed.getTime())) {
      throw new Error("lastGoalMetOn must be a valid date");
    }
    lastGoalMetOn = parsed;
  }

  const notes = seed.notes === undefined ? "" : sanitizeNotes(seed.notes);

  return {
    name: trimmedName,
    measurement,
    targetUnitsPerDay,
    completedUnitsToday: Math.trunc(completed),
    status: seed.status ?? "todo",
    currentStreakDays,
    longestStreakDays,
    lastGoalMetOn,
    notes,
  };
}

type NormalizedSeed = {
  name: string;
  measurement: HabitMeasurement;
  targetUnitsPerDay: number;
  completedUnitsToday: number;
  status: HabitStatus;
  currentStreakDays: number;
  longestStreakDays: number;
  lastGoalMetOn: Date | null;
  notes: string;
};

function rowToHabit(row: HabitRow): Habit {
  return {
    id: row.id,
    name: row.name,
    measurement: row.measurement,
    targetUnitsPerDay: row.target_units_per_day,
    completedUnitsToday: row.completed_units_today,
    currentStreakDays: row.current_streak_days,
    longestStreakDays: row.longest_streak_days,
    lastGoalMetOn: row.last_goal_met_on ? new Date(row.last_goal_met_on) : null,
    status: row.status,
    notes: row.notes,
    updatedAt: new Date(row.updated_at),
    archivedAt: row.archived_at ? new Date(row.archived_at) : null,
  };
}

export class PostgresHabitRepository implements HabitRepository {
  private pool: Pool | null;

  constructor(config: PostgresHabitRepositoryConfig = {}) {
    this.pool = config.pool ?? null;
  }

  private resolvePool(): Pool {
    if (!this.pool) {
      this.pool = getDatabasePool();
    }

    return this.pool;
  }

  async create(input: HabitSeed): Promise<Habit> {
    const normalized = normalizeSeed(input);

    const pool = this.resolvePool();
    const query = `
      INSERT INTO habits (
        name,
        measurement,
        target_units_per_day,
        completed_units_today,
        status,
        current_streak_days,
        longest_streak_days,
        last_goal_met_on,
        notes
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      RETURNING id, name, measurement, target_units_per_day, completed_units_today, status,
                current_streak_days, longest_streak_days, last_goal_met_on, notes, archived_at,
                updated_at, created_at
    `;

    const result = await pool.query<HabitRow>(query, [
      normalized.name,
      normalized.measurement,
      normalized.targetUnitsPerDay,
      normalized.completedUnitsToday,
      normalized.status,
      normalized.currentStreakDays,
      normalized.longestStreakDays,
      normalized.lastGoalMetOn,
      normalized.notes,
    ]);

    if (result.rowCount !== 1) {
      throw new Error("Failed to insert habit");
    }

    return rowToHabit(result.rows[0]);
  }

  async findAll(): Promise<Habit[]> {
    const pool = this.resolvePool();

    const result = await pool.query<HabitRow>(
      `SELECT id, name, measurement, target_units_per_day, completed_units_today, status,
              current_streak_days, longest_streak_days, last_goal_met_on, notes, archived_at,
              updated_at, created_at
       FROM habits
       WHERE archived_at IS NULL
       ORDER BY created_at ASC`
    );

    return result.rows.map(rowToHabit);
  }

  async findArchived(): Promise<Habit[]> {
    const pool = this.resolvePool();

    const result = await pool.query<HabitRow>(
      `SELECT id, name, measurement, target_units_per_day, completed_units_today, status,
              current_streak_days, longest_streak_days, last_goal_met_on, notes, archived_at,
              updated_at, created_at
       FROM habits
       WHERE archived_at IS NOT NULL
       ORDER BY archived_at DESC NULLS LAST`
    );

    return result.rows.map(rowToHabit);
  }

  async addProgress(id: string, amount: number): Promise<Habit> {
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error("Logged progress must be a positive number of units");
    }

    const truncatedAmount = Math.trunc(amount);

    const pool = this.resolvePool();
    const result = await pool.query<HabitRow>(
      `UPDATE habits
       SET completed_units_today = completed_units_today + $2,
           updated_at = NOW()
       WHERE id = $1
         AND archived_at IS NULL
       RETURNING id, name, measurement, target_units_per_day, completed_units_today, status,
                 current_streak_days, longest_streak_days, last_goal_met_on, notes, archived_at,
                 updated_at, created_at`,
      [id, truncatedAmount]
    );

    if (result.rowCount === 0) {
      throw new Error(`Habit with id ${id} not found`);
    }

    return rowToHabit(result.rows[0]);
  }

  async changeStatus(id: string, status: HabitStatus): Promise<Habit> {
    const allowedStatuses: HabitStatus[] = ["todo", "in-progress", "done"];
    if (!allowedStatuses.includes(status)) {
      throw new Error(`Unsupported habit status: ${status}`);
    }

    const pool = this.resolvePool();
    const result = await pool.query<HabitRow>(
      `UPDATE habits
       SET status = $2,
           updated_at = NOW()
       WHERE id = $1
         AND archived_at IS NULL
       RETURNING id, name, measurement, target_units_per_day, completed_units_today, status,
                 current_streak_days, longest_streak_days, last_goal_met_on, notes, archived_at,
                 updated_at, created_at`,
      [id, status]
    );

    if (result.rowCount === 0) {
      throw new Error(`Habit with id ${id} not found`);
    }

    return rowToHabit(result.rows[0]);
  }

  async updateDetails(id: string, patch: HabitDetailsUpdate): Promise<Habit> {
    const pool = this.resolvePool();

    const existing = await pool.query<HabitRow>(
      `SELECT id, name, measurement, target_units_per_day, completed_units_today, status,
              current_streak_days, longest_streak_days, last_goal_met_on, notes, archived_at,
              updated_at, created_at
       FROM habits
       WHERE id = $1`,
      [id]
    );

    if (existing.rowCount === 0) {
      throw new Error(`Habit with id ${id} not found`);
    }

    const currentHabit = rowToHabit(existing.rows[0]);
    if (currentHabit.archivedAt) {
      throw new Error(`Habit with id ${id} not found`);
    }
    const updated = applyHabitDetailsPatch(currentHabit, patch);

    const result = await pool.query<HabitRow>(
      `UPDATE habits
       SET name = $2,
           measurement = $3,
           target_units_per_day = $4,
           completed_units_today = $5,
           notes = $6,
           updated_at = NOW()
       WHERE id = $1
         AND archived_at IS NULL
       RETURNING id, name, measurement, target_units_per_day, completed_units_today, status,
                 current_streak_days, longest_streak_days, last_goal_met_on, notes, archived_at,
                 updated_at, created_at`,
      [id, updated.name, updated.measurement, updated.targetUnitsPerDay, updated.completedUnitsToday, updated.notes]
    );

    if (result.rowCount === 0) {
      throw new Error(`Habit with id ${id} not found`);
    }

    return rowToHabit(result.rows[0]);
  }

  async resetProgress(id: string): Promise<Habit> {
    const pool = this.resolvePool();
    const result = await pool.query<HabitRow>(
      `UPDATE habits
       SET completed_units_today = 0,
           updated_at = NOW()
       WHERE id = $1
         AND archived_at IS NULL
       RETURNING id, name, measurement, target_units_per_day, completed_units_today, status,
                 current_streak_days, longest_streak_days, last_goal_met_on, notes, archived_at,
                 updated_at, created_at`,
      [id]
    );

    if (result.rowCount === 0) {
      throw new Error(`Habit with id ${id} not found`);
    }

    return rowToHabit(result.rows[0]);
  }

  async delete(id: string): Promise<void> {
    const pool = this.resolvePool();
    const result = await pool.query(
      `UPDATE habits
       SET archived_at = COALESCE(archived_at, NOW()),
           updated_at = NOW()
       WHERE id = $1
         AND archived_at IS NULL`,
      [id]
    );

    if (result.rowCount === 0) {
      throw new Error(`Habit with id ${id} not found`);
    }
  }

  async rolloverAll(): Promise<Habit[]> {
    const pool = this.resolvePool();
    const result = await pool.query<HabitRow>(
      `WITH updated AS (
         UPDATE habits
         SET
           current_streak_days = CASE
             WHEN completed_units_today >= target_units_per_day THEN
               CASE
                 WHEN last_goal_met_on = (CURRENT_DATE - INTERVAL '1 day') THEN current_streak_days + 1
                 ELSE 1
               END
             ELSE 0
           END,
           longest_streak_days = CASE
             WHEN completed_units_today >= target_units_per_day THEN GREATEST(
               CASE
                 WHEN last_goal_met_on = (CURRENT_DATE - INTERVAL '1 day') THEN current_streak_days + 1
                 ELSE 1
               END,
               longest_streak_days
             )
             ELSE longest_streak_days
           END,
           last_goal_met_on = CASE
             WHEN completed_units_today >= target_units_per_day THEN CURRENT_DATE
             ELSE last_goal_met_on
           END,
           completed_units_today = 0,
           updated_at = NOW()
     WHERE archived_at IS NULL
     RETURNING id, name, measurement, target_units_per_day, completed_units_today, status,
         current_streak_days, longest_streak_days, last_goal_met_on, notes, archived_at,
         updated_at, created_at
       )
       SELECT *
       FROM updated
       ORDER BY created_at ASC`
    );

    // No rows is a valid state; just means there were no habits to roll over.
    return result.rows.map(rowToHabit);
  }

  async clear(): Promise<void> {
    const pool = this.resolvePool();
    await pool.query(`DELETE FROM habits`);
  }
}
