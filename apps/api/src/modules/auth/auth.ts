import { expo } from "@better-auth/expo";
import { format, getMessages, resolveLocale } from "@kafeel/i18n";
import { normalizeLocale } from "@kafeel/shared";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, getOAuthState } from "better-auth/api";
import { emailOTP, username } from "better-auth/plugins";
import { eq, sql } from "drizzle-orm";
import type { Db } from "../../db/client";
import * as schema from "../../db/schema";
import type { Env } from "../../env";
import type { Mailer } from "../../lib/mailer";
import { acceptInvitationForNewWorker, findUsableInvitation } from "../links/service";

export type AuthEnv = Pick<
  Env,
  "BETTER_AUTH_SECRET" | "BETTER_AUTH_URL" | "AUTH_TRUSTED_ORIGINS" | "CORS_ORIGINS" | "NODE_ENV"
> &
  Partial<Pick<Env, "GOOGLE_CLIENT_ID" | "GOOGLE_CLIENT_SECRET" | "APPLE_BUNDLE_IDS">>;

/** How long a password-reset or verification code works. */
export const OTP_MINUTES = 10;

/**
 * Better Auth for all three roles.
 *
 * - Sign-in: email or username + password; Google and Apple for sponsors and
 *   workers when configured (see docs/decisions/0003-social-sign-in.md).
 * - Public sign-up creates a sponsor.
 * - Sign-up with a valid `inviteCode` creates a worker and links them to the
 *   inviting sponsor in the same request (worker app). For Google/Apple the
 *   code travels as `additionalData.inviteCode`.
 * - Google/Apple never create an account by themselves (`disableImplicitSignUp`):
 *   the sign-up screens pass `requestSignUp`, the sign-in screens do not.
 * - Admins are never created by sign-up (src/cli/create-admin.ts) and can only
 *   use their password: a Google/Apple account is never attached to an admin.
 * - Password reset and email verification use 6-digit codes sent with Resend.
 * - Suspended accounts cannot sign in (and requireUser refuses existing sessions).
 */
export function createAuth(db: Db, env: AuthEnv, mailer: Mailer) {
  return betterAuth({
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,
    basePath: "/api/auth",
    trustedOrigins: [...env.CORS_ORIGINS, ...env.AUTH_TRUSTED_ORIGINS],
    database: drizzleAdapter(db, { provider: "pg", schema, usePlural: true }),
    advanced: {
      database: { generateId: "uuid" },
      // Rate limits count per client IP. Caddy sets X-Forwarded-For to the
      // client it trusts (see lib/rate-limit.ts), so read only that header.
      ipAddress: { ipAddressHeaders: ["x-forwarded-for"] },
    },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      autoSignIn: true,
      revokeSessionsOnPasswordReset: true,
    },
    // Confirmation code on email sign-up (the email-otp plugin replaces the link).
    emailVerification: { sendOnSignUp: true },
    socialProviders: socialProviders(env),
    account: {
      // Attach Google/Apple to an existing account with the same email only when
      // that account's email was confirmed with a code (Better Auth's default).
      accountLinking: { enabled: true, requireLocalEmailVerified: true },
    },
    // Passwordless sign-in and email change by code are not part of this product.
    disabledPaths: [
      "/sign-in/email-otp",
      "/email-otp/request-email-change",
      "/email-otp/change-email",
    ],
    session: {
      expiresIn: 60 * 60 * 24 * 30, // 30 days; phones stay signed in
      updateAge: 60 * 60 * 24,
    },
    user: {
      additionalFields: {
        role: { type: "string", required: false, defaultValue: "sponsor", input: false },
        locale: { type: "string", required: false, defaultValue: "ar", input: true },
        suspendedAt: { type: "date", required: false, input: false },
        deletedAt: { type: "date", required: false, input: false },
      },
    },
    rateLimit: {
      enabled: env.NODE_ENV === "production" || env.NODE_ENV === "staging",
      window: 60,
      max: 100,
      customRules: {
        "/sign-in/email": { window: 60, max: 5 },
        "/sign-up/email": { window: 60, max: 5 },
        "/sign-in/username": { window: 60, max: 5 },
        "/sign-in/social": { window: 60, max: 10 },
        "/email-otp/reset-password": { window: 60, max: 5 },
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user, ctx) => {
            const extra = await signUpExtras(ctx?.body);
            const locale = normalizeLocale(extra.locale ?? user.locale);
            const code = extra.inviteCode;
            if (!code) return { data: { ...user, locale, role: "sponsor" } };
            const invitation = await findUsableInvitation(db, code);
            if (!invitation) {
              throw new APIError("BAD_REQUEST", {
                code: "INVALID_INVITE",
                message: "Invitation code is invalid or expired",
              });
            }
            return { data: { ...user, locale, role: "worker" } };
          },
          after: async (user, ctx) => {
            const code = (await signUpExtras(ctx?.body)).inviteCode;
            if (code && user.role === "worker") {
              await acceptInvitationForNewWorker(db, code, user.id);
            }
          },
        },
        update: {
          // The chosen language drives chat translation, so only supported codes are stored.
          before: async (data) => {
            if (!("locale" in data)) return;
            return { data: { ...data, locale: normalizeLocale(data.locale) } };
          },
        },
      },
      account: {
        create: {
          // Admin accounts are password-only (2FA comes on top of the password).
          before: async (account) => {
            if (account.providerId === "credential") return;
            const [row] = await db
              .select({ role: schema.users.role })
              .from(schema.users)
              .where(eq(schema.users.id, account.userId));
            if (row?.role === "admin") {
              throw new APIError("FORBIDDEN", {
                code: "ADMIN_PASSWORD_ONLY",
                message: "Admins sign in with their password",
              });
            }
          },
        },
      },
      session: {
        create: {
          before: async (session) => {
            const [row] = await db
              .select({ suspendedAt: schema.users.suspendedAt, deletedAt: schema.users.deletedAt })
              .from(schema.users)
              .where(eq(schema.users.id, session.userId));
            if (row?.deletedAt) {
              throw new APIError("UNAUTHORIZED", {
                code: "ACCOUNT_DELETED",
                message: "Account deleted",
              });
            }
            if (row?.suspendedAt) {
              throw new APIError("FORBIDDEN", {
                code: "ACCOUNT_SUSPENDED",
                message: "This account is suspended",
              });
            }
          },
        },
      },
    },
    plugins: [
      expo(),
      username({ minUsernameLength: 3, maxUsernameLength: 30 }),
      emailOTP({
        otpLength: 6,
        expiresIn: OTP_MINUTES * 60,
        allowedAttempts: 5,
        storeOTP: "hashed",
        disableSignUp: true,
        overrideDefaultEmailVerification: true,
        sendVerificationOTP: async ({ email, otp, type }) => {
          if (type !== "forget-password" && type !== "email-verification") return;
          const m = getMessages(await localeForEmail(db, email));
          const send = mailer({
            to: email,
            subject: format(m.email.subject, { code: otp }),
            text: format(type === "forget-password" ? m.email.resetBody : m.email.verifyBody, {
              code: otp,
            }),
          });
          // A failed verification email must not fail the sign-up itself; the
          // user can ask for a new code. A failed reset email is reported.
          if (type === "forget-password") return send;
          await send.catch((err) => console.error("[auth] verification email failed", err));
        },
      }),
    ],
  });
}

function socialProviders(env: AuthEnv) {
  const providers: Record<string, unknown> = {};
  if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) {
    providers.google = {
      clientId: env.GOOGLE_CLIENT_ID,
      clientSecret: env.GOOGLE_CLIENT_SECRET,
      disableImplicitSignUp: true,
      prompt: "select_account",
    };
  }
  const bundles = env.APPLE_BUNDLE_IDS ?? [];
  if (bundles.length) {
    // Native Sign in with Apple on iOS only: the app sends Apple's ID token,
    // checked against the bundle ids. No web redirect, so no client secret.
    providers.apple = {
      clientId: bundles[0],
      clientSecret: "",
      audience: bundles,
      disableImplicitSignUp: true,
    };
  }
  return providers as NonNullable<Parameters<typeof betterAuth>[0]["socialProviders"]>;
}

async function localeForEmail(db: Db, email: string) {
  const [row] = await db
    .select({ locale: schema.users.locale })
    .from(schema.users)
    .where(eq(sql`lower(${schema.users.email})`, email.toLowerCase()));
  return resolveLocale(row?.locale ?? "ar");
}

export type Auth = ReturnType<typeof createAuth>;

/**
 * Sign-up extras sent by the apps: `inviteCode` and `locale`. Email sign-up
 * sends them in the body; Google/Apple in `additionalData`, which arrives in
 * the body (ID-token flow) or in the OAuth state (redirect flow). They are
 * client data: the code is checked against the invitations table.
 */
async function signUpExtras(body: unknown): Promise<{ inviteCode?: string; locale?: string }> {
  const sources: unknown[] = [body];
  if (isRecord(body)) sources.push(body.additionalData);
  sources.push(await getOAuthState().catch(() => null));
  let inviteCode: string | undefined;
  let locale: string | undefined;
  for (const src of sources) {
    if (!isRecord(src)) continue;
    if (!inviteCode && typeof src.inviteCode === "string" && src.inviteCode.trim()) {
      inviteCode = src.inviteCode.trim().toUpperCase();
    }
    if (!locale && typeof src.locale === "string") locale = src.locale;
  }
  return { inviteCode, locale };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}
