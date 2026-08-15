export const GALLERY_LAYOUTS = ["list", "grid-2", "grid-3", "grid-4"] as const;

export type GalleryLayout = (typeof GALLERY_LAYOUTS)[number];

export function normalizeGalleryLayout(value: string | null | undefined): GalleryLayout {
  return GALLERY_LAYOUTS.includes(value as GalleryLayout) ? (value as GalleryLayout) : "grid-2";
}

export function getGalleryLayoutClass(layout: GalleryLayout): string {
  return `gallery-layout-${layout}`;
}
