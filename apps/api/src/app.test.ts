import { healthResponseSchema } from "@kafeel/shared";
import { describe, expect, it } from "vitest";
import { createApp } from "./app";

const app = createApp({ CORS_ORIGINS: [], APP_VERSION: "test", NODE_ENV: "test" });

describe("api", () => {
  it("GET /health returns a valid health payload", async () => {
    const res = await app.request("/health");
    expect(res.status).toBe(200);
    const body = healthResponseSchema.parse(await res.json());
    expect(body.version).toBe("test");
  });

  it("unknown routes return JSON 404", async () => {
    const res = await app.request("/nope");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not_found" });
  });
});
