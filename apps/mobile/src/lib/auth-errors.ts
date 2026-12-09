import { t } from "./i18n";

/** Message for a failed Better Auth sign-up. */
export function signUpErrorMessage(error: { code?: string; status?: number }): string {
  if (error.code === "INVALID_INVITE") return t.join.invalidCode;
  if (error.code?.includes("USER_ALREADY_EXISTS")) return t.signUp.emailTaken;
  if (error.code === "PASSWORD_TOO_SHORT") return t.signUp.weakPassword;
  if (error.code === "USERNAME_IS_ALREADY_TAKEN") return t.signUp.usernameTaken;
  if (error.code?.startsWith("USERNAME_TOO") || error.code === "INVALID_USERNAME")
    return t.signUp.usernameInvalid;
  if (error.status === 429) return t.auth.tooManyAttempts;
  return t.common.error;
}
