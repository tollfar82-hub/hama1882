import { describe, expect, it } from "vitest";
import { getExpirationAtPublicationCompletion, hasValidPublicationExpiration } from "./publication-expiration";

describe("publication expiration", () => {
  it("starts a short expiration window when publishing completes, not when uploading starts", () => {
    const uploadStartedAt = new Date("2026-08-14T21:40:00.000Z");
    const publishCompletedAt = new Date("2026-08-14T21:40:40.000Z");

    expect(getExpirationAtPublicationCompletion("20", "seconds", publishCompletedAt)).toBe("2026-08-14T21:41:00.000Z");
    expect(getExpirationAtPublicationCompletion("20", "seconds", publishCompletedAt)).not.toBe("2026-08-14T21:40:20.000Z");
    expect(uploadStartedAt.getTime()).toBeLessThan(publishCompletedAt.getTime());
  });

  it("accepts a valid period before upload work begins", () => {
    expect(hasValidPublicationExpiration("20", "seconds")).toBe(true);
    expect(hasValidPublicationExpiration("", "seconds")).toBe(false);
    expect(hasValidPublicationExpiration("", "never")).toBe(true);
  });
});
