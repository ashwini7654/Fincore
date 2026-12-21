import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type pg from "pg";
import { createPool } from "./pool.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_MIGRATIONS_DIR = path.resolve(
  __dirname,
  "../../db/migrations"
);

export interface MigrationResult {
  applied: string[];
  skipped: string[];
}

/**
 * Idempotent SQL migration runner.
 * Tracks applied files and SHA-256 checksums inside `schema_migrations`.
 * Each migration runs inside its own transaction so failures roll back cleanly.
 */
export async function runMigrations(
  pool: pg.Pool,
  migrationsDir = DEFAULT_MIGRATIONS_DIR
): Promise<MigrationResult> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename    TEXT PRIMARY KEY,
      checksum    TEXT NOT NULL,
      applied_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  const files = (await readdir(migrationsDir))
    .filter((f) => f.endsWith(".sql"))
    .sort();

  const applied: string[] = [];
  const skipped: string[] = [];

  for (const filename of files) {
    const fullPath = path.join(migrationsDir, filename);
    const sql = await readFile(fullPath, "utf8");
    const checksum = createHash("sha256").update(sql).digest("hex");

    const existing = await pool.query<{ checksum: string }>(
      "SELECT checksum FROM schema_migrations WHERE filename = $1",
      [filename]
    );

    if (existing.rowCount && existing.rowCount > 0) {
      if (existing.rows[0].checksum !== checksum) {
        throw new Error(
          `Migration checksum mismatch for ${filename}. Do not edit already-applied migrations; add a new migration file instead.`
        );
      }
      skipped.push(filename);
      continue;
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(sql);
      await client.query(
        "INSERT INTO schema_migrations (filename, checksum) VALUES ($1, $2)",
        [filename, checksum]
      );
      await client.query("COMMIT");
      applied.push(filename);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  return { applied, skipped };
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  const pool = createPool();
  runMigrations(pool)
    .then(({ applied, skipped }) => {
      console.log(
        `[migrate] Done. Applied: ${applied.length} (${applied.join(", ") || "none"}), Skipped: ${skipped.length}`
      );
    })
    .catch((err) => {
      console.error("[migrate] Failed:", err instanceof Error ? err.message : err);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}

