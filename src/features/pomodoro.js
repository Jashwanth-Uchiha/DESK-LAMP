// Pomodoro timer + streak heatmap. Streak counts are private at /userData/{uid}/streak/{YYYY-MM-DD}
// and incremented with a transaction so two tabs finishing at once both count.

import { ref, onValue, runTransaction } from 'firebase/database';
import { $, $$, h, setMsg } from '../lib/dom.js';
import { createCountdown, formatMMSS, parseSavedTimer } from '../lib/timer.js';
import { pickVisual } from '../lib/pomoVisuals.js';
import { mountVisuals } from './pomoVisuals.js';
import { localDayKey, lastNDays, streakStats, heatLevel, toWeeks } from '../lib/dates.js';
import { dbErrorMessage } from '../lib/errors.js';
import { unlockChime, playChime } from '../lib/chime.js';
import {
  AMBIENTS, pickAmbient, parseVolume, createAmbientPlayer, DEFAULT_AMBIENT_VOLUME, DEFAULT_CHIME_VOLUME,
} from '../lib/ambient.js';

export function mountPomodoro({ db, user }) {
  const timeEl = $('#pomoTime');
  const startBtn = $('#pomoStart');
  const resetBtn = $('#pomoReset');
  const soundBtn = $('#pomoSound');
  const SOUND_KEY = 'pomoSound'; // 'on' | 'off', a device preference
  const label = $('#pomoLabel');
  const msg = $('#pomoMsg');
  const stage = $('#pomoStage');
  const visualBtns = $$('.pomoVisuals button');
  const modes = $$('.pomoModes button');
  const streakPath = `userData/${user.uid}/streak`;
  // Saved on this device per user, so a refresh (or closing the tab) keeps the session going.
  const storeKey = `pomo:${user.uid}`;
  const VISUAL_KEY = 'pomoVisual'; // a display preference, shared by everyone on this device
  const visuals = mountVisuals(stage);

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

  function setVisual(v, persist = true) {
    const key = pickVisual(v);
    stage.dataset.visual = key;
    visualBtns.forEach((b) => b.setAttribute('aria-checked', String(b.dataset.visual === key)));
    if (persist) { try { localStorage.setItem(VISUAL_KEY, key); } catch { /* ignore */ } }
  }
  function onVisual(e) { setVisual(e.currentTarget.dataset.visual); }

  function render() {
    timeEl.textContent = formatMMSS(timer.remainingMs());
    startBtn.textContent = timer.running ? 'Pause' : 'Start';
    document.title = timer.running ? `${formatMMSS(timer.remainingMs())} · Desk Lamp` : 'Desk Lamp';
    syncAmbient();
    visuals.update({
      progress: timer.progress(), durationMs: timer.durationMs, remainingMs: timer.remainingMs(), running: timer.running,
    });
  }

  const flip = () => visuals.flip();

  /** `live`: it ran out while the page was open (play the chime), not while it was closed. */
  async function finish(live = true) {
    stopTicking();
    timer.pause();
    save(); // saved before recording, so a reload mid-write can't count the session twice
    render();
    if (live && soundOn) playChime(chimeVol);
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
  // ---- Background sound and volumes (device preferences) ----
  const pref = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
  const setPref = (key, v) => { try { localStorage.setItem(key, String(v)); } catch { /* ignore */ } };
  let ambient = pickAmbient(pref('pomoAmbient'));
  let ambientVol = parseVolume(pref('pomoAmbientVol'), DEFAULT_AMBIENT_VOLUME);
  let chimeVol = parseVolume(pref('pomoChimeVol'), DEFAULT_CHIME_VOLUME);
  const player = createAmbientPlayer();
  function syncAmbient() {
    if (player.previewing && !timer.running) return; // let a preview finish
    player.set(ambient, ambientVol, timer.running);
  }
  /** While stopped, let the user hear a choice for a few seconds. */
  function audition() {
    unlockChime();
    if (timer.running) syncAmbient();
    else if (ambient !== 'off') player.preview(ambient, ambientVol, syncAmbient);
    else syncAmbient();
  }

  const soundsBox = $('#pomoSounds');
  const ambientBtns = Object.entries(AMBIENTS).map(([key, a]) => h('button', {
    type: 'button', role: 'radio', 'data-ambient': key, 'aria-checked': String(key === ambient),
    onclick: () => {
      ambient = key; setPref('pomoAmbient', key);
      ambientBtns.forEach((b) => b.setAttribute('aria-checked', String(b.dataset.ambient === key)));
      audition();
    },
  }, h('span', { 'aria-hidden': 'true' }, a.icon), ` ${a.label}`));
  const slider = (id, label, value, onInput) => {
    const out = h('output', { for: id, class: 'small dim' }, `${value}%`);
    const input = h('input', {
      type: 'range', id, min: '0', max: '100', step: '1', value: String(value),
      oninput: (e) => { out.textContent = `${e.target.value}%`; onInput(Number(e.target.value)); },
    });
    return h('div', { class: 'pomoSlider' },
      h('label', { for: id }, label), h('span', { class: 'vol-lo', 'aria-hidden': 'true' }, '🔈'), input,
      h('span', { class: 'vol-hi', 'aria-hidden': 'true' }, '🔊'), out);
  };
  let chimeTest = null;
  soundsBox.replaceChildren(
    h('div', { class: 'pomoSoundsHead' }, 'Background sound', h('span', { class: 'dim small' }, ' · plays while the timer runs')),
    h('div', { class: 'pomoAmbients', role: 'radiogroup', 'aria-label': 'Background sound' }, ...ambientBtns),
    slider('pomoAmbientVol', 'Background volume', ambientVol, (v) => {
      ambientVol = v; setPref('pomoAmbientVol', v);
      if (timer.running || ambient === 'off') syncAmbient(); else player.preview(ambient, v, syncAmbient);
    }),
    slider('pomoChimeVol', 'Alarm volume', chimeVol, (v) => {
      chimeVol = v; setPref('pomoChimeVol', v);
      clearTimeout(chimeTest); // play a sample once the slider settles
      chimeTest = setTimeout(() => { if (soundOn) { unlockChime(); playChime(v); } }, 350);
    }),
  );

  let soundOn = true;
  try { soundOn = localStorage.getItem(SOUND_KEY) !== 'off'; } catch { /* ignore */ }
  function renderSound() {
    soundBtn.setAttribute('aria-pressed', String(soundOn));
    soundBtn.textContent = soundOn ? '🔔' : '🔕';
    soundBtn.title = soundOn ? 'Sound on: click to mute' : 'Sound off: click to turn on';
  }
  function onSound() {
    soundOn = !soundOn;
    try { localStorage.setItem(SOUND_KEY, soundOn ? 'on' : 'off'); } catch { /* ignore */ }
    renderSound();
    if (soundOn) { unlockChime(); playChime(chimeVol); } // a quick preview, so you know it works
  }
  renderSound();
  soundBtn.addEventListener('click', onSound);

  let savedVisual = null;
  try { savedVisual = localStorage.getItem(VISUAL_KEY); } catch { /* ignore */ }
  setVisual(savedVisual, false);
  visualBtns.forEach((b) => b.addEventListener('click', onVisual));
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
    visualBtns.forEach((b) => b.removeEventListener('click', onVisual));
    visuals.destroy();
    soundBtn.removeEventListener('click', onSound);
    clearTimeout(chimeTest);
    player.stop();
    soundsBox.replaceChildren();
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
