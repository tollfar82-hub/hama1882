import { describe, expect, it } from "vitest";
import { getChimeStartTime, getPianoNoteFrequency, PIANO_NOTE_FREQUENCIES, shouldPlayCyberClickSound } from "./cyber-audio";

describe("cyber interaction sound schedule", () => {
  it("does not cut off an active chime when clicks happen close together", () => {
    expect(getChimeStartTime(2.4, 2.52)).toBe(2.52);
    expect(getChimeStartTime(3, 2.52)).toBe(3);
    expect(getChimeStartTime(2.55, 2.64)).toBe(2.64);
  });

  it("respects the persisted mute preference before scheduling a click sound", () => {
    expect(shouldPlayCyberClickSound(true)).toBe(true);
    expect(shouldPlayCyberClickSound(false)).toBe(false);
  });

  it("cycles through short piano-note frequencies for consecutive clicks", () => {
    expect(getPianoNoteFrequency(0)).toBe(PIANO_NOTE_FREQUENCIES[0]);
    expect(getPianoNoteFrequency(1)).toBe(PIANO_NOTE_FREQUENCIES[1]);
    expect(getPianoNoteFrequency(PIANO_NOTE_FREQUENCIES.length)).toBe(PIANO_NOTE_FREQUENCIES[0]);
  });
});
