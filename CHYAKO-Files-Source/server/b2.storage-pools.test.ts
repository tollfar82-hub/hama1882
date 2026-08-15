import { describe, expect, it } from "vitest";
import { getB2StoragePoolStatuses } from "./backblazeB2";

describe("Backblaze B2 storage pool status", () => {
  it("returns only non-sensitive owner status for three storage pools", () => {
    const pools = getB2StoragePoolStatuses();
    expect(pools).toHaveLength(3);
    expect(pools).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "primary", active: true, configured: true }),
      expect.objectContaining({ id: "secondary", active: false }),
      expect.objectContaining({ id: "tertiary", active: false }),
    ]));
    expect(JSON.stringify(pools)).not.toContain("applicationKey");
    expect(JSON.stringify(pools)).not.toContain("keyId");
  });
});
