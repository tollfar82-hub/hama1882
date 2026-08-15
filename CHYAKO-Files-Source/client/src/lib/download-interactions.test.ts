import { describe, expect, it } from "vitest";
import { isCancellableDownload, nextExpandedPreviewId, shouldContinueManagedDownload } from "./download-interactions";

describe("download interactions", () => {
  it("only exposes cancellation while an app-managed transfer is active", () => {
    expect(isCancellableDownload("preparing")).toBe(true);
    expect(isCancellableDownload("downloading")).toBe(true);
    expect(isCancellableDownload("complete")).toBe(false);
    expect(isCancellableDownload("fallback")).toBe(false);
  });

  it("toggles a preview-video disclosure without opening every card", () => {
    expect(nextExpandedPreviewId(null, 8)).toBe(8);
    expect(nextExpandedPreviewId(8, 8)).toBeNull();
    expect(nextExpandedPreviewId(8, 9)).toBe(9);
  });

  it("does not begin a managed stream after a visitor cancels while it is preparing", () => {
    expect(shouldContinueManagedDownload(false)).toBe(true);
    expect(shouldContinueManagedDownload(true)).toBe(false);
  });
});
