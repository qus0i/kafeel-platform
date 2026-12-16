import { parseArgs } from "node:util";
import { createDb } from "../db/client";
import { loadEnv } from "../env";
import { resetAdminTwoFactor } from "../modules/auth/two-factor";

/**
 * Removes an admin's authenticator app when the phone and the backup codes are
 * both lost, and signs the admin out everywhere. The next sign-in with the
 * password sets the app up again.
 *
 *   node dist/reset-admin-2fa.js --email admin@example.com
 */
const { values } = parseArgs({ options: { email: { type: "string" } } });
if (!values.email) {
  console.error("usage: reset-admin-2fa --email <email>");
  process.exit(2);
}

const env = loadEnv();
const { db, pool } = createDb(env.DATABASE_URL);

try {
  if ((await resetAdminTwoFactor(db, values.email)) === "reset") {
    console.log(`Two-factor removed for ${values.email}, and every session signed out.`);
  } else {
    console.error(`No admin account with ${values.email}.`);
    process.exitCode = 1;
  }
} finally {
  await pool.end();
}
