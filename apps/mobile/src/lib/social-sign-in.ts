import * as AppleAuthentication from "expo-apple-authentication";
import { Platform } from "react-native";
import { authClient } from "./auth";
import { locale } from "./i18n";
import { roleFitsApp, variant } from "./variant";

export type SocialProvider = "google" | "apple";
export type SocialResult = "ok" | "cancelled" | "noAccount" | "wrongApp" | "failed";

/**
 * Google for the sponsor and worker apps; Sign in with Apple in the sponsor
 * app on iOS (Apple requires it next to Google there). Admins sign in with
 * their password (and an authenticator code); the server refuses Google/Apple
 * for admin accounts.
 */
export function socialProviders(): SocialProvider[] {
  return Platform.OS === "ios" && variant === "sponsor" ? ["apple", "google"] : ["google"];
}

/**
 * Signs in with Google or Apple. `signUp` lets the server create the account
 * (the sign-up and join screens); from the sign-in screen an unknown Google or
 * Apple account is refused. `inviteCode` makes the new account a worker.
 */
export async function socialSignIn(
  provider: SocialProvider,
  opts: { signUp: boolean; inviteCode?: string },
): Promise<SocialResult> {
  const additionalData = { locale, ...(opts.inviteCode ? { inviteCode: opts.inviteCode } : {}) };
  const requestSignUp = opts.signUp || undefined;

  if (provider === "apple") {
    let credential: AppleAuthentication.AppleAuthenticationCredential;
    try {
      credential = await AppleAuthentication.signInAsync({
        requestedScopes: [
          AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
          AppleAuthentication.AppleAuthenticationScope.EMAIL,
        ],
      });
    } catch (e) {
      return (e as { code?: string }).code === "ERR_REQUEST_CANCELED" ? "cancelled" : "failed";
    }
    if (!credential.identityToken) return "failed";
    const res = await authClient.signIn.social({
      provider: "apple",
      idToken: {
        token: credential.identityToken,
        // Apple sends the name only the first time; the server keeps it.
        user: {
          name: {
            firstName: credential.fullName?.givenName ?? "",
            lastName: credential.fullName?.familyName ?? "",
          },
          email: credential.email ?? undefined,
        },
      },
      requestSignUp,
      additionalData,
    } as Parameters<typeof authClient.signIn.social>[0]);
    if (res.error) return res.error.message === "signup_disabled" ? "noAccount" : "failed";
    return checkRole();
  }

  // Google: browser sign-in; the server sends the phone back to the app.
  const back = Platform.OS === "web" ? `${window.location.origin}/` : "/";
  const res = await authClient.signIn.social({
    provider: "google",
    callbackURL: back,
    errorCallbackURL: back,
    requestSignUp,
    additionalData,
  });
  if (Platform.OS === "web") return "ok"; // the page has been redirected
  if (res.error) return "failed";
  const result = await checkRole();
  // No session after the browser closed: cancelled, or (from sign-in) no account yet.
  return result === "cancelled" && !opts.signUp ? "noAccount" : result;
}

async function checkRole(): Promise<SocialResult> {
  const session = await authClient.getSession();
  const user = session.data?.user;
  if (!user) return "cancelled";
  // Admin accounts are password-only; the server refuses Google/Apple for them.
  if (!roleFitsApp(user.role) || user.role === "admin") {
    await authClient.signOut();
    return "wrongApp";
  }
  return "ok";
}

/**
 * Before deleting an account on iOS: if it signs in with Apple, asks Apple for
 * a fresh authorization code so the server can revoke the Apple tokens. Returns
 * null for other accounts, on other platforms, or if the user cancels (the
 * account is deleted anyway).
 */
export async function appleCodeForDeletion(): Promise<string | null> {
  if (Platform.OS !== "ios" || variant !== "sponsor") return null;
  const accounts = await authClient.listAccounts().catch(() => null);
  const hasApple = accounts?.data?.some((a: { providerId: string }) => a.providerId === "apple");
  if (!hasApple) return null;
  try {
    const credential = await AppleAuthentication.signInAsync({ requestedScopes: [] });
    return credential.authorizationCode ?? null;
  } catch {
    return null;
  }
}
