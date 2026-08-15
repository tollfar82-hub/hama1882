import { describe, expect, it } from "vitest";
import { CYBER_SIGNAL_INITIAL_DELAY_MS, CYBER_SIGNAL_INTERVAL_MS, shouldAutoPlayCyberSignal } from "./cyber-signal";

describe("cyber signal motion preferences", () => {
  it("schedules a restrained ambient cadence", () => {
    expect(CYBER_SIGNAL_INITIAL_DELAY_MS).toBeGreaterThan(0);
    expect(CYBER_SIGNAL_INTERVAL_MS).toBeGreaterThan(CYBER_SIGNAL_INITIAL_DELAY_MS);
  });

  it("disables automatic motion when reduced motion is requested", () => {
    expect(shouldAutoPlayCyberSignal(false)).toBe(true);
    expect(shouldAutoPlayCyberSignal(true)).toBe(false);
  });
});
