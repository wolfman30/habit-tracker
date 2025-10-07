"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const node_assert_1 = require("node:assert");
const repositories_1 = require("../src/repositories");
function runTests(testCases) {
    let failures = 0;
    for (const testCase of testCases) {
        try {
            testCase.fn();
            console.log(`✔ ${testCase.name}`);
        }
        catch (error) {
            failures += 1;
            console.error(`✖ ${testCase.name}`);
            console.error(error instanceof Error ? error.stack : error);
        }
    }
    if (failures > 0) {
        process.exitCode = 1;
    }
}
const testCases = [
    {
        name: "create stores a new habit with defaults",
        fn: () => {
            const repo = new repositories_1.InMemoryHabitRepository();
            const habit = repo.create({ name: "Meditation", targetMinutesPerDay: 10 });
            node_assert_1.strict.equal(habit.name, "Meditation");
            node_assert_1.strict.equal(habit.status, "todo");
            node_assert_1.strict.equal(habit.targetMinutesPerDay, 10);
            node_assert_1.strict.equal(habit.minutesCompletedToday, 0);
            const habits = repo.findAll();
            node_assert_1.strict.equal(habits.length, 1);
            node_assert_1.strict.notStrictEqual(habits[0], habit, "findAll should return copies of habits");
        },
    },
    {
        name: "changeStatus updates status and timestamp",
        fn: () => {
            const repo = new repositories_1.InMemoryHabitRepository();
            const habit = repo.create({ name: "Steps", targetMinutesPerDay: 30 });
            const beforeUpdate = habit.updatedAt;
            const updated = repo.changeStatus(habit.id, "in-progress");
            node_assert_1.strict.equal(updated.status, "in-progress");
            node_assert_1.strict.ok(updated.updatedAt.getTime() >= beforeUpdate.getTime());
        },
    },
    {
        name: "addMinutes increments progress",
        fn: () => {
            const repo = new repositories_1.InMemoryHabitRepository();
            const habit = repo.create({ name: "Reading", targetMinutesPerDay: 45 });
            const afterLog = repo.addMinutes(habit.id, 15);
            node_assert_1.strict.equal(afterLog.minutesCompletedToday, 15);
            const secondLog = repo.addMinutes(habit.id, 10);
            node_assert_1.strict.equal(secondLog.minutesCompletedToday, 25);
            const reset = repo.resetMinutes(habit.id);
            node_assert_1.strict.equal(reset.minutesCompletedToday, 0);
        },
    },
    {
        name: "rolloverAll resets progress for all habits",
        fn: () => {
            const repo = new repositories_1.InMemoryHabitRepository();
            const habitA = repo.create({ name: "Yoga", targetMinutesPerDay: 20 });
            const habitB = repo.create({ name: "Journaling", targetMinutesPerDay: 10, status: "in-progress" });
            repo.addMinutes(habitA.id, 5);
            repo.addMinutes(habitB.id, 3);
            const beforeRollover = repo.findAll();
            const rolledOver = repo.rolloverAll();
            node_assert_1.strict.equal(rolledOver.length, 2);
            node_assert_1.strict.equal(rolledOver[0].minutesCompletedToday, 0);
            node_assert_1.strict.equal(rolledOver[1].minutesCompletedToday, 0);
            rolledOver.forEach((habit, index) => {
                node_assert_1.strict.equal(habit.status, beforeRollover[index].status);
                node_assert_1.strict.ok(habit.updatedAt.getTime() >= beforeRollover[index].updatedAt.getTime());
            });
        },
    },
    {
        name: "repository enforces validation rules",
        fn: () => {
            const repo = new repositories_1.InMemoryHabitRepository();
            node_assert_1.strict.throws(() => repo.create({ name: "   ", targetMinutesPerDay: 1 }));
            node_assert_1.strict.throws(() => repo.create({ name: "Yoga", targetMinutesPerDay: 0 }));
            node_assert_1.strict.throws(() => repo.create({ name: "Yoga", targetMinutesPerDay: 30, minutesCompletedToday: -1 }));
            const habit = repo.create({ name: "Writing", targetMinutesPerDay: 30 });
            node_assert_1.strict.throws(() => repo.addMinutes(habit.id, 0));
            node_assert_1.strict.throws(() => repo.addMinutes(habit.id, -5));
            node_assert_1.strict.throws(() => repo.changeStatus("unknown", "in-progress"));
            node_assert_1.strict.throws(() => repo.resetMinutes("unknown"));
        },
    },
];
runTests(testCases);
