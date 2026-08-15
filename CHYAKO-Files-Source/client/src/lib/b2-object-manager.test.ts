import { describe, expect, it } from "vitest";
import { areAllB2ObjectKeysSelected, filterB2Objects, getB2ObjectPage } from "./b2-object-manager";
import type { OwnerStorageObject } from "./private-owner-api";

const objects: OwnerStorageObject[] = [
  { key: "b2p1/files/a", name: "files/a", size: 1, uploadedAt: null, pool: "primary", linkedFile: { id: 1, name: "A" } },
  { key: "b2p1/covers/a", name: "covers/a", size: 1, uploadedAt: null, pool: "primary", linkedFile: null },
  { key: "b2p1/previews/a", name: "previews/a", size: 1, uploadedAt: null, pool: "primary", linkedFile: { id: 1, name: "A" } },
  { key: "b2p1/files/b", name: "files/b", size: 1, uploadedAt: null, pool: "primary", linkedFile: null },
];

describe("B2 object manager helpers", () => {
  it("filters files into the requested manageable section", () => {
    expect(filterB2Objects(objects, "files").map(object => object.key)).toEqual(["b2p1/files/a", "b2p1/files/b"]);
    expect(filterB2Objects(objects, "covers")).toHaveLength(1);
    expect(filterB2Objects(objects, "published")).toHaveLength(2);
    expect(filterB2Objects(objects, "orphaned")).toHaveLength(2);
  });

  it("keeps the manager to a bounded, valid page", () => {
    expect(getB2ObjectPage(objects, 2, 3)).toMatchObject({ page: 2, pageCount: 2, objects: [objects[3]] });
    expect(getB2ObjectPage(objects, 99, 3).page).toBe(2);
    expect(getB2ObjectPage([], 1, 12)).toMatchObject({ page: 1, pageCount: 1, objects: [] });
  });

  it("recognizes when all currently filtered objects are selected", () => {
    const files = filterB2Objects(objects, "files");
    expect(areAllB2ObjectKeysSelected(files, files.map(object => object.key))).toBe(true);
    expect(areAllB2ObjectKeysSelected(files, [files[0].key])).toBe(false);
  });
});
