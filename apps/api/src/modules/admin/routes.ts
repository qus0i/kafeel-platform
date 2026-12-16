import { adminSponsorListQuerySchema, planSchema } from "@kafeel/shared";
import { Hono } from "hono";
import { z } from "zod";
import type { Db } from "../../db/client";
import { parseJson, parseWith } from "../../lib/http";
import type { Auth } from "../auth/auth";
import { type AuthVariables, requireUser } from "../auth/middleware";
import { listReports, removeReportedMessage, resolveReport } from "../chat/service";
import { getPlan, getSponsor, getStats, listSponsors, setPlan, setSuspended } from "./service";

const idParam = z.object({ id: z.uuid() });

export function adminRoutes(db: Db, auth: Auth) {
  return (
    new Hono<{ Variables: AuthVariables }>()
      .use(requireUser(auth, ["admin"]))
      .get("/stats", async (c) => c.json(await getStats(db)))
      .get("/sponsors", async (c) => {
        const query = parseWith(adminSponsorListQuerySchema, c.req.query());
        return c.json(await listSponsors(db, query));
      })
      .get("/sponsors/:id", async (c) => {
        const { id } = parseWith(idParam, c.req.param());
        return c.json({ sponsor: await getSponsor(db, id) });
      })
      .post("/users/:id/suspend", async (c) => {
        const { id } = parseWith(idParam, c.req.param());
        await setSuspended(db, id, true);
        return c.body(null, 204);
      })
      .post("/users/:id/activate", async (c) => {
        const { id } = parseWith(idParam, c.req.param());
        await setSuspended(db, id, false);
        return c.body(null, 204);
      })
      // Reported chat messages (App Store 1.2): the only chat text an admin sees.
      .get("/reports", async (c) => c.json({ reports: await listReports(db) }))
      .post("/reports/:id/resolve", async (c) => {
        const { id } = parseWith(idParam, c.req.param());
        await resolveReport(db, id);
        return c.body(null, 204);
      })
      // Deletes the reported message from the chat and closes its reports.
      .post("/reports/:id/remove-message", async (c) => {
        const { id } = parseWith(idParam, c.req.param());
        await removeReportedMessage(db, id);
        return c.body(null, 204);
      })
      .get("/plan", async (c) => c.json({ plan: await getPlan(db) }))
      .put("/plan", async (c) => {
        const plan = await parseJson(c, planSchema);
        return c.json({ plan: await setPlan(db, plan) });
      })
  );
}
