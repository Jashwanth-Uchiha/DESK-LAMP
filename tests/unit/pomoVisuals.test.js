import { describe, it, expect } from 'vitest';
import {
  pickVisual, dialState, bulbHalfWidth, levelForArea, sandPaths, candleState, minuteCells, CANDLE, HOURGLASS,
} from '../../src/lib/pomoVisuals.js';

// Numerically integrate a bulb's area between two levels (same units as the geometry).
function area(u0, u1) {
  let a = 0; const n = 2000;
  for (let i = 0; i < n; i++) {
    const u = u0 + ((u1 - u0) * (i + 0.5)) / n;
    a += 2 * bulbHalfWidth(u) * ((u1 - u0) / n);
  }
  return a;
}

describe('timer style choice', () => {
  it('falls back to the dial for unknown values', () => {
    expect(pickVisual('candle')).toBe('candle');
    expect(pickVisual('nope')).toBe('dial');
    expect(pickVisual(null)).toBe('dial');
    expect(pickVisual('__proto__')).toBe('dial');
  });
});

describe('dial', () => {
  it('is a full ring at the start and empty at the end', () => {
    expect(dialState(0)).toMatchObject({ offset: 0, angle: 360 });
    const end = dialState(1);
    expect(end.offset).toBeCloseTo(end.circumference);
    expect(end.angle).toBe(0);
    expect(dialState(0.25).angle).toBe(270);
  });
});

describe('hourglass sand', () => {
  it('top bulb sand matches the time left, by area', () => {
    const full = area(0, 1);
    for (const p of [0.1, 0.25, 0.5, 0.75, 0.9]) {
      const u = levelForArea(1 - p);
      expect(area(0, u) / full).toBeCloseTo(1 - p, 2); // top: neck → level
      expect(area(u, 1) / full).toBeCloseTo(p, 2); // bottom: level → base
    }
  });
  it('starts with a full top and empty bottom, ends the other way round', () => {
    const start = sandPaths(0);
    expect(start.top).not.toBe('');
    expect(start.bottom).toBe('');
    expect(start.flowing).toBe(false);
    const end = sandPaths(1);
    expect(end.top).toBe('');
    expect(end.bottom).not.toBe('');
    expect(end.streamEnd).toBeCloseTo(HOURGLASS.neckY);
  });
  it('flows in between, with the stream landing on the pile', () => {
    const mid = sandPaths(0.5);
    expect(mid.flowing).toBe(true);
    expect(mid.streamEnd).toBeGreaterThan(HOURGLASS.neckY);
    expect(mid.streamEnd).toBeLessThan(HOURGLASS.neckY + HOURGLASS.h);
  });
  it('clamps out-of-range progress', () => {
    expect(sandPaths(-3)).toEqual(sandPaths(0));
    expect(sandPaths(7)).toEqual(sandPaths(1));
    expect(sandPaths(NaN)).toEqual(sandPaths(0));
  });
});

describe('candle', () => {
  it('melts from full height to a stub', () => {
    expect(candleState(0).height).toBe(CANDLE.maxH);
    expect(candleState(1).height).toBe(CANDLE.minH);
    expect(candleState(0.5).top + candleState(0.5).height).toBe(CANDLE.base);
  });
});

describe('minute tiles', () => {
  it('has one tile per minute, lit for the time left', () => {
    const cells = minuteCells(5 * 60_000, 2.5 * 60_000);
    expect(cells).toEqual([1, 1, 0.5, 0, 0]);
    expect(minuteCells(25 * 60_000, 25 * 60_000)).toHaveLength(25);
    expect(minuteCells(5 * 60_000, 0).every((v) => v === 0)).toBe(true);
  });
});
