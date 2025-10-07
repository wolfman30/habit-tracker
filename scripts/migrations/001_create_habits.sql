-- Enables UUID generation (required for the default primary key value).
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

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
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT longest_streak_not_less_than_current CHECK (longest_streak_days >= current_streak_days)
);

ALTER TABLE habits
    ADD COLUMN IF NOT EXISTS current_streak_days INTEGER NOT NULL DEFAULT 0 CHECK (current_streak_days >= 0);

ALTER TABLE habits
    ADD COLUMN IF NOT EXISTS longest_streak_days INTEGER NOT NULL DEFAULT 0 CHECK (longest_streak_days >= 0);

ALTER TABLE habits
    ADD COLUMN IF NOT EXISTS last_goal_met_on DATE;

DO $$
BEGIN
    ALTER TABLE habits
        ADD CONSTRAINT longest_streak_not_less_than_current CHECK (longest_streak_days >= current_streak_days);
EXCEPTION
    WHEN duplicate_object THEN
        NULL;
END $$;

CREATE INDEX IF NOT EXISTS idx_habits_status ON habits (status);
