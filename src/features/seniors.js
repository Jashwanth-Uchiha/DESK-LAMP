// Seniors tab: experience portal (M4). Seniors share placement, internship, exam and
// campus-life experiences; moderators approve them; everyone can search, bookmark and ask.

import {
  ref, query, orderByChild, equalTo, limitToLast, onValue, push, update, set, remove, serverTimestamp,
} from 'firebase/database';
import { $, h, setMsg, stateLine } from '../lib/dom.js';
import { ask } from '../lib/dialog.js';
import { dbErrorMessage } from '../lib/errors.js';
import { cleanText } from '../lib/validation.js';
import {
  CATEGORIES, categoryLabel, LIMITS, parseTags, validateExperience, filterExperiences, submitUpdate, questionUpdate,
} from '../lib/experiences.js';
import { experienceNotification } from '../lib/community.js';
import { markSent, secondsToWait } from './feed.js';
import { isModRole } from './itemActions.js';

const when = (ms) => (typeof ms === 'number' ? new Date(ms).toLocaleDateString() : '');
const STATUS = { pending: 'Waiting for approval', approved: 'Published', rejected: 'Not approved' };

export function mountSeniors({ db, user, profile, role, canPost }) {
  const root = $('#seniorsBody');
  if (!canPost) { root.replaceChildren(stateLine('Verify your email to read senior experiences.')); return () => {}; }
  const canWrite = role === 'senior' || role === 'admin';
  const unsubs = [];
  let items = [];
  let mine = [];
  let bookmarks = {};
  let openId = null;
  let qUnsub = null;

  const msg = h('p', { class: 'form-msg', role: 'status', 'aria-live': 'polite' });
  const say = (t, ok) => setMsg(msg, t, ok);

  // ---------- filters ----------
  const search = h('input', { id: 'expSearch', class: 'filterInput', placeholder: 'Search by company, branch, topic, name…', autocomplete: 'off' });
  const cat = h('select', { id: 'expCat', 'aria-label': 'Category' }, h('option', { value: '' }, 'All categories'), ...CATEGORIES.map((c) => h('option', { value: c.id }, c.label)));
  const onlyBm = h('input', { type: 'checkbox', id: 'expBm' });
  const listBox = h('div');
  const mineBox = h('div');
  const formBox = h('div', { class: 'hidden' });
  const detail = h('div', { class: 'hidden' });
  const listView = h('div');
  [search, cat, onlyBm].forEach((el) => el.addEventListener(el === search ? 'input' : 'change', renderList));

  // ---------- submit form (seniors and admins) ----------
  if (canWrite) {
    const title = h('input', { id: 'exTitle', maxlength: String(LIMITS.titleMax) });
    const category = h('select', { id: 'exCat' }, ...CATEGORIES.map((c) => h('option', { value: c.id }, c.label)));
    const year = h('input', { id: 'exYear', type: 'number', min: '1990', max: '2100', placeholder: 'e.g. 2025' });
    const tags = h('input', { id: 'exTags', placeholder: 'Comma separated, e.g. CSE, Google, DSA' });
    const body = h('textarea', { id: 'exBody', rows: '8', maxlength: String(LIMITS.bodyMax), placeholder: 'What happened, how you prepared, what you would do differently. Avoid naming other people.' });
    const form = h('form', { class: 'stack' },
      h('label', { for: 'exTitle' }, 'Title'), title,
      h('label', { for: 'exCat' }, 'Category'), category,
      h('label', { for: 'exYear' }, 'Your graduation year'), year,
      h('label', { for: 'exTags' }, 'Tags'), tags,
      h('label', { for: 'exBody' }, 'Your experience'), body,
      h('div', { class: 'modActions' },
        h('button', { type: 'submit', class: 'btn' }, 'Submit for approval'),
        h('button', { type: 'button', class: 'btn-ghost', onclick: () => formBox.classList.add('hidden') }, 'Cancel')));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = validateExperience({ title: title.value, body: body.value, category: category.value, gradYear: year.value });
      if (err) { say(err); return; }
      const wait = secondsToWait();
      if (wait) { say(`Wait ${wait} s and try again.`); return; }
      try {
        const key = push(ref(db, 'experiences')).key;
        await update(ref(db), submitUpdate({
          key, uid: user.uid, name: profile.displayName, title: title.value, body: body.value,
          category: category.value, gradYear: year.value, tags: parseTags(tags.value), ts: serverTimestamp(),
        }));
        markSent();
        form.reset();
        formBox.classList.add('hidden');
        say('Submitted. A moderator will review it before it is published.', true);
      } catch (e2) { say(dbErrorMessage(e2, { denied: 'Could not submit. Wait a few seconds and try again.' })); }
    });
    formBox.append(h('h3', { class: 'subhead' }, 'Share your experience'), form);

    unsubs.push(onValue(query(ref(db, 'experiences'), orderByChild('uid'), equalTo(user.uid), limitToLast(100)), (snap) => {
      mine = [];
      snap.forEach((c) => { mine.push({ id: c.key, ...c.val() }); });
      mine.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      if (!mine.length) { mineBox.replaceChildren(); return; }
      mineBox.replaceChildren(h('h3', { class: 'subhead' }, 'Your submissions'), ...mine.map((e) => h('div', { class: 'modRow' },
        h('div', { class: 'grow' },
          h('div', {}, e.title, h('span', { class: `tag ${e.status}` }, STATUS[e.status] || e.status)),
          e.status === 'rejected' && e.review?.note ? h('div', { class: 'small dim' }, `Moderator note: ${e.review.note}`) : null),
        h('button', {
          type: 'button', class: 'btn-ghost',
          onclick: async () => {
            if (!await ask({ title: 'Delete this experience?', body: 'This cannot be undone.', confirmLabel: 'Delete', danger: true })) return;
            try { await remove(ref(db, `experiences/${e.id}`)); say('Deleted.', true); } catch (e2) { say(dbErrorMessage(e2)); }
          },
        }, 'Delete'))));
    }, () => {}));
  }

  // ---------- data ----------
  unsubs.push(onValue(query(ref(db, 'experiences'), orderByChild('status'), equalTo('approved'), limitToLast(200)), (snap) => {
    items = [];
    // Skip partial records (e.g. a moderator's local write before the full record arrives).
    snap.forEach((c) => { const v = c.val(); if (typeof v?.title === 'string' && typeof v?.body === 'string') items.push({ id: c.key, ...v }); });
    renderList();
    if (openId) renderDetail();
  }, (err) => listBox.replaceChildren(stateLine(dbErrorMessage(err), true))));
  unsubs.push(onValue(ref(db, `userData/${user.uid}/bookmarks`), (snap) => {
    bookmarks = snap.val() || {};
    renderList();
    if (openId) renderDetail();
  }, () => {}));

  function bookmarkBtn(e) {
    const on = !!bookmarks[e.id];
    return h('button', {
      type: 'button', class: 'btn-ghost', 'aria-pressed': String(on),
      onclick: async (ev) => {
        ev.stopPropagation();
        const r = ref(db, `userData/${user.uid}/bookmarks/${e.id}`);
        try { if (on) await remove(r); else await set(r, true); } catch (e2) { say(dbErrorMessage(e2)); }
      },
    }, on ? '★ Saved' : '☆ Save');
  }

  function renderList() {
    const list = filterExperiences(items, { q: search.value, category: cat.value, bookmarks: onlyBm.checked ? bookmarks : null });
    if (!items.length) { listBox.replaceChildren(stateLine('No experiences published yet.')); return; }
    if (!list.length) { listBox.replaceChildren(stateLine('Nothing matches. Try other words or clear the filters.')); return; }
    listBox.replaceChildren(...list.map((e) => h('article', { class: 'expCard' },
      h('div', { class: 'expHead' },
        h('button', { type: 'button', class: 'expTitle', onclick: () => openExp(e.id) }, e.title),
        bookmarkBtn(e)),
      h('div', { class: 'small dim' }, `${categoryLabel(e.category)} · ${e.name} · class of ${e.gradYear} · ${when(e.createdAt)}`),
      h('p', { class: 'expExcerpt' }, e.body.length > 220 ? `${e.body.slice(0, 220)}…` : e.body),
      Object.keys(e.tags || {}).length ? h('div', { class: 'tagRow' }, ...Object.keys(e.tags).map((t) => h('span', { class: 'tag' }, t))) : null)));
  }

  // ---------- detail + questions ----------
  const qList = h('div');
  const qInput = h('textarea', { id: 'qInput', rows: '2', maxlength: String(LIMITS.questionMax), placeholder: 'Ask the author a follow-up question…' });
  const qForm = h('form', { class: 'postForm' }, h('label', { for: 'qInput', class: 'sr-only' }, 'Question'), qInput, h('button', { type: 'submit', class: 'btn' }, 'Ask'));
  const qMsg = h('p', { class: 'form-msg', role: 'alert' });
  const detailBody = h('div');
  detail.append(detailBody, h('h3', { class: 'subhead' }, 'Questions'), qList, qForm, qMsg);
  let questions = [];

  qForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const t = cleanText(qInput.value, LIMITS.questionMax);
    if (t.error) { setMsg(qMsg, t.error); return; }
    const wait = secondsToWait();
    if (wait) { setMsg(qMsg, `Wait ${wait} s and try again.`); return; }
    try {
      const key = push(ref(db, `experienceQuestions/${openId}`)).key;
      const u = questionUpdate({ eid: openId, key, uid: user.uid, name: profile.displayName, text: t.value, ts: serverTimestamp() });
      const exp = items.find((x) => x.id === openId);
      if (exp && exp.uid !== user.uid) {
        u[`notifications/${exp.uid}/${push(ref(db, `notifications/${exp.uid}`)).key}`] = experienceNotification({
          kind: 'question', text: `${profile.displayName} asked about "${exp.title}"`.slice(0, 200), eid: openId, ts: serverTimestamp(),
        });
      }
      await update(ref(db), u);
      markSent(); qInput.value = ''; setMsg(qMsg, '');
    } catch (e2) { setMsg(qMsg, dbErrorMessage(e2, { denied: 'Could not post. Wait a few seconds; muted accounts cannot ask.' })); }
  });

  function openExp(id) {
    openId = id;
    listView.classList.add('hidden');
    detail.classList.remove('hidden');
    renderDetail();
    qUnsub?.();
    qList.replaceChildren(stateLine('Loading…'));
    qUnsub = onValue(ref(db, `experienceQuestions/${id}`), (snap) => {
      questions = [];
      snap.forEach((c) => { questions.push({ id: c.key, ...c.val() }); });
      questions.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
      renderQuestions();
    }, (err) => qList.replaceChildren(stateLine(dbErrorMessage(err), true)));
  }
  function closeExp() {
    qUnsub?.(); qUnsub = null; openId = null;
    detail.classList.add('hidden');
    listView.classList.remove('hidden');
  }

  function renderDetail() {
    const e = items.find((x) => x.id === openId);
    if (!e) { detailBody.replaceChildren(h('button', { type: 'button', class: 'link', onclick: closeExp }, '← Back'), stateLine('This experience is no longer available.')); return; }
    detailBody.replaceChildren(...[
      h('button', { type: 'button', class: 'link', onclick: closeExp }, '← All experiences'),
      h('div', { class: 'expHead' }, h('h2', { class: 'expH2' }, e.title), bookmarkBtn(e)),
      h('div', { class: 'small dim' }, `${categoryLabel(e.category)} · ${e.name} · class of ${e.gradYear} · ${when(e.createdAt)}`),
      Object.keys(e.tags || {}).length ? h('div', { class: 'tagRow' }, ...Object.keys(e.tags).map((t) => h('span', { class: 'tag' }, t))) : null,
      h('div', { class: 'expBody' }, e.body),
      isModRole(role) && e.uid !== user.uid ? h('button', {
        type: 'button', class: 'btn-ghost',
        onclick: async () => {
          if (!await ask({ title: 'Remove this experience?', body: 'It is deleted for everyone.', confirmLabel: 'Delete', danger: true })) return;
          try { await remove(ref(db, `experiences/${e.id}`)); closeExp(); say('Deleted.', true); } catch (e2) { say(dbErrorMessage(e2)); }
        },
      }, 'Delete (moderator)') : null,
    ].filter(Boolean));
  }

  function renderQuestions() {
    const e = items.find((x) => x.id === openId);
    const isAuthor = e && e.uid === user.uid;
    if (!questions.length) { qList.replaceChildren(stateLine('No questions yet.')); return; }
    qList.replaceChildren(...questions.map((q) => {
      const answerInput = h('textarea', { rows: '2', maxlength: String(LIMITS.answerMax), 'aria-label': 'Your answer' });
      return h('div', { class: 'qaRow' },
        h('div', { class: 'small dim' }, `${q.name} · ${when(q.createdAt)}`),
        h('div', { class: 'qText' }, q.text),
        q.answer
          ? h('div', { class: 'qAnswer' }, h('b', {}, `${e?.name || 'Author'}: `), q.answer.text)
          : isAuthor
            ? h('form', {
              class: 'postForm',
              onsubmit: async (ev) => {
                ev.preventDefault();
                const t = cleanText(answerInput.value, LIMITS.answerMax);
                if (t.error) { setMsg(qMsg, t.error); return; }
                const u = { [`experienceQuestions/${openId}/${q.id}/answer`]: { text: t.value, at: serverTimestamp() } };
                if (q.uid !== user.uid && !secondsToWait()) {
                  // Tell the asker. The notification needs a rate-limit stamp in the same write.
                  u[`rateLimit/${user.uid}`] = serverTimestamp();
                  u[`notifications/${q.uid}/${push(ref(db, `notifications/${q.uid}`)).key}`] = experienceNotification({
                    kind: 'qanswer', text: `${e?.name || 'The author'} answered your question on "${e?.title || 'an experience'}"`.slice(0, 200), eid: openId, ts: serverTimestamp(),
                  });
                }
                try { await update(ref(db), u); if (u[`rateLimit/${user.uid}`]) markSent(); }
                catch (e2) { setMsg(qMsg, dbErrorMessage(e2)); }
              },
            }, answerInput, h('button', { type: 'submit', class: 'btn-ghost' }, 'Answer'))
            : h('div', { class: 'small dim' }, 'Not answered yet.'),
        q.uid === user.uid || isModRole(role) ? h('button', {
          type: 'button', class: 'link',
          onclick: async () => {
            if (!await ask({ title: 'Delete this question?', confirmLabel: 'Delete', danger: true })) return;
            try { await remove(ref(db, `experienceQuestions/${openId}/${q.id}`)); } catch (e2) { setMsg(qMsg, dbErrorMessage(e2)); }
          },
        }, 'Delete') : null);
    }));
  }

  listView.append(...[
    h('p', { class: 'dim small' }, 'Real experiences from seniors, checked by moderators before they appear.'),
    canWrite ? h('button', { type: 'button', class: 'btn', onclick: () => formBox.classList.toggle('hidden') }, 'Share your experience') : null,
    formBox, msg, mineBox,
    h('div', { class: 'filterRow' }, h('label', { for: 'expSearch', class: 'sr-only' }, 'Search'), search, cat,
      h('label', { class: 'check small' }, onlyBm, ' Saved only')),
    listBox,
  ].filter(Boolean));
  root.replaceChildren(listView, detail);

  // Opened from a notification: "seniors:{experienceId}"
  function onNavigate(ev) {
    const { tab, parts } = ev.detail || {};
    if (tab === 'seniors' && parts[0]) openExp(parts[0]);
  }
  window.addEventListener('desklamp:navigate', onNavigate);

  return () => { unsubs.forEach((u) => u()); qUnsub?.(); window.removeEventListener('desklamp:navigate', onNavigate); };
}

/** Moderation sub-view: pending experiences. Mounted from moderation.js. */
export function mountExperienceQueue({ db, user }, box, say, logId, reviewUpdate) {
  box.replaceChildren(stateLine('Loading…'));
  return onValue(query(ref(db, 'experiences'), orderByChild('status'), equalTo('pending'), limitToLast(100)), (snap) => {
    const list = [];
    snap.forEach((c) => { const v = c.val(); if (typeof v?.body === 'string') list.push({ id: c.key, ...v }); });
    $('#modExpCount').textContent = list.length ? String(list.length) : '';
    if (!list.length) { box.replaceChildren(stateLine('No experiences waiting for approval.')); return; }
    box.replaceChildren(...list.map((e) => h('article', { class: 'modCard' },
      h('div', { class: 'meta' }, `${categoryLabel(e.category)} · by ${e.name} · class of ${e.gradYear} · ${when(e.createdAt)}`),
      h('h3', { class: 'expH3' }, e.title),
      h('blockquote', { class: 'modQuote' }, e.body),
      h('div', { class: 'modActions' },
        h('button', {
          type: 'button', class: 'btn',
          onclick: async () => {
            if (!await ask({ title: 'Publish this experience?', body: 'Everyone will be able to read it.', confirmLabel: 'Approve' })) return;
            try { await update(ref(db), reviewUpdate({ by: user.uid, eid: e.id, outcome: 'approved', logId: logId(), ts: serverTimestamp() })); say('Approved and published.', true); }
            catch (e2) { say(dbErrorMessage(e2)); }
          },
        }, 'Approve'),
        h('button', {
          type: 'button', class: 'btn-ghost',
          onclick: async () => {
            const a = await ask({ title: 'Reject this experience?', body: 'The author sees your note.', reason: true, reasonLabel: 'Note to the author', confirmLabel: 'Reject' });
            if (!a) return;
            try { await update(ref(db), reviewUpdate({ by: user.uid, eid: e.id, outcome: 'rejected', note: a.reason, logId: logId(), ts: serverTimestamp() })); say('Rejected. The author can see your note.', true); }
            catch (e2) { say(dbErrorMessage(e2)); }
          },
        }, 'Reject')))));
  }, (err) => box.replaceChildren(stateLine(dbErrorMessage(err), true)));
}
