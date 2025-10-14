import "dotenv/config";
import { strict as assert } from "node:assert";
import request from "supertest";
import { InMemoryHabitRepository } from "../src/repositories/in-memory";
import { PostgresHabitRepository } from "../src/repositories/postgres";
import { HabitRepository } from "../src/repositories/types";
import { runMigrations } from "../src/scripts/runMigrations";
import { __resetDatabaseConfigForTests } from "../src/config/database";
import { buildServer } from "../src/server";
import { Habit, createHabit, rolloverHabits } from "../src/habits";
import { describeHabits, summarizeHabits } from "../src/metrics";

interface TestCase {
  name: string;
  fn: () => void | Promise<void>;
}

function createStubRepository(overrides: Partial<HabitRepository>): HabitRepository {
  const notImplemented = async () => {
    throw new Error("Unexpected repository call");
  };

  return {
    create: overrides.create ?? notImplemented,
    findAll: overrides.findAll ?? notImplemented,
    findArchived: overrides.findArchived ?? notImplemented,
    addProgress: overrides.addProgress ?? notImplemented,
    changeStatus: overrides.changeStatus ?? notImplemented,
    updateDetails: overrides.updateDetails ?? notImplemented,
    resetProgress: overrides.resetProgress ?? notImplemented,
    rolloverAll: overrides.rolloverAll ?? notImplemented,
    delete: overrides.delete ?? notImplemented,
    clear: overrides.clear ?? notImplemented,
  };
}

async function runTests(testCases: TestCase[]): Promise<void> {
  let failures = 0;

  for (const testCase of testCases) {
    try {
      await testCase.fn();
      console.log(`✔ ${testCase.name}`);
    } catch (error) {
      failures += 1;
      console.error(`✖ ${testCase.name}`);
      console.error(error instanceof Error ? error.stack : error);
    }
  }

  if (failures > 0) {
    process.exitCode = 1;
  }
}

const testCases: TestCase[] = [
  {
    name: "create stores a time-based habit with defaults",
    fn: async () => {
      const repo = new InMemoryHabitRepository();
      const habit = await repo.create({ name: "Meditation", targetUnitsPerDay: 10 });

      assert.equal(habit.name, "Meditation");
      assert.equal(habit.measurement, "minutes");
      assert.equal(habit.status, "todo");
      assert.equal(habit.targetUnitsPerDay, 10);
      assert.equal(habit.completedUnitsToday, 0);
      assert.equal(habit.currentStreakDays, 0);
      assert.equal(habit.longestStreakDays, 0);
      assert.equal(habit.lastGoalMetOn, null);
  assert.equal(habit.notes, "");
  assert.equal(habit.archivedAt, null);

      const habits = await repo.findAll();
      assert.equal(habits.length, 1);
      assert.notStrictEqual(habits[0], habit, "findAll should return copies of habits");
  assert.equal(habits[0].notes, "");
  assert.equal(habits[0].archivedAt, null);

      await repo.clear();
      assert.equal((await repo.findAll()).length, 0);
    },
  },
  {
    name: "create supports occurrence-based habits without explicit target",
    fn: async () => {
      const repo = new InMemoryHabitRepository();
      const habit = await repo.create({ name: "Daily gratitude", measurement: "occurrences" });

      assert.equal(habit.measurement, "occurrences");
      assert.equal(habit.targetUnitsPerDay, 1);
      assert.equal(habit.completedUnitsToday, 0);
      assert.equal(habit.currentStreakDays, 0);
      assert.equal(habit.longestStreakDays, 0);

      const progress = await repo.addProgress(habit.id, 1);
      assert.equal(progress.completedUnitsToday, 1);

      const rollover = await repo.rolloverAll();
      assert.equal(rollover[0].completedUnitsToday, 0);
      assert.equal(rollover[0].currentStreakDays, 1);
      assert.equal(rollover[0].longestStreakDays, 1);
      assert.ok(rollover[0].lastGoalMetOn instanceof Date);
    },
  },
  {
    name: "addProgress accumulates units for multi-occurrence habits",
    fn: async () => {
      const repo = new InMemoryHabitRepository();
      const habit = await repo.create({
        name: "Thoughtful IG comments",
        measurement: "occurrences",
        targetUnitsPerDay: 12,
      });

      const afterFive = await repo.addProgress(habit.id, 5);
      assert.equal(afterFive.completedUnitsToday, 5);

      const afterRemaining = await repo.addProgress(habit.id, 7);
      assert.equal(afterRemaining.completedUnitsToday, 12);

      const reset = await repo.resetProgress(habit.id);
      assert.equal(reset.completedUnitsToday, 0);
    },
  },
  {
    name: "changeStatus updates status and timestamp",
    fn: async () => {
      const repo = new InMemoryHabitRepository();
      const habit = await repo.create({ name: "Steps", targetUnitsPerDay: 30 });
      const beforeUpdate = habit.updatedAt;

      const updated = await repo.changeStatus(habit.id, "in-progress");

      assert.equal(updated.status, "in-progress");
      assert.ok(updated.updatedAt.getTime() >= beforeUpdate.getTime());
    },
  },
  {
    name: "updateDetails edits metadata and clamps progress",
    fn: async () => {
      const repo = new InMemoryHabitRepository();
      const habit = await repo.create({ name: "Ride", measurement: "minutes", targetUnitsPerDay: 60 });

      await repo.addProgress(habit.id, 50);

      const updated = await repo.updateDetails(habit.id, {
        name: "Cycle",
        measurement: "occurrences",
        targetUnitsPerDay: 3,
        notes: "Morning ride",
      });

      assert.equal(updated.name, "Cycle");
      assert.equal(updated.measurement, "occurrences");
      assert.equal(updated.targetUnitsPerDay, 3);
      assert.equal(updated.completedUnitsToday, 3);
      assert.equal(updated.notes, "Morning ride");
      assert.ok(updated.updatedAt.getTime() >= habit.updatedAt.getTime());
    },
  },
  {
    name: "delete removes habit from repository",
    fn: async () => {
      const repo = new InMemoryHabitRepository();
      const first = await repo.create({ name: "Write", targetUnitsPerDay: 30 });
      await repo.create({ name: "Stretch", targetUnitsPerDay: 10 });

      const before = await repo.findAll();
      assert.equal(before.length, 2);

      await repo.delete(first.id);

      const after = await repo.findAll();
      assert.equal(after.length, 1);
      assert.equal(after[0].name, "Stretch");

      const archived = await repo.findArchived();
      assert.equal(archived.length, 1);
      assert.equal(archived[0].id, first.id);

      await assert.rejects(async () => {
        await repo.delete(first.id);
      }, /archived/i);
    },
  },
  {
    name: "rolloverAll resets progress for all habits",
    fn: async () => {
      const repo = new InMemoryHabitRepository();
      const habitA = await repo.create({ name: "Yoga", targetUnitsPerDay: 20 });
      const habitB = await repo.create({
        name: "Journaling",
        targetUnitsPerDay: 10,
        status: "in-progress",
      });

      await repo.addProgress(habitA.id, 5);
      await repo.addProgress(habitB.id, 3);

      const beforeRollover = await repo.findAll();

      const rolledOver = await repo.rolloverAll();

      assert.equal(rolledOver.length, 2);
      assert.equal(rolledOver[0].completedUnitsToday, 0);
      assert.equal(rolledOver[1].completedUnitsToday, 0);
  assert.equal(rolledOver[0].currentStreakDays, 0);
  assert.equal(rolledOver[1].currentStreakDays, 0);
  assert.equal(rolledOver[0].lastGoalMetOn, null);
  assert.equal(rolledOver[1].lastGoalMetOn, null);

      rolledOver.forEach((habit, index) => {
        assert.equal(habit.status, beforeRollover[index].status);
        assert.ok(habit.updatedAt.getTime() >= beforeRollover[index].updatedAt.getTime());
      });
    },
  },
  {
    name: "rolloverHabits tracks streaks across consecutive days",
    fn: () => {
      const store: Habit[] = [];
      createHabit(store, { name: "Read", measurement: "minutes", targetUnitsPerDay: 30 });

      const target = store[0].targetUnitsPerDay;
      store[0].completedUnitsToday = target;
      const dayOne = new Date("2024-05-01T05:00:00Z");

      let result = rolloverHabits(store, dayOne);
      assert.equal(result[0].currentStreakDays, 1);
      assert.equal(result[0].longestStreakDays, 1);
      assert.equal(result[0].lastGoalMetOn?.toISOString().slice(0, 10), "2024-05-01");

      store[0].completedUnitsToday = target;
      const dayTwo = new Date("2024-05-02T05:00:00Z");
      result = rolloverHabits(store, dayTwo);
      assert.equal(result[0].currentStreakDays, 2);
      assert.equal(result[0].longestStreakDays, 2);
      assert.equal(result[0].lastGoalMetOn?.toISOString().slice(0, 10), "2024-05-02");

      store[0].completedUnitsToday = target - 1;
      const dayThree = new Date("2024-05-03T05:00:00Z");
      result = rolloverHabits(store, dayThree);
      assert.equal(result[0].currentStreakDays, 0);
      assert.equal(result[0].longestStreakDays, 2);
      assert.equal(result[0].lastGoalMetOn?.toISOString().slice(0, 10), "2024-05-02");
    },
  },
  {
    name: "metrics helpers summarize progress and streaks",
    fn: () => {
      const store: Habit[] = [];
      const habit = createHabit(store, { name: "Sketch", measurement: "occurrences", targetUnitsPerDay: 5 });

      store[0].completedUnitsToday = 5;
      store[0].currentStreakDays = 3;
      store[0].longestStreakDays = 4;

      const stats = describeHabits(store);
      assert.equal(stats.length, 1);
      assert.equal(stats[0].goalMetToday, true);
      assert.equal(stats[0].progressTodayPercent, 1);

      const metrics = summarizeHabits(store);
      assert.equal(metrics.totals.totalHabits, 1);
      assert.equal(metrics.totals.goalsMetToday, 1);
      assert.equal(metrics.byStatus[habit.status], 1);
      assert.equal(metrics.progress.averageCompletionPercent, 1);
      assert.deepEqual(metrics.streaks.longestCurrent, {
        habitId: habit.id,
        habitName: habit.name,
        days: 3,
      });
      assert.deepEqual(metrics.streaks.longestEver, {
        habitId: habit.id,
        habitName: habit.name,
        days: 4,
      });
    },
  },
  {
    name: "HTTP API supports habit lifecycle with in-memory repository",
    fn: async () => {
      const repo = new InMemoryHabitRepository();
      const app = buildServer(repo);

      const listResponse = await request(app).get("/habits");
      assert.equal(listResponse.status, 200);
      assert.deepEqual(listResponse.body, { habits: [] });

      const createResponse = await request(app)
        .post("/habits")
        .send({ name: "Meditate", measurement: "minutes", targetUnitsPerDay: 25, notes: "Deep breathing" });
      assert.equal(createResponse.status, 201);
      const createdHabit = createResponse.body?.habit;
      assert.equal(createdHabit.name, "Meditate");
      assert.equal(createdHabit.targetUnitsPerDay, 25);
      assert.equal(createdHabit.notes, "Deep breathing");

      const progressResponse = await request(app)
        .post(`/habits/${createdHabit.id}/progress`)
        .send({ amount: 10 });
      assert.equal(progressResponse.status, 200);
      assert.equal(progressResponse.body?.habit.completedUnitsToday, 10);

      const statusResponse = await request(app)
        .post(`/habits/${createdHabit.id}/status`)
        .send({ status: "in-progress" });
      assert.equal(statusResponse.status, 200);
      assert.equal(statusResponse.body?.habit.status, "in-progress");

      const editResponse = await request(app)
        .patch(`/habits/${createdHabit.id}`)
        .send({
          name: "Morning Meditation",
          measurement: "occurrences",
          targetUnitsPerDay: 2,
          notes: "Short check-in",
        });
      assert.equal(editResponse.status, 200);
      assert.equal(editResponse.body?.habit.name, "Morning Meditation");
      assert.equal(editResponse.body?.habit.measurement, "occurrences");
      assert.equal(editResponse.body?.habit.targetUnitsPerDay, 2);
      assert.equal(editResponse.body?.habit.completedUnitsToday, 2);
      assert.equal(editResponse.body?.habit.notes, "Short check-in");

      const resetResponse = await request(app).post(`/habits/${createdHabit.id}/reset`).send();
      assert.equal(resetResponse.status, 200);
      assert.equal(resetResponse.body?.habit.completedUnitsToday, 0);

      await request(app)
        .post(`/habits/${createdHabit.id}/progress`)
        .send({ amount: 5 });
      await request(app)
        .post("/habits")
        .send({ name: "Hydrate", measurement: "occurrences", targetUnitsPerDay: 8 });

      const rolloverResponse = await request(app).post("/habits/rollover").send();
      assert.equal(rolloverResponse.status, 200);
      assert.equal(rolloverResponse.body?.habits.length, 2);
      rolloverResponse.body.habits.forEach((habit: { completedUnitsToday: number }) => {
        assert.equal(habit.completedUnitsToday, 0);
      });

      const statsResponse = await request(app).get("/stats").expect(200);
      assert.equal(statsResponse.body.habits.length, 2);
      statsResponse.body.habits.forEach((habit: { goalMetToday: boolean; updatedAt: string }) => {
        assert.equal(typeof habit.goalMetToday, "boolean");
        assert.ok(typeof habit.updatedAt === "string");
      });

      const metricsResponse = await request(app).get("/metrics").expect(200);
      assert.equal(metricsResponse.body.metrics.totals.totalHabits, 2);
      assert.ok("averageCompletionPercent" in metricsResponse.body.metrics.progress);

      const deleteResponse = await request(app).delete(`/habits/${createdHabit.id}`).send();
      assert.equal(deleteResponse.status, 204);

      const afterDelete = await request(app).get("/habits").expect(200);
      assert.equal(afterDelete.body.habits.length, 1);
      assert.equal(afterDelete.body.habits[0].name, "Hydrate");

  const archivedResponse = await request(app).get("/habits/archive").expect(200);
  assert.equal(archivedResponse.body?.habits.length, 1);
  assert.equal(archivedResponse.body.habits[0].name, "Morning Meditation");
    },
  },
  {
    name: "HTTP API rejects invalid payloads with clear validation errors",
    fn: async () => {
      const app = buildServer(new InMemoryHabitRepository());

      await request(app)
        .post("/habits")
        .send({ targetUnitsPerDay: 5 })
        .expect(400)
        .expect(({ body }) => {
          assert.equal(body.error, "Habit name is required");
        });

      await request(app)
        .post("/habits")
        .send({ name: "Read", notes: 42 })
        .expect(400)
        .expect(({ body }) => {
          assert.match(body.error, /notes must be a string/i);
        });

      await request(app)
        .post("/habits/123/progress")
        .send({ amount: 0 })
        .expect(400)
        .expect(({ body }) => {
          assert.match(body.error, /amount must be a positive number/i);
        });

      await request(app)
        .patch("/habits/123")
        .send({})
        .expect(400)
        .expect(({ body }) => {
          assert.match(body.error, /provide at least one field/i);
        });
    },
  },
  {
    name: "HTTP API surfaces repository failures with helpful status codes",
    fn: async () => {
      const configErrorRepo = createStubRepository({
        findAll: async () => {
          throw new Error("DATABASE_URL is not set");
        },
      });

      const configErrorApp = buildServer(configErrorRepo);
      await request(configErrorApp)
        .get("/habits")
        .expect(500)
        .expect(({ body }) => {
          assert.equal(body.error, "Database configuration error");
        });

      const notFoundRepo = createStubRepository({
        updateDetails: async () => {
          throw new Error("Habit with id abc not found");
        },
      });

      const notFoundApp = buildServer(notFoundRepo);
      await request(notFoundApp)
        .patch("/habits/abc")
        .send({ name: "Updated" })
        .expect(404)
        .expect(({ body }) => {
          assert.match(body.error, /not found/i);
        });
    },
  },
  {
    name: "repository enforces validation rules",
    fn: async () => {
      const repo = new InMemoryHabitRepository();
      await assert.rejects(async () => {
        await repo.create({ name: "   ", targetUnitsPerDay: 1 });
      });
      await assert.rejects(async () => {
        await repo.create({ name: "Yoga", targetUnitsPerDay: 0 });
      });
      await assert.rejects(async () => {
        await repo.create({
          name: "Yoga",
          targetUnitsPerDay: 30,
          completedUnitsToday: -1,
        });
      });

      const habit = await repo.create({ name: "Writing", targetUnitsPerDay: 30 });
      await assert.rejects(async () => {
        await repo.addProgress(habit.id, 0);
      });
      await assert.rejects(async () => {
        await repo.addProgress(habit.id, -5);
      });
      await assert.rejects(async () => {
        await repo.changeStatus("unknown", "in-progress");
      });
      await assert.rejects(async () => {
        await repo.resetProgress("unknown");
      });
      await assert.rejects(async () => {
        await repo.updateDetails(habit.id, {} as never);
      });
      await assert.rejects(async () => {
        await repo.updateDetails(habit.id, { targetUnitsPerDay: 0 });
      });
      await assert.rejects(async () => {
        await repo.updateDetails("missing", { name: "Updated" });
      });
      await assert.rejects(async () => {
        await repo.delete("missing");
      });
    },
  },
  {
    name: "postgres repository requires configured DATABASE_URL before use",
    fn: async () => {
      const previousUrl = process.env.DATABASE_URL;
      delete process.env.DATABASE_URL;

      await __resetDatabaseConfigForTests({ envLoaded: true });

      const repo = new PostgresHabitRepository();

      await assert.rejects(async () => {
        await repo.findAll();
      }, /DATABASE_URL/);
      await assert.rejects(async () => {
        await repo.create({ name: "Test", targetUnitsPerDay: 5 });
      }, /DATABASE_URL/);
      await assert.rejects(async () => {
        await repo.addProgress("1", 1);
      }, /DATABASE_URL/);
      await assert.rejects(async () => {
        await repo.changeStatus("1", "todo");
      }, /DATABASE_URL/);
      await assert.rejects(async () => {
        await repo.resetProgress("1");
      }, /DATABASE_URL/);
      await assert.rejects(async () => {
        await repo.rolloverAll();
      }, /DATABASE_URL/);
      await assert.rejects(async () => {
        await repo.updateDetails("1", { name: "Patch" });
      }, /DATABASE_URL/);
      await assert.rejects(async () => {
        await repo.delete("1");
      }, /DATABASE_URL/);
      await assert.rejects(async () => {
        await repo.clear();
      }, /DATABASE_URL/);

      if (previousUrl !== undefined) {
        process.env.DATABASE_URL = previousUrl;
      }

      await __resetDatabaseConfigForTests();
    },
  },
  {
    name: "postgres repository integration (set RUN_POSTGRES_TESTS=1 to enable)",
    fn: async () => {
      if (process.env.RUN_POSTGRES_TESTS !== "1") {
        console.log("↩ skipping Postgres integration test (set RUN_POSTGRES_TESTS=1 to enable)");
        return;
      }

      if (!process.env.DATABASE_URL) {
        throw new Error("RUN_POSTGRES_TESTS=1 but DATABASE_URL is not set");
      }

      const repo = new PostgresHabitRepository();

      try {
        await runMigrations();
        await repo.clear();

        const deepWork = await repo.create({
          name: "Deep work",
          measurement: "minutes",
          targetUnitsPerDay: 90,
          notes: "Focus block",
        });

        assert.equal(deepWork.completedUnitsToday, 0);
        assert.equal(deepWork.status, "todo");

        const afterProgress = await repo.addProgress(deepWork.id, 30);
        assert.equal(afterProgress.completedUnitsToday, 30);

        const afterStatus = await repo.changeStatus(deepWork.id, "in-progress");
        assert.equal(afterStatus.status, "in-progress");

        const afterReset = await repo.resetProgress(deepWork.id);
        assert.equal(afterReset.completedUnitsToday, 0);

        await repo.addProgress(deepWork.id, 60);

        const patched = await repo.updateDetails(deepWork.id, {
          name: "Deep focus",
          targetUnitsPerDay: 45,
          notes: "Laser focus",
        });
        assert.equal(patched.name, "Deep focus");
        assert.equal(patched.targetUnitsPerDay, 45);
        assert.equal(patched.completedUnitsToday, 45);
        assert.equal(patched.notes, "Laser focus");

        const hydration = await repo.create({
          name: "Hydration",
          measurement: "occurrences",
          targetUnitsPerDay: 8,
        });

        const habitsBeforeRollover = await repo.findAll();
        assert.equal(habitsBeforeRollover.length, 2);

        const afterRollover = await repo.rolloverAll();
        assert.equal(afterRollover.length, 2);
        afterRollover.forEach((habit) => {
          assert.equal(habit.completedUnitsToday, 0);
        });

        await repo.delete(deepWork.id);
        const afterDelete = await repo.findAll();
        assert.equal(afterDelete.length, 1);
        assert.equal(afterDelete[0].id, hydration.id);

  const archived = await repo.findArchived();
  assert.equal(archived.length, 1);
  assert.equal(archived[0].id, deepWork.id);

        await repo.clear();

        const remaining = await repo.findAll();
        assert.equal(remaining.length, 0);
  assert.equal((await repo.findArchived()).length, 0);
      } finally {
        await __resetDatabaseConfigForTests();
      }
    },
  },
  {
    name: "HTTP API integration with Postgres repository (set RUN_POSTGRES_TESTS=1 to enable)",
    fn: async () => {
      if (process.env.RUN_POSTGRES_TESTS !== "1") {
        console.log("↩ skipping Postgres HTTP API test (set RUN_POSTGRES_TESTS=1 to enable)");
        return;
      }

      if (!process.env.DATABASE_URL) {
        throw new Error("RUN_POSTGRES_TESTS=1 but DATABASE_URL is not set");
      }

      const repo = new PostgresHabitRepository();

      try {
        await runMigrations();
        await repo.clear();

        const app = buildServer(repo);

        const createResponse = await request(app)
          .post("/habits")
          .send({ name: "Read", measurement: "minutes", targetUnitsPerDay: 40, notes: "Chapter a day" });
        assert.equal(createResponse.status, 201);
        const createdHabit = createResponse.body?.habit;
        assert.ok(createdHabit?.id, "Habit id should be present");
        assert.equal(createdHabit.notes, "Chapter a day");

        await request(app)
          .post(`/habits/${createdHabit.id}/progress`)
          .send({ amount: 15 })
          .expect(200)
          .expect(({ body }) => {
            assert.equal(body.habit.completedUnitsToday, 15);
          });

        await request(app)
          .post(`/habits/${createdHabit.id}/status`)
          .send({ status: "in-progress" })
          .expect(200)
          .expect(({ body }) => {
            assert.equal(body.habit.status, "in-progress");
          });

        await request(app)
          .post(`/habits/${createdHabit.id}/reset`)
          .send()
          .expect(200)
          .expect(({ body }) => {
            assert.equal(body.habit.completedUnitsToday, 0);
          });

        await request(app)
          .post(`/habits/${createdHabit.id}/progress`)
          .send({ amount: 10 })
          .expect(200);

        await request(app)
          .post("/habits")
          .send({ name: "Stretch", measurement: "occurrences" })
          .expect(201);

        const listBefore = await request(app).get("/habits").expect(200);
        assert.equal(listBefore.body?.habits.length, 2);

        await request(app)
          .post("/habits/rollover")
          .send()
          .expect(200)
          .expect(({ body }) => {
            assert.equal(body.habits.length, 2);
            body.habits.forEach((habit: { completedUnitsToday: number }) => {
              assert.equal(habit.completedUnitsToday, 0);
            });
          });

        const statsResponse = await request(app).get("/stats");
        assert.equal(statsResponse.status, 200);
        assert.equal(statsResponse.body.habits.length, 2);

        const metricsResponse = await request(app).get("/metrics");
        assert.equal(metricsResponse.status, 200);
        assert.equal(metricsResponse.body.metrics.totals.totalHabits, 2);

        await request(app).delete(`/habits/${createdHabit.id}`).expect(204);

        const listAfter = await request(app).get("/habits").expect(200);
        assert.equal(listAfter.body?.habits.length, 1);

  const archivedResponse = await request(app).get("/habits/archive").expect(200);
  assert.equal(archivedResponse.body?.habits.length, 1);
      } finally {
        await repo.clear().catch(() => undefined);
        await __resetDatabaseConfigForTests();
      }
    },
  },
];

runTests(testCases).catch((error) => {
  console.error("Unexpected test runner failure", error);
  process.exitCode = 1;
});
