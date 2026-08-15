import { describe, expect, it } from "vitest";
import { getHoldProgress, HOLD_DURATION_MS, isHoldComplete } from "./hold-gesture";

describe("two-second hold gesture", () => {
  it("reports a clamped progress percentage", () => {
    expect(getHoldProgress(0)).toBe(0);
    expect(getHoldProgress(1_000)).toBe(50);
    expect(getHoldProgress(3_000)).toBe(100);
  });

  it("triggers only after the full hold duration", () => {
    expect(isHoldComplete(HOLD_DURATION_MS - 1)).toBe(false);
    expect(isHoldComplete(HOLD_DURATION_MS)).toBe(true);
  });
});
