import { describe, expect, it } from "vitest";
import { loadEnv } from "./env";

const minimal = {
  DATABASE_URL: "postgres://u:p@localhost:5432/db",
  BETTER_AUTH_SECRET: "x".repeat(32),
  BETTER_AUTH_URL: "http://localhost:3000",
};

describe("loadEnv", () => {
  it("parses a minimal environment with defaults", () => {
    const env = loadEnv(minimal);
    expect(env.PORT).toBe(3000);
    expect(env.CORS_ORIGINS).toEqual([]);
    expect(env.AUTH_TRUSTED_ORIGINS).toEqual([]);
  });

  it("fails fast when DATABASE_URL is missing", () => {
    expect(() => loadEnv({ ...minimal, DATABASE_URL: undefined })).toThrow(/DATABASE_URL/);
  });

  it("refuses a short auth secret", () => {
    expect(() => loadEnv({ ...minimal, BETTER_AUTH_SECRET: "short" })).toThrow(
      /BETTER_AUTH_SECRET/,
    );
  });

  it("splits trusted origins", () => {
    const env = loadEnv({ ...minimal, AUTH_TRUSTED_ORIGINS: "kafeel-admin://, kafeel-sponsor://" });
    expect(env.AUTH_TRUSTED_ORIGINS).toEqual(["kafeel-admin://", "kafeel-sponsor://"]);
  });
});
