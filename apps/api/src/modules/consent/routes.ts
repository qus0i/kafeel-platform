import { consentRequestSchema } from "@kafeel/shared";
import { Hono } from "hono";
import type { Db } from "../../db/client";
import { parseJson } from "../../lib/http";
import type { Auth } from "../auth/auth";
import { type AuthVariables, requireUser } from "../auth/middleware";
import { getMyLocationConsent, setMyLocationConsent } from "./service";

/** The worker's own location consent (annex C). */
export function consentRoutes(db: Db, auth: Auth) {
  return new Hono<{ Variables: AuthVariables }>()
    .use(requireUser(auth, ["worker"]))
    .get("/location", async (c) => c.json(await getMyLocationConsent(db, c.var.user.id)))
    .post("/location", async (c) => {
      const body = await parseJson(c, consentRequestSchema);
      return c.json(await setMyLocationConsent(db, c.var.user.id, body));
    });
}
