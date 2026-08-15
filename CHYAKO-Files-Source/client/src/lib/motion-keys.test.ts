import { describe, expect, it } from "vitest";
import { getMotionLayerKey } from "./motion-keys";

describe("motion layer keys", () => {
  it("keeps concurrent cyber, lion, and hold animation children unique for the same run", () => {
    expect(getMotionLayerKey("cyber", 1)).toBe("cyber-1");
    expect(getMotionLayerKey("lion", 1)).toBe("lion-1");
    expect(getMotionLayerKey("hold", 1)).toBe("hold-1");
    expect(getMotionLayerKey("cyber", 1)).not.toBe(getMotionLayerKey("lion", 1));
    expect(getMotionLayerKey("cyber", 1)).not.toBe(getMotionLayerKey("hold", 1));
  });

  it("rejects invalid animation runs", () => {
    expect(() => getMotionLayerKey("cyber", 0)).toThrow("Invalid motion run");
  });
});
