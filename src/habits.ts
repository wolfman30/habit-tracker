export type HabitStatus = "todo" | "in-progress" | "done";
export type HabitMeasurement = "minutes" | "occurrences";

export interface Habit {
	id: string;
	name: string;
	measurement: HabitMeasurement;
	/**
	 * Target number of units (minutes or occurrences) to invest in the habit each day.
	 */
	targetUnitsPerDay: number;
	/** Units completed toward today's goal. */
	completedUnitsToday: number;
	/** Count of consecutive days the daily goal has been met (including the current day if already satisfied). */
	currentStreakDays: number;
	/** Highest number of consecutive days the daily goal has ever been met. */
	longestStreakDays: number;
	/** Calendar date of the last day the daily goal was met (midnight based). */
	lastGoalMetOn: Date | null;
	status: HabitStatus;
	notes: string;
	updatedAt: Date;
	archivedAt: Date | null;
}

export interface HabitSeed {
	name: string;
	measurement?: HabitMeasurement;
	targetUnitsPerDay?: number;
	status?: HabitStatus;
	completedUnitsToday?: number;
	currentStreakDays?: number;
	longestStreakDays?: number;
	lastGoalMetOn?: Date | string | null;
	notes?: string;
}

export interface HabitDetailsUpdate {
	name?: string;
	measurement?: HabitMeasurement;
	targetUnitsPerDay?: number;
	notes?: string;
}

interface NormalizedSeed {
	name: string;
	measurement: HabitMeasurement;
	targetUnitsPerDay: number;
	completedUnitsToday: number;
	status: HabitStatus;
	currentStreakDays: number;
	longestStreakDays: number;
	lastGoalMetOn: Date | null;
	notes: string;
}

function determineNextId(habits: Habit[]): string {
	const numericIds = habits
		.map((habit) => Number(habit.id))
		.filter((value) => Number.isFinite(value));

	if (numericIds.length === 0) {
		return "1";
	}

	return (Math.max(...numericIds) + 1).toString();
}

function normalizeSeed(seed: HabitSeed): NormalizedSeed {
	const trimmedName = seed.name.trim();
	if (!trimmedName) {
		throw new Error("Habit name must not be empty");
	}

	const measurement: HabitMeasurement = seed.measurement ?? "minutes";

	let targetUnitsPerDay: number;
	if (measurement === "minutes") {
		const raw = seed.targetUnitsPerDay ?? 0;
		if (!Number.isFinite(raw) || raw <= 0) {
			throw new Error("targetUnitsPerDay must be a positive number of minutes for time-based habits");
		}
		targetUnitsPerDay = Math.trunc(raw);
	} else {
		const raw = seed.targetUnitsPerDay ?? 1;
		if (!Number.isFinite(raw) || raw <= 0) {
			throw new Error("targetUnitsPerDay must be a positive count when provided for occurrence-based habits");
		}
		targetUnitsPerDay = Math.trunc(raw);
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

export function createHabit(existingHabits: Habit[], seed: HabitSeed): Habit {
	const normalized = normalizeSeed(seed);

	const newHabit: Habit = {
		id: determineNextId(existingHabits),
		...normalized,
		updatedAt: new Date(),
		archivedAt: null,
	};

	existingHabits.push(newHabit);

	return { ...newHabit };
}

export function listHabits(habits: Habit[], options: { includeArchived?: boolean } = {}): Habit[] {
	const includeArchived = options.includeArchived ?? false;
	return habits
		.filter((habit) => includeArchived || habit.archivedAt === null)
		.map((habit) => ({ ...habit }));
}

export function applyHabitDetailsPatch(habit: Habit, patch: HabitDetailsUpdate): Habit {
	if (
		patch.name === undefined &&
		patch.measurement === undefined &&
		patch.targetUnitsPerDay === undefined &&
		patch.notes === undefined
	) {
		throw new Error("At least one field must be provided to update a habit");
	}

	const updated: Habit = { ...habit };

	if (patch.name !== undefined) {
		const trimmed = patch.name.trim();
		if (!trimmed) {
			throw new Error("Habit name must not be empty");
		}
		updated.name = trimmed;
	}

	if (patch.measurement !== undefined) {
		if (patch.measurement !== "minutes" && patch.measurement !== "occurrences") {
			throw new Error(`Unsupported habit measurement: ${patch.measurement}`);
		}
		updated.measurement = patch.measurement;
	}

	if (patch.targetUnitsPerDay !== undefined) {
		const numericTarget = Number(patch.targetUnitsPerDay);
		if (!Number.isFinite(numericTarget) || numericTarget <= 0) {
			throw new Error("targetUnitsPerDay must be a positive number");
		}
		updated.targetUnitsPerDay = Math.trunc(numericTarget);
	}

	if (patch.notes !== undefined) {
		updated.notes = sanitizeNotes(patch.notes);
	}

	updated.targetUnitsPerDay = Math.trunc(updated.targetUnitsPerDay);

	updated.completedUnitsToday = Math.min(updated.completedUnitsToday, updated.targetUnitsPerDay);

	updated.updatedAt = new Date();

	return updated;
}

export function updateHabitDetails(
	habits: Habit[],
	id: string,
	patch: HabitDetailsUpdate,
): Habit {
	const index = habits.findIndex((item) => item.id === id);

	if (index === -1) {
		throw new Error(`Habit with id ${id} not found`);
	}

	if (habits[index].archivedAt !== null) {
		throw new Error(`Habit with id ${id} is archived`);
	}

	const updated = applyHabitDetailsPatch(habits[index], patch);
	habits[index] = { ...updated };

	return { ...habits[index] };
}

export function updateHabitStatus(habits: Habit[], id: string, status: HabitStatus): Habit {
	const habit = habits.find((item) => item.id === id);

	if (!habit) {
		throw new Error(`Habit with id ${id} not found`);
	}

	if (habit.archivedAt !== null) {
		throw new Error(`Habit with id ${id} is archived`);
	}

	habit.status = status;
	habit.updatedAt = new Date();

	return { ...habit };
}

export function logHabitProgress(habits: Habit[], id: string, units: number): Habit {
	if (!Number.isFinite(units) || units <= 0) {
		throw new Error("Logged progress must be a positive number of units");
	}

	const habit = habits.find((item) => item.id === id);

	if (!habit) {
		throw new Error(`Habit with id ${id} not found`);
	}

	if (habit.archivedAt !== null) {
		throw new Error(`Habit with id ${id} is archived`);
	}

	habit.completedUnitsToday += Math.trunc(units);
	habit.updatedAt = new Date();

	return { ...habit };
}

export function resetHabitProgress(habits: Habit[], id: string): Habit {
	const habit = habits.find((item) => item.id === id);

	if (!habit) {
		throw new Error(`Habit with id ${id} not found`);
	}

	if (habit.archivedAt !== null) {
		throw new Error(`Habit with id ${id} is archived`);
	}

	habit.completedUnitsToday = 0;
	habit.updatedAt = new Date();

	return { ...habit };
}

export function resetHabits(habits: Habit[]): void {
	habits.length = 0;
}

export function archiveHabit(habits: Habit[], id: string): Habit {
	const habit = habits.find((item) => item.id === id);

	if (!habit) {
		throw new Error(`Habit with id ${id} not found`);
	}

	if (habit.archivedAt !== null) {
		throw new Error(`Habit with id ${id} is archived`);
	}

	habit.archivedAt = new Date();
	habit.updatedAt = new Date();
	return { ...habit };
}

export function rolloverHabits(habits: Habit[], today: Date = new Date()): Habit[] {
	for (const habit of habits) {
		if (habit.archivedAt !== null) {
			continue;
		}
		applyDailyRollover(habit, today);
	}

	return listHabits(habits);
}

function applyDailyRollover(habit: Habit, today: Date): Habit {
	const goalMet = habit.completedUnitsToday >= habit.targetUnitsPerDay;
	const updatedAt = new Date(today);
	const yesterdayKey = getDateKey(addDays(updatedAt, -1));
	const lastGoalKey = habit.lastGoalMetOn ? getDateKey(habit.lastGoalMetOn) : null;

	if (goalMet) {
		const continuingStreak = lastGoalKey === yesterdayKey;
		habit.currentStreakDays = continuingStreak ? habit.currentStreakDays + 1 : 1;
		habit.longestStreakDays = Math.max(habit.longestStreakDays, habit.currentStreakDays);
		habit.lastGoalMetOn = updatedAt;
	} else {
		habit.currentStreakDays = 0;
	}

	habit.completedUnitsToday = 0;
	habit.updatedAt = updatedAt;

	return habit;
}

export function sanitizeNotes(input: unknown): string {
	if (input === undefined || input === null) {
		return "";
	}
	if (typeof input !== "string") {
		throw new Error("notes must be a string");
	}
	const trimmed = input.trim();
	return trimmed.slice(0, 2000);
}

function getDateKey(date: Date): string {
	return date.toISOString().slice(0, 10);
}

function addDays(date: Date, days: number): Date {
	const clone = new Date(date);
	clone.setUTCDate(clone.getUTCDate() + days);
	return clone;
}
