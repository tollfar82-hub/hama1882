import { describe, expect, it } from "vitest";
import { clearUserMusicCueQueue, enqueueUserMusicCue, getUserMusicCue, muteUserMusicPlayback, queueUserMusicPlayback, takeNextUserMusicCue, USER_MUSIC_CUES } from "./user-music";

describe("user music cue selection", () => {
  it("cycles through the supplied music cues for consecutive clicks", () => {
    expect(getUserMusicCue(0)).toBe(USER_MUSIC_CUES[0]);
    expect(getUserMusicCue(1)).toBe(USER_MUSIC_CUES[1]);
    expect(getUserMusicCue(USER_MUSIC_CUES.length)).toBe(USER_MUSIC_CUES[0]);
  });

  it("keeps a bounded queue for rapid clicks and clears it when sound is muted", () => {
    const queue = enqueueUserMusicCue(["one", "two", "three", "four"], "five");
    expect(queue).toEqual(["one", "two", "three", "four"]);
    expect(clearUserMusicCueQueue()).toEqual([]);
  });

  it("models click start, queued follow-up, and mute clearing without overlapping playback", () => {
    const first = queueUserMusicPlayback({ queue: [], isPlaying: false }, "cue-1");
    expect(first.shouldStart).toBe(true);
    const nowPlaying = takeNextUserMusicCue(first.state);
    expect(nowPlaying).toEqual({ state: { queue: [], isPlaying: true }, cue: "cue-1" });
    const second = queueUserMusicPlayback(nowPlaying.state, "cue-2");
    expect(second.shouldStart).toBe(false);
    expect(second.state.queue).toEqual(["cue-2"]);
    expect(muteUserMusicPlayback()).toEqual({ queue: [], isPlaying: false });
  });
});
