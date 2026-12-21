import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import pg from "pg";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../../../../.env") });
dotenv.config();

const { Pool } = pg;

export function getDatabaseUrl(): string {
  const url = process.env.DATABASE_URL?.trim();
  if (url) return url;
  if (process.env.NODE_ENV === "production") {
    throw new Error("DATABASE_URL is required in production.");
  }
  return "postgresql://fincore:change_me_local_only@localhost:5432/fincore_db";
}

function buildSslConfig(connectionString: string): pg.PoolConfig["ssl"] {
  const caPath = process.env.DATABASE_SSL_CA_PATH?.trim();
  if (caPath) {
    return {
      ca: fs.readFileSync(caPath, "utf8"),
      rejectUnauthorized: true,
    };
  }

  const wantsSsl =
    /sslmode=(require|verify-ca|verify-full)/i.test(connectionString) ||
    connectionString.includes(".rds.amazonaws.com") ||
    process.env.DATABASE_SSL === "true";

  if (!wantsSsl) return undefined;

  // Encrypted TLS for managed RDS/Lightsail when the RDS CA bundle is not mounted.
  // For strict CA verification in prod, set DATABASE_SSL_CA_PATH to the AWS RDS bundle.
  return { rejectUnauthorized: false };
}

function stripSslModeParam(connectionString: string): string {
  try {
    const parsed = new URL(connectionString);
    parsed.searchParams.delete("sslmode");
    return parsed.toString();
  } catch {
    return connectionString;
  }
}

export function createPool(connectionString = getDatabaseUrl()): pg.Pool {
  const ssl = buildSslConfig(connectionString);
  return new Pool({
    connectionString: ssl ? stripSslModeParam(connectionString) : connectionString,
    ssl,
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

