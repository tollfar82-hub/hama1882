export const DIRECT_UPLOAD_MAX_ATTEMPTS = 3;
// iPhone Safari can pause upload progress callbacks briefly while it manages
// radio or Wi-Fi handoffs. A conservative six-minute window prevents the app
// from aborting a slow but still viable multi-gigabyte transfer.
export const DIRECT_UPLOAD_STALL_MS = 6 * 60_000;
const SMALL_PROXY_FALLBACK_BYTES = 128 * 1024 * 1024;

export function getDirectUploadRetryDelayMs(completedAttempts: number): number {
  return Math.min(6_000, Math.max(1_000, completedAttempts * 1_500));
}

export function shouldUseProxyFallbackAfterDirectFailure(fileSize: number): boolean {
  return fileSize <= SMALL_PROXY_FALLBACK_BYTES;
}
