import { describe, expect, it } from "vitest";
import { formatExpirationRemaining, getExpirationCardText } from "./expiration-utils";

describe("expiration card labels", () => {
  const now = Date.UTC(2026, 7, 14, 12, 0, 0);

  it("shows a readable remaining duration for active files", () => {
    expect(formatExpirationRemaining(new Date(now + 90 * 60_000), now, "en")).toBe("1h 30m remaining");
    expect(formatExpirationRemaining(new Date(now + 90 * 60_000), now, "ckb")).toContain("کاتژمێر");
  });

  it("reports a completed expiration and omits invalid values", () => {
    expect(formatExpirationRemaining(new Date(now - 1), now, "en")).toBe("Expired");
    expect(getExpirationCardText("not-a-date", now, "en")).toBeNull();
  });
});
