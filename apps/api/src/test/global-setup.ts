import { resolve } from "node:path";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { createDb } from "../db/client";

/**
 * Integration tests run only when TEST_DATABASE_URL points at an empty,
 * disposable Postgres database (CI starts one; locally: `pnpm db:up` and
 * create a `kafeel_test` database). The schema is reset on every run.
 */
export default async function setup() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    console.warn("[test] TEST_DATABASE_URL not set: database tests are skipped");
    return;
  }
  const { db, pool } = createDb(url);
  await pool.query(
    "drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;",
  );
  await migrate(db, { migrationsFolder: resolve(import.meta.dirname, "../../drizzle") });
  await pool.end();
}
