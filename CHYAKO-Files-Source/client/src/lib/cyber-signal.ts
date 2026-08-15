export const CYBER_SIGNAL_INITIAL_DELAY_MS = 1200;
export const CYBER_SIGNAL_INTERVAL_MS = 11000;

export function shouldAutoPlayCyberSignal(prefersReducedMotion: boolean): boolean {
  return !prefersReducedMotion;
}
