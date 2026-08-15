export function getOwnerFileShareLink(origin: string, fileId: number, directDownloadUrl?: string | null) {
  return directDownloadUrl?.trim() || `${origin}/download/${fileId}`;
}
