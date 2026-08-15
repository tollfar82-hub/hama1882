import { describe, expect, it } from "vitest";
import { getExpirationDate } from "./expiration-time";

describe("owner expiration time", () => {
  const now = new Date("2026-08-14T18:00:00.000Z");

  it("supports second and minute-level expiration", () => {
    expect(getExpirationDate("45", "seconds", now)?.toISOString()).toBe("2026-08-14T18:00:45.000Z");
    expect(getExpirationDate("12", "minutes", now)?.toISOString()).toBe("2026-08-14T18:12:00.000Z");
  });
});
