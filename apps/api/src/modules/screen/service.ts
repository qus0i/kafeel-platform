import { SCREEN_REQUEST_TTL_SECONDS, type ScreenJoin, type ScreenSession } from "@kafeel/shared";
import { and, desc, eq, gt, inArray, notExists, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Db, Tx } from "../../db/client";
import { screenSessions, sponsorWorkerLinks, subscriptions, users } from "../../db/schema";
import { emit, on } from "../../lib/events";
import { ApiError, conflict, notFound } from "../../lib/http";
import type { ScreenRelay } from "../../lib/livekit";
import { onLinkEnded } from "../links/events";

type Row = typeof screenSessions.$inferSelect;
type Link = typeof sponsorWorkerLinks.$inferSelect;

const roomOf = (sessionId: string) => `screen-${sessionId}`;
const requestTtlMs = SCREEN_REQUEST_TTL_SECONDS * 1000;

// Rooms of sessions still open when their link ends; closed once the link's
// transaction has committed (the linkEnded event), because LiveKit is outside it.
const closeAfterLinkEnd = new Map<string, string[]>();

onLinkEnded(async (tx, link) => {
  const open = await tx
    .select({ id: screenSessions.id })
    .from(screenSessions)
    .where(
      and(
        eq(screenSessions.linkId, link.id),
        inArray(screenSessions.status, ["requested", "active"]),
      ),
    );
  if (open.length)
    closeAfterLinkEnd.set(
      link.id,
      open.map((s) => s.id),
    );
  await tx.delete(screenSessions).where(eq(screenSessions.linkId, link.id));
});

/** Wires the after-commit side of link ending to the relay. Returns the unsubscribe. */
export function watchLinkEnds(relay: ScreenRelay | null) {
  return on("linkEnded", async (e) => {
    const ids = closeAfterLinkEnd.get(e.linkId);
    closeAfterLinkEnd.delete(e.linkId);
    if (relay && ids) await Promise.all(ids.map((id) => relay.closeRoom(roomOf(id))));
  });
}

/** A request nobody answered within the TTL counts as expired. */
function statusOf(row: Row, now = Date.now()): ScreenSession["status"] {
  if (row.status === "requested" && now - row.requestedAt.getTime() > requestTtlMs)
    return "expired";
  return row.status;
}

const sponsorUser = alias(users, "sponsor_user");
const workerUser = alias(users, "worker_user");

async function load(db: Db | Tx, where: ReturnType<typeof eq>, lock = false) {
  const query = db
    .select({
      session: screenSessions,
      link: sponsorWorkerLinks,
      sponsorName: sponsorUser.name,
      workerName: workerUser.name,
    })
    .from(screenSessions)
    .innerJoin(sponsorWorkerLinks, eq(sponsorWorkerLinks.id, screenSessions.linkId))
    .innerJoin(sponsorUser, eq(sponsorUser.id, sponsorWorkerLinks.sponsorId))
    .innerJoin(workerUser, eq(workerUser.id, sponsorWorkerLinks.workerId))
    .where(where)
    .orderBy(desc(screenSessions.requestedAt))
    .limit(1);
  const [row] = lock
    ? await query.for("update", { of: [sponsorWorkerLinks, screenSessions] })
    : await query;
  return row ?? null;
}

type Loaded = NonNullable<Awaited<ReturnType<typeof load>>>;

function toSession(r: Loaded): ScreenSession {
  return {
    id: r.session.id,
    sponsorId: r.link.sponsorId,
    workerId: r.link.workerId,
    sponsorName: r.sponsorName,
    workerName: r.workerName,
    status: statusOf(r.session),
    requestedAt: r.session.requestedAt.toISOString(),
    startedAt: r.session.startedAt?.toISOString() ?? null,
    endedAt: r.session.endedAt?.toISOString() ?? null,
  };
}

/**
 * Loads a session for one of its two users, over a link that is still active.
 * 404 for anyone else, so session ids cannot be probed.
 */
async function loadFor(db: Db | Tx, sessionId: string, userId: string, lock = false) {
  const row = await load(db, eq(screenSessions.id, sessionId), lock);
  if (
    row?.link.status !== "active" ||
    (row.link.sponsorId !== userId && row.link.workerId !== userId)
  ) {
    throw notFound("session_not_found");
  }
  return row;
}

function requireRelay(relay: ScreenRelay | null): ScreenRelay {
  if (!relay) throw new ApiError(503, "screen_unavailable");
  return relay;
}

function announce(session: ScreenSession) {
  void emit("screenSession", { session });
}

/**
 * Sponsor asks to see the worker's screen. One open session per link: an
 * unanswered request or a running session is returned instead of a new one.
 */
export async function requestSession(db: Db, relay: ScreenRelay | null, link: Link) {
  requireRelay(relay);
  const { session, created } = await db.transaction(async (tx) => {
    const [locked] = await tx
      .select()
      .from(sponsorWorkerLinks)
      .where(and(eq(sponsorWorkerLinks.id, link.id), eq(sponsorWorkerLinks.status, "active")))
      .for("update");
    if (!locked) throw notFound("worker_not_found");
    const latest = await load(tx, eq(screenSessions.linkId, link.id));
    if (latest) {
      const status = statusOf(latest.session);
      if (status === "requested" || status === "active") {
        return { session: toSession(latest), created: false };
      }
    }
    const [row] = await tx.insert(screenSessions).values({ linkId: link.id }).returning();
    const loaded = await load(tx, eq(screenSessions.id, (row as Row).id));
    return { session: toSession(loaded as Loaded), created: true };
  });
  if (created) announce(session);
  return session;
}

/** The worker's unanswered request, if any (the app shows it when opened from the push). */
export async function pendingRequestFor(db: Db, workerId: string) {
  const row = await load(
    db,
    and(
      eq(sponsorWorkerLinks.workerId, workerId),
      eq(sponsorWorkerLinks.status, "active"),
    ) as ReturnType<typeof eq>,
  );
  if (!row || statusOf(row.session) !== "requested") return null;
  return toSession(row);
}

export async function getSession(db: Db, sessionId: string, userId: string) {
  return toSession(await loadFor(db, sessionId, userId));
}

/** The worker accepts this one session (12.4 b) and gets a token that can only publish her screen. */
export async function acceptSession(
  db: Db,
  relay: ScreenRelay | null,
  sessionId: string,
  worker: { id: string; name: string },
): Promise<ScreenJoin> {
  const lk = requireRelay(relay);
  const session = await db.transaction(async (tx) => {
    const row = await loadFor(tx, sessionId, worker.id, true);
    if (row.link.workerId !== worker.id) throw notFound("session_not_found");
    const status = statusOf(row.session);
    if (status === "active") return toSession(row);
    if (status !== "requested") throw conflict(`session_${status}`);
    await tx
      .update(screenSessions)
      .set({ status: "active", startedAt: new Date() })
      .where(eq(screenSessions.id, sessionId));
    return toSession((await load(tx, eq(screenSessions.id, sessionId))) as Loaded);
  });
  // Open the room, then make sure nobody ended the session meanwhile: an end
  // that closed the room before it existed would otherwise be undone here.
  await lk.openRoom(roomOf(session.id));
  const [now] = await db
    .select({ status: screenSessions.status })
    .from(screenSessions)
    .where(eq(screenSessions.id, session.id));
  if (now?.status !== "active") {
    await lk.closeRoom(roomOf(session.id));
    throw conflict("session_ended");
  }
  announce(session);
  const token = await lk.token({
    room: roomOf(session.id),
    identity: worker.id,
    name: worker.name,
    role: "publisher",
  });
  return { session, url: lk.url, token };
}

/** The sponsor's viewer token, only while the worker has the session running. */
export async function watchSession(
  db: Db,
  relay: ScreenRelay | null,
  sessionId: string,
  sponsor: { id: string; name: string },
): Promise<ScreenJoin> {
  const lk = requireRelay(relay);
  const row = await loadFor(db, sessionId, sponsor.id);
  if (row.link.sponsorId !== sponsor.id) throw notFound("session_not_found");
  const session = toSession(row);
  if (session.status !== "active") throw conflict(`session_${session.status}`);
  const token = await lk.token({
    room: roomOf(session.id),
    identity: sponsor.id,
    name: sponsor.name,
    role: "viewer",
  });
  return { session, url: lk.url, token };
}

/**
 * Ends a session: the worker declines a request or either side stops a running
 * one. The LiveKit room is closed so the stream stops at once for both.
 */
export async function endSession(
  db: Db,
  relay: ScreenRelay | null,
  sessionId: string,
  userId: string,
) {
  const { session, changed } = await db.transaction(async (tx) => {
    const row = await loadFor(tx, sessionId, userId, true);
    const status = statusOf(row.session);
    if (status !== "requested" && status !== "active")
      return { session: toSession(row), changed: false };
    const declined = status === "requested" && userId === row.link.workerId;
    await tx
      .update(screenSessions)
      .set({ status: declined ? "declined" : "ended", endedAt: new Date(), endedBy: userId })
      .where(eq(screenSessions.id, sessionId));
    return {
      session: toSession((await load(tx, eq(screenSessions.id, sessionId))) as Loaded),
      changed: true,
    };
  });
  if (changed) {
    announce(session);
    if (relay) await relay.closeRoom(roomOf(session.id));
  }
  return session;
}

/**
 * Ends every open session whose sponsor has no paid time left (run each
 * minute by a job). New requests and viewer tokens are already refused, but a
 * viewer that is connected keeps its stream until the room is closed.
 */
export async function endUnpaidSessions(db: Db, relay: ScreenRelay | null) {
  const open = await db
    .select({ id: screenSessions.id, sponsorId: sponsorWorkerLinks.sponsorId })
    .from(screenSessions)
    .innerJoin(sponsorWorkerLinks, eq(sponsorWorkerLinks.id, screenSessions.linkId))
    .where(
      and(
        inArray(screenSessions.status, ["requested", "active"]),
        notExists(
          db
            .select({ one: sql`1` })
            .from(subscriptions)
            .where(
              and(
                eq(subscriptions.sponsorId, sponsorWorkerLinks.sponsorId),
                eq(subscriptions.status, "active"),
                gt(subscriptions.endsAt, sql`now()`),
              ),
            ),
        ),
      ),
    );
  for (const s of open) await endSession(db, relay, s.id, s.sponsorId).catch(() => undefined);
  return open.length;
}
