// The desk's sound for a new approval request (R66, KTD21). Made by the browser's Web Audio API, so
// there is no sound file to load. A browser stays silent until someone clicks on the page, which is
// why AppShell also shows a banner.
let context: AudioContext | null = null;

/** Two short rising notes. */
export function chime(): void {
  context ??= new AudioContext();
  void context.resume();
  for (const [index, frequency] of [660, 880].entries()) {
    const start = context.currentTime + index * 0.18;
    const note = context.createOscillator();
    const volume = context.createGain();
    note.frequency.value = frequency;
    // Fading out avoids the click a sound makes when it is cut off
    volume.gain.setValueAtTime(0.3, start);
    volume.gain.exponentialRampToValueAtTime(0.001, start + 0.4);
    note.connect(volume).connect(context.destination);
    note.start(start);
    note.stop(start + 0.4);
  }
}
