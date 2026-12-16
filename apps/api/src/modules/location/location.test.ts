import { CONSENT_TEXT_VERSION } from "@kafeel/shared";
import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { consents, locationPoints } from "../../db/schema";
import { describeDb, useTestApp } from "../../test/harness";
import { purgeOldLocations } from "./service";

describeDb("consent and location", () => {
  const t = useTestApp();

  async function linkedPair(suffix = "") {
    const sponsor = await t.signUp(`Sponsor${suffix}`);
    const inv = await t.call("POST", "/v1/links/invitations", { cookie: sponsor.cookie });
    const worker = await t.signUp(`Worker${suffix}`, { inviteCode: inv.body.invitation.code });
    return { sponsor, worker };
  }

  /** Consent bodies for the worker's current link, as the app sends them. */
  async function bodies(cookie: string) {
    const state = await t.call("GET", "/v1/consent/location", { cookie });
    const linkId = state.body.linkId as string;
    return {
      grant: { linkId, granted: true, textVersion: CONSENT_TEXT_VERSION, locale: "am" },
      withdraw: { linkId, granted: false, textVersion: CONSENT_TEXT_VERSION, locale: "am" },
    };
  }
  const point = (lat = 31.95) => ({
    latitude: lat,
    longitude: 35.91,
    accuracy: 20,
    recordedAt: new Date().toISOString(),
  });

  /** Makes every stored point look older than the gap, so the next report is stored. */
  async function ageAllPoints(minutes: number) {
    await t.db.execute(
      sql`update location_points set created_at = created_at - make_interval(mins => ${minutes}), recorded_at = recorded_at - make_interval(mins => ${minutes})`,
    );
  }

  it("no location is stored or shown without consent", async () => {
    const { sponsor, worker } = await linkedPair();
    const state = await t.call("GET", "/v1/consent/location", { cookie: worker.cookie });
    expect(state.body).toMatchObject({ state: "none", sponsorName: "Sponsor", updatedAt: null });

    const report = await t.call("POST", "/v1/location", { cookie: worker.cookie, body: point() });
    expect(report.status).toBe(409);
    expect(report.body.error).toBe("consent_required");

    const latest = await t.call("GET", `/v1/location/workers/${worker.id}/latest`, {
      cookie: sponsor.cookie,
    });
    expect(latest.body).toEqual({ consent: "none", location: null });
  });

  it("a grant for an older consent text no longer counts once the text changes", async () => {
    const { sponsor, worker } = await linkedPair(" Old Text");
    const { grant } = await bodies(worker.cookie);
    await t.call("POST", "/v1/consent/location", { cookie: worker.cookie, body: grant });
    const stored = await t.call("POST", "/v1/location", { cookie: worker.cookie, body: point() });
    expect(stored.body).toEqual({ stored: true });

    // As if CONSENT_TEXT_VERSION had been bumped after this worker agreed.
    await t.db
      .update(consents)
      .set({ textVersion: "2000-01-01" })
      .where(sql`${consents.linkId} = ${grant.linkId}`);

    const state = await t.call("GET", "/v1/consent/location", { cookie: worker.cookie });
    expect(state.body.state).toBe("none");
    const latest = await t.call("GET", `/v1/location/workers/${worker.id}/latest`, {
      cookie: sponsor.cookie,
    });
    expect(latest.body).toEqual({ consent: "none", location: null });
    await ageAllPoints(300);
    const refused = await t.call("POST", "/v1/location", { cookie: worker.cookie, body: point() });
    expect(refused.status).toBe(409);
    expect(refused.body.error).toBe("consent_required");

    // Agreeing to the current text turns sharing back on.
    await t.call("POST", "/v1/consent/location", { cookie: worker.cookie, body: grant });
    const again = await t.call("POST", "/v1/location", { cookie: worker.cookie, body: point() });
    expect(again.body).toEqual({ stored: true });
  });

  it("acceptance test 4: withdrawal hides the location at once and is logged", async () => {
    const { sponsor, worker } = await linkedPair();
    const { grant, withdraw } = await bodies(worker.cookie);
    const granted = await t.call("POST", "/v1/consent/location", {
      cookie: worker.cookie,
      body: grant,
    });
    expect(granted.body.state).toBe("granted");

    const stored = await t.call("POST", "/v1/location", { cookie: worker.cookie, body: point() });
    expect(stored.body).toEqual({ stored: true });
    const seen = await t.call("GET", `/v1/location/workers/${worker.id}/latest`, {
      cookie: sponsor.cookie,
    });
    expect(seen.body.consent).toBe("granted");
    expect(seen.body.location.latitude).toBe(31.95);

    await t.call("POST", "/v1/consent/location", { cookie: worker.cookie, body: withdraw });
    const hidden = await t.call("GET", `/v1/location/workers/${worker.id}/latest`, {
      cookie: sponsor.cookie,
    });
    expect(hidden.body).toEqual({ consent: "withdrawn", location: null });
    const after = await t.call("POST", "/v1/location", { cookie: worker.cookie, body: point() });
    expect(after.status).toBe(409);

    // Re-granting does not bring back the old point.
    await t.call("POST", "/v1/consent/location", { cookie: worker.cookie, body: grant });
    const regranted = await t.call("GET", `/v1/location/workers/${worker.id}/latest`, {
      cookie: sponsor.cookie,
    });
    expect(regranted.body).toEqual({ consent: "granted", location: null });

    // The log keeps every decision with text version and language.
    const log = await t.db.select().from(consents);
    expect(log.map((r) => r.action)).toEqual(["granted", "withdrawn", "granted"]);
    expect(log.every((r) => r.textVersion === CONSENT_TEXT_VERSION && r.locale === "am")).toBe(
      true,
    );
  });

  it("a grant for an old consent text is refused", async () => {
    const { worker } = await linkedPair();
    const { grant } = await bodies(worker.cookie);
    const res = await t.call("POST", "/v1/consent/location", {
      cookie: worker.cookie,
      body: { ...grant, textVersion: "2000-01-01" },
    });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe("consent_text_outdated");
  });

  it("stores at most one point per gap, and the newest is shown", async () => {
    const { sponsor, worker } = await linkedPair();
    const { grant } = await bodies(worker.cookie);
    await t.call("POST", "/v1/consent/location", { cookie: worker.cookie, body: grant });

    const both = await Promise.all([
      t.call("POST", "/v1/location", { cookie: worker.cookie, body: point(31.9) }),
      t.call("POST", "/v1/location", { cookie: worker.cookie, body: point(31.8) }),
    ]);
    expect(both.map((r) => r.body.stored).sort()).toEqual([false, true]);

    await ageAllPoints(201);
    const later = await t.call("POST", "/v1/location", {
      cookie: worker.cookie,
      body: point(32.5),
    });
    expect(later.body.stored).toBe(true);

    const latest = await t.call("GET", `/v1/location/workers/${worker.id}/latest`, {
      cookie: sponsor.cookie,
    });
    expect(latest.body.location.latitude).toBe(32.5);
  });

  it("a future phone clock is clamped to now", async () => {
    const { worker } = await linkedPair();
    const { grant } = await bodies(worker.cookie);
    await t.call("POST", "/v1/consent/location", { cookie: worker.cookie, body: grant });
    const future = new Date(Date.now() + 86_400_000).toISOString();
    await t.call("POST", "/v1/location", {
      cookie: worker.cookie,
      body: { ...point(), recordedAt: future },
    });
    const [p] = await t.db.select().from(locationPoints);
    expect(p?.recordedAt.getTime()).toBeLessThanOrEqual(Date.now());
  });

  it("acceptance test 10: another sponsor cannot read the location", async () => {
    const { worker } = await linkedPair("A");
    const { grant } = await bodies(worker.cookie);
    const other = await t.signUp("Sponsor B");
    await t.call("POST", "/v1/consent/location", { cookie: worker.cookie, body: grant });
    await t.call("POST", "/v1/location", { cookie: worker.cookie, body: point() });
    const res = await t.call("GET", `/v1/location/workers/${worker.id}/latest`, {
      cookie: other.cookie,
    });
    expect(res.status).toBe(404);
    const asWorker = await t.call("GET", `/v1/location/workers/${worker.id}/latest`, {
      cookie: worker.cookie,
    });
    expect(asWorker.status).toBe(403);
  });

  it("ending the link deletes its points but keeps the consent log", async () => {
    const { sponsor, worker } = await linkedPair();
    const { grant } = await bodies(worker.cookie);
    await t.call("POST", "/v1/consent/location", { cookie: worker.cookie, body: grant });
    await t.call("POST", "/v1/location", { cookie: worker.cookie, body: point() });
    const links = await t.call("GET", "/v1/links", { cookie: sponsor.cookie });
    const end = await t.call("POST", `/v1/links/${links.body.links[0].id}/end`, {
      cookie: sponsor.cookie,
    });
    expect(end.status).toBeLessThan(300);

    expect(await t.db.select().from(locationPoints)).toHaveLength(0);
    expect(await t.db.select().from(consents)).toHaveLength(1);
    const report = await t.call("POST", "/v1/location", { cookie: worker.cookie, body: point() });
    expect(report.body.error).toBe("not_linked");
  });

  it("the daily purge removes points older than 30 days", async () => {
    const { worker } = await linkedPair();
    const { grant } = await bodies(worker.cookie);
    await t.call("POST", "/v1/consent/location", { cookie: worker.cookie, body: grant });
    await t.call("POST", "/v1/location", { cookie: worker.cookie, body: point() });
    expect(await purgeOldLocations(t.db)).toBe(0);
    await ageAllPoints(31 * 24 * 60);
    expect(await purgeOldLocations(t.db)).toBe(1);
  });

  it("a grant shown for one sponsor is never applied to another link", async () => {
    const first = await linkedPair("A");
    const { grant } = await bodies(first.worker.cookie);
    const links = await t.call("GET", "/v1/links", { cookie: first.sponsor.cookie });
    await t.call("POST", `/v1/links/${links.body.links[0].id}/end`, {
      cookie: first.sponsor.cookie,
    });
    const second = await t.signUp("Sponsor B");
    const inv = await t.call("POST", "/v1/links/invitations", { cookie: second.cookie });
    await t.call("POST", "/v1/links/accept", {
      cookie: first.worker.cookie,
      body: { code: inv.body.invitation.code },
    });

    const res = await t.call("POST", "/v1/consent/location", {
      cookie: first.worker.cookie,
      body: grant,
    });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe("link_changed");
    expect(await t.db.select().from(consents)).toHaveLength(0);
  });
});
