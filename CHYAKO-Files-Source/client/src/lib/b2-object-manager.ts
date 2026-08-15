import type { OwnerStorageObject } from "./private-owner-api";

export type B2ObjectFilter = "all" | "files" | "covers" | "previews" | "published" | "orphaned";

export function filterB2Objects(objects: OwnerStorageObject[], filter: B2ObjectFilter): OwnerStorageObject[] {
  return objects.filter(object => {
    if (filter === "files") return object.name.startsWith("files/");
    if (filter === "covers") return object.name.startsWith("covers/");
    if (filter === "previews") return object.name.startsWith("previews/");
    if (filter === "published") return Boolean(object.linkedFile);
    if (filter === "orphaned") return !object.linkedFile;
    return true;
  });
}

export function getB2ObjectPage(objects: OwnerStorageObject[], requestedPage: number, pageSize: number) {
  const safePageSize = Math.max(1, Math.floor(pageSize));
  const pageCount = Math.max(1, Math.ceil(objects.length / safePageSize));
  const page = Math.min(Math.max(1, Math.floor(requestedPage)), pageCount);
  return { page, pageCount, objects: objects.slice((page - 1) * safePageSize, page * safePageSize) };
}

export function areAllB2ObjectKeysSelected(objects: OwnerStorageObject[], keys: string[]): boolean {
  return objects.length > 0 && objects.every(object => keys.includes(object.key));
}
