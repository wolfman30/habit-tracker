import { Habit, HabitStatus } from "./habits";

export interface HabitStats {
	id: string;
	name: string;
	status: HabitStatus;
	measurement: Habit["measurement"];
	targetUnitsPerDay: number;
	completedUnitsToday: number;
	goalMetToday: boolean;
	progressTodayPercent: number;
	currentStreakDays: number;
	longestStreakDays: number;
	lastGoalMetOn: Date | null;
	notes: string;
	updatedAt: Date;
}

export interface StreakHighlight {
	habitId: string;
	habitName: string;
	days: number;
}

export interface HabitMetrics {
	totals: {
		totalHabits: number;
		goalsMetToday: number;
	};
	byStatus: Record<HabitStatus, number>;
	progress: {
		averageCompletionPercent: number;
	};
	streaks: {
		longestCurrent: StreakHighlight | null;
		longestEver: StreakHighlight | null;
	};
}

export function describeHabits(habits: Habit[]): HabitStats[] {
	return habits.map((habit) => {
		const goalMetToday = habit.completedUnitsToday >= habit.targetUnitsPerDay;
		const progressTodayPercent = habit.targetUnitsPerDay === 0
			? 0
			: Math.min(1, habit.completedUnitsToday / habit.targetUnitsPerDay);

		return {
			id: habit.id,
			name: habit.name,
			status: habit.status,
			measurement: habit.measurement,
			targetUnitsPerDay: habit.targetUnitsPerDay,
			completedUnitsToday: habit.completedUnitsToday,
			goalMetToday,
			progressTodayPercent,
			currentStreakDays: habit.currentStreakDays,
			longestStreakDays: habit.longestStreakDays,
			lastGoalMetOn: habit.lastGoalMetOn,
			notes: habit.notes,
			updatedAt: habit.updatedAt,
		};
	});
}

export function summarizeHabits(habits: Habit[]): HabitMetrics {
	const totals = {
		totalHabits: habits.length,
		goalsMetToday: 0,
	};

	const byStatus: Record<HabitStatus, number> = {
		todo: 0,
		"in-progress": 0,
		done: 0,
	};

	let totalCompletionRatio = 0;
	let totalTargets = 0;

	let longestCurrent: StreakHighlight | null = null;
	let longestEver: StreakHighlight | null = null;

	habits.forEach((habit) => {
		byStatus[habit.status] += 1;

		if (habit.completedUnitsToday >= habit.targetUnitsPerDay) {
			totals.goalsMetToday += 1;
		}

		if (habit.targetUnitsPerDay > 0) {
			totalCompletionRatio += Math.min(1, habit.completedUnitsToday / habit.targetUnitsPerDay);
			totalTargets += 1;
		}

		if (
			habit.currentStreakDays > 0 &&
			(!longestCurrent || habit.currentStreakDays > longestCurrent.days)
		) {
			longestCurrent = {
				habitId: habit.id,
				habitName: habit.name,
				days: habit.currentStreakDays,
			};
		}

		if (
			habit.longestStreakDays > 0 &&
			(!longestEver || habit.longestStreakDays > longestEver.days)
		) {
			longestEver = {
				habitId: habit.id,
				habitName: habit.name,
				days: habit.longestStreakDays,
			};
		}
	});

	const averageCompletionPercent = totalTargets === 0 ? 0 : totalCompletionRatio / totalTargets;

	return {
		totals,
		byStatus,
		progress: {
			averageCompletionPercent,
		},
		streaks: {
			longestCurrent,
			longestEver,
		},
	};
}
