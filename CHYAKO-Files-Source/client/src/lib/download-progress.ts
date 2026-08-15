export type DownloadStreamMetrics = {
  receivedBytes: number;
  totalBytes: number | null;
  elapsedSeconds: number;
  bytesPerSecond: number | null;
  remainingSeconds: number | null;
};

export function getDownloadStreamMetrics(receivedBytes: number, totalBytes: number | null, startedAtMs: number, nowMs: number): DownloadStreamMetrics {
  const elapsedSeconds = Math.max((nowMs - startedAtMs) / 1000, 0.001);
  const bytesPerSecond = receivedBytes > 0 ? receivedBytes / elapsedSeconds : null;
  const remainingSeconds = totalBytes && bytesPerSecond ? Math.max((totalBytes - receivedBytes) / bytesPerSecond, 0) : null;
  return { receivedBytes, totalBytes, elapsedSeconds, bytesPerSecond, remainingSeconds };
}
