import { SCREEN_REQUEST_TTL_SECONDS } from "@kafeel/shared";
import { eq, sql } from "drizzle-orm";
import { TokenVerifier } from "livekit-server-sdk";
import { expect, it } from "vitest";
import { screenSessions, subscriptions } from "../../db/schema";
import { describeDb, TEST_LIVEKIT, useTestApp } from "../../test/harness";
import { endUnpaidSessions } from "./service";

const verifier = new TokenVerifier(TEST_LIVEKIT.key, TEST_LIVEKIT.secret);

describeDb("screen sharing", () => {
  const t = useTestApp();

  async function pair(name = "Sponsor") {
    const sponsor = await t.signUp(name);
    const inv = await t.call("POST", "/v1/links/invitations", { cookie: sponsor.cookie });
    const worker = await t.signUp(`${name} Worker`, { inviteCode: inv.body.invitation.code });
    return { sponsor, worker };
  }

  async function request(sponsor: { cookie: string }, workerId: string) {
    return t.call("POST", `/v1/screen/workers/${workerId}/sessions`, { cookie: sponsor.cookie });
  }

  it("starts only after the worker accepts; she may only publish, he may only watch", async () => {
    const { sponsor, worker } = await pair();
    const asked = await request(sponsor, worker.id);
    expect(asked.status).toBe(201);
    const id = asked.body.session.id;
    expect(asked.body.session).toMatchObject({ status: "requested", sponsorName: "Sponsor" });

    // Asking again returns the same open request instead of a second one.
    expect((await request(sponsor, worker.id)).body.session.id).toBe(id);

    // No viewer token before acceptance.
    const early = await t.call("GET", `/v1/screen/sessions/${id}/watch`, {
      cookie: sponsor.cookie,
    });
    expect(early.status).toBe(409);

    const pending = await t.call("GET", "/v1/screen/mine/pending", { cookie: worker.cookie });
    expect(pending.body.session.id).toBe(id);

    const accepted = await t.call("POST", `/v1/screen/sessions/${id}/accept`, {
      cookie: worker.cookie,
    });
    expect(accepted.status).toBe(200);
    expect(accepted.body).toMatchObject({ url: "wss://rtc.test", session: { status: "active" } });
    expect(t.openedRooms).toEqual([`screen-${id}`]);
    const pub = await verifier.verify(accepted.body.token);
    expect(pub.sub).toBe(worker.id);
    expect(pub.video).toMatchObject({
      room: `screen-${id}`,
      roomJoin: true,
      canPublish: true,
      canSubscribe: false,
      canPublishData: false,
    });
    expect(pub.video?.canPublishSources).toEqual(["screen_share"]);

    const watch = await t.call("GET", `/v1/screen/sessions/${id}/watch`, {
      cookie: sponsor.cookie,
    });
    expect(watch.status).toBe(200);
    const sub = await verifier.verify(watch.body.token);
    expect(sub.video).toMatchObject({
      room: `screen-${id}`,
      canPublish: false,
      canSubscribe: true,
    });

    // The worker ends it at any time; the room closes and no new viewer token is given.
    const ended = await t.call("POST", `/v1/screen/sessions/${id}/end`, { cookie: worker.cookie });
    expect(ended.body.session.status).toBe("ended");
    expect(t.closedRooms).toEqual([`screen-${id}`]);
    const after = await t.call("GET", `/v1/screen/sessions/${id}/watch`, {
      cookie: sponsor.cookie,
    });
    expect(after.status).toBe(409);
    const reaccept = await t.call("POST", `/v1/screen/sessions/${id}/accept`, {
      cookie: worker.cookie,
    });
    expect(reaccept.status).toBe(409);
  });

  it("the worker can decline; an unanswered request expires", async () => {
    const { sponsor, worker } = await pair();
    const first = (await request(sponsor, worker.id)).body.session.id;
    const declined = await t.call("POST", `/v1/screen/sessions/${first}/end`, {
      cookie: worker.cookie,
    });
    expect(declined.body.session.status).toBe("declined");

    const second = (await request(sponsor, worker.id)).body.session.id;
    expect(second).not.toBe(first);
    await t.db
      .update(screenSessions)
      .set({ requestedAt: sql`now() - make_interval(secs => ${SCREEN_REQUEST_TTL_SECONDS + 5})` })
      .where(eq(screenSessions.id, second));
    const late = await t.call("POST", `/v1/screen/sessions/${second}/accept`, {
      cookie: worker.cookie,
    });
    expect(late.status).toBe(409);
    expect(late.body.error).toBe("session_expired");
    const pending = await t.call("GET", "/v1/screen/mine/pending", { cookie: worker.cookie });
    expect(pending.body.session).toBeNull();
  });

  it("only the two sides of an active link reach a session; admins never", async () => {
    const { sponsor, worker } = await pair();
    const id = (await request(sponsor, worker.id)).body.session.id;
    const other = await pair("Other");
    expect((await request(other.sponsor, worker.id)).status).toBe(404);
    for (const who of [other.sponsor, other.worker]) {
      const res = await t.call("GET", `/v1/screen/sessions/${id}`, { cookie: who.cookie });
      expect(res.status).toBe(404);
    }
    const otherAccept = await t.call("POST", `/v1/screen/sessions/${id}/accept`, {
      cookie: other.worker.cookie,
    });
    expect(otherAccept.status).toBe(404);
    const admin = await t.makeAdmin();
    const res = await t.call("GET", `/v1/screen/sessions/${id}`, { cookie: admin.cookie });
    expect(res.status).toBe(403);
  });

  it("ending the link stops a running session and deletes its record", async () => {
    const { sponsor, worker } = await pair();
    const id = (await request(sponsor, worker.id)).body.session.id;
    await t.call("POST", `/v1/screen/sessions/${id}/accept`, { cookie: worker.cookie });
    const links = await t.call("GET", "/v1/links", { cookie: worker.cookie });
    await t.call("POST", `/v1/links/${links.body.links[0].id}/end`, { cookie: worker.cookie });
    await new Promise((r) => setTimeout(r, 50));
    expect(t.closedRooms).toEqual([`screen-${id}`]);
    expect(await t.db.select().from(screenSessions)).toHaveLength(0);
    const res = await t.call("GET", `/v1/screen/sessions/${id}`, { cookie: sponsor.cookie });
    expect(res.status).toBe(404);
  });

  it("a running session ends when the sponsor's paid time runs out", async () => {
    const { sponsor, worker } = await pair("Expiring");
    const id = (await request(sponsor, worker.id)).body.session.id;
    await t.call("POST", `/v1/screen/sessions/${id}/accept`, { cookie: worker.cookie });
    const other = await pair("Still Paid");
    const otherId = (await request(other.sponsor, other.worker.id)).body.session.id;

    expect(await endUnpaidSessions(t.db, t.screen)).toBe(0);
    await t.db.delete(subscriptions).where(eq(subscriptions.sponsorId, sponsor.id));
    await t.subscribe(sponsor.id, -1);
    expect(await endUnpaidSessions(t.db, t.screen)).toBe(1);

    const after = await t.call("GET", `/v1/screen/sessions/${id}`, { cookie: worker.cookie });
    expect(after.body.session.status).toBe("ended");
    expect(t.closedRooms).toContain(`screen-${id}`);
    const untouched = await t.call("GET", `/v1/screen/sessions/${otherId}`, {
      cookie: other.worker.cookie,
    });
    expect(untouched.body.session.status).toBe("requested");
  });
});
