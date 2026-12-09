import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { getRequestListener } from "@hono/node-server";
import { io as connect, type Socket } from "socket.io-client";
import { afterAll, beforeAll, expect, it } from "vitest";
import { describeDb, useTestApp } from "../test/harness";
import { attachRealtime } from "./socket";

describeDb("realtime", () => {
  const t = useTestApp();
  const server = createServer(getRequestListener(t.app.fetch));
  let url = "";
  let io: ReturnType<typeof attachRealtime>;
  const sockets: Socket[] = [];

  beforeAll(async () => {
    io = attachRealtime(server, ["http://localhost:8081"], t.auth);
    await new Promise<void>((r) => server.listen(0, r));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    for (const s of sockets) s.close();
    await new Promise<void>((r) => io.close(() => r()));
  });

  function open(cookie?: string) {
    const s = connect(url, {
      path: "/realtime",
      transports: ["websocket"],
      auth: cookie ? { cookie } : {},
      reconnection: false,
    });
    sockets.push(s);
    return s;
  }

  it("refuses connections without a session", async () => {
    const s = open();
    const err = await new Promise<Error>((r) => s.on("connect_error", r));
    expect(err.message).toBe("unauthorized");
  });

  it("delivers a new message to the recipient, in their language", async () => {
    const sponsor = await t.signUp("Rt Sponsor", { locale: "ar" });
    const inv = await t.call("POST", "/v1/links/invitations", { cookie: sponsor.cookie });
    const worker = await t.signUp("Rt Worker", {
      inviteCode: inv.body.invitation.code,
      locale: "en",
    });
    const s = open(worker.cookie);
    await new Promise<void>((r) => s.on("connect", () => r()));
    const got = new Promise<{ body: string; translated: string | null }>((r) =>
      s.on("chat:message", r),
    );
    await t.call("POST", `/v1/chat/workers/${worker.id}/messages`, {
      cookie: sponsor.cookie,
      body: { body: "أهلا" },
    });
    expect(await got).toMatchObject({ body: "أهلا", translated: "[en] أهلا" });
  });
});
