import { deleteAccountSchema } from "@kafeel/shared";
import { Hono } from "hono";
import type { Db } from "../../db/client";
import type { AppleRevoker } from "../../lib/apple-revoke";
import { parseJson } from "../../lib/http";
import type { Auth } from "../auth/auth";
import { type AuthVariables, requireUser } from "../auth/middleware";
import { deleteAccount } from "./service";

/** DELETE /v1/account: the signed-in sponsor or worker deletes their own account. */
export function accountRoutes(db: Db, auth: Auth, appleRevoke: AppleRevoker | null = null) {
  return new Hono<{ Variables: AuthVariables }>()
    .use(requireUser(auth, ["sponsor", "worker"]))
    .delete("/", async (c) => {
      const { appleAuthorizationCode } = await parseJson(c, deleteAccountSchema);
      await deleteAccount(db, c.var.user.id);
      // Best effort and after the deletion: a failure at Apple must not keep the account.
      if (appleRevoke && appleAuthorizationCode) {
        const ok = await appleRevoke(appleAuthorizationCode).catch(() => false);
        if (!ok) console.error("[account] Apple token revocation failed");
      }
      return c.body(null, 204);
    });
}
