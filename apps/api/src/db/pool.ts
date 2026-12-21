import "dotenv/config";
import pg from "pg";

const { Pool } = pg;

export function getDatabaseUrl(): string {
  return (
    process.env.DATABASE_URL ||
    "postgresql://fincore:change_me_local_only@localhost:5432/fincore_db"
  );
}

export function createPool(connectionString = getDatabaseUrl()): pg.Pool {
  return new Pool({
    connectionString,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });
}

export async function isDatabaseReachable(pool: pg.Pool): Promise<boolean> {
  try {
    await pool.query("SELECT 1");
    return true;
  } catch {
    return false;
  }
}

