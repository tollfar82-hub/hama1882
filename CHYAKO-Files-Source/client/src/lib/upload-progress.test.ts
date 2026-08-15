import { describe, expect, it } from "vitest";
import { getUploadMetrics } from "./upload-progress";

describe("upload progress metrics", () => {
  it("calculates percentage, transfer speed, and remaining time from real transferred bytes", () => {
    const metrics = getUploadMetrics(500, 1_000, 0, 5_000);
    expect(metrics.percentage).toBe(50);
    expect(metrics.elapsedSeconds).toBe(5);
    expect(metrics.bytesPerSecond).toBe(100);
    expect(metrics.remainingSeconds).toBe(5);
  });

  it("does not claim a remaining time before the browser reports transferred bytes", () => {
    const metrics = getUploadMetrics(0, 1_000, 0, 5_000);
    expect(metrics.percentage).toBe(0);
    expect(metrics.remainingSeconds).toBeNull();
  });
});
