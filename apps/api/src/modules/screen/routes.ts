import { Hono } from "hono";
import { z } from "zod";
import type { Db } from "../../db/client";
import { parseWith } from "../../lib/http";
import type { ScreenRelay } from "../../lib/livekit";
import { rateLimit } from "../../lib/rate-limit";
import type { Auth } from "../auth/auth";
import { type AuthVariables, requireUser } from "../auth/middleware";
import { requireSubscription } from "../billing/middleware";
import { assertSponsorCanAccessWorker } from "../links/service";
import {
  acceptSession,
  endSession,
  getSession,
  pendingRequestFor,
  requestSession,
  watchSession,
} from "./service";

const workerParam = z.object({ workerId: z.uuid() });
const sessionParam = z.object({ id: z.uuid() });

/**
 * Screen sharing. Sponsor: POST /workers/:workerId/sessions (ask), GET
 * /sessions/:id/watch (viewer token once accepted). Worker: GET /mine/pending,
 * POST /sessions/:id/accept (publisher token). Either: GET /sessions/:id,
 * POST /sessions/:id/end (decline, cancel or stop). Admins have no route here.
 */
export function screenRoutes(db: Db, auth: Auth, relay: ScreenRelay | null) {
  const sponsor = requireUser(auth, ["sponsor"]);
  const paid = requireSubscription(db);
  const worker = requireUser(auth, ["worker"]);
  const either = requireUser(auth, ["sponsor", "worker"]);
  // A request pushes a notification to the worker: keep it from becoming spam.
  const requestLimit = rateLimit({
    windowMs: 10 * 60_000,
    max: 10,
    keyOf: (c) => (c.get("user") as { id: string } | undefined)?.id,
  });

  return new Hono<{ Variables: AuthVariables }>()
    .post("/workers/:workerId/sessions", sponsor, paid, requestLimit, async (c) => {
      const { workerId } = parseWith(workerParam, c.req.param());
      const link = await assertSponsorCanAccessWorker(db, c.var.user.id, workerId);
      return c.json({ session: await requestSession(db, relay, link) }, 201);
    })
    .get("/mine/pending", worker, async (c) => {
      return c.json({ session: await pendingRequestFor(db, c.var.user.id) });
    })
    .get("/sessions/:id", either, async (c) => {
      const { id } = parseWith(sessionParam, c.req.param());
      return c.json({ session: await getSession(db, id, c.var.user.id) });
    })
    .post("/sessions/:id/accept", worker, async (c) => {
      const { id } = parseWith(sessionParam, c.req.param());
      return c.json(await acceptSession(db, relay, id, c.var.user));
    })
    .get("/sessions/:id/watch", sponsor, paid, async (c) => {
      const { id } = parseWith(sessionParam, c.req.param());
      return c.json(await watchSession(db, relay, id, c.var.user));
    })
    .post("/sessions/:id/end", either, async (c) => {
      const { id } = parseWith(sessionParam, c.req.param());
      return c.json({ session: await endSession(db, relay, id, c.var.user.id) });
    });
}
