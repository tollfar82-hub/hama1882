import { describe, expect, it } from "vitest";
import { getOwnerManagementPath, OWNER_MANAGEMENT_PATH } from "./owner-navigation";

describe("owner management navigation", () => {
  it("always gives the public header a direct path to the protected management page", () => {
    expect(OWNER_MANAGEMENT_PATH).toBe("/admin");
    expect(getOwnerManagementPath()).toBe("/admin");
  });
});
