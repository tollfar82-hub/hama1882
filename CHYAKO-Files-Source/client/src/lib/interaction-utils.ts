export function nextInteractionPhase(currentPhase: number, maximumPhase = 4): number {
  return Math.min(Math.max(1, maximumPhase), Math.max(1, currentPhase + 1));
}

export function shouldUseDirectBrowserDownload(fileSize: number, hasFileSystemAccess: boolean): boolean {
  return fileSize > 96 * 1024 * 1024;
}

export function chooseDownloadStrategy(fileSize: number, hasFileSystemAccess: boolean, hasActiveAppDownload: boolean): "app" | "browser" {
  if (hasActiveAppDownload || shouldUseDirectBrowserDownload(fileSize, hasFileSystemAccess)) return "browser";
  return "app";
}
