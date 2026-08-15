export const CLICK_MUSIC_SEGMENT_SECONDS = 0.85;

export type ContinuousMusicState = {
  cursor: number;
  stopAt: number;
  isPlaying: boolean;
};

export function createContinuousMusicState(): ContinuousMusicState {
  return { cursor: 0, stopAt: 0, isPlaying: false };
}

export function advanceContinuousMusic(
  state: ContinuousMusicState,
  duration: number,
  segmentSeconds = CLICK_MUSIC_SEGMENT_SECONDS,
): { state: ContinuousMusicState; shouldStart: boolean } {
  const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 35;
  const base = state.isPlaying ? state.stopAt : state.cursor;
  const cursor = base >= safeDuration - 0.02 ? 0 : base;
  const stopAt = Math.min(safeDuration, cursor + segmentSeconds);
  return { state: { cursor, stopAt, isPlaying: true }, shouldStart: !state.isPlaying };
}

export function updateContinuousMusicPosition(state: ContinuousMusicState, currentTime: number): ContinuousMusicState {
  if (currentTime < state.stopAt) return { ...state, cursor: currentTime };
  return { cursor: currentTime, stopAt: currentTime, isPlaying: false };
}

export function pauseContinuousMusic(state: ContinuousMusicState, currentTime: number): ContinuousMusicState {
  return { cursor: currentTime, stopAt: currentTime, isPlaying: false };
}
