import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { loadEnv } from "../env";
import { createDb } from "./client";

/** Applies pending SQL migrations from ./drizzle. Run before starting a new API version. */
const migrationsFolder = resolve(process.env.MIGRATIONS_DIR ?? "drizzle");

if (!existsSync(resolve(migrationsFolder, "meta/_journal.json"))) {
  console.log(`[migrate] no migrations in ${migrationsFolder}, nothing to do`);
  process.exit(0);
}

const env = loadEnv();
const { db, pool } = createDb(env.DATABASE_URL);
await migrate(db, { migrationsFolder });
await pool.end();
console.log("[migrate] done");
