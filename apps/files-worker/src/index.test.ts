import { describe, expect, it } from "vitest";
import app from "./index";

describe("files-worker", () => {
  it("GET /health is ok", async () => {
    const res = await app.request("/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok", service: "files-worker" });
  });

  it("everything else is 404", async () => {
    const res = await app.request("/receipts/anything");
    expect(res.status).toBe(404);
  });
});
