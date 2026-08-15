import { describe, expect, it } from "vitest";
import { DIRECT_UPLOAD_MAX_ATTEMPTS, DIRECT_UPLOAD_STALL_MS, getDirectUploadRetryDelayMs, shouldUseProxyFallbackAfterDirectFailure } from "./resilient-upload";

describe("resilient direct uploads", () => {
  it("uses a bounded retry policy and a sustained-progress timeout", () => {
    expect(DIRECT_UPLOAD_MAX_ATTEMPTS).toBe(3);
    expect(DIRECT_UPLOAD_STALL_MS).toBeGreaterThanOrEqual(6 * 60_000);
    expect(getDirectUploadRetryDelayMs(1)).toBe(1_500);
    expect(getDirectUploadRetryDelayMs(10)).toBe(6_000);
  });

  it("does not move a multi-gigabyte file back through the fragile server proxy", () => {
    expect(shouldUseProxyFallbackAfterDirectFailure(12 * 1024 * 1024)).toBe(true);
    expect(shouldUseProxyFallbackAfterDirectFailure(3.64 * 1024 * 1024 * 1024)).toBe(false);
  });
});
