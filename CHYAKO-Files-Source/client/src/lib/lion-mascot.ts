export const LION_ENTRY_DELAY_MS = 900;
export const LION_ROUTE_INTERVAL_MS = 26000;

export type LionOffset = { x: number; y: number };

export function shouldAutoPlayLionMascot(prefersReducedMotion: boolean): boolean {
  return !prefersReducedMotion;
}

export function shouldPlayCyberSound(enabled: boolean): boolean {
  return enabled;
}

export function toLionOffset(origin: LionOffset, target: LionOffset): LionOffset {
  return { x: Math.round(target.x - origin.x), y: Math.round(target.y - origin.y) };
}
