let sharedAudioContext: AudioContext | null = null;
let nextPianoTime = 0;
export const PIANO_NOTE_FREQUENCIES = [261.63, 293.66, 329.63, 392, 440, 523.25, 587.33];

export function getChimeStartTime(currentTime: number, scheduledTime: number): number {
  return Math.max(currentTime, scheduledTime);
}

export function getPianoNoteFrequency(noteIndex: number): number {
  return PIANO_NOTE_FREQUENCIES[Math.abs(noteIndex) % PIANO_NOTE_FREQUENCIES.length] ?? PIANO_NOTE_FREQUENCIES[0]!;
}

export function shouldPlayCyberClickSound(enabled: boolean): boolean {
  return enabled;
}

export function playPianoClickNote(noteIndex: number): void {
  const AudioContextConstructor = window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioContextConstructor) return;

  sharedAudioContext ??= new AudioContextConstructor();
  const context = sharedAudioContext;
  if (context.state === "suspended") void context.resume();

  const startAt = getChimeStartTime(context.currentTime, nextPianoTime);
  nextPianoTime = startAt + 0.09;
  const frequency = getPianoNoteFrequency(noteIndex);
  const master = context.createGain();
  master.gain.setValueAtTime(0.0001, startAt);
  master.gain.exponentialRampToValueAtTime(0.04, startAt + 0.012);
  master.gain.exponentialRampToValueAtTime(0.012, startAt + 0.16);
  master.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.64);
  master.connect(context.destination);

  const primary = context.createOscillator();
  primary.type = "triangle";
  primary.frequency.setValueAtTime(frequency, startAt);

  const overtone = context.createOscillator();
  const overtoneGain = context.createGain();
  overtone.type = "sine";
  overtone.frequency.setValueAtTime(frequency * 2, startAt);
  overtoneGain.gain.setValueAtTime(0.0001, startAt);
  overtoneGain.gain.exponentialRampToValueAtTime(0.28, startAt + 0.009);
  overtoneGain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.29);

  primary.connect(master);
  overtone.connect(overtoneGain).connect(master);
  primary.start(startAt);
  overtone.start(startAt);
  primary.stop(startAt + 0.66);
  overtone.stop(startAt + 0.31);
}
