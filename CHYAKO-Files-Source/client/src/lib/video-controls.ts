export function clampVideoTime(currentTime: number, duration: number, deltaSeconds: number): number {
  const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
  return Math.min(safeDuration, Math.max(0, currentTime + deltaSeconds));
}

export function chooseFullscreenStrategy(hasWebkitFullscreen: boolean, hasStandardFullscreen: boolean): "webkit" | "standard" | "none" {
  if (hasWebkitFullscreen) return "webkit";
  return hasStandardFullscreen ? "standard" : "none";
}

export async function attemptVideoPlayback(video: Pick<HTMLVideoElement, "play">): Promise<boolean> {
  try {
    await video.play();
    return true;
  } catch {
    return false;
  }
}
