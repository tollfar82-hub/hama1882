export function getFirstDroppedFile(files: { length: number; [index: number]: File | undefined } | null): File | null {
  return files && files.length > 0 ? files[0] ?? null : null;
}

export function requiresCover(file: Pick<File, "type"> | null): boolean {
  return !file?.type.startsWith("image/");
}

type FileMetadata = Pick<File, "type"> & Partial<Pick<File, "name">>;

export function getPreviewVideoMimeType(file: FileMetadata | null): string | null {
  if (!file) return null;
  if (file.type.startsWith("video/")) return file.type;
  const extension = file.name?.split(".").pop()?.toLowerCase();
  if (extension === "mov") return "video/quicktime";
  if (extension === "mp4" || extension === "m4v") return "video/mp4";
  if (extension === "webm") return "video/webm";
  if (extension === "ogv" || extension === "ogg") return "video/ogg";
  return null;
}

export function isPreviewVideo(file: FileMetadata | null): boolean {
  return Boolean(getPreviewVideoMimeType(file));
}
