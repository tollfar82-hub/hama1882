import { describe, expect, it } from "vitest";
import { shouldShowCopyAction } from "./copy-link-visibility";

describe("shouldShowCopyAction", () => {
  it("shows the public copy action when the owner enables it for a specific file", () => {
    expect(shouldShowCopyAction(1, 0)).toBe(true);
  });

  it("shows the public copy action on existing files when the owner enables the global setting", () => {
    expect(shouldShowCopyAction(0, 1)).toBe(true);
  });

  it("keeps the public copy action hidden when both owner choices are off", () => {
    expect(shouldShowCopyAction(0, 0)).toBe(false);
  });
});
