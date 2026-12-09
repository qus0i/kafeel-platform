import { acceptInvitationRequestSchema, inviteCodeSchema } from "@kafeel/shared";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { Db } from "../../db/client";
import { users } from "../../db/schema";
import { notFound, parseJson, parseWith } from "../../lib/http";
import { rateLimit } from "../../lib/rate-limit";
import type { Auth } from "../auth/auth";
import { type AuthVariables, requireUser } from "../auth/middleware";
import { requireSubscription } from "../billing/middleware";
import {
  acceptInvitation,
  assertSponsorCanAccessWorker,
  createInvitation,
  endLink,
  findUsableInvitation,
  listMyLinks,
  listPendingInvitations,
  revokeInvitation,
} from "./service";

const idParam = z.object({ id: z.uuid() });

export function linksRoutes(db: Db, auth: Auth) {
  const sponsor = requireUser(auth, ["sponsor"]);
  const paid = requireSubscription(db);
  const worker = requireUser(auth, ["worker"]);
  const either = requireUser(auth, ["sponsor", "worker"]);

  return (
    new Hono<{ Variables: AuthVariables }>()
      // Public: the worker app shows who invited them before sign-up.
      .get("/invitations/:code/preview", rateLimit({ windowMs: 60_000, max: 20 }), async (c) => {
        const code = parseWith(inviteCodeSchema, c.req.param("code"));
        const found = await findUsableInvitation(db, code);
        if (!found) throw notFound("invitation_invalid_or_expired");
        return c.json({
          sponsorName: found.sponsorName,
          expiresAt: found.invitation.expiresAt.toISOString(),
        });
      })

      .post("/invitations", sponsor, paid, async (c) => {
        return c.json({ invitation: await createInvitation(db, c.var.user.id) }, 201);
      })
      .get("/invitations", sponsor, async (c) => {
        return c.json({ invitations: await listPendingInvitations(db, c.var.user.id) });
      })
      .delete("/invitations/:id", sponsor, async (c) => {
        const { id } = parseWith(idParam, c.req.param());
        await revokeInvitation(db, c.var.user.id, id);
        return c.body(null, 204);
      })

      // An existing worker (e.g. after an earlier link ended) joins a new sponsor.
      .post("/accept", worker, async (c) => {
        const { code } = await parseJson(c, acceptInvitationRequestSchema);
        return c.json({ link: await acceptInvitation(db, code, c.var.user.id) }, 201);
      })

      .get("/", either, async (c) => {
        const u = c.var.user;
        return c.json({ links: await listMyLinks(db, u.id, u.role as "sponsor" | "worker") });
      })
      .post("/:id/end", either, async (c) => {
        const { id } = parseWith(idParam, c.req.param());
        await endLink(db, id, c.var.user.id);
        return c.body(null, 204);
      })

      // A linked worker's basic profile. Unlinked → 404 (acceptance test 10).
      .get("/workers/:id", sponsor, paid, async (c) => {
        const { id } = parseWith(idParam, c.req.param());
        const link = await assertSponsorCanAccessWorker(db, c.var.user.id, id);
        const [w] = await db
          .select({ id: users.id, name: users.name, locale: users.locale })
          .from(users)
          .where(eq(users.id, id));
        if (!w) throw notFound("worker_not_found");
        return c.json({ worker: { ...w, linkedAt: link.createdAt.toISOString() } });
      })
  );
}
