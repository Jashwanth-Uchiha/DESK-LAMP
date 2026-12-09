// Pomodoro timer + streak heatmap. Streak counts are private at /userData/{uid}/streak/{YYYY-MM-DD}
// and incremented with a transaction so two tabs finishing at once both count.

import { ref, onValue, runTransaction } from 'firebase/database';
import { $, $$, h, setMsg } from '../lib/dom.js';
import { createCountdown, formatMMSS, parseSavedTimer, sandLevels } from '../lib/timer.js';
import { localDayKey, lastNDays, streakStats, heatLevel, toWeeks } from '../lib/dates.js';
import { dbErrorMessage } from '../lib/errors.js';
import { unlockChime, playChime } from '../lib/chime.js';

export function mountPomodoro({ db, user }) {
  const timeEl = $('#pomoTime');
  const startBtn = $('#pomoStart');
  const resetBtn = $('#pomoReset');
  const label = $('#pomoLabel');
  const msg = $('#pomoMsg');
  const glass = $('#pomoGlass');
  const sandTop = $('#pomoSandTop');
  const sandBottom = $('#pomoSandBottom');
  const stream = $('#pomoStream');
  const modes = $$('.pomoModes button');
  const streakPath = `userData/${user.uid}/streak`;
  // Saved on this device per user, so a refresh (or closing the tab) keeps the session going.
  const storeKey = `pomo:${user.uid}`;

  let isFocus = true;
  const timer = createCountdown({ durationMs: 25 * 60 * 1000 });
  let tick = null;

  function save() {
    const mode = modes.find((b) => b.getAttribute('aria-checked') === 'true') || modes[0];
    try {
      localStorage.setItem(storeKey, JSON.stringify({ lenMin: Number(mode.dataset.len), focus: isFocus, ...timer.snapshot() }));
    } catch { /* storage unavailable: the timer still works for this visit */ }
  }

  function selectMode(b) {
    modes.forEach((x) => x.setAttribute('aria-checked', String(x === b)));
    isFocus = b.dataset.focus === 'true';
    label.textContent = b.textContent;
  }

  // Bulbs span y 20–120 (top) and 120–220 (bottom) in the SVG's coordinates.
  function renderSand() {
    const { top, bottom } = sandLevels(timer.progress());
    const yt = 120 - top * 100;
    sandTop.setAttribute('d', top > 0.002 ? `M30 ${yt}Q80 ${yt + Math.min(6, top * 30)} 130 ${yt}V120H30Z` : '');
    const yb = 220 - bottom * 100;
    const mound = Math.min(7, bottom * 40);
    sandBottom.setAttribute('d', bottom > 0.002 ? `M30 ${yb + mound}Q80 ${yb - mound} 130 ${yb + mound}V220H30Z` : '');
    stream.setAttribute('y2', String(bottom > 0.002 ? yb : 220));
    glass.classList.toggle('running', timer.running && top > 0.002);
  }

  function render() {
    timeEl.textContent = formatMMSS(timer.remainingMs());
    startBtn.textContent = timer.running ? 'Pause' : 'Start';
    document.title = timer.running ? `${formatMMSS(timer.remainingMs())} · Desk Lamp` : 'Desk Lamp';
    renderSand();
  }

  /** Turn the glass over: snap upside down, then animate back upright. */
  function flip() {
    glass.classList.add('flip');
    requestAnimationFrame(() => requestAnimationFrame(() => glass.classList.remove('flip')));
  }

  /** `live`: it ran out while the page was open (play the chime), not while it was closed. */
  async function finish(live = true) {
    stopTicking();
    timer.pause();
    save(); // saved before recording, so a reload mid-write can't count the session twice
    render();
    if (live) playChime();
    if (!isFocus) { setMsg(msg, 'Break over.', true); return; }
    const key = localDayKey(new Date());
    try {
      await runTransaction(ref(db, `${streakPath}/${key}`), (n) => Math.min(100, (n || 0) + 1));
      setMsg(msg, 'Focus session recorded.', true);
    } catch (err) {
      setMsg(msg, `Session finished but not recorded: ${dbErrorMessage(err)}`);
    }
  }

  function startTicking() {
    stopTicking();
    tick = setInterval(() => { render(); if (timer.isDone()) finish(); }, 250);
  }
  function stopTicking() { if (tick) clearInterval(tick); tick = null; }

  function onStart() {
    if (timer.running) { timer.pause(); stopTicking(); }
    else {
      setMsg(msg, '');
      unlockChime();
      if (timer.isDone()) { timer.reset(); flip(); } // a finished glass gets turned over
      timer.start(); startTicking();
    }
    save();
    render();
  }
  function onReset() { stopTicking(); timer.reset(); setMsg(msg, ''); save(); flip(); render(); }
  function onMode(e) {
    selectMode(e.currentTarget);
    stopTicking();
    timer.reset(Number(e.currentTarget.dataset.len) * 60 * 1000);
    setMsg(msg, '');
    save();
    flip();
    render();
  }

  // Pick up where the last visit left off.
  let saved = null;
  try { saved = parseSavedTimer(localStorage.getItem(storeKey), modes.map((b) => Number(b.dataset.len))); } catch { /* ignore */ }
  if (saved) {
    selectMode(modes.find((b) => Number(b.dataset.len) === saved.lenMin));
    timer.restore(saved);
  } else {
    selectMode(modes[0]);
  }

  // A resumed timer starts without a click, so unlock audio on the first interaction anywhere.
  document.addEventListener('pointerdown', unlockChime, { once: true });
  document.addEventListener('keydown', unlockChime, { once: true });
  startBtn.addEventListener('click', onStart);
  resetBtn.addEventListener('click', onReset);
  modes.forEach((b) => b.addEventListener('click', onMode));
  render();
  if (timer.running) {
    if (timer.isDone()) finish(false); // it ran out while the page was closed: no chime
    else startTicking();
  }

  const unsub = onValue(ref(db, streakPath), (snap) => renderStreak(snap.val() || {}),
    (err) => setMsg(msg, dbErrorMessage(err)));

  return () => {
    unsub();
    stopTicking();
    document.title = 'Desk Lamp';
    document.removeEventListener('pointerdown', unlockChime);
    document.removeEventListener('keydown', unlockChime);
    startBtn.removeEventListener('click', onStart);
    resetBtn.removeEventListener('click', onReset);
    modes.forEach((b) => b.removeEventListener('click', onMode));
  };
}

function renderStreak(map) {
  const today = new Date();
  const days = lastNDays(today, 365);
  const weeks = toWeeks(days);
  const grid = $('#heatmap');
  const months = $('#heatMonths');
  let lastMonth = -1;
  const cols = [];
  const labels = [];
  for (const week of weeks) {
    const firstReal = week.find(Boolean);
    cols.push(h('div', { class: 'heatcol' }, ...week.map((d) => {
      if (!d) return h('div', { class: 'heatcell' });
      const c = Number(map[localDayKey(d)]) || 0;
      const lvl = heatLevel(c);
      return h('div', { class: lvl ? `heatcell l${lvl}` : 'heatcell', title: `${localDayKey(d)}: ${c} session${c === 1 ? '' : 's'}` });
    })));
    const m = firstReal ? firstReal.getMonth() : -1;
    labels.push(h('span', {}, m !== lastMonth && m !== -1 ? new Date(2000, m, 1).toLocaleString('en', { month: 'short' }) : ''));
    if (m !== -1) lastMonth = m;
  }
  grid.replaceChildren(...cols);
  months.replaceChildren(...labels);
  const s = streakStats(map, today);
  $('#streakTotal').textContent = String(s.total);
  $('#streakDays').textContent = String(s.activeDays);
  $('#streakMax').textContent = String(s.maxStreak);
  $('#streakCur').textContent = String(s.currentStreak);
}
