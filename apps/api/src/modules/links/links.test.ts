import { expect, it } from "vitest";
import { describeDb, useTestApp } from "../../test/harness";

describeDb("links", () => {
  const t = useTestApp();

  async function sponsorWithInvite(name = "Sponsor One") {
    const sponsor = await t.signUp(name);
    const res = await t.call("POST", "/v1/links/invitations", { cookie: sponsor.cookie });
    expect(res.status).toBe(201);
    return {
      sponsor,
      code: res.body.invitation.code as string,
      invitationId: res.body.invitation.id as string,
    };
  }

  it("public sign-up creates a sponsor, never an admin", async () => {
    const s = await t.signUp("Plain User", { role: "admin" });
    const session = await t.call("GET", "/api/auth/get-session", { cookie: s.cookie });
    expect(session.body.user.role).toBe("sponsor");
  });

  it("acceptance test 2: worker signs up with the invite code and the accounts are linked", async () => {
    const { sponsor, code } = await sponsorWithInvite();

    const preview = await t.call("GET", `/v1/links/invitations/${code.toLowerCase()}/preview`);
    expect(preview.status).toBe(200);
    expect(preview.body.sponsorName).toBe("Sponsor One");

    const worker = await t.signUp("Worker One", { inviteCode: code });
    const session = await t.call("GET", "/api/auth/get-session", { cookie: worker.cookie });
    expect(session.body.user.role).toBe("worker");

    const sponsorLinks = await t.call("GET", "/v1/links", { cookie: sponsor.cookie });
    expect(sponsorLinks.body.links).toHaveLength(1);
    expect(sponsorLinks.body.links[0].other).toEqual({ id: worker.id, name: "Worker One" });

    const workerLinks = await t.call("GET", "/v1/links", { cookie: worker.cookie });
    expect(workerLinks.body.links[0].other.id).toBe(sponsor.id);

    // The code is single-use.
    const again = await t.call("GET", `/v1/links/invitations/${code}/preview`);
    expect(again.status).toBe(404);
  });

  it("sign-up with a bad invite code fails and creates no account", async () => {
    const res = await t.call("POST", "/api/auth/sign-up/email", {
      body: {
        name: "W",
        email: "w@example.test",
        password: "correct-horse-battery",
        inviteCode: "ZZZZZZZZ",
      },
    });
    expect(res.status).toBe(400);
    const signIn = await t.signIn("w@example.test");
    expect(signIn.status).toBe(401);
  });

  it("acceptance test 10: a sponsor cannot open a worker who is not linked to them", async () => {
    const a = await sponsorWithInvite("Sponsor A");
    const workerA = await t.signUp("Worker A", { inviteCode: a.code });
    const b = await t.signUp("Sponsor B");

    const own = await t.call("GET", `/v1/links/workers/${workerA.id}`, {
      cookie: a.sponsor.cookie,
    });
    expect(own.status).toBe(200);
    expect(own.body.worker.name).toBe("Worker A");

    const other = await t.call("GET", `/v1/links/workers/${workerA.id}`, { cookie: b.cookie });
    expect(other.status).toBe(404);

    // A worker cannot use sponsor endpoints at all.
    const asWorker = await t.call("GET", `/v1/links/workers/${workerA.id}`, {
      cookie: workerA.cookie,
    });
    expect(asWorker.status).toBe(403);
  });

  it("ending a link removes access, and the worker can then join another sponsor", async () => {
    const a = await sponsorWithInvite("Sponsor A");
    const worker = await t.signUp("Worker", { inviteCode: a.code });
    const [link] = (await t.call("GET", "/v1/links", { cookie: worker.cookie })).body.links;

    const ended = await t.call("POST", `/v1/links/${link.id}/end`, { cookie: worker.cookie });
    expect(ended.status).toBe(204);
    const access = await t.call("GET", `/v1/links/workers/${worker.id}`, {
      cookie: a.sponsor.cookie,
    });
    expect(access.status).toBe(404);

    const b = await sponsorWithInvite("Sponsor B");
    const accepted = await t.call("POST", "/v1/links/accept", {
      cookie: worker.cookie,
      body: { code: b.code },
    });
    expect(accepted.status).toBe(201);
    expect(accepted.body.link.other.name).toBe("Sponsor B");

    // Only one active sponsor at a time.
    const c = await sponsorWithInvite("Sponsor C");
    const second = await t.call("POST", "/v1/links/accept", {
      cookie: worker.cookie,
      body: { code: c.code },
    });
    expect(second.status).toBe(409);
  });

  it("a stranger cannot end someone else's link", async () => {
    const a = await sponsorWithInvite();
    const worker = await t.signUp("Worker", { inviteCode: a.code });
    const [link] = (await t.call("GET", "/v1/links", { cookie: worker.cookie })).body.links;
    const stranger = await t.signUp("Stranger");
    const res = await t.call("POST", `/v1/links/${link.id}/end`, { cookie: stranger.cookie });
    expect(res.status).toBe(404);
  });

  it("revoked invitations cannot be used", async () => {
    const { sponsor, code, invitationId } = await sponsorWithInvite();
    const del = await t.call("DELETE", `/v1/links/invitations/${invitationId}`, {
      cookie: sponsor.cookie,
    });
    expect(del.status).toBe(204);
    const res = await t.call("POST", "/api/auth/sign-up/email", {
      body: {
        name: "W",
        email: "w2@example.test",
        password: "correct-horse-battery",
        inviteCode: code,
      },
    });
    expect(res.status).toBe(400);
  });

  it("limits pending invitations per sponsor", async () => {
    const s = await t.signUp("Busy Sponsor");
    for (let i = 0; i < 5; i++) {
      expect((await t.call("POST", "/v1/links/invitations", { cookie: s.cookie })).status).toBe(
        201,
      );
    }
    expect((await t.call("POST", "/v1/links/invitations", { cookie: s.cookie })).status).toBe(409);
    expect(
      (await t.call("GET", "/v1/links/invitations", { cookie: s.cookie })).body.invitations,
    ).toHaveLength(5);
  });

  it("keeps the pending cap under concurrent requests", async () => {
    const s = await t.signUp("Racing Sponsor");
    const results = await Promise.all(
      Array.from({ length: 8 }, () =>
        t.call("POST", "/v1/links/invitations", { cookie: s.cookie }),
      ),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(5);
    expect(results.filter((r) => r.status === 409)).toHaveLength(3);
  });

  it("stores only supported languages", async () => {
    const s = await t.signUp("Lang Sponsor", { locale: "fr-FR" });
    let session = await t.call("GET", "/api/auth/get-session", { cookie: s.cookie });
    expect(session.body.user.locale).toBe("ar");
    await t.call("POST", "/api/auth/update-user", { cookie: s.cookie, body: { locale: "am" } });
    session = await t.call("GET", "/api/auth/get-session", { cookie: s.cookie });
    expect(session.body.user.locale).toBe("am");
    await t.call("POST", "/api/auth/update-user", { cookie: s.cookie, body: { locale: "xx" } });
    session = await t.call("GET", "/api/auth/get-session", { cookie: s.cookie });
    expect(session.body.user.locale).toBe("ar");
  });

  it("requires a session", async () => {
    expect((await t.call("GET", "/v1/links")).status).toBe(401);
  });
});
