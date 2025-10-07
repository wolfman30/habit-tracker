import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { closeDatabasePool, getDatabasePool } from "../config/database";

export async function runMigrations(): Promise<void> {
  const migrationsDir = path.resolve(process.cwd(), "scripts/migrations");
  const entries = await readdir(migrationsDir, { withFileTypes: true }).catch((error) => {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      console.warn("No migrations directory found at", migrationsDir);
      return [];
    }

    throw error;
  });

  const sqlFiles = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".sql"))
    .map((entry) => entry.name)
    .sort();

  if (sqlFiles.length === 0) {
    console.log("No migrations to run.");
    return;
  }

  const pool = getDatabasePool();

  for (const fileName of sqlFiles) {
    const filePath = path.join(migrationsDir, fileName);
    const sql = await readFile(filePath, "utf8");
    console.log(`Applying migration ${fileName}...`);
    await pool.query(sql);
  }

  console.log("All migrations applied.");
}

if (require.main === module) {
  runMigrations()
    .catch((error) => {
      console.error("Migration failed", error);
      process.exitCode = 1;
    })
    .finally(async () => {
      await closeDatabasePool().catch((error) => {
        console.error("Failed to close database pool", error);
      });
    });
}
