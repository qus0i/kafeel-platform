import { z } from "zod";

/**
 * DELETE /v1/account body. The app asks the user to confirm first; the literal
 * `true` makes an accidental empty request harmless.
 */
export const deleteAccountSchema = z.object({ confirm: z.literal(true) });
export type DeleteAccountInput = z.infer<typeof deleteAccountSchema>;
