import { z } from "zod";

/**
 * DELETE /v1/account body. The app asks the user to confirm first; the literal
 * `true` makes an accidental empty request harmless.
 */
export const deleteAccountSchema = z.object({
  confirm: z.literal(true),
  /**
   * iOS, accounts with Sign in with Apple: a fresh authorization code, so the
   * server can revoke the Apple tokens (Apple's account-deletion rule).
   */
  appleAuthorizationCode: z.string().min(1).max(2000).optional(),
});
export type DeleteAccountInput = z.infer<typeof deleteAccountSchema>;
