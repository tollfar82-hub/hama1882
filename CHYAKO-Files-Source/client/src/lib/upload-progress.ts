export type UploadMetrics = {
  percentage: number;
  elapsedSeconds: number;
  bytesPerSecond: number | null;
  remainingSeconds: number | null;
};

export function getUploadMetrics(
  completedBytes: number,
  totalBytes: number,
  startedAtMs: number,
  nowMs: number,
): UploadMetrics {
  const safeTotal = Math.max(0, totalBytes);
  const safeCompleted = Math.min(safeTotal, Math.max(0, completedBytes));
  const percentage = safeTotal ? Math.round((safeCompleted / safeTotal) * 100) : 0;
  const elapsedSeconds = Math.max(0, (nowMs - startedAtMs) / 1000);
  const bytesPerSecond = elapsedSeconds > 0 && safeCompleted > 0 ? safeCompleted / elapsedSeconds : null;
  const remainingSeconds = bytesPerSecond && bytesPerSecond > 0 ? Math.max(0, (safeTotal - safeCompleted) / bytesPerSecond) : null;
  return { percentage, elapsedSeconds, bytesPerSecond, remainingSeconds };
}
