// Countdown timer driven by wall-clock time instead of counting interval ticks,
// so it stays accurate when the browser throttles background tabs.

export function createCountdown({ durationMs, now = () => Date.now() }) {
  let duration = durationMs;
  let remainingWhenPaused = durationMs;
  let endsAt = null; // epoch ms while running

  return {
    get running() { return endsAt !== null; },
    get durationMs() { return duration; },
    /** Fraction of the session used up, 0..1. */
    progress() { return duration > 0 ? 1 - this.remainingMs() / duration : 0; },
    /** Plain-data state for saving. endsAt is absolute, so a reload resumes at the right moment. */
    snapshot() { return { durationMs: duration, remainingMs: remainingWhenPaused, endsAt }; },
    restore(s) {
      duration = s.durationMs;
      remainingWhenPaused = s.remainingMs;
      endsAt = s.endsAt;
    },
    remainingMs() {
      if (endsAt === null) return remainingWhenPaused;
      return Math.max(0, endsAt - now());
    },
    isDone() { return this.remainingMs() === 0; },
    start() {
      if (endsAt !== null || remainingWhenPaused === 0) return;
      endsAt = now() + remainingWhenPaused;
    },
    pause() {
      if (endsAt === null) return;
      remainingWhenPaused = Math.max(0, endsAt - now());
      endsAt = null;
    },
    reset(newDurationMs = duration) {
      duration = newDurationMs;
      remainingWhenPaused = newDurationMs;
      endsAt = null;
    },
  };
}

export function formatMMSS(ms) {
  const total = Math.ceil(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/**
 * Validates a saved Pomodoro state (from localStorage, so untrusted).
 * Returns { lenMin, focus, durationMs, remainingMs, endsAt } or null.
 */
export function parseSavedTimer(raw, allowedLens) {
  let s;
  try { s = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { return null; }
  if (!s || typeof s !== 'object') return null;
  const lenMin = Number(s.lenMin);
  if (!allowedLens.includes(lenMin)) return null;
  const durationMs = lenMin * 60_000;
  if (s.durationMs !== durationMs) return null;
  const remainingMs = Number(s.remainingMs);
  if (!Number.isFinite(remainingMs) || remainingMs < 0 || remainingMs > durationMs) return null;
  let endsAt = null;
  if (s.endsAt !== null && s.endsAt !== undefined) {
    endsAt = Number(s.endsAt);
    if (!Number.isFinite(endsAt) || endsAt <= 0) return null;
  }
  return { lenMin, focus: s.focus === true, durationMs, remainingMs, endsAt };
}

/**
 * Sand heights (0..1 of each bulb's height) for an hourglass whose bulbs are
 * triangles meeting at the neck. Area, not height, drains linearly, so the
 * top level falls slowly at first and the bottom pile rises fast at first.
 */
export function sandLevels(progress) {
  const p = Math.min(1, Math.max(0, progress));
  return { top: Math.sqrt(1 - p), bottom: 1 - Math.sqrt(1 - p) };
}
