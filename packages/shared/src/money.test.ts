import { describe, expect, it } from "vitest";
import { formatMinor, parseToMinor } from "./money";

describe("money", () => {
  it("formats JOD with three decimals", () => {
    expect(formatMinor(25000, "JOD")).toBe("25.000");
    expect(formatMinor(1500, "USD")).toBe("15.00");
  });

  it("parses typed amounts into minor units", () => {
    expect(parseToMinor("25", "JOD")).toBe(25000);
    expect(parseToMinor("25.5", "JOD")).toBe(25500);
    expect(parseToMinor("7,25", "USD")).toBe(725);
  });

  it("rejects malformed amounts", () => {
    for (const bad of ["", "-1", "1.2345", "abc", "1.2.3"]) {
      expect(parseToMinor(bad, "JOD"), bad).toBeNull();
    }
  });
});
