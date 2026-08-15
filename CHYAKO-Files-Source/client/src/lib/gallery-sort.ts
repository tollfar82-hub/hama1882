export const GALLERY_SORTS = ["newest", "oldest"] as const;

export type GallerySort = (typeof GALLERY_SORTS)[number];

export function normalizeGallerySort(value: string | null | undefined): GallerySort {
  return GALLERY_SORTS.includes(value as GallerySort) ? (value as GallerySort) : "newest";
}

export function sortGalleryFiles<T extends { id: number; uploadedAt: Date | string }>(files: T[], sort: GallerySort): T[] {
  const direction = sort === "newest" ? -1 : 1;
  return [...files].sort((left, right) => {
    const leftTime = new Date(left.uploadedAt).getTime();
    const rightTime = new Date(right.uploadedAt).getTime();
    const safeLeft = Number.isFinite(leftTime) ? leftTime : 0;
    const safeRight = Number.isFinite(rightTime) ? rightTime : 0;
    const byTime = (safeLeft - safeRight) * direction;
    return byTime || (left.id - right.id) * direction;
  });
}
