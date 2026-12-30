import { reportMessageSchema, sendMessageSchema } from "@kafeel/shared";
import { Hono } from "hono";
import { z } from "zod";
import type { Db } from "../../db/client";
import { parseJson, parseWith } from "../../lib/http";
import { rateLimit } from "../../lib/rate-limit";
import type { Speaker } from "../../lib/speaker";
import type { Translator } from "../../lib/translator";
import type { Auth } from "../auth/auth";
import { type AuthVariables, requireUser } from "../auth/middleware";
import { requireSubscription } from "../billing/middleware";
import { listMessages, reportMessage, resolveChatLink, sendMessage, speakMessage } from "./service";

const workerParam = z.object({ workerId: z.uuid() });
const messageParam = z.object({ workerId: z.uuid().optional(), id: z.uuid() });
const pageQuery = z.object({ before: z.string().max(80).optional() });

/**
 * Sponsor: /workers/:workerId/messages. Worker: /mine/messages (their one link).
 * Each message comes back in the reader's language (`translated`), and one from
 * the other side can be read aloud in it (POST .../speech).
 * Either side can report a message from the other side; reporting needs no
 * subscription, so a sponsor whose subscription ended can still report.
 */
export function chatRoutes(
  db: Db,
  auth: Auth,
  translator: Translator | null,
  speaker: Speaker | null,
) {
  const sponsor = requireUser(auth, ["sponsor"]);
  const paid = requireSubscription(db);
  const worker = requireUser(auth, ["worker"]);
  const sendLimit = rateLimit({
    windowMs: 60_000,
    max: 30,
    keyOf: (c) => (c.get("user") as { id: string } | undefined)?.id,
  });

  const reportLimit = rateLimit({
    windowMs: 60_000,
    max: 10,
    keyOf: (c) => (c.get("user") as { id: string } | undefined)?.id,
  });

  // Every recording costs money.
  const speechLimit = rateLimit({
    windowMs: 60_000,
    max: 20,
    keyOf: (c) => (c.get("user") as { id: string } | undefined)?.id,
  });

  return new Hono<{ Variables: AuthVariables }>()
    .get("/workers/:workerId/messages", sponsor, paid, async (c) => {
      const { workerId } = parseWith(workerParam, c.req.param());
      const { before } = parseWith(pageQuery, c.req.query());
      const link = await resolveChatLink(db, c.var.user, workerId);
      return c.json(await listMessages(db, translator, speaker, link, c.var.user, before));
    })
    .post("/workers/:workerId/messages", sponsor, paid, sendLimit, async (c) => {
      const { workerId } = parseWith(workerParam, c.req.param());
      const { body } = await parseJson(c, sendMessageSchema);
      const link = await resolveChatLink(db, c.var.user, workerId);
      return c.json({ message: await sendMessage(db, translator, link, c.var.user, body) }, 201);
    })
    .get("/mine/messages", worker, async (c) => {
      const { before } = parseWith(pageQuery, c.req.query());
      const link = await resolveChatLink(db, c.var.user);
      return c.json(await listMessages(db, translator, speaker, link, c.var.user, before));
    })
    .post("/mine/messages", worker, sendLimit, async (c) => {
      const { body } = await parseJson(c, sendMessageSchema);
      const link = await resolveChatLink(db, c.var.user);
      return c.json({ message: await sendMessage(db, translator, link, c.var.user, body) }, 201);
    })
    .post("/workers/:workerId/messages/:id/speech", sponsor, paid, speechLimit, async (c) => {
      const { workerId, id } = parseWith(messageParam, c.req.param());
      const link = await resolveChatLink(db, c.var.user, workerId);
      return c.json(await speakMessage(db, translator, speaker, link, c.var.user, id));
    })
    .post("/mine/messages/:id/speech", worker, speechLimit, async (c) => {
      const { id } = parseWith(messageParam, c.req.param());
      const link = await resolveChatLink(db, c.var.user);
      return c.json(await speakMessage(db, translator, speaker, link, c.var.user, id));
    })
    .post("/workers/:workerId/messages/:id/report", sponsor, reportLimit, async (c) => {
      const { workerId, id } = parseWith(messageParam, c.req.param());
      const { reason } = await parseJson(c, reportMessageSchema);
      const link = await resolveChatLink(db, c.var.user, workerId);
      await reportMessage(db, link, c.var.user.id, id, reason);
      return c.body(null, 204);
    })
    .post("/mine/messages/:id/report", worker, reportLimit, async (c) => {
      const { id } = parseWith(messageParam, c.req.param());
      const { reason } = await parseJson(c, reportMessageSchema);
      const link = await resolveChatLink(db, c.var.user);
      await reportMessage(db, link, c.var.user.id, id, reason);
      return c.body(null, 204);
    });
}
