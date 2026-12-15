import { deleteAccountSchema } from "@kafeel/shared";
import { Hono } from "hono";
import type { Db } from "../../db/client";
import { parseJson } from "../../lib/http";
import type { Auth } from "../auth/auth";
import { type AuthVariables, requireUser } from "../auth/middleware";
import { deleteAccount } from "./service";

/** DELETE /v1/account: the signed-in sponsor or worker deletes their own account. */
export function accountRoutes(db: Db, auth: Auth) {
  return new Hono<{ Variables: AuthVariables }>()
    .use(requireUser(auth, ["sponsor", "worker"]))
    .delete("/", async (c) => {
      await parseJson(c, deleteAccountSchema);
      await deleteAccount(db, c.var.user.id);
      return c.body(null, 204);
    });
}
