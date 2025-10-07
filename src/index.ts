import "dotenv/config";
import { buildServer } from "./server";
import { InMemoryHabitRepository } from "./repositories/in-memory";
import { PostgresHabitRepository } from "./repositories/postgres";
import { HabitRepository } from "./repositories/types";

function createRepository(): HabitRepository {
	const target = (process.env.HABIT_TRACKER_REPOSITORY ?? "memory").toLowerCase();

	if (target === "postgres") {
		return new PostgresHabitRepository();
	}

	return new InMemoryHabitRepository();
}

async function main(): Promise<void> {
	const repository = createRepository();
	const app = buildServer(repository);
	const port = Number.parseInt(process.env.PORT ?? "3000", 10);

	await new Promise<void>((resolve) => {
		app.listen(port, () => {
			console.log(`Habit tracker API listening on http://localhost:${port}`);
			resolve();
		});
	});
}

main().catch((error) => {
	console.error("Habit tracker failed", error);
	process.exitCode = 1;
});