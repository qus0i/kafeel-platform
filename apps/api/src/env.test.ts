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

  it("allows test billing outside production only", () => {
    for (const BILLING_GATEWAY of ["sandbox", "free"]) {
      const env = { ...minimal, BILLING_GATEWAY };
      expect(loadEnv({ ...env, NODE_ENV: "staging" }).BILLING_GATEWAY).toBe(BILLING_GATEWAY);
      expect(() => loadEnv({ ...env, NODE_ENV: "production" })).toThrow(/BILLING_GATEWAY/);
    }
  });

  it("treats empty legal settings as unset, so the pages show their defaults", () => {
    const env = loadEnv({ ...minimal, LEGAL_OPERATOR: "", SUPPORT_EMAIL: "" });
    expect(env.LEGAL_OPERATOR).toBeUndefined();
    expect(env.SUPPORT_EMAIL).toBeUndefined();
  });

  it("treats empty store settings as unset and checks the Play key", () => {
    const env = loadEnv({
      ...minimal,
      APPLE_APP_ID: "",
      GOOGLE_PLAY_SERVICE_ACCOUNT: "",
      GOOGLE_PLAY_RTDN_TOKEN: "",
    });
    expect(env.APPLE_APP_ID).toBeUndefined();
    expect(env.GOOGLE_PLAY_SERVICE_ACCOUNT).toBeUndefined();
    expect(loadEnv({ ...minimal, APPLE_APP_ID: "6741234567" }).APPLE_APP_ID).toBe(6741234567);
    expect(() =>
      loadEnv({
        ...minimal,
        GOOGLE_PLAY_SERVICE_ACCOUNT: "{}",
        GOOGLE_PLAY_RTDN_TOKEN: "x".repeat(24),
      }),
    ).toThrow(/service account/);
    expect(() =>
      loadEnv({
        ...minimal,
        GOOGLE_PLAY_SERVICE_ACCOUNT: JSON.stringify({ client_email: "a@b", private_key: "k" }),
      }),
    ).toThrow(/GOOGLE_PLAY_RTDN_TOKEN/);
  });
});
