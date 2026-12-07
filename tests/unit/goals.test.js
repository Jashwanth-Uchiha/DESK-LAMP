import { describe, it, expect } from 'vitest';
import { isoWeekKey, weekStart, shiftWeek, weekDayKeys, focusByDay, goalsSummary, clampInt } from '../../src/lib/goals.js';

describe('ISO weeks', () => {
  it('matches known ISO week numbers, including year boundaries', () => {
    expect(isoWeekKey(new Date(2026, 11, 7))).toBe('2026-W50');   // Mon 7 Dec 2026
    expect(isoWeekKey(new Date(2026, 11, 13))).toBe('2026-W50');  // Sun 13 Dec 2026
    expect(isoWeekKey(new Date(2026, 0, 1))).toBe('2026-W01');    // Thu 1 Jan 2026
    expect(isoWeekKey(new Date(2027, 0, 1))).toBe('2026-W53');    // Fri 1 Jan 2027 belongs to 2026's last week
    expect(isoWeekKey(new Date(2024, 11, 30))).toBe('2025-W01');  // Mon 30 Dec 2024
  });
  it('round-trips through weekStart and steps between weeks', () => {
    const s = weekStart('2026-W50');
    expect([s.getFullYear(), s.getMonth(), s.getDate(), s.getDay()]).toEqual([2026, 11, 7, 1]);
    expect(shiftWeek('2026-W50', 1)).toBe('2026-W51');
    expect(shiftWeek('2026-W01', -1)).toBe('2025-W52');
    expect(shiftWeek('2026-W53', 1)).toBe('2027-W01');
  });
  it('lists the 7 local days, Monday first, and sums focus sessions', () => {
    const days = weekDayKeys('2026-W50');
    expect(days[0]).toBe('2026-12-07');
    expect(days[6]).toBe('2026-12-13');
    expect(focusByDay({ '2026-12-07': 2, '2026-12-13': 1, '2026-12-14': 5 }, '2026-W50')).toEqual([2, 0, 0, 0, 0, 0, 1]);
  });
});

describe('goalsSummary', () => {
  it('counts finished goals and step progress', () => {
    expect(goalsSummary({ a: { done: 10, target: 10 }, b: { done: 1, target: 4 } })).toEqual({ done: 1, total: 2, pct: 79 });
    expect(goalsSummary({})).toEqual({ done: 0, total: 0, pct: 0 });
  });
  it('clamps numbers into range', () => {
    expect(clampInt('7.6', 1, 5)).toBe(5);
    expect(clampInt('x', 1, 5)).toBe(1);
  });
});
