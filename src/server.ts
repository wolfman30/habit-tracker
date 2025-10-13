import path from "node:path";
import express, { NextFunction, Request, Response } from "express";
import { HabitRepository } from "./repositories/types";
import { HabitDetailsUpdate, HabitSeed, HabitStatus } from "./habits";
import { describeHabits, summarizeHabits } from "./metrics";

function asyncHandler(handler: (req: Request, res: Response) => Promise<void>) {
  return (req: Request, res: Response, next: NextFunction): void => {
    handler(req, res).catch(next);
  };
}

function normalizeHabitSeed(input: unknown): HabitSeed {
  if (typeof input !== "object" || input === null) {
    throw new Error("Request body must be an object");
  }

  const seed = input as Partial<HabitSeed>;

  if (typeof seed.name !== "string") {
    throw new Error("Habit name is required");
  }

  const result: HabitSeed = {
    name: seed.name,
  };

  if (seed.measurement !== undefined) {
    result.measurement = seed.measurement;
  }
  if (seed.targetUnitsPerDay !== undefined) {
    result.targetUnitsPerDay = Number(seed.targetUnitsPerDay);
  }
  if (seed.status !== undefined) {
    result.status = seed.status;
  }
  if (seed.completedUnitsToday !== undefined) {
    result.completedUnitsToday = Number(seed.completedUnitsToday);
  }
  if (seed.notes !== undefined) {
    if (typeof seed.notes !== "string") {
      throw new Error("notes must be a string");
    }
    result.notes = seed.notes;
  }

  return result;
}

function readPositiveAmount(input: unknown): number {
  const amount = typeof input === "string" ? Number(input) : input;
  if (typeof amount !== "number" || Number.isNaN(amount) || amount <= 0) {
    throw new Error("amount must be a positive number");
  }

  return amount;
}

function readStatus(input: unknown): HabitStatus {
  if (input !== "todo" && input !== "in-progress" && input !== "done") {
    throw new Error("status must be one of: todo, in-progress, done");
  }

  return input;
}

function readHabitUpdate(input: unknown): HabitDetailsUpdate {
  if (typeof input !== "object" || input === null) {
    throw new Error("Request body must be an object");
  }

  const raw = input as Record<string, unknown>;
  const patch: HabitDetailsUpdate = {};
  let hasField = false;

  if (Object.prototype.hasOwnProperty.call(raw, "name")) {
    if (raw.name === undefined || raw.name === null) {
      throw new Error("name must be a string");
    }
    if (typeof raw.name !== "string") {
      throw new Error("name must be a string");
    }
    patch.name = raw.name;
    hasField = true;
  }

  if (Object.prototype.hasOwnProperty.call(raw, "measurement")) {
    if (raw.measurement !== "minutes" && raw.measurement !== "occurrences") {
      throw new Error("measurement must be either minutes or occurrences");
    }
    patch.measurement = raw.measurement;
    hasField = true;
  }

  if (Object.prototype.hasOwnProperty.call(raw, "targetUnitsPerDay")) {
    const numeric = Number(raw.targetUnitsPerDay);
    if (!Number.isFinite(numeric) || numeric <= 0) {
      throw new Error("targetUnitsPerDay must be a positive number");
    }
    patch.targetUnitsPerDay = numeric;
    hasField = true;
  }

  if (Object.prototype.hasOwnProperty.call(raw, "notes")) {
    if (raw.notes !== undefined && raw.notes !== null && typeof raw.notes !== "string") {
      throw new Error("notes must be a string");
    }
    patch.notes = typeof raw.notes === "string" ? raw.notes : "";
    hasField = true;
  }

  if (!hasField) {
    throw new Error("Provide at least one field to update");
  }

  return patch;
}

function mapRepositoryError(error: unknown): { status: number; message: string } {
  if (error instanceof Error) {
    if (/not found/i.test(error.message)) {
      return { status: 404, message: error.message };
    }

    if (/DATABASE_URL/i.test(error.message)) {
      return { status: 500, message: "Database configuration error" };
    }

    return { status: 400, message: error.message };
  }

  return { status: 500, message: "Unknown error" };
}

export function buildServer(repository: HabitRepository) {
  const app = express();
  const staticDir = path.join(__dirname, "..", "public");

  app.use(express.json());
  app.use(express.static(staticDir));

  app.get("/", (_req, res) => {
    res.sendFile(path.join(staticDir, "index.html"));
  });

  app.get(
    "/health",
    asyncHandler(async (_req, res) => {
      res.json({ status: "ok" });
    }),
  );

  app.get(
    "/habits",
    asyncHandler(async (_req, res) => {
      const habits = await repository.findAll();
      res.json({ habits });
    }),
  );

  app.get(
    "/habits/archive",
    asyncHandler(async (_req, res) => {
      const habits = await repository.findArchived();
      res.json({ habits });
    }),
  );

  app.get(
    "/stats",
    asyncHandler(async (_req, res) => {
      const habits = await repository.findAll();
      const stats = describeHabits(habits).map((habit) => ({
        ...habit,
        lastGoalMetOn: habit.lastGoalMetOn ? habit.lastGoalMetOn.toISOString() : null,
        updatedAt: habit.updatedAt.toISOString(),
      }));
      res.json({ habits: stats });
    }),
  );

  app.get(
    "/metrics",
    asyncHandler(async (_req, res) => {
      const habits = await repository.findAll();
      const metrics = summarizeHabits(habits);
      res.json({ metrics });
    }),
  );

  app.post(
    "/habits",
    asyncHandler(async (req, res) => {
      const seed = normalizeHabitSeed(req.body);
      const habit = await repository.create(seed);
      res.status(201).json({ habit });
    }),
  );

  app.post(
    "/habits/:id/progress",
    asyncHandler(async (req, res) => {
      const amount = readPositiveAmount(req.body?.amount);
      const habit = await repository.addProgress(req.params.id, amount);
      res.json({ habit });
    }),
  );

  app.post(
    "/habits/:id/status",
    asyncHandler(async (req, res) => {
      const status = readStatus(req.body?.status);
      const habit = await repository.changeStatus(req.params.id, status);
      res.json({ habit });
    }),
  );

  app.patch(
    "/habits/:id",
    asyncHandler(async (req, res) => {
      const patch = readHabitUpdate(req.body);
      const habit = await repository.updateDetails(req.params.id, patch);
      res.json({ habit });
    }),
  );

  app.post(
    "/habits/:id/reset",
    asyncHandler(async (req, res) => {
      const habit = await repository.resetProgress(req.params.id);
      res.json({ habit });
    }),
  );

  app.delete(
    "/habits/:id",
    asyncHandler(async (req, res) => {
      await repository.delete(req.params.id);
      res.status(204).end();
    }),
  );

  app.post(
    "/habits/rollover",
    asyncHandler(async (_req, res) => {
      const habits = await repository.rolloverAll();
      res.json({ habits });
    }),
  );

  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const mapped = mapRepositoryError(error);
    res.status(mapped.status).json({ error: mapped.message });
  });

  return app;
}

export type HabitServer = ReturnType<typeof buildServer>;
