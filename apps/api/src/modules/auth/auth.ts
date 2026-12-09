import { expo } from "@better-auth/expo";
import { normalizeLocale } from "@kafeel/shared";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { eq } from "drizzle-orm";
import type { Db } from "../../db/client";
import * as schema from "../../db/schema";
import type { Env } from "../../env";
import { acceptInvitationForNewWorker, findUsableInvitation } from "../links/service";

export type AuthEnv = Pick<
  Env,
  "BETTER_AUTH_SECRET" | "BETTER_AUTH_URL" | "AUTH_TRUSTED_ORIGINS" | "CORS_ORIGINS" | "NODE_ENV"
>;

/**
 * Better Auth with email + password for all three roles.
 *
 * - Public sign-up creates a sponsor.
 * - Sign-up with a valid `inviteCode` in the body creates a worker and links
 *   them to the inviting sponsor in the same request (worker app).
 * - Admins are never created by sign-up: see src/cli/create-admin.ts.
 * - Suspended accounts cannot sign in (and requireUser refuses existing sessions).
 */
export function createAuth(db: Db, env: AuthEnv) {
  return betterAuth({
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,
    basePath: "/api/auth",
    trustedOrigins: [...env.CORS_ORIGINS, ...env.AUTH_TRUSTED_ORIGINS],
    database: drizzleAdapter(db, { provider: "pg", schema, usePlural: true }),
    advanced: { database: { generateId: "uuid" } },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      autoSignIn: true,
    },
    session: {
      expiresIn: 60 * 60 * 24 * 30, // 30 days; phones stay signed in
      updateAge: 60 * 60 * 24,
    },
    user: {
      additionalFields: {
        role: { type: "string", required: false, defaultValue: "sponsor", input: false },
        locale: { type: "string", required: false, defaultValue: "ar", input: true },
        suspendedAt: { type: "date", required: false, input: false },
      },
    },
    rateLimit: {
      enabled: env.NODE_ENV === "production" || env.NODE_ENV === "staging",
      window: 60,
      max: 100,
      customRules: {
        "/sign-in/email": { window: 60, max: 5 },
        "/sign-up/email": { window: 60, max: 5 },
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user, ctx) => {
            const locale = normalizeLocale(user.locale);
            const code = readInviteCode(ctx?.body);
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
            const code = readInviteCode(ctx?.body);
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
      session: {
        create: {
          before: async (session) => {
            const [row] = await db
              .select({ suspendedAt: schema.users.suspendedAt })
              .from(schema.users)
              .where(eq(schema.users.id, session.userId));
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
    plugins: [expo()],
  });
}

export type Auth = ReturnType<typeof createAuth>;

function readInviteCode(body: unknown): string | undefined {
  if (typeof body !== "object" || body === null || !("inviteCode" in body)) return undefined;
  const code = (body as { inviteCode: unknown }).inviteCode;
  return typeof code === "string" && code.trim() ? code.trim().toUpperCase() : undefined;
}
