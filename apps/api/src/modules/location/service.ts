import { type LatestLocation, type LocationReport, MIN_POINT_GAP_MINUTES } from "@kafeel/shared";
import { and, desc, eq, gt, lt, sql } from "drizzle-orm";
import type { Db } from "../../db/client";
import { locationPoints } from "../../db/schema";
import { conflict } from "../../lib/http";
import { locationConsentState, onLocationConsentWithdrawn } from "../consent/service";
import { onLinkEnded } from "../links/events";
import { assertSponsorCanAccessWorker, findActiveLinkForWorker } from "../links/service";

export const LOCATION_RETENTION_DAYS = 30;

// The worker's locations for a link go when the link ends (contract 12.6) and
// when she withdraws consent, so a later re-grant never shows an old point.
onLinkEnded(async (tx, link) => {
  await tx.delete(locationPoints).where(eq(locationPoints.linkId, link.id));
});
onLocationConsentWithdrawn(async (tx, linkId) => {
  await tx.delete(locationPoints).where(eq(locationPoints.linkId, linkId));
});

/**
 * Stores a reading from the worker's phone, only with an active link and
 * granted consent, and at most one per MIN_POINT_GAP (12.5: every 4 hours, not
 * continuous tracking).
 */
export async function reportLocation(db: Db, workerId: string, report: LocationReport) {
  return db.transaction(async (tx) => {
    // Locking the link serialises reports (one point per gap even when two arrive
    // together) and orders them with withdrawal and endLink, which delete points.
    const active = await findActiveLinkForWorker(tx, workerId, { lock: true });
    if (!active) throw conflict("not_linked");
    const { state } = await locationConsentState(tx, active.link.id);
    if (state !== "granted") throw conflict("consent_required");

    const [recent] = await tx
      .select({ id: locationPoints.id })
      .from(locationPoints)
      .where(
        and(
          eq(locationPoints.linkId, active.link.id),
          gt(
            locationPoints.createdAt,
            sql`now() - make_interval(mins => ${MIN_POINT_GAP_MINUTES})`,
          ),
        ),
      )
      .limit(1);
    if (recent) return { stored: false };

    // A phone clock far in the future must not make a point look fresh forever.
    const recordedAt = new Date(Math.min(Date.parse(report.recordedAt), Date.now()));
    await tx.insert(locationPoints).values({
      workerId,
      linkId: active.link.id,
      latitude: report.latitude,
      longitude: report.longitude,
      accuracy: report.accuracy ?? null,
      recordedAt,
    });
    return { stored: true };
  });
}

/** The sponsor's view: latest point of their active link, hidden unless consent is granted now (A-8). */
export async function latestForSponsor(
  db: Db,
  sponsorId: string,
  workerId: string,
): Promise<LatestLocation> {
  const link = await assertSponsorCanAccessWorker(db, sponsorId, workerId);
  const { state } = await locationConsentState(db, link.id);
  if (state !== "granted") return { consent: state, location: null };

  const [p] = await db
    .select()
    .from(locationPoints)
    .where(eq(locationPoints.linkId, link.id))
    .orderBy(desc(locationPoints.recordedAt))
    .limit(1);
  return {
    consent: state,
    location: p
      ? {
          latitude: p.latitude,
          longitude: p.longitude,
          accuracy: p.accuracy,
          recordedAt: p.recordedAt.toISOString(),
        }
      : null,
  };
}

/** Daily job: delete points older than the retention period (12.6). Returns how many were deleted. */
export async function purgeOldLocations(db: Db, now = new Date()) {
  const cutoff = new Date(now.getTime() - LOCATION_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  const deleted = await db
    .delete(locationPoints)
    .where(lt(locationPoints.createdAt, cutoff))
    .returning({ id: locationPoints.id });
  return deleted.length;
}
