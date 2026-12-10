// Background sounds for focus sessions, generated with the Web Audio API (no audio files,
// so nothing for the CSP to allow). Each sound is a short generated buffer that loops
// seamlessly, sometimes shaped by filters or a slow swell.

import { audioContext, volumeToGain } from './chime.js';

export const AMBIENTS = {
  off: { label: 'Off', icon: '∅' },
  brown: { label: 'Brown noise', icon: '🟤' },
  pink: { label: 'Pink noise', icon: '🌸' },
  rain: { label: 'Rain', icon: '🌧' },
  waves: { label: 'Ocean waves', icon: '🌊' },
  ticking: { label: 'Clock ticking', icon: '🕰' },
};
export const DEFAULT_AMBIENT = 'off';
export const DEFAULT_AMBIENT_VOLUME = 40;
export const DEFAULT_CHIME_VOLUME = 70;

export function pickAmbient(v) {
  return typeof v === 'string' && Object.hasOwn(AMBIENTS, v) ? v : DEFAULT_AMBIENT;
}

/** A stored volume (string or number) → integer 0–100, or the fallback. */
export function parseVolume(v, fallback) {
  if (v === null || v === undefined || v === '') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(Math.min(100, Math.max(0, n))) : fallback;
}

// ---------------- Pure sample generators (unit tested) ----------------

export function whiteNoise(n, rand = Math.random) {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = rand() * 2 - 1;
  return out;
}

/** Brown (red) noise: leaky-integrated white noise, deep and soft. */
export function brownNoise(n, rand = Math.random) {
  const out = new Float32Array(n);
  let last = 0;
  for (let i = 0; i < n; i++) {
    last = (last + 0.02 * (rand() * 2 - 1)) / 1.02;
    out[i] = last * 3.5;
  }
  return out;
}

/** Pink noise (Paul Kellet's filter): equal energy per octave, gentler than white. */
export function pinkNoise(n, rand = Math.random) {
  const out = new Float32Array(n);
  let b0 = 0; let b1 = 0; let b2 = 0; let b3 = 0; let b4 = 0; let b5 = 0; let b6 = 0;
  for (let i = 0; i < n; i++) {
    const w = rand() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.969 * b2 + w * 0.153852; b3 = 0.8665 * b3 + w * 0.3104856;
    b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
    out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
    b6 = w * 0.115926;
  }
  return out;
}

/**
 * Make `raw` (length len + fade) loop without a click: the first `fade` samples cross-fade
 * from the tail, so the last sample flows straight into the first.
 */
export function seamlessLoop(raw, fade) {
  const len = raw.length - fade;
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    if (i < fade) {
      const t = i / fade;
      out[i] = raw[i] * t + raw[len + i] * (1 - t);
    } else {
      out[i] = raw[i];
    }
  }
  return out;
}

/** Two seconds of a mechanical clock: "tick" at 0 s, a slightly lower "tock" at 1 s. */
export function tickTock(sampleRate, rand = Math.random) {
  const out = new Float32Array(sampleRate * 2);
  const click = (at, freq, level) => {
    const start = Math.round(at * sampleRate);
    const len = Math.round(0.03 * sampleRate);
    for (let i = 0; i < len && start + i < out.length; i++) {
      const t = i / sampleRate;
      const body = Math.sin(2 * Math.PI * freq * t) * Math.exp(-t / 0.004);
      const snap = (rand() * 2 - 1) * Math.exp(-t / 0.0015);
      out[start + i] += level * (0.7 * body + 0.5 * snap);
    }
  };
  click(0, 3100, 0.9);
  click(1, 2300, 0.75);
  return out;
}

// ---------------- Playback ----------------

const LEVEL = { brown: 0.9, pink: 0.8, rain: 1.1, waves: 1.2, ticking: 1.8 }; // even out loudness
const buffers = new Map();

function buffer(ctx, kind) {
  if (buffers.has(kind)) return buffers.get(kind);
  const sr = ctx.sampleRate;
  const fade = Math.round(sr * 0.5);
  let data;
  if (kind === 'ticking') data = tickTock(sr);
  else {
    const n = sr * 8 + fade;
    const gen = kind === 'brown' || kind === 'waves' ? brownNoise : kind === 'pink' ? pinkNoise : whiteNoise;
    data = seamlessLoop(gen(n), fade);
  }
  const b = ctx.createBuffer(1, data.length, sr);
  b.copyToChannel(data, 0);
  buffers.set(kind, b);
  return b;
}

/** Wire up one sound; returns { output, stop() }. */
function build(ctx, kind) {
  const src = ctx.createBufferSource();
  src.buffer = buffer(ctx, kind);
  src.loop = true;
  const out = ctx.createGain();
  const extra = [];
  let node = src;
  const chain = (n) => { node.connect(n); node = n; };
  if (kind === 'rain') {
    // White noise, band-limited: steady hiss of rain on a window.
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 450;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 7000;
    chain(hp); chain(lp);
    out.gain.value = 0.35;
  } else if (kind === 'waves') {
    // Brown noise that swells and recedes every ~10 s.
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
    const swell = ctx.createGain(); swell.gain.value = 0.55;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.1;
    const depth = ctx.createGain(); depth.gain.value = 0.45;
    lfo.connect(depth).connect(swell.gain);
    lfo.start();
    extra.push(lfo);
    chain(lp); chain(swell);
  } else if (kind === 'ticking') {
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2600; bp.Q.value = 0.8;
    chain(bp);
  }
  node.connect(out);
  src.start();
  return {
    output: out,
    stop(at) { for (const n of [src, ...extra]) { try { n.stop(at); } catch { /* already stopped */ } } },
  };
}

/**
 * Background sound player. `set(kind, volume, playing)` is idempotent: call it whenever
 * anything changes (choice, volume, timer running or not) and it fades to match.
 */
export function createAmbientPlayer() {
  let current = null; // { kind, sound, gain }
  let previewTimer = null;
  const FADE = 0.4;

  function stopCurrent(ctx) {
    if (!current) return;
    const { sound, gain } = current;
    gain.gain.cancelScheduledValues(ctx.currentTime);
    gain.gain.setTargetAtTime(0, ctx.currentTime, FADE / 3);
    sound.stop(ctx.currentTime + FADE * 2);
    setTimeout(() => gain.disconnect(), FADE * 2000 + 100);
    current = null;
  }

  function set(kind, volume, playing) {
    const ctx = audioContext();
    if (!ctx) return;
    const want = playing && kind !== 'off' ? kind : null;
    if (!want) { stopCurrent(ctx); return; }
    if (current && current.kind !== want) stopCurrent(ctx);
    if (!current) {
      const gain = ctx.createGain();
      gain.gain.value = 0;
      gain.connect(ctx.destination);
      const sound = build(ctx, want);
      sound.output.connect(gain);
      current = { kind: want, sound, gain };
    }
    current.gain.gain.cancelScheduledValues(ctx.currentTime);
    current.gain.gain.setTargetAtTime(volumeToGain(volume, 0.6) * LEVEL[want], ctx.currentTime, FADE / 3);
  }

  return {
    set(kind, volume, playing) { clearTimeout(previewTimer); previewTimer = null; set(kind, volume, playing); },
    /** Play `kind` for a few seconds (when choosing a sound while the timer is stopped). */
    preview(kind, volume, then) {
      clearTimeout(previewTimer);
      set(kind, volume, true);
      previewTimer = setTimeout(() => { previewTimer = null; then(); }, 3000);
    },
    get previewing() { return previewTimer !== null; },
    stop() { clearTimeout(previewTimer); previewTimer = null; const ctx = audioContext(); if (ctx) stopCurrent(ctx); },
  };
}
