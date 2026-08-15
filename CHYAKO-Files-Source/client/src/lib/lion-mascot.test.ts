import { describe, expect, it } from "vitest";
import { LION_ENTRY_DELAY_MS, LION_ROUTE_INTERVAL_MS, shouldAutoPlayLionMascot, shouldPlayCyberSound, toLionOffset } from "./lion-mascot";

describe("lion mascot behavior", () => {
  it("uses a paced route rather than a constant animation loop", () => {
    expect(LION_ENTRY_DELAY_MS).toBeGreaterThan(0);
    expect(LION_ROUTE_INTERVAL_MS).toBeGreaterThan(LION_ENTRY_DELAY_MS);
  });

  it("respects reduced-motion and sound preference settings", () => {
    expect(shouldAutoPlayLionMascot(false)).toBe(true);
    expect(shouldAutoPlayLionMascot(true)).toBe(false);
    expect(shouldPlayCyberSound(true)).toBe(true);
    expect(shouldPlayCyberSound(false)).toBe(false);
  });

  it("calculates an actual route offset from the lion logo to a measured page target", () => {
    expect(toLionOffset({ x: 960, y: 64 }, { x: 430, y: 280 })).toEqual({ x: -530, y: 216 });
  });
});
