import { z } from "zod";

const csv = z
  .string()
  .default("")
  .transform((v) =>
    v
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  );

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "staging", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.url(),
  CORS_ORIGINS: csv,
  APP_VERSION: z.string().default("dev"),
  /** Signs session cookies. At least 32 random characters: `openssl rand -base64 32`. */
  BETTER_AUTH_SECRET: z.string().min(32),
  /** The API's own public URL, e.g. https://api.example.com. */
  BETTER_AUTH_URL: z.url(),
  /** Extra origins Better Auth accepts, e.g. the apps' deep-link schemes (kafeel-sponsor://). */
  AUTH_TRUSTED_ORIGINS: csv,
  /** Public URL of the files Worker (receipts). Without it receipt uploads are refused. */
  FILES_URL: z.url().optional(),
  /** Shared with the files Worker (`wrangler secret put FILES_SIGNING_KEY`). */
  FILES_SIGNING_KEY: z.string().min(32).optional(),
  /** Optional Expo access token, required only if "enhanced push security" is on in Expo. */
  EXPO_ACCESS_TOKEN: z.string().optional(),
});

export type Env = z.infer<typeof envSchema>;

/** Parses process.env once at startup and fails fast with a readable message. */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`);
    throw new Error(`Invalid environment variables:\n${issues.join("\n")}`);
  }
  return parsed.data;
}
