import { registerPushTokenSchema, removePushTokenSchema } from "@kafeel/shared";
import { Hono } from "hono";
import type { Db } from "../../db/client";
import { parseJson } from "../../lib/http";
import type { Auth } from "../auth/auth";
import { type AuthVariables, requireUser } from "../auth/middleware";
import { registerToken, removeToken } from "./service";

/** The phone registers its Expo push token after sign-in and removes it on sign-out. */
export function notifyRoutes(db: Db, auth: Auth) {
  return new Hono<{ Variables: AuthVariables }>()
    .use(requireUser(auth, ["sponsor", "worker"]))
    .put("/tokens", async (c) => {
      const { token, platform } = await parseJson(c, registerPushTokenSchema);
      await registerToken(db, c.var.user.id, c.var.sessionId, token, platform);
      return c.body(null, 204);
    })
    .delete("/tokens", async (c) => {
      const { token } = await parseJson(c, removePushTokenSchema);
      await removeToken(db, c.var.user.id, token);
      return c.body(null, 204);
    });
}
