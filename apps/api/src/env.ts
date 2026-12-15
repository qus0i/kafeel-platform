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
  /** Resend API key for password-reset and verification codes. Without it codes are only logged (dev). */
  RESEND_API_KEY: z.string().optional(),
  /** Sender for auth emails, on a domain verified in Resend, e.g. "Kafeel <no-reply@mail.example.com>". */
  EMAIL_FROM: z.string().optional(),
  /** Google sign-in (OAuth "Web application" client). Both or neither. */
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  /** Sign in with Apple from the iOS app: the bundle ids whose Apple tokens are accepted. */
  APPLE_BUNDLE_IDS: csv,
  /** Chat translation: Azure Translator for most languages ... */
  AZURE_TRANSLATOR_KEY: z.string().optional(),
  /** ... with the resource's region (e.g. westeurope) for regional resources. */
  AZURE_TRANSLATOR_REGION: z.string().optional(),
  /** ... and Google Cloud Translation for Oromo and Twi, which Azure lacks. */
  GOOGLE_TRANSLATE_API_KEY: z.string().optional(),
  /** Screen sharing: the LiveKit server's public URL (wss://rtc.example.com) and an API key pair from its LIVEKIT_KEYS. */
  LIVEKIT_URL: z.url().optional(),
  LIVEKIT_API_KEY: z.string().optional(),
  LIVEKIT_API_SECRET: z.string().optional(),
  /**
   * Payment gateway for sponsor subscriptions. "none" hides paying; "sandbox"
   * is a fake checkout page for testing (refused in production). The client's
   * real gateway gets its own value once chosen.
   */
  BILLING_GATEWAY: z.enum(["none", "sandbox"]).default("none"),
  /** Who runs the service, as named in the privacy policy and terms (/legal/*). */
  LEGAL_OPERATOR: z.string().optional(),
  /** Contact address in the privacy policy, terms and account-deletion page. */
  SUPPORT_EMAIL: z.email().optional(),
});

export type Env = z.infer<typeof envSchema>;

/** Parses process.env once at startup and fails fast with a readable message. */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema
    .refine((e) => !(e.NODE_ENV === "production" && e.BILLING_GATEWAY === "sandbox"), {
      path: ["BILLING_GATEWAY"],
      message: "the sandbox gateway cannot run in production",
    })
    .safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`);
    throw new Error(`Invalid environment variables:\n${issues.join("\n")}`);
  }
  return parsed.data;
}
