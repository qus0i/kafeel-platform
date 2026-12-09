import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { eq } from "drizzle-orm";
import { createDb } from "../db/client";
import { sessions, users } from "../db/schema";
import { loadEnv } from "../env";
import { createMailer } from "../lib/mailer";
import { createAuth } from "../modules/auth/auth";

/**
 * Creates an admin account. Admins never come from public sign-up.
 *
 *   node dist/create-admin.js --email admin@example.com --name "Admin"
 *
 * The password is read from ADMIN_PASSWORD, or asked for on the terminal.
 */
const { values } = parseArgs({
  options: { email: { type: "string" }, name: { type: "string" } },
});
if (!values.email || !values.name) {
  console.error('usage: create-admin --email <email> --name "<name>"');
  process.exit(2);
}

let password = process.env.ADMIN_PASSWORD;
if (!password) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  password = await rl.question("Password (min 12 characters): ");
  rl.close();
}
if (password.length < 12) {
  console.error("Password must be at least 12 characters.");
  process.exit(2);
}

const env = loadEnv();
const { db, pool } = createDb(env.DATABASE_URL);
const auth = createAuth(db, env, createMailer(env));

try {
  const email = values.email.toLowerCase();
  const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  if (existing) {
    console.error(`An account with ${email} already exists.`);
    process.exitCode = 1;
  } else {
    const { user } = await auth.api.signUpEmail({ body: { email, name: values.name, password } });
    await db.update(users).set({ role: "admin", emailVerified: true }).where(eq(users.id, user.id));
    // Sign-up opened a session; admins sign in from the app instead.
    await db.delete(sessions).where(eq(sessions.userId, user.id));
    console.log(`Admin ${email} created.`);
  }
} finally {
  await pool.end();
}
