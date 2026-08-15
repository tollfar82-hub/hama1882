import { describe, expect, it } from "vitest";
import { advanceContinuousMusic, createContinuousMusicState, pauseContinuousMusic, updateContinuousMusicPosition } from "./continuous-music";

describe("continuous user music progression", () => {
  it("extends the song forward for each click instead of returning to the beginning", () => {
    const first = advanceContinuousMusic(createContinuousMusicState(), 35);
    expect(first.state).toMatchObject({ cursor: 0, stopAt: 0.85, isPlaying: true });
    const second = advanceContinuousMusic(first.state, 35);
    expect(second.shouldStart).toBe(false);
    expect(second.state.stopAt).toBeCloseTo(1.7);
  });

  it("pauses at the progressed cursor and resumes from that location on a later click", () => {
    const paused = pauseContinuousMusic({ cursor: 0, stopAt: 1.7, isPlaying: true }, 1.12);
    const resumed = advanceContinuousMusic(paused, 35);
    expect(resumed.state.cursor).toBe(1.12);
    expect(resumed.shouldStart).toBe(true);
    expect(updateContinuousMusicPosition(resumed.state, resumed.state.stopAt).isPlaying).toBe(false);
  });
});
