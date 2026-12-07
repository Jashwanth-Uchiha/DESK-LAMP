// Pure helpers for weekly goals and learning progress (M6). Weeks are ISO 8601
// (Monday to Sunday), computed in local time so they line up with the streak heatmap.
import { localDayKey } from './dates.js';

export const LIMITS = Object.freeze({ goalTextMax: 200, targetMax: 100, subjectNameMax: 60, subjectTotalMax: 500 });

/** "2026-W50" for the ISO week containing `date` (local time). */
export function isoWeekKey(date = new Date()) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const dayNum = (d.getDay() + 6) % 7; // Monday = 0
  d.setDate(d.getDate() - dayNum + 3); // Thursday of this week decides the year
  const isoYear = d.getFullYear();
  const firstThursday = new Date(isoYear, 0, 4);
  firstThursday.setDate(firstThursday.getDate() - ((firstThursday.getDay() + 6) % 7) + 3);
  const week = 1 + Math.round((d - firstThursday) / (7 * 86400e3));
  return `${isoYear}-W${String(week).padStart(2, '0')}`;
}

/** Local Monday 00:00 of an ISO week key. */
export function weekStart(key) {
  const m = /^(\d{4})-W(\d{2})$/.exec(key);
  if (!m) throw new Error(`Bad week key: ${key}`);
  const jan4 = new Date(Number(m[1]), 0, 4);
  const monday = new Date(jan4);
  monday.setDate(jan4.getDate() - ((jan4.getDay() + 6) % 7) + (Number(m[2]) - 1) * 7);
  return monday;
}

export function shiftWeek(key, n) {
  const d = weekStart(key);
  d.setDate(d.getDate() + 7 * n + 3);
  return isoWeekKey(d);
}

export function weekDayKeys(key) {
  const start = weekStart(key);
  return Array.from({ length: 7 }, (_, i) => localDayKey(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)));
}

export function weekLabel(key) {
  const s = weekStart(key);
  const e = new Date(s.getFullYear(), s.getMonth(), s.getDate() + 6);
  const f = (d) => d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  return `${f(s)} – ${f(e)}`;
}

/** Focus sessions per day of the week, from the streak map. */
export function focusByDay(streakMap, key) {
  return weekDayKeys(key).map((k) => Number(streakMap?.[k]) || 0);
}

/** Goal counts: each goal is "done" when done >= target. Also overall step progress. */
export function goalsSummary(goals) {
  const list = Object.values(goals || {});
  const done = list.filter((g) => g.done >= g.target).length;
  const steps = list.reduce((a, g) => a + Math.min(g.done, g.target), 0);
  const stepsTotal = list.reduce((a, g) => a + g.target, 0);
  return { done, total: list.length, pct: stepsTotal ? Math.round((steps / stepsTotal) * 100) : 0 };
}

export function clampInt(v, min, max) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}
