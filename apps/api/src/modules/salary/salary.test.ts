import { verifyFileSignature } from "@kafeel/shared/file-signing";
import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { receiptUploads, salaryRecords } from "../../db/schema";
import { describeDb, TEST_FILES, useTestApp } from "../../test/harness";
import { purgeOldSalaries, purgeUnattachedReceipts } from "./service";

describeDb("salary", () => {
  const t = useTestApp();

  async function linkedPair(suffix = "") {
    const sponsor = await t.signUp(`Sponsor${suffix}`);
    const inv = await t.call("POST", "/v1/links/invitations", { cookie: sponsor.cookie });
    const worker = await t.signUp(`Worker${suffix}`, { inviteCode: inv.body.invitation.code });
    return { sponsor, worker };
  }

  async function uploadKey(cookie: string) {
    const res = await t.call("POST", "/v1/salary/receipts", {
      cookie,
      body: { contentType: "image/jpeg" },
    });
    expect(res.status).toBe(201);
    return res.body as { key: string; uploadUrl: string };
  }

  const salary = { month: "2026-11", paidOn: "2026-12-01", amountMinor: 250_000, currency: "JOD" };

  it("acceptance test 5: a salary with a receipt shows for the sponsor and the worker", async () => {
    const { sponsor, worker } = await linkedPair();
    const upload = await uploadKey(sponsor.cookie);
    expect(upload.key).toMatch(new RegExp(`^receipts/${sponsor.id}/`));

    // The upload URL is signed for a JPEG PUT to exactly that key.
    const u = new URL(upload.uploadUrl);
    expect(u.pathname).toBe(`/files/${upload.key}`);
    expect(
      await verifyFileSignature({
        secret: TEST_FILES.secret,
        method: "PUT",
        key: upload.key,
        expires: Number(u.searchParams.get("exp")),
        sig: u.searchParams.get("sig") ?? "",
        contentType: "image/jpeg",
      }),
    ).toBe(true);

    const created = await t.call("POST", `/v1/salary/workers/${worker.id}`, {
      cookie: sponsor.cookie,
      body: { ...salary, receiptKey: upload.key },
    });
    expect(created.status).toBe(201);
    expect(created.body.record.amountMinor).toBe(250_000);
    expect(created.body.record.receiptUrl).toContain(`/files/${upload.key}?`);

    const forSponsor = await t.call("GET", `/v1/salary/workers/${worker.id}`, {
      cookie: sponsor.cookie,
    });
    expect(forSponsor.body.records).toHaveLength(1);
    const forWorker = await t.call("GET", "/v1/salary/mine", { cookie: worker.cookie });
    expect(forWorker.body.records).toHaveLength(1);
    expect(forWorker.body.records[0].receiptUrl).toContain("sig=");
  });

  it("a record without a receipt is fine; newest month first", async () => {
    const { sponsor, worker } = await linkedPair();
    for (const month of ["2026-10", "2026-11"]) {
      const r = await t.call("POST", `/v1/salary/workers/${worker.id}`, {
        cookie: sponsor.cookie,
        body: { ...salary, month },
      });
      expect(r.status).toBe(201);
      expect(r.body.record.receiptUrl).toBeNull();
    }
    const list = await t.call("GET", "/v1/salary/mine", { cookie: worker.cookie });
    expect(list.body.records.map((r: { month: string }) => r.month)).toEqual([
      "2026-11",
      "2026-10",
    ]);
  });

  it("rejects bad input, other sponsors' receipts and reused receipts", async () => {
    const { sponsor, worker } = await linkedPair("A");
    const other = await linkedPair("B");
    const post = (body: unknown, cookie = sponsor.cookie) =>
      t.call("POST", `/v1/salary/workers/${worker.id}`, { cookie, body });

    expect((await post({ ...salary, month: "2026-13" })).status).toBe(400);
    expect((await post({ ...salary, amountMinor: 0 })).status).toBe(400);
    expect((await post({ ...salary, paidOn: "2999-01-01" })).body.error).toBe("paid_on_in_future");

    const theirs = await uploadKey(other.sponsor.cookie);
    expect((await post({ ...salary, receiptKey: theirs.key })).body.error).toBe("invalid_receipt");
    expect((await post({ ...salary, receiptKey: "receipts/../../x.jpg" })).body.error).toBe(
      "invalid_receipt",
    );

    const mine = await uploadKey(sponsor.cookie);
    expect((await post({ ...salary, receiptKey: mine.key })).status).toBe(201);
    const reused = await post({ ...salary, receiptKey: mine.key });
    expect(reused.status).toBe(409);
  });

  it("acceptance test 10: unlinked sponsors and workers cannot reach the records", async () => {
    const { worker } = await linkedPair("A");
    const stranger = await t.signUp("Stranger");
    const read = await t.call("GET", `/v1/salary/workers/${worker.id}`, {
      cookie: stranger.cookie,
    });
    expect(read.status).toBe(404);
    const write = await t.call("POST", `/v1/salary/workers/${worker.id}`, {
      cookie: stranger.cookie,
      body: salary,
    });
    expect(write.status).toBe(404);
    const asWorker = await t.call("POST", "/v1/salary/receipts", {
      cookie: worker.cookie,
      body: { contentType: "image/jpeg" },
    });
    expect(asWorker.status).toBe(403);
  });

  it("records survive the end of the link (two-year retention)", async () => {
    const { sponsor, worker } = await linkedPair();
    await t.call("POST", `/v1/salary/workers/${worker.id}`, {
      cookie: sponsor.cookie,
      body: salary,
    });
    const links = await t.call("GET", "/v1/links", { cookie: sponsor.cookie });
    await t.call("POST", `/v1/links/${links.body.links[0].id}/end`, { cookie: sponsor.cookie });
    expect(await t.db.select().from(salaryRecords)).toHaveLength(1);
  });

  it("the purge deletes records older than two years and their images first", async () => {
    const { sponsor, worker } = await linkedPair();
    const up = await uploadKey(sponsor.cookie);
    await t.call("POST", `/v1/salary/workers/${worker.id}`, {
      cookie: sponsor.cookie,
      body: { ...salary, receiptKey: up.key },
    });
    await t.call("POST", `/v1/salary/workers/${worker.id}`, {
      cookie: sponsor.cookie,
      body: salary,
    });
    await t.db.execute(sql`update salary_records set created_at = now() - interval '731 days'`);

    // Worker down: the record with an image stays for the next run.
    const failing = (async () => new Response(null, { status: 502 })) as typeof fetch;
    expect(await purgeOldSalaries(t.db, TEST_FILES, new Date(), failing)).toBe(1);
    expect(await t.db.select().from(salaryRecords)).toHaveLength(1);

    const calls: string[] = [];
    const ok = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push(`${init?.method} ${new URL(String(url)).pathname}`);
      return new Response(null, { status: 204 });
    }) as typeof fetch;
    expect(await purgeOldSalaries(t.db, TEST_FILES, new Date(), ok)).toBe(1);
    expect(calls).toEqual([`DELETE /files/${up.key}`]);
    expect(await t.db.select().from(salaryRecords)).toHaveLength(0);
  });

  it("uploads never attached are deleted after a day; attached ones are not", async () => {
    const { sponsor, worker } = await linkedPair();
    const attached = await uploadKey(sponsor.cookie);
    const abandoned = await uploadKey(sponsor.cookie);
    await t.call("POST", `/v1/salary/workers/${worker.id}`, {
      cookie: sponsor.cookie,
      body: { ...salary, receiptKey: attached.key },
    });
    expect((await t.db.select().from(receiptUploads)).map((r) => r.key)).toEqual([abandoned.key]);

    const calls: string[] = [];
    const ok = (async (url: string | URL | Request) => {
      calls.push(new URL(String(url)).pathname);
      return new Response(null, { status: 204 });
    }) as typeof fetch;
    expect(await purgeUnattachedReceipts(t.db, TEST_FILES, new Date(), ok)).toBe(0);
    const tomorrow = new Date(Date.now() + 25 * 60 * 60 * 1000);
    expect(await purgeUnattachedReceipts(t.db, TEST_FILES, tomorrow, ok)).toBe(1);
    expect(calls).toEqual([`/files/${abandoned.key}`]);
    expect(await t.db.select().from(receiptUploads)).toHaveLength(0);
    expect(await t.db.select().from(salaryRecords)).toHaveLength(1);
  });
});
