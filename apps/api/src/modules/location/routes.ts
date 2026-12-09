import { locationReportSchema } from "@kafeel/shared";
import { Hono } from "hono";
import { z } from "zod";
import type { Db } from "../../db/client";
import { parseJson, parseWith } from "../../lib/http";
import type { Auth } from "../auth/auth";
import { type AuthVariables, requireUser } from "../auth/middleware";
import { requireSubscription } from "../billing/middleware";
import { latestForSponsor, reportLocation } from "./service";

const idParam = z.object({ id: z.uuid() });

export function locationRoutes(db: Db, auth: Auth) {
  return new Hono<{ Variables: AuthVariables }>()
    .post("/", requireUser(auth, ["worker"]), async (c) => {
      const report = await parseJson(c, locationReportSchema);
      return c.json(await reportLocation(db, c.var.user.id, report));
    })
    .get(
      "/workers/:id/latest",
      requireUser(auth, ["sponsor"]),
      requireSubscription(db),
      async (c) => {
        const { id } = parseWith(idParam, c.req.param());
        return c.json(await latestForSponsor(db, c.var.user.id, id));
      },
    );
}
