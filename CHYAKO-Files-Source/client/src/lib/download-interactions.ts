export type ActiveDownloadStatus = "preparing" | "downloading" | "complete" | "fallback" | "error";

export function isCancellableDownload(status: ActiveDownloadStatus): boolean {
  return status === "preparing" || status === "downloading";
}

export function nextExpandedPreviewId(currentId: number | null, fileId: number): number | null {
  return currentId === fileId ? null : fileId;
}

export function shouldContinueManagedDownload(cancelRequested: boolean): boolean {
  return !cancelRequested;
}
