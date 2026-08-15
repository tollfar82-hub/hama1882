import { describe, expect, it } from "vitest";
import { attemptVideoPlayback, chooseFullscreenStrategy, clampVideoTime } from "./video-controls";

describe("preview video controls", () => {
  it("keeps seek actions inside the video duration", () => {
    expect(clampVideoTime(4, 30, -10)).toBe(0);
    expect(clampVideoTime(28, 30, 10)).toBe(30);
    expect(clampVideoTime(8, 30, 10)).toBe(18);
  });

  it("prefers the iPhone-native fullscreen method before standard browser fullscreen", () => {
    expect(chooseFullscreenStrategy(true, true)).toBe("webkit");
    expect(chooseFullscreenStrategy(false, true)).toBe("standard");
    expect(chooseFullscreenStrategy(false, false)).toBe("none");
  });

  it("handles a browser-rejected playback request without an unhandled rejection", async () => {
    await expect(attemptVideoPlayback({ play: async () => { throw new Error("Playback is unavailable"); } })).resolves.toBe(false);
    await expect(attemptVideoPlayback({ play: async () => undefined })).resolves.toBe(true);
  });
});
