export const USER_MUSIC_CUES = [
  "/manus-storage/chyako-click-cue-1_8d542a40.mp3",
  "/manus-storage/chyako-click-cue-2_ec625158.mp3",
  "/manus-storage/chyako-click-cue-3_39f06818.mp3",
  "/manus-storage/chyako-click-cue-4_3989448d.mp3",
] as const;

export function getUserMusicCue(index: number): string {
  return USER_MUSIC_CUES[Math.abs(index) % USER_MUSIC_CUES.length] ?? USER_MUSIC_CUES[0]!;
}

export function enqueueUserMusicCue(queue: readonly string[], cue: string, maximum = 4): string[] {
  if (queue.length >= maximum) return [...queue];
  return [...queue, cue];
}

export function clearUserMusicCueQueue(): string[] {
  return [];
}

export type UserMusicPlaybackState = {
  queue: string[];
  isPlaying: boolean;
};

export function queueUserMusicPlayback(
  state: UserMusicPlaybackState,
  cue: string,
  maximum = 4,
): { state: UserMusicPlaybackState; shouldStart: boolean } {
  if (!state.isPlaying) {
    return { state: { queue: [cue], isPlaying: true }, shouldStart: true };
  }
  return { state: { queue: enqueueUserMusicCue(state.queue, cue, maximum), isPlaying: true }, shouldStart: false };
}

export function takeNextUserMusicCue(state: UserMusicPlaybackState): { state: UserMusicPlaybackState; cue?: string } {
  const [cue, ...queue] = state.queue;
  if (!cue) return { state: { queue: [], isPlaying: false } };
  return { state: { queue, isPlaying: true }, cue };
}

export function muteUserMusicPlayback(): UserMusicPlaybackState {
  return { queue: [], isPlaying: false };
}
