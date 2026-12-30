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

/** An empty value in an env file (`NAME=`) means "not set". */
const unsetIfEmpty = <T extends z.ZodType>(schema: T) =>
  z.preprocess((v) => (v === "" ? undefined : v), schema);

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
  /** Lets scripts/release.mjs publish app builds and notify every phone (openssl rand -hex 32). */
  RELEASE_TOKEN: unsetIfEmpty(z.string().min(32).optional()),
  /** Resend API key for password-reset and verification codes. Without it codes are only logged (dev). */
  RESEND_API_KEY: z.string().optional(),
  /** Sender for auth emails, on a domain verified in Resend, e.g. "Kafeel <no-reply@mail.example.com>". */
  EMAIL_FROM: z.string().optional(),
  /** Google sign-in (OAuth "Web application" client). Both or neither. */
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  /** Sign in with Apple from the iOS app: the bundle ids whose Apple tokens are accepted. */
  APPLE_BUNDLE_IDS: csv,
  /**
   * "Sign in with Apple" key (Apple Developer > Keys), used to revoke a user's
   * Apple tokens when they delete their account. All three or none.
   */
  APPLE_TEAM_ID: z.string().optional(),
  APPLE_KEY_ID: z.string().optional(),
  /** The .p8 key's PEM text; newlines may be written as \n. */
  APPLE_PRIVATE_KEY: z.string().optional(),
  /** Chat translation: Azure Translator for most languages ... */
  AZURE_TRANSLATOR_KEY: z.string().optional(),
  /** ... with the resource's region (e.g. westeurope) for regional resources. */
  AZURE_TRANSLATOR_REGION: z.string().optional(),
  /** ... and Google Cloud Translation for Oromo and Twi, which Azure lacks. */
  GOOGLE_TRANSLATE_API_KEY: z.string().optional(),
  /** Listening to chat messages: Gemini API key (Google AI). Without it the app has no listen button. */
  GEMINI_API_KEY: z.string().optional(),
  /** Screen sharing: the LiveKit server's public URL (wss://rtc.example.com) and an API key pair from its LIVEKIT_KEYS. */
  LIVEKIT_URL: z.url().optional(),
  LIVEKIT_API_KEY: z.string().optional(),
  LIVEKIT_API_SECRET: z.string().optional(),
  /**
   * Payment gateway for sponsor subscriptions. "none" hides paying; "sandbox"
   * is a fake checkout page for testing; "free" gives every sponsor a
   * subscription without a payment step, for client trials. Both are refused in
   * production. The client's real gateway gets its own value once chosen.
   */
  BILLING_GATEWAY: z.enum(["none", "sandbox", "free"]).default("none"),
  /**
   * In-app subscription (decision 0005). The product id is the same in App
   * Store Connect and Play Console.
   */
  STORE_PRODUCT_ID: z.string().default("kafeel_sponsor_monthly"),
  /** App Store: the app's Apple ID (App Store Connect → App Information). Turns iOS purchases on. */
  APPLE_APP_ID: unsetIfEmpty(z.coerce.number().int().positive().optional()),
  APPLE_IAP_BUNDLE_ID: z.string().default("com.kafeel.sponsor"),
  /** Google Play: service account JSON key (one line) with access to the app. Turns Android purchases on. */
  GOOGLE_PLAY_SERVICE_ACCOUNT: unsetIfEmpty(
    z
      .string()
      .refine((v) => {
        try {
          const j = JSON.parse(v);
          return Boolean(j.client_email && j.private_key);
        } catch {
          return false;
        }
      }, "must be the service account JSON key on one line")
      .optional(),
  ),
  GOOGLE_PLAY_PACKAGE: z.string().default("com.kafeel.sponsor"),
  /** Secret in the Pub/Sub push URL for Play's real-time notifications (openssl rand -hex 24). */
  GOOGLE_PLAY_RTDN_TOKEN: unsetIfEmpty(z.string().min(24).optional()),
  /** Who runs the service, as named in the privacy policy and terms (/legal/*). */
  LEGAL_OPERATOR: unsetIfEmpty(z.string().optional()),
  /** Contact address in the privacy policy, terms and account-deletion page. */
  SUPPORT_EMAIL: unsetIfEmpty(z.email().optional()),
});

export type Env = z.infer<typeof envSchema>;

/** Parses process.env once at startup and fails fast with a readable message. */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema
    .refine((e) => !(e.NODE_ENV === "production" && e.BILLING_GATEWAY !== "none"), {
      path: ["BILLING_GATEWAY"],
      message: "the sandbox gateway and free access cannot run in production",
    })
    .refine(
      (e) =>
        [e.APPLE_TEAM_ID, e.APPLE_KEY_ID, e.APPLE_PRIVATE_KEY].every(Boolean) ||
        ![e.APPLE_TEAM_ID, e.APPLE_KEY_ID, e.APPLE_PRIVATE_KEY].some(Boolean),
      {
        path: ["APPLE_KEY_ID"],
        message: "set APPLE_TEAM_ID, APPLE_KEY_ID and APPLE_PRIVATE_KEY together",
      },
    )
    .refine((e) => !e.GOOGLE_PLAY_SERVICE_ACCOUNT || e.GOOGLE_PLAY_RTDN_TOKEN, {
      path: ["GOOGLE_PLAY_RTDN_TOKEN"],
      message: "set GOOGLE_PLAY_RTDN_TOKEN with GOOGLE_PLAY_SERVICE_ACCOUNT",
    })
    .safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`);
    throw new Error(`Invalid environment variables:\n${issues.join("\n")}`);
  }
  return parsed.data;
}
