import { config as loadEnv } from "dotenv";
import { Pool, PoolConfig } from "pg";

type NullablePool = Pool | null;

let envLoaded = false;
let pool: NullablePool = null;

function ensureEnvLoaded(): void {
  if (envLoaded) {
    return;
  }

  const path = process.env.DOTENV_CONFIG_PATH;
  loadEnv(path ? { path } : undefined);
  envLoaded = true;
}

function createPool(): Pool {
  const connectionString = process.env.DATABASE_URL;

  if (!connectionString) {
    throw new Error("DATABASE_URL environment variable is required");
  }

  const config: PoolConfig = {
    connectionString,
  };

  const sslMode = process.env.PGSSLMODE;
  if (sslMode && sslMode.toLowerCase() === "require") {
    config.ssl = { rejectUnauthorized: false };
  }

  const createdPool = new Pool(config);
  createdPool.on("error", (error: Error) => {
    console.error("PostgreSQL pool encountered an unexpected error", error);
  });

  return createdPool;
}

export function getDatabasePool(): Pool {
  ensureEnvLoaded();

  if (!pool) {
    pool = createPool();
  }

  return pool;
}

export async function closeDatabasePool(): Promise<void> {
  if (pool) {
    const currentPool = pool;
    pool = null;
    await currentPool.end();
  }
}

export async function __resetDatabaseConfigForTests(options?: { envLoaded?: boolean }): Promise<void> {
  await closeDatabasePool();

  if (options && Object.prototype.hasOwnProperty.call(options, "envLoaded")) {
    envLoaded = options.envLoaded ?? false;
  } else {
    envLoaded = false;
  }
}

export type DatabasePool = Pool;
