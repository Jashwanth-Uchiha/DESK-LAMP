// A short bell chime made with the Web Audio API (no audio file, so nothing for the CSP to allow).
// Browsers only let audio start after a user gesture, so call unlockChime() from a click handler.

let ctx = null;

/** The shared AudioContext (created on first use), or null if the browser has no Web Audio. */
export function audioContext() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  return ctx;
}

/** Call from a click (e.g. Start) so a later playChime() is allowed to make sound. */
export function unlockChime() {
  const c = audioContext();
  if (c && c.state === 'suspended') c.resume().catch(() => {});
}

/** Volume 0–100 → gain. Squared so the slider feels even to the ear. */
export function volumeToGain(volume, max) {
  const v = Number.isFinite(Number(volume)) ? Math.min(100, Math.max(0, Number(volume))) : 0;
  return max * (v / 100) ** 2;
}

/** Rising three-note bell, played twice, at `volume` (0–100). Fails silently if audio is unavailable or blocked. */
export function playChime(volume = 70) {
  const peak = volumeToGain(volume, 0.5);
  if (peak <= 0) return;
  const c = audioContext();
  if (!c) return;
  if (c.state === 'suspended') c.resume().catch(() => {});
  const notes = [659.25, 783.99, 1046.5]; // E5, G5, C6
  const t0 = c.currentTime + 0.05;
  for (let round = 0; round < 2; round++) {
    notes.forEach((freq, i) => {
      const start = t0 + round * 1.1 + i * 0.18;
      const gain = c.createGain();
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(peak, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 1.4);
      gain.connect(c.destination);
      // A quiet overtone an octave up gives it a bell-like shimmer.
      for (const [mult, level] of [[1, 1], [2, 0.3]]) {
        const osc = c.createOscillator();
        const g = c.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq * mult;
        g.gain.value = level;
        osc.connect(g).connect(gain);
        osc.start(start);
        osc.stop(start + 1.5);
      }
    });
  }
}
