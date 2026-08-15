export type DownloadActionMode = "ipa" | "direct" | "both" | "none";

export function getDownloadActionVisibility(mode: DownloadActionMode, isExternalSource: boolean, hasDirectDownloadUrl: boolean) {
  return {
    showPrimaryDownload: mode === "ipa" || mode === "both",
    showDirectDownload: (mode === "direct" || mode === "both") && (!isExternalSource || hasDirectDownloadUrl),
  };
}
