import { expoClient } from "@better-auth/expo/client";
import {
  emailOTPClient,
  inferAdditionalFields,
  twoFactorClient,
  usernameClient,
} from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import Constants from "expo-constants";
import * as SecureStore from "expo-secure-store";
import { API_URL } from "./config";
import { variant } from "./variant";

/**
 * Better Auth client. The session cookie lives in SecureStore, one store per
 * app variant so the sponsor and worker apps never share a session on the same phone.
 */
export const authClient = createAuthClient({
  baseURL: API_URL,
  plugins: [
    expoClient({
      scheme: (Constants.expoConfig?.scheme as string | undefined) ?? `kafeel-${variant}`,
      storagePrefix: `kafeel-${variant}`,
      storage: SecureStore,
    }),
    usernameClient(),
    emailOTPClient(),
    // Admins: the authenticator-app code after the password (sign-in.tsx sends
    // them to two-factor.tsx; admin/security.tsx sets the app up).
    twoFactorClient(),
    inferAdditionalFields({
      user: {
        role: { type: "string", input: false },
        locale: { type: "string" },
        suspendedAt: { type: "date", required: false, input: false },
      },
    }),
  ],
});

export const useSession = authClient.useSession;

/** Turns a Better Auth error code into a message key under `auth`. */
export function signInErrorKey(error: { code?: string; status?: number }) {
  if (error.code === "ACCOUNT_SUSPENDED") return "suspended" as const;
  if (error.status === 429) return "tooManyAttempts" as const;
  if (
    error.status === 401 ||
    error.code === "INVALID_EMAIL_OR_PASSWORD" ||
    error.code === "INVALID_USERNAME_OR_PASSWORD"
  )
    return "invalidLogin" as const;
  return null;
}
