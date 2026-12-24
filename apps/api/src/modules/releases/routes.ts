import {
  type announceUpdateResponseSchema,
  announceUpdateSchema,
  appReleaseSchema,
  latestReleaseQuerySchema,
  type latestReleaseResponseSchema,
  releaseParamsSchema,
} from "@kafeel/shared";
import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import { z } from "zod";
import type { Db } from "../../db/client";
import { ApiError, notFound, parseJson, parseWith } from "../../lib/http";
import { secretMatches } from "../../lib/secret";
import type { PushOptions } from "../notify/service";
import { announceUpdate, latestRelease, publishRelease, withdrawRelease } from "./service";

/** `token` is RELEASE_TOKEN: whoever holds it can publish builds and notify every phone. */
export type ReleasesConfig = { token: string; push?: PushOptions };

/**
 * Public: GET /latest, asked by the apps on every start, before sign-in too.
 * With `Authorization: Bearer <RELEASE_TOKEN>` (apps/mobile/scripts/release.mjs):
 * POST / (publish a build), POST /announce (push "there is an update") and
 * DELETE /:app/:platform/:nativeVersion (withdraw a build).
 */
export function releasesRoutes(db: Db, config: ReleasesConfig | null) {
  const publisher = createMiddleware(async (c, next) => {
    if (!config) throw new ApiError(503, "releases_unavailable");
    const token = c.req.header("authorization")?.replace(/^Bearer /, "") ?? "";
    if (!secretMatches(token, config.token)) return c.json({ error: "unauthorized" }, 401);
    await next();
  });

  return new Hono()
    .get("/latest", async (c) => {
      const target = parseWith(latestReleaseQuerySchema, c.req.query());
      return c.json({ release: await latestRelease(db, target) } satisfies z.infer<
        typeof latestReleaseResponseSchema
      >);
    })
    .post("/", publisher, async (c) => {
      const release = await parseJson(c, appReleaseSchema);
      await publishRelease(db, release);
      return c.json({ release }, 201);
    })
    .post("/announce", publisher, async (c) => {
      const to = await parseJson(c, announceUpdateSchema);
      return c.json({ devices: await announceUpdate(db, to, config?.push ?? {}) } satisfies z.infer<
        typeof announceUpdateResponseSchema
      >);
    })
    .delete("/:app/:platform/:nativeVersion", publisher, async (c) => {
      await withdrawRelease(db, parseWith(releaseParamsSchema, c.req.param()));
      return c.body(null, 204);
    });
}

const downloadParam = z.object({ app: appReleaseSchema.shape.app });

/**
 * GET /download/worker: always the newest Android build, so links and QR codes
 * given to people never go stale.
 */
export function downloadRoutes(db: Db) {
  return new Hono().get("/:app", async (c) => {
    const { app } = parseWith(downloadParam, c.req.param());
    const release = await latestRelease(db, { app, platform: "android" });
    if (!release) throw notFound();
    c.header("Cache-Control", "no-store");
    return c.redirect(release.url, 302);
  });
}
