import { describe, expect, it } from "vitest";
import { inviteCodeSchema } from "./links";

describe("inviteCodeSchema", () => {
  it("normalises case and whitespace", () => {
    expect(inviteCodeSchema.parse(" abcd2345 ")).toBe("ABCD2345");
  });

  it("rejects look-alike characters and wrong lengths", () => {
    for (const bad of ["ABCD234O", "ABCD2341", "ABC", "ABCD23456"]) {
      expect(inviteCodeSchema.safeParse(bad).success, bad).toBe(false);
    }
  });
});
