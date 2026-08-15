export function isIosHomeScreenWebApp(userAgent: string, maxTouchPoints: number, standalone: boolean, displayModeStandalone: boolean) {
  const isIphoneOrIpad = /iPhone|iPad|iPod/i.test(userAgent);
  const isIpadDesktopMode = /Macintosh/i.test(userAgent) && maxTouchPoints > 1;
  return (isIphoneOrIpad || isIpadDesktopMode) && (standalone || displayModeStandalone);
}

export function canPrepareFileForIosShare(fileSize: number) {
  return Number.isFinite(fileSize) && fileSize > 0 && fileSize <= 96 * 1024 * 1024;
}

/** Only a truly cross-origin provider needs the iPhone Safari handoff. Proxied files stay in the web app. */
export function shouldUseIosExternalSafariHandoff(isExternalSource: boolean, downloadUrl?: string) {
  return isExternalSource && Boolean(downloadUrl && /^https?:\/\//i.test(downloadUrl));
}
