// Community tab (M5): branch/year spaces with doubts and answers, a resource library,
// events and announcements, and mentorship. Notifications live in notifications.js.

import {
  ref, query, orderByChild, limitToLast, onValue, push, update, set, remove, get, serverTimestamp,
} from 'firebase/database';
import { $, h, setMsg, stateLine, show } from '../lib/dom.js';
import { ask } from '../lib/dialog.js';
import { dbErrorMessage } from '../lib/errors.js';
import { cleanText } from '../lib/validation.js';
import {
  BRANCHES, YEARS, RESOURCE_KINDS, LIMITS, spaceId, spaceLabel, isSpaceId, validateUrl, matches, sortAnswers,
  upcomingEvents, doubtUpdate, answerUpdate, acceptUpdate, resourceUpdate, eventRecord, mentorRequestUpdate, mentorReplyUpdate,
} from '../lib/community.js';
import { markSent, secondsToWait } from './feed.js';
import { isModRole } from './itemActions.js';

const when = (ms) => (typeof ms === 'number' ? new Date(ms).toLocaleString() : '');
const day = (ms) => (typeof ms === 'number' ? new Date(ms).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }) : '');
const LAST_SPACE = 'desklamp-space';

export function mountCommunity({ db, user, profile, role, canPost }) {
  const root = $('#communityBody');
  if (!canPost) { root.replaceChildren(stateLine('Verify your email to join your branch and year community.')); return () => {}; }
  const mod = isModRole(role);
  const unsubs = [];
  let spaceUnsubs = [];
  const nKey = (uid) => push(ref(db, `notifications/${uid}`)).key;

  const msg = h('p', { class: 'form-msg', role: 'status', 'aria-live': 'polite' });
  const say = (t, ok) => setMsg(msg, t, ok);
  const guard = () => { const w = secondsToWait(); if (w) { say(`Wait ${w} s and try again.`); return false; } return true; };
  const run = async (fn, ok, denied) => {
    try { await fn(); markSent(); if (ok) say(ok, true); return true; } catch (e) { say(dbErrorMessage(e, { denied })); return false; }
  };

  // ---------- space picker ----------
  let space = localStorage.getItem(LAST_SPACE);
  if (!isSpaceId(space)) space = 'general';
  const branchSel = h('select', { id: 'spBranch', 'aria-label': 'Branch' },
    h('option', { value: 'general' }, 'General'), ...BRANCHES.map((b) => h('option', { value: b.id }, b.label)));
  const yearSel = h('select', { id: 'spYear', 'aria-label': 'Year' }, ...YEARS.map((y) => h('option', { value: String(y) }, `Year ${y}`)));
  const followBtn = h('button', { type: 'button', class: 'btn-ghost' });
  const chips = h('div', { class: 'tagRow chipRow' });
  let follows = {};
  function syncPicker() {
    const [b, y] = space === 'general' ? ['general', '1'] : space.split('-');
    branchSel.value = b; yearSel.value = y;
    yearSel.disabled = b === 'general';
    followBtn.textContent = follows[space] ? '★ Following' : '☆ Follow';
    followBtn.setAttribute('aria-pressed', String(!!follows[space]));
  }
  [branchSel, yearSel].forEach((s) => s.addEventListener('change', () => setSpace(spaceId(branchSel.value, yearSel.value))));
  followBtn.addEventListener('click', async () => {
    const r = ref(db, `userData/${user.uid}/spaces/${space}`);
    try { if (follows[space]) await remove(r); else await set(r, true); } catch (e) { say(dbErrorMessage(e)); }
  });
  unsubs.push(onValue(ref(db, `userData/${user.uid}/spaces`), (snap) => {
    follows = snap.val() || {};
    syncPicker();
    chips.replaceChildren(...Object.keys(follows).map((id) => h('button', {
      type: 'button', class: id === space ? 'chip on' : 'chip', onclick: () => setSpace(id),
    }, spaceLabel(id))));
  }, () => {}));

  // ---------- sub views ----------
  const views = ['doubts', 'resources', 'events', 'mentors'];
  const viewBoxes = Object.fromEntries(views.map((v) => [v, h('div', { class: v === 'doubts' ? '' : 'hidden' })]));
  const viewTabs = h('div', { class: 'subtabs', role: 'tablist', 'aria-label': 'Community view' },
    ...views.map((v, i) => h('button', {
      role: 'tab', 'aria-selected': String(i === 0), 'data-cview': v,
      onclick: (e) => selectView(v, e.currentTarget),
    }, { doubts: 'Doubts', resources: 'Resources', events: 'Events', mentors: 'Mentors' }[v])));
  function selectView(v) {
    viewTabs.querySelectorAll('[data-cview]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.cview === v)));
    views.forEach((x) => show(viewBoxes[x], x === v));
  }

  // ================= Doubts =================
  const dSearch = h('input', { class: 'filterInput', placeholder: 'Search doubts…', 'aria-label': 'Search doubts' });
  const dList = h('div');
  const dDetail = h('div', { class: 'hidden' });
  const dMain = h('div');
  let doubts = [];
  let openDid = null;
  let answersUnsub = null;
  const dTitle = h('input', { id: 'dTitle', maxlength: String(LIMITS.doubtTitleMax), placeholder: 'e.g. Why is heapify O(n)?' });
  const dSubject = h('input', { id: 'dSubject', maxlength: String(LIMITS.subjectMax), placeholder: 'Subject (optional)' });
  const dBody = h('textarea', { id: 'dBody', rows: '3', maxlength: String(LIMITS.doubtBodyMax), placeholder: 'Details (optional)' });
  const dForm = h('form', { class: 'stack hidden' },
    h('label', { for: 'dTitle' }, 'Your doubt'), dTitle, h('label', { for: 'dSubject', class: 'sr-only' }, 'Subject'), dSubject,
    h('label', { for: 'dBody', class: 'sr-only' }, 'Details'), dBody,
    h('button', { type: 'submit', class: 'btn' }, 'Post doubt'));
  dForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const t = dTitle.value.trim();
    if (t.length < LIMITS.doubtTitleMin) { say(`Write at least ${LIMITS.doubtTitleMin} characters.`); return; }
    if (!guard()) return;
    const key = push(ref(db, `spaces/${space}/doubts`)).key;
    if (await run(() => update(ref(db), doubtUpdate({ space, key, uid: user.uid, name: profile.displayName, title: t, body: dBody.value, subject: dSubject.value, ts: serverTimestamp() })), 'Posted.', 'Could not post. Wait a few seconds; muted accounts cannot post.')) {
      dForm.reset(); dForm.classList.add('hidden');
    }
  });
  dSearch.addEventListener('input', renderDoubts);
  dMain.append(
    h('div', { class: 'filterRow' }, dSearch, h('button', { type: 'button', class: 'btn', onclick: () => dForm.classList.toggle('hidden') }, 'Ask a doubt')),
    dForm, dList);
  viewBoxes.doubts.append(dMain, dDetail);

  function renderDoubts() {
    const list = doubts.filter((d) => matches(d, dSearch.value, ['title', 'body', 'subject', 'name'])).sort((a, b) => b.createdAt - a.createdAt);
    if (!doubts.length) { dList.replaceChildren(stateLine(`No doubts in ${spaceLabel(space)} yet. Ask the first one.`)); return; }
    if (!list.length) { dList.replaceChildren(stateLine('Nothing matches.')); return; }
    dList.replaceChildren(...list.map((d) => h('article', { class: 'expCard' },
      h('div', { class: 'expHead' },
        h('button', { type: 'button', class: 'expTitle', onclick: () => openDoubt(d.id) }, d.title),
        d.accepted ? h('span', { class: 'tag approved' }, '✓ solved') : null),
      h('div', { class: 'small dim' }, [d.subject, d.name, when(d.createdAt)].filter(Boolean).join(' · ')))));
  }

  const aInput = h('textarea', { id: 'aInput', rows: '3', maxlength: String(LIMITS.answerMax), placeholder: 'Write an answer…' });
  const aForm = h('form', { class: 'postForm' }, h('label', { for: 'aInput', class: 'sr-only' }, 'Answer'), aInput, h('button', { type: 'submit', class: 'btn' }, 'Answer'));
  const aList = h('div');
  const dHead = h('div');
  dDetail.append(dHead, h('h3', { class: 'subhead' }, 'Answers'), aList, aForm);
  let answers = [];
  aForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const t = cleanText(aInput.value, LIMITS.answerMax);
    if (t.error) { say(t.error); return; }
    if (!guard()) return;
    const doubt = doubts.find((d) => d.id === openDid);
    const key = push(ref(db, `doubtAnswers/${space}/${openDid}`)).key;
    if (await run(() => update(ref(db), answerUpdate({ space, did: openDid, key, uid: user.uid, name: profile.displayName, text: t.value, doubt, notifyKey: doubt ? nKey(doubt.uid) : null, ts: serverTimestamp() })), '', 'Could not post. Wait a few seconds; muted accounts cannot answer.')) aInput.value = '';
  });

  function openDoubt(did) {
    openDid = did;
    dMain.classList.add('hidden'); dDetail.classList.remove('hidden');
    renderDoubtHead();
    answersUnsub?.();
    aList.replaceChildren(stateLine('Loading…'));
    answersUnsub = onValue(ref(db, `doubtAnswers/${space}/${did}`), (snap) => {
      answers = [];
      snap.forEach((c) => { answers.push({ id: c.key, ...c.val() }); });
      renderAnswers();
    }, (err) => aList.replaceChildren(stateLine(dbErrorMessage(err), true)));
  }
  function closeDoubt() {
    answersUnsub?.(); answersUnsub = null; openDid = null;
    dDetail.classList.add('hidden'); dMain.classList.remove('hidden');
  }
  function renderDoubtHead() {
    const d = doubts.find((x) => x.id === openDid);
    if (!d) { dHead.replaceChildren(h('button', { type: 'button', class: 'link', onclick: closeDoubt }, '← Back'), stateLine('This doubt was deleted.')); return; }
    dHead.replaceChildren(...[
      h('button', { type: 'button', class: 'link', onclick: closeDoubt }, `← ${spaceLabel(space)}`),
      h('h2', { class: 'expH2' }, d.title),
      h('div', { class: 'small dim' }, [d.subject, d.name, when(d.createdAt)].filter(Boolean).join(' · ')),
      d.body ? h('div', { class: 'expBody' }, d.body) : null,
      d.uid === user.uid || mod ? h('button', {
        type: 'button', class: 'link',
        onclick: async () => {
          if (!await ask({ title: 'Delete this doubt?', confirmLabel: 'Delete', danger: true })) return;
          try { await remove(ref(db, `spaces/${space}/doubts/${d.id}`)); closeDoubt(); } catch (e) { say(dbErrorMessage(e)); }
        },
      }, 'Delete doubt') : null,
    ].filter(Boolean));
  }
  function renderAnswers() {
    const d = doubts.find((x) => x.id === openDid);
    if (!answers.length) { aList.replaceChildren(stateLine('No answers yet.')); return; }
    aList.replaceChildren(...sortAnswers(answers, d?.accepted).map((a) => {
      const voted = !!a.votes?.[user.uid];
      const count = Object.keys(a.votes || {}).length;
      return h('div', { class: d?.accepted === a.id ? 'qaRow acceptedAns' : 'qaRow' },
        h('div', { class: 'small dim' }, `${a.name} · ${when(a.createdAt)}`, d?.accepted === a.id ? h('span', { class: 'tag approved' }, '✓ accepted') : null),
        h('div', { class: 'qText' }, a.text),
        h('div', { class: 'modActions' }, ...[
          h('button', {
            type: 'button', class: 'liftMini', 'aria-pressed': String(voted), 'aria-label': voted ? 'Remove upvote' : 'Upvote',
            onclick: async () => {
              const r = ref(db, `doubtAnswers/${space}/${openDid}/${a.id}/votes/${user.uid}`);
              try { if (voted) await remove(r); else await set(r, true); } catch (e) { say(dbErrorMessage(e)); }
            },
          }, `▲ ${count}`),
          d && d.uid === user.uid && d.accepted !== a.id ? h('button', {
            type: 'button', class: 'btn-ghost',
            onclick: async () => {
              const notifyKey = secondsToWait() ? null : nKey(a.uid);
              await run(() => update(ref(db), acceptUpdate({ space, did: openDid, answer: a, doubt: d, uid: user.uid, notifyKey, ts: serverTimestamp() })), 'Marked as the accepted answer.');
            },
          }, 'Accept answer') : null,
          a.uid === user.uid || mod ? h('button', {
            type: 'button', class: 'link',
            onclick: async () => {
              if (!await ask({ title: 'Delete this answer?', confirmLabel: 'Delete', danger: true })) return;
              try { await remove(ref(db, `doubtAnswers/${space}/${openDid}/${a.id}`)); } catch (e) { say(dbErrorMessage(e)); }
            },
          }, 'Delete') : null,
        ].filter(Boolean)));
    }));
  }

  // ================= Resources =================
  const rSearch = h('input', { class: 'filterInput', placeholder: 'Search resources…', 'aria-label': 'Search resources' });
  const rList = h('div');
  let resources = [];
  const rTitle = h('input', { id: 'rTitle', maxlength: String(LIMITS.resourceTitleMax), placeholder: 'e.g. DBMS unit 3 notes' });
  const rUrl = h('input', { id: 'rUrl', type: 'url', maxlength: String(LIMITS.urlMax), placeholder: 'https://…' });
  const rKind = h('select', { id: 'rKind' }, ...RESOURCE_KINDS.map((k) => h('option', { value: k.id }, k.label)));
  const rSubject = h('input', { id: 'rSubject', maxlength: String(LIMITS.subjectMax), placeholder: 'Subject (optional)' });
  const rForm = h('form', { class: 'stack hidden' },
    h('p', { class: 'small dim' }, 'Share a link (Google Drive, YouTube, a website). Files are not uploaded to Desk Lamp.'),
    h('label', { for: 'rTitle' }, 'Title'), rTitle, h('label', { for: 'rUrl' }, 'Link'), rUrl,
    h('label', { for: 'rKind' }, 'Type'), rKind, h('label', { for: 'rSubject', class: 'sr-only' }, 'Subject'), rSubject,
    h('button', { type: 'submit', class: 'btn' }, 'Add resource'));
  rForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (rTitle.value.trim().length < 3) { say('Give it a title.'); return; }
    const { url, error } = validateUrl(rUrl.value);
    if (error) { say(error); return; }
    if (!guard()) return;
    const key = push(ref(db, `spaces/${space}/resources`)).key;
    if (await run(() => update(ref(db), resourceUpdate({ space, key, uid: user.uid, name: profile.displayName, title: rTitle.value, url, kind: rKind.value, subject: rSubject.value, ts: serverTimestamp() })), 'Added.')) {
      rForm.reset(); rForm.classList.add('hidden');
    }
  });
  rSearch.addEventListener('input', renderResources);
  viewBoxes.resources.append(
    h('div', { class: 'filterRow' }, rSearch, h('button', { type: 'button', class: 'btn', onclick: () => rForm.classList.toggle('hidden') }, 'Add resource')),
    rForm, rList);
  function renderResources() {
    const list = resources.filter((r) => matches(r, rSearch.value, ['title', 'subject', 'kind', 'name'])).sort((a, b) => b.createdAt - a.createdAt);
    if (!resources.length) { rList.replaceChildren(stateLine(`No resources in ${spaceLabel(space)} yet.`)); return; }
    if (!list.length) { rList.replaceChildren(stateLine('Nothing matches.')); return; }
    rList.replaceChildren(...list.map((r) => h('div', { class: 'modRow' },
      h('div', { class: 'grow' },
        h('a', { href: r.url, target: '_blank', rel: 'noopener noreferrer nofollow', class: 'resLink' }, r.title),
        h('span', { class: 'tag' }, RESOURCE_KINDS.find((k) => k.id === r.kind)?.label || r.kind),
        h('div', { class: 'small dim' }, [r.subject, r.name, new URL(r.url).hostname].filter(Boolean).join(' · '))),
      r.uid === user.uid || mod ? h('button', {
        type: 'button', class: 'link',
        onclick: async () => {
          if (!await ask({ title: 'Remove this resource?', confirmLabel: 'Remove', danger: true })) return;
          try { await remove(ref(db, `spaces/${space}/resources/${r.id}`)); } catch (e) { say(dbErrorMessage(e)); }
        },
      }, 'Remove') : null)));
  }

  // ================= Events =================
  const eList = h('div');
  let events = [];
  const canEvent = mod || role === 'senior';
  if (canEvent) {
    const eKind = h('select', { id: 'eKind' }, h('option', { value: 'event' }, 'Event'), mod ? h('option', { value: 'announcement' }, 'Announcement') : null);
    const eTitle = h('input', { id: 'eTitle', maxlength: String(LIMITS.eventTitleMax) });
    const eWhen = h('input', { id: 'eWhen', type: 'datetime-local' });
    const eLoc = h('input', { id: 'eLoc', maxlength: String(LIMITS.locationMax), placeholder: 'Where (optional)' });
    const eAud = h('select', { id: 'eAud' }, h('option', { value: 'all' }, 'Everyone'), h('option', { value: '__space' }, 'This space only'));
    const eDetails = h('textarea', { id: 'eDetails', rows: '3', maxlength: String(LIMITS.eventDetailsMax), placeholder: 'Details (optional)' });
    const eForm = h('form', { class: 'stack hidden' },
      h('label', { for: 'eKind' }, 'Type'), eKind, h('label', { for: 'eTitle' }, 'Title'), eTitle,
      h('label', { for: 'eWhen' }, 'When'), eWhen, h('label', { for: 'eLoc', class: 'sr-only' }, 'Where'), eLoc,
      h('label', { for: 'eAud' }, 'Who should see it'), eAud, h('label', { for: 'eDetails', class: 'sr-only' }, 'Details'), eDetails,
      h('button', { type: 'submit', class: 'btn' }, 'Publish'));
    eForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (eTitle.value.trim().length < 3) { say('Give it a title.'); return; }
      const startsAt = new Date(eWhen.value).getTime();
      if (!eWhen.value || Number.isNaN(startsAt)) { say('Pick a date and time.'); return; }
      const key = push(ref(db, 'events')).key;
      const rec = eventRecord({ uid: user.uid, name: profile.displayName, kind: eKind.value, title: eTitle.value, details: eDetails.value, location: eLoc.value, startsAt, audience: eAud.value === '__space' ? space : 'all', ts: serverTimestamp() });
      try { await set(ref(db, `events/${key}`), rec); eForm.reset(); eForm.classList.add('hidden'); say('Published.', true); }
      catch (err) { say(dbErrorMessage(err, { denied: 'Only seniors can post events, and only moderators can post announcements.' })); }
    });
    viewBoxes.events.append(h('button', { type: 'button', class: 'btn', onclick: () => eForm.classList.toggle('hidden') }, 'Add event'), eForm);
  }
  viewBoxes.events.append(eList);
  unsubs.push(onValue(query(ref(db, 'events'), orderByChild('startsAt'), limitToLast(200)), (snap) => {
    events = [];
    snap.forEach((c) => { const v = c.val(); if (typeof v?.startsAt === 'number') events.push({ id: c.key, ...v }); });
    renderEvents();
  }, (err) => eList.replaceChildren(stateLine(dbErrorMessage(err), true))));
  function renderEvents() {
    const now = Date.now();
    const list = upcomingEvents(events, { space, now });
    const ann = list.filter((e) => e.kind === 'announcement' && e.startsAt >= now - 7 * 86400e3);
    $('#announceBar').replaceChildren(...ann.slice(0, 2).map((a) => h('div', { class: 'banner' }, h('b', {}, 'Announcement: '), a.title, a.details ? h('span', { class: 'dim' }, ` · ${a.details.slice(0, 140)}`) : null)));
    show($('#announceBar'), ann.length > 0);
    if (!list.length) { eList.replaceChildren(stateLine('No upcoming events.')); return; }
    eList.replaceChildren(...list.map((e) => h('article', { class: e.startsAt < now ? 'eventRow past' : 'eventRow' },
      h('div', { class: 'eventDate' }, day(e.startsAt), h('div', { class: 'small dim' }, new Date(e.startsAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))),
      h('div', { class: 'grow' },
        h('div', {}, h('b', {}, e.title), e.kind === 'announcement' ? h('span', { class: 'tag urgent' }, 'announcement') : null,
          h('span', { class: 'tag' }, spaceLabel(e.audience))),
        e.location ? h('div', { class: 'small' }, `📍 ${e.location}`) : null,
        e.details ? h('div', { class: 'small expExcerpt' }, e.details) : null,
        h('div', { class: 'small dim' }, `Posted by ${e.name}`)),
      e.uid === user.uid || mod ? h('button', {
        type: 'button', class: 'link',
        onclick: async () => {
          if (!await ask({ title: 'Delete this event?', confirmLabel: 'Delete', danger: true })) return;
          try { await remove(ref(db, `events/${e.id}`)); } catch (err) { say(dbErrorMessage(err)); }
        },
      }, 'Delete') : null)));
  }

  // ================= Mentors =================
  const mList = h('div');
  const mMine = h('div');
  const mIncoming = h('div');
  let mentors = [];
  if (role === 'senior' || role === 'admin') {
    const subj = h('input', { id: 'mSubj', maxlength: String(LIMITS.mentorSubjectsMax), placeholder: 'What you can help with, e.g. DSA, DBMS, placements' });
    const avail = h('input', { type: 'checkbox', id: 'mAvail' });
    const mForm = h('form', { class: 'availForm' },
      h('label', { for: 'mSubj', class: 'sr-only' }, 'Subjects'), subj,
      h('label', { class: 'check' }, avail, ' Taking requests'),
      h('button', { type: 'submit', class: 'btn-ghost' }, 'Save'));
    mForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (subj.value.trim().length < 2) { say('Say what you can help with.'); return; }
      try {
        await set(ref(db, `mentors/${user.uid}`), { name: profile.displayName, subjects: subj.value.trim(), space, available: avail.checked, updatedAt: serverTimestamp() });
        say('Saved.', true);
      } catch (err) { say(dbErrorMessage(err)); }
    });
    unsubs.push(onValue(ref(db, `mentors/${user.uid}`), (s) => { const v = s.val(); if (v) { subj.value = v.subjects; avail.checked = !!v.available; } }, () => {}));
    viewBoxes.mentors.append(h('h3', { class: 'subhead' }, 'Be a mentor'), mForm, mIncoming);

    unsubs.push(onValue(ref(db, `mentorRequests/${user.uid}`), (snap) => {
      const reqs = [];
      snap.forEach((c) => { reqs.push({ id: c.key, ...c.val() }); });
      reqs.sort((a, b) => b.createdAt - a.createdAt);
      if (!reqs.length) { mIncoming.replaceChildren(); return; }
      mIncoming.replaceChildren(h('h3', { class: 'subhead' }, 'Requests to you'), ...reqs.map((r) => h('div', { class: 'qaRow' },
        h('div', { class: 'small dim' }, `${r.name} · ${when(r.createdAt)}`),
        h('div', { class: 'qText' }, r.message),
        r.response
          ? h('div', { class: 'small' }, `You ${r.response.outcome}${r.response.note ? `: ${r.response.note}` : ''}`)
          : h('div', { class: 'modActions' }, ...['accepted', 'declined'].map((outcome) => h('button', {
            type: 'button', class: outcome === 'accepted' ? 'btn' : 'btn-ghost',
            onclick: async () => {
              const a = await ask({
                title: outcome === 'accepted' ? `Accept ${r.name}?` : `Decline ${r.name}?`,
                body: outcome === 'accepted' ? 'Add how and when to meet. Only they will see it.' : 'You can add a short note.',
                reason: outcome === 'accepted', reasonLabel: 'How and when to meet', confirmLabel: outcome === 'accepted' ? 'Accept' : 'Decline',
              });
              if (!a) return;
              const notifyKey = secondsToWait() ? null : nKey(r.uid);
              await run(() => update(ref(db), mentorReplyUpdate({ mentorUid: user.uid, mentorName: profile.displayName, key: r.id, requesterUid: r.uid, outcome, replyNote: a.reason, notifyKey, ts: serverTimestamp() })), 'Sent.');
            },
          }, outcome === 'accepted' ? 'Accept' : 'Decline'))))));
    }, () => {}));
  }
  viewBoxes.mentors.append(h('h3', { class: 'subhead' }, 'Mentors'), mList, mMine);
  unsubs.push(onValue(ref(db, 'mentors'), (snap) => {
    mentors = [];
    snap.forEach((c) => { mentors.push({ uid: c.key, ...c.val() }); });
    const list = mentors.filter((m) => m.available && m.uid !== user.uid)
      .sort((a, b) => (b.space === space) - (a.space === space) || String(a.name).localeCompare(String(b.name)));
    if (!list.length) { mList.replaceChildren(stateLine('No mentors are taking requests right now.')); return; }
    mList.replaceChildren(...list.map((m) => h('div', { class: 'modRow' },
      h('div', { class: 'grow' }, h('b', {}, m.name), m.space ? h('span', { class: 'tag' }, spaceLabel(m.space)) : null,
        h('div', { class: 'small dim' }, m.subjects)),
      h('button', {
        type: 'button', class: 'btn-ghost',
        onclick: async () => {
          const a = await ask({ title: `Ask ${m.name} for mentoring`, body: 'Say what you need help with. They will reply here.', reason: true, reasonLabel: 'Your message', confirmLabel: 'Send request' });
          if (!a || !guard()) return;
          const key = push(ref(db, `mentorRequests/${m.uid}`)).key;
          await run(() => update(ref(db), mentorRequestUpdate({ mentorUid: m.uid, key, uid: user.uid, name: profile.displayName, message: a.reason.slice(0, LIMITS.mentorMessageMax), notifyKey: nKey(m.uid), ts: serverTimestamp() })), 'Request sent.', 'Could not send. Wait a few seconds and try again.');
        },
      }, 'Request'))));
  }, (err) => mList.replaceChildren(stateLine(dbErrorMessage(err), true))));

  // My sent requests (read one by one through my private index).
  const sent = new Map();
  unsubs.push(onValue(ref(db, `userData/${user.uid}/mentorRequests`), async (snap) => {
    const keys = Object.keys(snap.val() || {});
    await Promise.all(keys.map(async (k) => {
      const [mentorUid, rid] = k.split(':');
      try { const s = await get(ref(db, `mentorRequests/${mentorUid}/${rid}`)); if (s.exists()) sent.set(k, { mentorUid, ...s.val() }); } catch { /* removed */ }
    }));
    const list = [...sent.values()].sort((a, b) => b.createdAt - a.createdAt);
    mMine.replaceChildren(...(list.length ? [h('h3', { class: 'subhead' }, 'Your requests'), ...list.map((r) => {
      const mentorName = mentors.find((m) => m.uid === r.mentorUid)?.name || 'Mentor';
      return h('div', { class: 'qaRow' },
        h('div', { class: 'small dim' }, `To ${mentorName} · ${when(r.createdAt)}`),
        h('div', { class: 'qText' }, r.message),
        r.response
          ? h('div', { class: r.response.outcome === 'accepted' ? 'qAnswer' : 'small dim' }, `${r.response.outcome === 'accepted' ? 'Accepted' : 'Declined'}${r.response.note ? `: ${r.response.note}` : ''}`)
          : h('div', { class: 'small dim' }, 'Waiting for a reply.'));
    })] : []));
  }, () => {}));

  // ---------- loading a space ----------
  function setSpace(id) {
    if (!isSpaceId(id)) return;
    space = id;
    localStorage.setItem(LAST_SPACE, id);
    syncPicker();
    chips.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c.textContent === spaceLabel(id)));
    closeDoubt();
    spaceUnsubs.forEach((u) => u());
    dList.replaceChildren(stateLine('Loading…'));
    rList.replaceChildren(stateLine('Loading…'));
    spaceUnsubs = [
      onValue(query(ref(db, `spaces/${space}/doubts`), orderByChild('createdAt'), limitToLast(200)), (snap) => {
        doubts = [];
        snap.forEach((c) => { const v = c.val(); if (typeof v?.title === 'string') doubts.push({ id: c.key, ...v }); });
        renderDoubts();
        if (openDid) { renderDoubtHead(); renderAnswers(); }
      }, (err) => dList.replaceChildren(stateLine(dbErrorMessage(err), true))),
      onValue(query(ref(db, `spaces/${space}/resources`), orderByChild('createdAt'), limitToLast(200)), (snap) => {
        resources = [];
        snap.forEach((c) => { const v = c.val(); if (typeof v?.url === 'string') resources.push({ id: c.key, ...v }); });
        renderResources();
      }, (err) => rList.replaceChildren(stateLine(dbErrorMessage(err), true))),
    ];
    renderEvents();
  }

  root.replaceChildren(
    h('div', { class: 'spaceBar' },
      h('span', { class: 'small dim' }, 'Space:'), branchSel, yearSel, followBtn),
    chips, msg, viewTabs, ...views.map((v) => viewBoxes[v]));
  setSpace(space);

  // Opened from a notification: "community:cse-2:doubtId" or "community:mentors".
  function onNavigate(e) {
    const { tab, parts } = e.detail || {};
    if (tab !== 'community') return;
    if (parts[0] === 'mentors') { selectView('mentors'); return; }
    if (isSpaceId(parts[0])) {
      selectView('doubts');
      if (parts[0] !== space) setSpace(parts[0]);
      if (parts[1]) openDoubt(parts[1]);
    }
  }
  window.addEventListener('desklamp:navigate', onNavigate);

  return () => {
    unsubs.forEach((u) => u()); spaceUnsubs.forEach((u) => u()); answersUnsub?.();
    window.removeEventListener('desklamp:navigate', onNavigate);
  };
}
