import {
  CONSENT_TEXT_VERSION,
  type ConsentRequest,
  type ConsentResponse,
  type ConsentState,
} from "@kafeel/shared";
import { and, desc, eq, sql } from "drizzle-orm";
import type { Db, Tx } from "../../db/client";
import { consents } from "../../db/schema";
import { emit } from "../../lib/events";
import { conflict } from "../../lib/http";
import { findActiveLinkForWorker } from "../links/service";

type ConsentHandler = (tx: Tx, linkId: string) => Promise<void>;
const withdrawnHandlers: ConsentHandler[] = [];

/** Modules holding location data register here; called in the withdrawal's transaction. */
export function onLocationConsentWithdrawn(handler: ConsentHandler) {
  withdrawnHandlers.push(handler);
}

/**
 * Latest location consent for a link: granted, withdrawn, or none yet. A grant
 * counts only for the current consent text (annex C): once the wording changes
 * and CONSENT_TEXT_VERSION is bumped, an older grant reads as "none", so no
 * location is stored or shown until the worker agrees to the new text.
 */
export async function locationConsentState(
  db: Db | Tx,
  linkId: string,
): Promise<{ state: ConsentState; at: Date | null }> {
  const [row] = await db
    .select({
      action: consents.action,
      textVersion: consents.textVersion,
      createdAt: consents.createdAt,
    })
    .from(consents)
    .where(and(eq(consents.linkId, linkId), eq(consents.kind, "location")))
    .orderBy(desc(consents.createdAt))
    .limit(1);
  if (!row) return { state: "none", at: null };
  if (row.action === "granted" && row.textVersion !== CONSENT_TEXT_VERSION) {
    return { state: "none", at: null };
  }
  return { state: row.action, at: row.createdAt };
}

export async function getMyLocationConsent(db: Db, workerId: string): Promise<ConsentResponse> {
  const active = await findActiveLinkForWorker(db, workerId);
  if (!active) return { state: "none", linkId: null, sponsorName: null, updatedAt: null };
  const { state, at } = await locationConsentState(db, active.link.id);
  return {
    state,
    linkId: active.link.id,
    sponsorName: active.sponsorName,
    updatedAt: at?.toISOString() ?? null,
  };
}

/**
 * Records a consent or a withdrawal for the worker's current link. Always a new
 * row; the latest row is the current state. A grant must be for the current
 * consent text, so the log never claims agreement to wording that was not shown.
 * Withdrawal takes effect at once: the stored points for the link are deleted in
 * the same transaction, and sponsors' reads check the state on every request.
 */
export async function setMyLocationConsent(
  db: Db,
  workerId: string,
  input: ConsentRequest,
): Promise<ConsentResponse> {
  if (input.granted && input.textVersion !== CONSENT_TEXT_VERSION) {
    throw conflict("consent_text_outdated");
  }
  const sponsorId = await db.transaction(async (tx) => {
    // The lock orders this with location reports and with endLink for the same link.
    const active = await findActiveLinkForWorker(tx, workerId, { lock: true });
    if (!active) throw conflict("not_linked");
    // The worker agreed for the sponsor named on her screen; never apply it to another one.
    if (active.link.id !== input.linkId) throw conflict("link_changed");
    await tx.insert(consents).values({
      workerId,
      linkId: active.link.id,
      kind: "location",
      action: input.granted ? "granted" : "withdrawn",
      textVersion: input.textVersion,
      locale: input.locale,
      // Taken after the lock, not at transaction start, so row order is decision order.
      createdAt: sql`clock_timestamp()`,
    });
    if (!input.granted) {
      for (const h of withdrawnHandlers) await h(tx, active.link.id);
    }
    return active.link.sponsorId;
  });
  void emit("consentChanged", { sponsorId, workerId, granted: input.granted });
  return getMyLocationConsent(db, workerId);
}
