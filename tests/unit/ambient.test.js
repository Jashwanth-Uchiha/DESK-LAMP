import { describe, it, expect } from 'vitest';
import {
  pickAmbient, parseVolume, whiteNoise, brownNoise, pinkNoise, seamlessLoop, tickTock,
} from '../../src/lib/ambient.js';
import { volumeToGain } from '../../src/lib/chime.js';

// Deterministic pseudo-random numbers for repeatable tests.
function seeded(seed = 1) {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
}
const maxAbs = (a) => a.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const meanStep = (a) => { let t = 0; for (let i = 1; i < a.length; i++) t += Math.abs(a[i] - a[i - 1]); return t / (a.length - 1); };

describe('sound preferences', () => {
  it('only accepts known sounds', () => {
    expect(pickAmbient('rain')).toBe('rain');
    expect(pickAmbient('thunder')).toBe('off');
    expect(pickAmbient(null)).toBe('off');
    expect(pickAmbient('constructor')).toBe('off');
  });
  it('parses stored volumes into 0–100', () => {
    expect(parseVolume('55', 40)).toBe(55);
    expect(parseVolume('0', 40)).toBe(0);
    expect(parseVolume(null, 40)).toBe(40);
    expect(parseVolume('loud', 40)).toBe(40);
    expect(parseVolume(250, 40)).toBe(100);
    expect(parseVolume(-3, 40)).toBe(0);
  });
  it('maps volume to gain on a squared curve, silent at 0', () => {
    expect(volumeToGain(0, 0.5)).toBe(0);
    expect(volumeToGain(100, 0.5)).toBe(0.5);
    expect(volumeToGain(50, 0.5)).toBeCloseTo(0.125);
    expect(volumeToGain('junk', 0.5)).toBe(0);
    expect(volumeToGain(400, 0.5)).toBe(0.5);
  });
});

describe('noise generators', () => {
  const n = 48_000;
  it('stay within a safe range', () => {
    for (const gen of [whiteNoise, brownNoise, pinkNoise]) expect(maxAbs(gen(n, seeded(7)))).toBeLessThanOrEqual(1.2);
  });
  it('brown noise is much smoother (deeper) than white, pink in between', () => {
    const w = meanStep(whiteNoise(n, seeded(3)));
    const p = meanStep(pinkNoise(n, seeded(3)));
    const b = meanStep(brownNoise(n, seeded(3)));
    expect(b).toBeLessThan(p);
    expect(p).toBeLessThan(w);
  });
});

describe('seamless loop', () => {
  it('ends flowing into its own start, with no jump', () => {
    const fade = 4800;
    const raw = brownNoise(48_000 + fade, seeded(11));
    const loop = seamlessLoop(raw, fade);
    expect(loop.length).toBe(48_000);
    const typical = meanStep(loop);
    expect(Math.abs(loop[0] - loop[loop.length - 1])).toBeLessThan(typical * 6);
    expect(loop[0]).toBeCloseTo(raw[48_000]); // the start is the sample that followed the end
  });
});

describe('clock ticking', () => {
  it('has a tick at 0 s and a tock at 1 s, silence between', () => {
    const sr = 8000;
    const t = tickTock(sr, seeded(5));
    expect(t.length).toBe(sr * 2);
    expect(maxAbs(t.slice(0, 200))).toBeGreaterThan(0.1);
    expect(maxAbs(t.slice(sr, sr + 200))).toBeGreaterThan(0.1);
    expect(maxAbs(t.slice(sr / 2, sr / 2 + 400))).toBe(0);
  });
});
