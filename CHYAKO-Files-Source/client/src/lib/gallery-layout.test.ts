import { describe, expect, it } from "vitest";
import { getGalleryLayoutClass, normalizeGalleryLayout } from "./gallery-layout";

describe("gallery layout preferences", () => {
  it("keeps only supported layout choices and defaults to the two-column grid", () => {
    expect(normalizeGalleryLayout("list")).toBe("list");
    expect(normalizeGalleryLayout("grid-3")).toBe("grid-3");
    expect(normalizeGalleryLayout("invalid")).toBe("grid-2");
    expect(normalizeGalleryLayout(null)).toBe("grid-2");
  });

  it("creates the dedicated CSS class for every selected layout", () => {
    expect(getGalleryLayoutClass("grid-4")).toBe("gallery-layout-grid-4");
  });
});
