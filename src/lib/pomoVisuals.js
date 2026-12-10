// Geometry for the Pomodoro timer styles. Pure functions (no DOM) so they can be unit tested.
// `progress` is the share of the session used up: 0 at the start, 1 at 00:00.

export const VISUALS = {
  dial: 'Dial',
  hourglass: 'Hourglass',
  candle: 'Candle',
  minutes: 'Minutes',
};
export const DEFAULT_VISUAL = 'dial';

export function pickVisual(v) {
  return typeof v === 'string' && Object.hasOwn(VISUALS, v) ? v : DEFAULT_VISUAL;
}

const clamp01 = (x) => (Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0);
const r2 = (n) => Math.round(n * 100) / 100;

// ---------------- Dial ----------------

export const DIAL = { size: 240, c: 120, r: 100 };

/** Ring length still lit and the angle (degrees clockwise from 12 o'clock) of its glowing tip. */
export function dialState(progress) {
  const p = clamp01(progress);
  const circumference = 2 * Math.PI * DIAL.r;
  return { circumference, offset: circumference * p, angle: 360 * (1 - p) };
}

// ---------------- Hourglass ----------------
// viewBox 0 0 160 240. Each bulb is HOURGLASS.h tall, joined at the neck (y = neckY).
// u is the distance from the neck as a share of the bulb height (0 = neck, 1 = cap).

export const HOURGLASS = { cx: 80, neckY: 120, h: 96, neck: 3, wide: 50 };
const STEPS = 64;

/** Half-width of a bulb at distance u from the neck: pinched at the neck, upright walls by the caps. */
export function bulbHalfWidth(u) {
  const { neck, wide } = HOURGLASS;
  return neck + (wide - neck) * (1 - (1 - clamp01(u)) ** 2.4);
}

// Cumulative area of a bulb from the neck out to u, sampled once.
const AREA = (() => {
  const a = [0];
  for (let i = 1; i <= STEPS; i++) {
    const u0 = (i - 1) / STEPS; const u1 = i / STEPS;
    a.push(a[i - 1] + (bulbHalfWidth(u0) + bulbHalfWidth(u1)) * (u1 - u0)); // trapezoid of the full width
  }
  return a;
})();

/** The u at which a bulb holds `share` (0..1) of its full area, measured out from the neck. */
export function levelForArea(share) {
  const target = clamp01(share) * AREA[STEPS];
  for (let i = 1; i <= STEPS; i++) {
    if (AREA[i] >= target) {
      const span = AREA[i] - AREA[i - 1];
      const t = span > 0 ? (target - AREA[i - 1]) / span : 0;
      return (i - 1 + t) / STEPS;
    }
  }
  return 1;
}

const yTop = (u) => HOURGLASS.neckY - u * HOURGLASS.h;
const yBot = (u) => HOURGLASS.neckY + u * HOURGLASS.h;
const xL = (u) => HOURGLASS.cx - bulbHalfWidth(u);
const xR = (u) => HOURGLASS.cx + bulbHalfWidth(u);

/** u values from a to b (either direction), on the sampling grid plus both ends. */
function walk(a, b) {
  const out = [a];
  const lo = Math.min(a, b); const hi = Math.max(a, b);
  const inner = [];
  for (let i = 1; i < STEPS; i++) { const u = i / STEPS; if (u > lo && u < hi) inner.push(u); }
  if (a > b) inner.reverse();
  out.push(...inner, b);
  return out;
}

const pts = (list) => list.map(([x, y]) => `${r2(x)} ${r2(y)}`).join('L');

/** Outline of the whole glass. */
export function hourglassOutline() {
  const left = [...walk(1, 0).map((u) => [xL(u), yTop(u)]), ...walk(0, 1).map((u) => [xL(u), yBot(u)])];
  const right = [...walk(1, 0).map((u) => [xR(u), yBot(u)]), ...walk(0, 1).map((u) => [xR(u), yTop(u)])];
  return `M${pts([...left, ...right])}Z`;
}

/**
 * SVG paths for the sand. The top bulb's sand and the bottom bulb's sand always add up to
 * one full bulb, so the top is full at the start, empty at 00:00, and the bottom the reverse.
 */
export function sandPaths(progress) {
  const p = clamp01(progress);
  const u = levelForArea(1 - p); // same level in both bulbs: area above it in the bottom = area below it in the top
  const heap = 7 * Math.min(1, 4 * Math.min(p, 1 - p)); // a little cone while sand is moving, flat at both ends
  const EPS = 1e-3;

  let top = '';
  if (u > EPS) {
    const left = walk(0, u).map((v) => [xL(v), yTop(v)]);
    const right = walk(u, 0).map((v) => [xR(v), yTop(v)]);
    top = `M${pts(left)}Q${HOURGLASS.cx} ${r2(yTop(u) + heap * 0.8)} ${r2(xR(u))} ${r2(yTop(u))}L${pts(right)}Z`;
  }

  let bottom = '';
  let surfaceY = yBot(1);
  if (u < 1 - EPS) {
    surfaceY = yBot(u);
    const right = walk(u, 1).map((v) => [xR(v), yBot(v)]);
    const left = walk(1, u).map((v) => [xL(v), yBot(v)]);
    bottom = `M${r2(xL(u))} ${r2(surfaceY)}Q${HOURGLASS.cx} ${r2(surfaceY - heap * 2)} ${r2(xR(u))} ${r2(surfaceY)}L${pts(right)}L${pts(left)}Z`;
    surfaceY -= heap;
  }
  return { top, bottom, streamEnd: r2(surfaceY), flowing: p > 0 && p < 1 };
}

// ---------------- Candle ----------------
// viewBox 0 0 160 240. The candle stands on a dish at y = CANDLE.base and melts down to a stub.

export const CANDLE = { base: 212, maxH: 140, minH: 10, x: 58, w: 44 };

export function candleState(progress) {
  const p = clamp01(progress);
  const height = CANDLE.minH + (CANDLE.maxH - CANDLE.minH) * (1 - p);
  return { top: r2(CANDLE.base - height), height: r2(height) };
}

// ---------------- Minutes ----------------

/** One cell per minute: how lit each is (1 = still to come, 0 = spent), the current one partly. */
export function minuteCells(durationMs, remainingMs) {
  const n = Math.max(1, Math.round(durationMs / 60_000));
  const left = Math.min(n, Math.max(0, remainingMs / 60_000));
  return Array.from({ length: n }, (_, i) => r2(clamp01(left - i)));
}
