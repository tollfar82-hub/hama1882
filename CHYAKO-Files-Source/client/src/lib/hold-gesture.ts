export const HOLD_DURATION_MS = 2_000;

export function getHoldProgress(elapsedMs: number, durationMs = HOLD_DURATION_MS): number {
  if (durationMs <= 0) return 100;
  return Math.round(Math.min(100, Math.max(0, (elapsedMs / durationMs) * 100)));
}

export function isHoldComplete(elapsedMs: number, durationMs = HOLD_DURATION_MS): boolean {
  return elapsedMs >= durationMs;
}
