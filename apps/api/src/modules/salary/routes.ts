import { createSalaryRequestSchema, receiptUploadRequestSchema } from "@kafeel/shared";
import { Hono } from "hono";
import { z } from "zod";
import type { Db } from "../../db/client";
import type { FilesConfig } from "../../lib/files";
import { parseJson, parseWith } from "../../lib/http";
import type { Auth } from "../auth/auth";
import { type AuthVariables, requireUser } from "../auth/middleware";
import { requireSubscription } from "../billing/middleware";
import { createReceiptUpload, createSalaryRecord, listForSponsor, listForWorker } from "./service";

const workerParam = z.object({ workerId: z.uuid() });

export function salaryRoutes(db: Db, auth: Auth, files: FilesConfig | null) {
  const sponsor = requireUser(auth, ["sponsor"]);
  const paid = requireSubscription(db);
  const worker = requireUser(auth, ["worker"]);

  return new Hono<{ Variables: AuthVariables }>()
    .post("/receipts", sponsor, paid, async (c) => {
      const { contentType } = await parseJson(c, receiptUploadRequestSchema);
      return c.json(await createReceiptUpload(db, files, c.var.user.id, contentType), 201);
    })
    .get("/workers/:workerId", sponsor, paid, async (c) => {
      const { workerId } = parseWith(workerParam, c.req.param());
      return c.json({ records: await listForSponsor(db, files, c.var.user.id, workerId) });
    })
    .post("/workers/:workerId", sponsor, paid, async (c) => {
      const { workerId } = parseWith(workerParam, c.req.param());
      const body = await parseJson(c, createSalaryRequestSchema);
      const record = await createSalaryRecord(db, files, c.var.user.id, workerId, body);
      return c.json({ record }, 201);
    })
    .get("/mine", worker, async (c) =>
      c.json({ records: await listForWorker(db, files, c.var.user.id) }),
    );
}
