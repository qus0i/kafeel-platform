import { describe, expect, it } from "vitest";
import { roleSchema } from "./roles";

describe("roleSchema", () => {
  it("accepts the three platform roles", () => {
    for (const role of ["sponsor", "worker", "admin"]) {
      expect(roleSchema.parse(role)).toBe(role);
    }
  });

  it("rejects anything else", () => {
    expect(roleSchema.safeParse("owner").success).toBe(false);
  });
});
