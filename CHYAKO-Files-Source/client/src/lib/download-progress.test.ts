import { describe, expect, it } from "vitest";
import { getDownloadStreamMetrics } from "./download-progress";

describe("download stream metrics", () => {
  it("calculates actual stream speed and remaining time when the total size is known", () => {
    expect(getDownloadStreamMetrics(5_000_000, 10_000_000, 1_000, 3_000)).toEqual({
      receivedBytes: 5_000_000,
      totalBytes: 10_000_000,
      elapsedSeconds: 2,
      bytesPerSecond: 2_500_000,
      remainingSeconds: 2,
    });
  });

  it("does not invent speed or remaining time before data has arrived", () => {
    expect(getDownloadStreamMetrics(0, 10_000_000, 1_000, 1_000)).toMatchObject({ bytesPerSecond: null, remainingSeconds: null });
  });
});
