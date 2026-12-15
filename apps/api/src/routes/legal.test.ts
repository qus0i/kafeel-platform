import { expect, it } from "vitest";
import { createApp } from "../app";

const app = createApp({
  CORS_ORIGINS: [],
  APP_VERSION: "test",
  NODE_ENV: "test",
  LEGAL_OPERATOR: "Test Operator",
  SUPPORT_EMAIL: "support@example.test",
});

it.each(["privacy", "terms", "delete-account"])(
  "serves /legal/%s in Arabic and English",
  async (p) => {
    const ar = await app.request(`/legal/${p}`);
    expect(ar.status).toBe(200);
    const arHtml = await ar.text();
    expect(arHtml).toContain('dir="rtl"');
    expect(arHtml).toMatch(/Test Operator|support@example\.test/);

    const en = await app.request(`/legal/${p}?lang=en`);
    const enHtml = await en.text();
    expect(enHtml).toContain('dir="ltr"');
  },
);
