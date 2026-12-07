// Goals tab (M6): weekly goals, learning progress per subject, and opt-in sharing of a
// small weekly summary with other students. Everything except the shared summary is private.

import { ref, onValue, push, set, update, remove, serverTimestamp } from 'firebase/database';
import { $, h, setMsg, stateLine } from '../lib/dom.js';
import { ask } from '../lib/dialog.js';
import { dbErrorMessage } from '../lib/errors.js';
import { cleanText } from '../lib/validation.js';
import { streakStats } from '../lib/dates.js';
import {
  LIMITS, isoWeekKey, shiftWeek, weekLabel, focusByDay, goalsSummary, clampInt,
} from '../lib/goals.js';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function mountGoals({ db, user, profile, canPost }) {
  const root = $('#goalsBody');
  const base = `userData/${user.uid}`;
  const thisWeek = isoWeekKey();
  let week = thisWeek;
  let goals = {};
  let streak = {};
  let subjects = {};
  let sharing = false;
  let shared = [];
  let goalsUnsub = null;
  const unsubs = [];

  const msg = h('p', { class: 'form-msg', role: 'status', 'aria-live': 'polite' });
  const say = (t, ok) => setMsg(msg, t, ok);
  const fail = (e) => say(dbErrorMessage(e));

  // ---------- week header ----------
  const weekTitle = h('div', { class: 'weekTitle' });
  const nextBtn = h('button', { type: 'button', class: 'btn-ghost', 'aria-label': 'Next week', onclick: () => setWeek(shiftWeek(week, 1)) }, '›');
  const nowBtn = h('button', { type: 'button', class: 'link', onclick: () => setWeek(thisWeek) }, 'This week');
  const header = h('div', { class: 'weekNav' },
    h('button', { type: 'button', class: 'btn-ghost', 'aria-label': 'Previous week', onclick: () => setWeek(shiftWeek(week, -1)) }, '‹'),
    weekTitle, nextBtn, nowBtn);

  // ---------- summary ----------
  const summary = h('div', { class: 'statGrid' });
  const bars = h('div', { class: 'focusBars', role: 'img' });

  // ---------- goals ----------
  const goalList = h('div');
  const gText = h('input', { id: 'gText', maxlength: String(LIMITS.goalTextMax), placeholder: 'e.g. Solve DP problems', autocomplete: 'off' });
  const gTarget = h('input', { id: 'gTarget', type: 'number', min: '1', max: String(LIMITS.targetMax), value: '1', class: 'numInput' });
  const gForm = h('form', { class: 'addRow' },
    h('label', { for: 'gText', class: 'sr-only' }, 'Goal'), gText,
    h('label', { for: 'gTarget', class: 'small dim targetLabel' }, 'Times'), gTarget,
    h('button', { type: 'submit', class: 'btn' }, 'Add goal'));
  gForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const t = cleanText(gText.value, LIMITS.goalTextMax);
    if (t.error) { say(t.error); return; }
    const target = clampInt(gTarget.value, 1, LIMITS.targetMax);
    try {
      await push(ref(db, `${base}/goals/${week}`), { text: t.value, target, done: 0, createdAt: serverTimestamp() });
      gText.value = ''; gTarget.value = '1'; say('');
    } catch (err) { fail(err); }
  });

  function renderGoals() {
    const list = Object.entries(goals).map(([id, g]) => ({ id, ...g })).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    if (!list.length) {
      goalList.replaceChildren(stateLine(week === thisWeek ? 'No goals for this week yet. Add one below.' : 'No goals that week.'));
      return;
    }
    goalList.replaceChildren(...list.map((g) => {
      const complete = g.done >= g.target;
      const step = (d) => () => update(ref(db, `${base}/goals/${week}/${g.id}`), { done: clampInt(g.done + d, 0, g.target) }).catch(fail);
      return h('div', { class: complete ? 'goalRow complete' : 'goalRow' },
        h('div', { class: 'grow' },
          h('div', {}, complete ? '✓ ' : '', g.text),
          progressBar(g.done, g.target, `${g.text}: ${g.done} of ${g.target}`)),
        h('span', { class: 'mono small' }, `${g.done}/${g.target}`),
        h('button', { type: 'button', class: 'liftMini', 'aria-label': `One less: ${g.text}`, disabled: g.done <= 0, onclick: step(-1) }, '−'),
        h('button', { type: 'button', class: 'liftMini', 'aria-label': `One more: ${g.text}`, disabled: complete, onclick: step(1) }, '+'),
        h('button', {
          type: 'button', class: 'del', 'aria-label': `Delete goal: ${g.text}`,
          onclick: async () => { if (await ask({ title: 'Delete this goal?', confirmLabel: 'Delete', danger: true })) remove(ref(db, `${base}/goals/${week}/${g.id}`)).catch(fail); },
        }, '✕'));
    }));
  }

  // ---------- subjects ----------
  const subjList = h('div');
  const sName = h('input', { id: 'sName', maxlength: String(LIMITS.subjectNameMax), placeholder: 'Subject, e.g. DBMS', autocomplete: 'off' });
  const sTotal = h('input', { id: 'sTotal', type: 'number', min: '1', max: String(LIMITS.subjectTotalMax), placeholder: 'Topics', class: 'numInput' });
  const sForm = h('form', { class: 'addRow' },
    h('label', { for: 'sName', class: 'sr-only' }, 'Subject'), sName,
    h('label', { for: 'sTotal', class: 'sr-only' }, 'Number of topics or units'), sTotal,
    h('button', { type: 'submit', class: 'btn' }, 'Add subject'));
  sForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const t = cleanText(sName.value, LIMITS.subjectNameMax);
    if (t.error) { say(t.error); return; }
    if (!sTotal.value) { say('How many topics or units does it have?'); return; }
    try {
      await push(ref(db, `${base}/subjects`), { name: t.value, total: clampInt(sTotal.value, 1, LIMITS.subjectTotalMax), done: 0, updatedAt: serverTimestamp() });
      sName.value = ''; sTotal.value = ''; say('');
    } catch (err) { fail(err); }
  });

  function renderSubjects() {
    const list = Object.entries(subjects).map(([id, s]) => ({ id, ...s })).sort((a, b) => String(a.name).localeCompare(String(b.name)));
    if (!list.length) { subjList.replaceChildren(stateLine('Track how far you are through each subject: add one below.')); return; }
    subjList.replaceChildren(...list.map((s) => {
      const step = (d) => () => update(ref(db, `${base}/subjects/${s.id}`), { done: clampInt(s.done + d, 0, s.total), updatedAt: serverTimestamp() }).catch(fail);
      return h('div', { class: 'goalRow' },
        h('div', { class: 'grow' },
          h('div', {}, s.name, h('span', { class: 'small dim' }, ` · ${Math.round((s.done / s.total) * 100)}%`)),
          progressBar(s.done, s.total, `${s.name}: ${s.done} of ${s.total} topics`)),
        h('span', { class: 'mono small' }, `${s.done}/${s.total}`),
        h('button', { type: 'button', class: 'liftMini', 'aria-label': `One less topic: ${s.name}`, disabled: s.done <= 0, onclick: step(-1) }, '−'),
        h('button', { type: 'button', class: 'liftMini', 'aria-label': `One more topic: ${s.name}`, disabled: s.done >= s.total, onclick: step(1) }, '+'),
        h('button', {
          type: 'button', class: 'del', 'aria-label': `Delete subject: ${s.name}`,
          onclick: async () => { if (await ask({ title: `Delete ${s.name}?`, confirmLabel: 'Delete', danger: true })) remove(ref(db, `${base}/subjects/${s.id}`)).catch(fail); },
        }, '✕'));
    }));
  }

  // ---------- sharing ----------
  const shareBox = h('input', { type: 'checkbox', id: 'shareProgress' });
  const circle = h('div');
  shareBox.addEventListener('change', async () => {
    if (!canPost) { shareBox.checked = false; say('Verify your email to share progress.'); return; }
    sharing = shareBox.checked;
    try {
      await set(ref(db, `${base}/settings/shareProgress`), sharing);
      if (sharing) await publishShare(); else await remove(ref(db, `sharedProgress/${user.uid}`));
      say(sharing ? 'Sharing your weekly summary.' : 'Stopped sharing. Your summary was removed.', true);
    } catch (err) { fail(err); }
  });

  let lastShared = '';
  async function publishShare() {
    if (!sharing || !canPost) return;
    const g = goalsSummary(currentWeekGoals);
    const data = {
      name: profile.displayName, week: thisWeek,
      focus: Math.min(700, focusByDay(streak, thisWeek).reduce((a, b) => a + b, 0)),
      goalsDone: g.done, goalsTotal: g.total, streak: Math.min(366, streakStats(streak).currentStreak),
    };
    const sig = JSON.stringify(data);
    if (sig === lastShared) return;
    lastShared = sig;
    await set(ref(db, `sharedProgress/${user.uid}`), { ...data, updatedAt: serverTimestamp() });
  }

  function renderCircle() {
    if (!canPost) { circle.replaceChildren(stateLine('Verify your email to see the study circle.')); return; }
    const list = shared.filter((s) => s.week === thisWeek).sort((a, b) => b.focus - a.focus || b.goalsDone - a.goalsDone);
    if (!list.length) { circle.replaceChildren(stateLine('Nobody is sharing this week yet.')); return; }
    circle.replaceChildren(h('table', { class: 'userTable' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Name'), h('th', {}, 'Focus sessions'), h('th', {}, 'Goals'), h('th', {}, 'Streak'))),
      h('tbody', {}, ...list.map((s) => h('tr', { class: s.uid === user.uid ? 'meRow' : '' },
        h('td', {}, s.name), h('td', {}, String(s.focus)), h('td', {}, `${s.goalsDone}/${s.goalsTotal}`), h('td', {}, `${s.streak} day${s.streak === 1 ? '' : 's'}`))))));
  }

  // ---------- data ----------
  let currentWeekGoals = {};
  unsubs.push(onValue(ref(db, `${base}/goals/${thisWeek}`), (s) => { currentWeekGoals = s.val() || {}; publishShare().catch(() => {}); }, () => {}));
  unsubs.push(onValue(ref(db, `${base}/streak`), (s) => { streak = s.val() || {}; renderSummary(); publishShare().catch(() => {}); }, () => {}));
  unsubs.push(onValue(ref(db, `${base}/subjects`), (s) => { subjects = s.val() || {}; renderSubjects(); }, (e) => subjList.replaceChildren(stateLine(dbErrorMessage(e), true))));
  unsubs.push(onValue(ref(db, `${base}/settings/shareProgress`), (s) => { sharing = s.val() === true; shareBox.checked = sharing; publishShare().catch(() => {}); }, () => {}));
  if (canPost) {
    unsubs.push(onValue(ref(db, 'sharedProgress'), (s) => {
      shared = [];
      s.forEach((c) => { shared.push({ uid: c.key, ...c.val() }); });
      renderCircle();
    }, () => {}));
  }

  function setWeek(k) {
    week = k;
    weekTitle.replaceChildren(h('b', {}, k === thisWeek ? 'This week' : k), h('span', { class: 'small dim' }, ` · ${weekLabel(k)}`));
    nextBtn.disabled = k >= shiftWeek(thisWeek, 1);
    goalsUnsub?.();
    goalList.replaceChildren(stateLine('Loading…'));
    gForm.classList.toggle('hidden', k < thisWeek);
    goalsUnsub = onValue(ref(db, `${base}/goals/${k}`), (s) => { goals = s.val() || {}; renderGoals(); renderSummary(); }, (e) => goalList.replaceChildren(stateLine(dbErrorMessage(e), true)));
    renderSummary();
  }

  function renderSummary() {
    const perDay = focusByDay(streak, week);
    const total = perDay.reduce((a, b) => a + b, 0);
    const g = goalsSummary(goals);
    const tile = (n, label) => h('div', { class: 'statTile' }, h('div', { class: 'statNum' }, String(n)), h('div', { class: 'small dim' }, label));
    summary.replaceChildren(
      tile(total, 'focus sessions'),
      tile(`${g.done}/${g.total}`, 'goals finished'),
      tile(`${g.pct}%`, 'of goal steps done'),
      tile(streakStats(streak).currentStreak, 'day streak now'));
    const max = Math.max(1, ...perDay);
    bars.setAttribute('aria-label', `Focus sessions by day: ${perDay.map((n, i) => `${DAYS[i]} ${n}`).join(', ')}`);
    bars.replaceChildren(...perDay.map((n, i) => h('div', { class: 'barCol', 'aria-hidden': 'true' },
      h('div', { class: 'barVal small dim' }, n ? String(n) : ''),
      h('div', { class: 'bar', style: { height: `${Math.round((n / max) * 70)}px` } }),
      h('div', { class: 'small dim' }, DAYS[i]))));
  }

  root.replaceChildren(
    header, msg, summary, bars,
    h('h3', { class: 'subhead' }, 'Goals'), goalList, gForm,
    h('h3', { class: 'subhead' }, 'Learning progress'), subjList, sForm,
    h('h3', { class: 'subhead' }, 'Study circle'),
    h('label', { class: 'check small' }, shareBox, ' Share my weekly summary (focus sessions, goals finished, streak) with other students. Goal names and subjects stay private.'),
    circle);
  setWeek(week);

  return () => { unsubs.forEach((u) => u()); goalsUnsub?.(); };
}

function progressBar(value, max, label) {
  return h('div', { class: 'progress', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(max), 'aria-valuenow': String(value), 'aria-label': label },
    h('div', { class: 'progressFill', style: { width: `${Math.round((value / max) * 100)}%` } }));
}
