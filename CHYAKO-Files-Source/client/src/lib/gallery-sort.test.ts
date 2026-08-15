import { describe, expect, it } from "vitest";
import { normalizeGallerySort, sortGalleryFiles } from "./gallery-sort";

const records = [
  { id: 3, uploadedAt: "2026-08-13T08:00:00.000Z" },
  { id: 1, uploadedAt: "2026-08-11T08:00:00.000Z" },
  { id: 2, uploadedAt: "2026-08-12T08:00:00.000Z" },
];

describe("gallery sorting", () => {
  it("orders files newest-to-oldest or oldest-to-newest without mutating the original list", () => {
    expect(sortGalleryFiles(records, "newest").map(record => record.id)).toEqual([3, 2, 1]);
    expect(sortGalleryFiles(records, "oldest").map(record => record.id)).toEqual([1, 2, 3]);
    expect(records.map(record => record.id)).toEqual([3, 1, 2]);
  });

  it("keeps only supported preferences and defaults to newest files first", () => {
    expect(normalizeGallerySort("oldest")).toBe("oldest");
    expect(normalizeGallerySort("name")).toBe("newest");
  });
});
