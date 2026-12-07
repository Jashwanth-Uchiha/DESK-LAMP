// Moderation tab (moderators and admins) and its admin-only views.
// The browser only decides what to SHOW; database.rules.json decides what is allowed.

import {
  ref, query, orderByChild, limitToLast, onValue, get, push, update, serverTimestamp,
} from 'firebase/database';
import { $, $$, h, show, setMsg, stateLine } from '../lib/dom.js';
import { ask } from '../lib/dialog.js';
import { dbErrorMessage } from '../lib/errors.js';
import { ROLES } from '../lib/validation.js';
import {
  ACTION_LABELS, feedTarget, hideUpdate, deleteUpdate, restrictUpdate, liftUpdate, roleUpdate,
  resolveUpdate, untilFor, isRestrictionActive, summarize,
} from '../lib/moderation.js';
import { isModRole } from './itemActions.js';
import { mountExperienceQueue } from './seniors.js';
import { reviewUpdate } from '../lib/experiences.js';
import { toItem } from './feed.js';
import {
  scanItems, flagId, flagRecord, flagsFromImport, describeReasons, flagResolveUpdate,
} from '../lib/spam.js';

const when = (ms) => (typeof ms === 'number' ? new Date(ms).toLocaleString() : '');

export function mountModeration({ db, user, role }) {
  const navBtn = $('#navModeration');
  const isAdmin = role === 'admin';
  if (!isModRole(role)) { show(navBtn, false); return () => {}; }
  show(navBtn, true);
  $$('[data-modview].admin-only').forEach((b) => show(b, isAdmin));

  const msg = $('#modMsg');
  const say = (t, ok) => setMsg(msg, t, ok);
  const logId = () => push(ref(db, 'auditLog')).key;
  const ts = () => serverTimestamp();

  // --- display-name cache (single public-profile reads; admins also get names from /users) ---
  const names = new Map();
  const nameNodes = new Map(); // uid -> [text nodes waiting for the name]
  function nameOf(uid) {
    const node = document.createTextNode(names.get(uid) || uid?.slice(0, 8) || '?');
    if (!uid || names.has(uid)) return node;
    if (!nameNodes.has(uid)) {
      nameNodes.set(uid, []);
      get(ref(db, `publicProfiles/${uid}/displayName`))
        .then((s) => { if (s.exists()) setName(uid, s.val()); })
        .catch(() => { /* keep the short id */ });
    }
    nameNodes.get(uid).push(node);
    return node;
  }
  function setName(uid, name) {
    names.set(uid, name);
    (nameNodes.get(uid) || []).forEach((n) => { n.textContent = name; });
  }

  const state = { flags: [], suspended: {}, muted: {}, log: [], users: {}, roles: {} };
  const unsubs = [];
  const listen = (q, onData, box) => unsubs.push(onValue(q, onData, (err) => {
    box.replaceChildren(stateLine(dbErrorMessage(err, { denied: "You don't have access to this. Sign out and back in if your role just changed." }), true));
  }));

  async function act(updates, okText, denied) {
    try { await update(ref(db), updates); say(okText, true); return true; }
    catch (e) { say(dbErrorMessage(e, { denied })); return false; }
  }

  // ---------------- Reports ----------------
  const reportBox = $('#modReports');
  const showResolved = $('#modShowResolved');
  reportBox.replaceChildren(stateLine('Loading reports…'));
  listen(query(ref(db, 'reports'), orderByChild('createdAt'), limitToLast(100)), (snap) => {
    const list = [];
    snap.forEach((c) => { list.push({ id: c.key, ...c.val() }); });
    state.reports = list.reverse();
    renderReports();
    renderOverview();
  }, reportBox);
  showResolved.addEventListener('change', renderReports);

  function renderReports() {
    const list = state.reports.filter((r) => showResolved.checked || !r.resolution);
    const open = state.reports.filter((r) => !r.resolution).length;
    $('#modReportCount').textContent = open ? String(open) : '';
    if (!list.length) { reportBox.replaceChildren(stateLine(showResolved.checked ? 'No reports yet.' : 'No open reports.')); return; }
    reportBox.replaceChildren(...list.map(reportCard));
  }

  function reportCard(r) {
    const target = feedTarget(r.kind, r.targetId);
    const resolveWith = (note) => resolveUpdate({ by: user.uid, reportId: r.id, outcome: 'actioned', logId: logId(), ts: ts(), note });
    const btn = (label, fn, cls = 'btn-ghost') => h('button', { type: 'button', class: cls, onclick: fn }, label);
    const actions = r.resolution ? null : h('div', { class: 'modActions' },
      btn('Hide', async () => {
        if (!await ask({ title: 'Hide this item?', body: r.text, confirmLabel: 'Hide' })) return;
        await act({ ...hideUpdate({ by: user.uid, target, logId: logId(), ts: ts(), note: r.reason }), ...resolveWith('hidden') },
          'Hidden and report closed.', 'Could not hide it. It may already be deleted; dismiss the report instead.');
      }),
      btn('Delete', async () => {
        if (!await ask({ title: 'Delete this item?', body: 'This cannot be undone. The report keeps a copy of the text.', confirmLabel: 'Delete', danger: true })) return;
        await act({ ...deleteUpdate({ by: user.uid, target, logId: logId(), ts: ts(), note: r.reason }), ...resolveWith('deleted') },
          'Deleted and report closed.');
      }),
      ...[['muted', 'Mute author'], ['suspended', 'Suspend author']].map(([kind, label]) => btn(label, async () => {
        const a = await ask({ title: `${label}?`, reason: true, duration: true, confirmLabel: label.split(' ')[0], danger: true });
        if (!a) return;
        await act({
          ...restrictUpdate({ by: user.uid, kind, uid: r.targetUid, reason: a.reason, until: untilFor(a.duration), logId: logId(), ts: ts() }),
          ...resolveWith(kind),
        }, `Author ${kind} and report closed.`, "You can't restrict moderators or admins.");
      })),
      btn('Dismiss', async () => {
        const a = await ask({ title: 'Dismiss this report?', body: 'Nothing happens to the item or its author.', reason: true, reasonLabel: 'Note (why no action)', confirmLabel: 'Dismiss' });
        if (!a) return;
        await act(resolveUpdate({ by: user.uid, reportId: r.id, outcome: 'dismissed', logId: logId(), ts: ts(), note: a.reason }), 'Report dismissed.');
      }));

    return h('article', { class: r.resolution ? 'modCard resolved' : 'modCard' },
      h('div', { class: 'meta' },
        `${r.kind === 'chat' ? 'Chat message' : 'Post'} by `, nameOf(r.targetUid),
        ' · reported by ', nameOf(r.by), ` · ${when(r.createdAt)}`),
      h('blockquote', { class: 'modQuote' }, r.text),
      h('p', { class: 'small' }, h('b', {}, 'Reason: '), r.reason),
      r.resolution
        ? h('p', { class: 'small dim' }, `${r.resolution.outcome === 'dismissed' ? 'Dismissed' : 'Actioned'} by `, nameOf(r.resolution.by), ` · ${when(r.resolution.at)}`)
        : actions);
  }

  // ---------------- Spam and duplicate flags (M7) ----------------
  const flagBox = $('#modFlags');
  const showReviewed = $('#modShowReviewed');
  const scanBtn = $('#modScan');
  const importInput = $('#modImport');
  const recentItems = new Map(); // flagId -> item, used to show the earlier copy of a duplicate
  let loadedRecent = false;
  flagBox.replaceChildren(stateLine('Loading flags…'));
  listen(query(ref(db, 'autoFlags'), orderByChild('createdAt'), limitToLast(200)), (snap) => {
    const list = [];
    snap.forEach((c) => { list.push({ id: c.key, ...c.val() }); });
    state.flags = list.reverse();
    renderFlags();
    // Show the earlier copy next to "duplicate" flags. One load of the recent feeds is enough.
    if (!loadedRecent && state.flags.some((f) => f.matchId && !f.resolution)) {
      loadedRecent = true;
      loadRecent().then(renderFlags).catch(() => { /* the flag still shows without it */ });
    }
  }, flagBox);
  showReviewed.addEventListener('change', renderFlags);

  function renderFlags() {
    const open = state.flags.filter((f) => !f.resolution).length;
    $('#modFlagCount').textContent = open ? String(open) : '';
    const list = state.flags.filter((f) => showReviewed.checked || !f.resolution);
    if (!list.length) {
      flagBox.replaceChildren(stateLine(showReviewed.checked ? 'Nothing has been flagged yet.' : 'Nothing waiting for review. Use "Scan recent" to check the latest messages and posts.'));
      return;
    }
    flagBox.replaceChildren(...list.map(flagCard));
  }

  function flagCard(f) {
    const target = feedTarget(f.kind, f.targetId);
    const resolve = (outcome, note) => flagResolveUpdate({ by: user.uid, fid: f.id, outcome, logId: logId(), ts: ts(), note });
    const btn = (label, fn, cls = 'btn-ghost') => h('button', { type: 'button', class: cls, onclick: fn }, label);
    const match = f.matchId ? recentItems.get(flagId(f.kind, f.matchId)) : null;
    const actions = f.resolution ? null : h('div', { class: 'modActions' },
      btn('Looks fine', async () => {
        await act(resolve('dismissed', 'not spam'), 'Marked as fine. Nothing changed for the author.');
      }),
      btn('Hide', async () => {
        if (!await ask({ title: 'Hide this item?', body: f.text, confirmLabel: 'Hide' })) return;
        await act({ ...hideUpdate({ by: user.uid, target, logId: logId(), ts: ts(), note: describeReasons(f.reasons) }), ...resolve('actioned', 'hidden') },
          'Hidden and flag closed.', 'Could not hide it. It may already be deleted; choose "Looks fine" to close the flag.');
      }),
      btn('Delete', async () => {
        if (!await ask({ title: 'Delete this item?', body: 'This cannot be undone. The flag keeps a copy of the text.', confirmLabel: 'Delete', danger: true })) return;
        await act({ ...deleteUpdate({ by: user.uid, target, logId: logId(), ts: ts(), note: describeReasons(f.reasons) }), ...resolve('actioned', 'deleted') },
          'Deleted and flag closed.');
      }),
      btn('Mute author', async () => {
        const a = await ask({ title: 'Mute author?', reason: true, duration: true, confirmLabel: 'Mute', danger: true });
        if (!a) return;
        await act({
          ...restrictUpdate({ by: user.uid, kind: 'muted', uid: f.targetUid, reason: a.reason, until: untilFor(a.duration), logId: logId(), ts: ts() }),
          ...resolve('actioned', 'muted'),
        }, 'Author muted and flag closed.', "You can't restrict moderators or admins.");
      }));
    const source = { author: 'when posted', scan: 'by a scan', model: 'by the spam model' }[f.source] || f.source;
    return h('article', { class: f.resolution ? 'modCard resolved' : 'modCard' },
      h('div', { class: 'meta' },
        `${f.kind === 'chat' ? 'Chat message' : 'Post'} by `, nameOf(f.targetUid), ` · flagged ${source} · ${when(f.createdAt)}`,
        h('span', { class: f.score >= 80 ? 'scoreTag high' : 'scoreTag', title: 'Spam score, 0 to 100' }, `score ${f.score}`)),
      h('blockquote', { class: 'modQuote' }, f.text),
      h('p', { class: 'small' }, h('b', {}, 'Why: '), describeReasons(f.reasons)),
      match ? h('blockquote', { class: 'modQuote match' }, 'Earlier: ', match.text) : null,
      f.resolution
        ? h('p', { class: 'small dim' }, `${f.resolution.outcome === 'dismissed' ? 'Marked fine' : 'Actioned'} by `, nameOf(f.resolution.by), ` · ${when(f.resolution.at)}`)
        : actions);
  }

  /** Newest chat messages and posts (the most the rules let anyone read at once). */
  async function loadRecent() {
    const out = [];
    for (const [kind, path] of [['chat', 'rooms/general/messages'], ['post', 'posts']]) {
      const snap = await get(query(ref(db, path), orderByChild('createdAt'), limitToLast(200)));
      const list = [];
      snap.forEach((c) => { list.push({ ...toItem(c.key, c.val()), kind }); });
      list.forEach((i) => recentItems.set(flagId(kind, i.id), i));
      out.push({ kind, list });
    }
    return out;
  }

  async function writeFlags(found, source) {
    let written = 0;
    for (const { kind, item, assessment } of found) {
      const fid = flagId(kind, item.id);
      try {
        await update(ref(db), {
          [`autoFlags/${fid}`]: flagRecord({ kind, targetId: item.id, targetUid: item.uid, text: item.text, assessment, source, by: user.uid, ts: ts() }),
        });
        written += 1;
      } catch { /* already flagged, or changed meanwhile */ }
    }
    return written;
  }

  async function withBusy(el, fn) {
    el.disabled = true;
    try { await fn(); } catch (e) { say(dbErrorMessage(e)); } finally { el.disabled = false; }
  }

  const onScan = () => withBusy(scanBtn, async () => {
    say('Scanning the latest 200 messages and 200 posts…', true);
    const already = new Set(state.flags.map((f) => f.id));
    const found = [];
    for (const { kind, list } of await loadRecent()) {
      const skip = new Set([...already].filter((id) => id.startsWith(`${kind}_`)).map((id) => id.slice(kind.length + 1)));
      scanItems(list, skip).forEach((r) => found.push({ kind, ...r }));
    }
    const n = await writeFlags(found, 'scan');
    say(n ? `Scan done: ${n} new item${n === 1 ? '' : 's'} flagged for review.` : 'Scan done: nothing new looks like spam or a repeat.', true);
    renderFlags();
  });
  scanBtn.addEventListener('click', onScan);

  const onImport = () => withBusy(importInput, async () => {
    const file = importInput.files?.[0];
    importInput.value = '';
    if (!file) return;
    if (file.size > 2e6) { say('That file is too big. Expected the flags.json written by ml/scan.py.'); return; }
    const flags = flagsFromImport(await file.text());
    if (!flags.length) { say('No usable flags in that file. Expected {"flags": [{"kind", "targetId", "score"}]} from ml/scan.py.'); return; }
    await loadRecent();
    const already = new Set(state.flags.map((f) => f.id));
    const found = [];
    let missing = 0;
    let known = 0;
    for (const f of flags) {
      const fid = flagId(f.kind, f.targetId);
      const item = recentItems.get(fid);
      if (!item) missing += 1;
      else if (already.has(fid) || item.hidden) known += 1;
      else found.push({ kind: f.kind, item, assessment: f.assessment });
    }
    const n = await writeFlags(found, 'model');
    say(`Imported ${n} new flag${n === 1 ? '' : 's'}.`
      + `${known ? ` ${known} already flagged or hidden.` : ''}`
      + `${missing ? ` ${missing} skipped: deleted, or older than the latest 200.` : ''}`, true);
    renderFlags();
  });
  importInput.addEventListener('change', onImport);

  // ---------------- Senior experiences awaiting approval ----------------
  unsubs.push(mountExperienceQueue({ db, user }, $('#modExperiences'), say, logId, reviewUpdate));

  // ---------------- Restrictions ----------------
  const restrictBox = $('#modRestrictions');
  restrictBox.replaceChildren(stateLine('Loading…'));
  for (const kind of ['suspended', 'muted']) {
    listen(ref(db, `moderation/${kind}`), (snap) => {
      state[kind] = snap.val() || {};
      renderRestrictions();
      renderOverview();
      if (isAdmin) renderUsers();
    }, restrictBox);
  }

  function renderRestrictions() {
    const rows = [];
    for (const kind of ['suspended', 'muted']) {
      for (const [uid, rec] of Object.entries(state[kind])) rows.push({ kind, uid, ...rec });
    }
    rows.sort((a, b) => (b.at || 0) - (a.at || 0));
    if (!rows.length) { restrictBox.replaceChildren(stateLine('Nobody is suspended or muted.')); return; }
    restrictBox.replaceChildren(...rows.map((r) => {
      const active = isRestrictionActive(r);
      return h('div', { class: 'modRow' },
        h('div', { class: 'grow' },
          h('div', {}, nameOf(r.uid), h('span', { class: `tag ${r.kind}` }, r.kind), active ? null : h('span', { class: 'tag' }, 'expired')),
          h('div', { class: 'small dim' }, `${r.reason} · by `, nameOf(r.by), ` · ${when(r.at)} · `,
            typeof r.until === 'number' ? `ends ${when(r.until)}` : 'no end date')),
        h('button', {
          type: 'button', class: 'btn-ghost',
          onclick: async () => {
            const a = await ask({ title: `Lift this ${r.kind === 'muted' ? 'mute' : 'suspension'}?`, confirmLabel: 'Lift' });
            if (!a) return;
            await act(liftUpdate({ by: user.uid, kind: r.kind, uid: r.uid, logId: logId(), ts: ts() }), 'Lifted.', "You can't change restrictions on moderators or admins.");
          },
        }, 'Lift'));
    }));
  }

  // ---------------- Audit log ----------------
  const logBox = $('#modLog');
  logBox.replaceChildren(stateLine('Loading…'));
  listen(query(ref(db, 'auditLog'), orderByChild('at'), limitToLast(100)), (snap) => {
    const list = [];
    snap.forEach((c) => { list.push({ id: c.key, ...c.val() }); });
    state.log = list.reverse();
    renderOverview();
    if (!state.log.length) { logBox.replaceChildren(stateLine('No moderator actions yet.')); return; }
    logBox.replaceChildren(...state.log.map((e) => {
      const isUser = typeof e.target === 'string' && e.target.startsWith('user/');
      return h('div', { class: 'logRow' },
        h('span', { class: 'dim small' }, when(e.at)), ' ',
        nameOf(e.by), ` ${(ACTION_LABELS[e.action] || e.action).toLowerCase()} `,
        isUser ? nameOf(e.target.slice(5)) : h('span', { class: 'mono small' }, e.target),
        e.note ? h('span', { class: 'dim' }, ` · ${e.note}`) : null);
    }));
  }, logBox);

  // ---------------- Admin: users and roles ----------------
  const usersBox = $('#modUsers');
  const userFilter = $('#modUserFilter');
  if (isAdmin) {
    usersBox.replaceChildren(stateLine('Loading users…'));
    listen(ref(db, 'users'), (snap) => {
      state.users = snap.val() || {};
      for (const [uid, u] of Object.entries(state.users)) if (u?.displayName) setName(uid, u.displayName);
      renderUsers(); renderOverview();
    }, usersBox);
    listen(ref(db, 'roles'), (snap) => { state.roles = snap.val() || {}; renderUsers(); renderOverview(); }, usersBox);
    userFilter.addEventListener('input', renderUsers);
  }

  function renderUsers() {
    if (!isAdmin) return;
    const f = userFilter.value.trim().toLowerCase();
    const rows = Object.entries(state.users)
      .filter(([, u]) => !f || `${u.displayName} ${u.rollNumber}`.toLowerCase().includes(f))
      .sort(([, a], [, b]) => String(a.displayName).localeCompare(String(b.displayName)));
    if (!rows.length) { usersBox.replaceChildren(stateLine(f ? 'No users match.' : 'No users yet.')); return; }
    usersBox.replaceChildren(h('table', { class: 'userTable' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Name'), h('th', {}, 'Roll number'), h('th', {}, 'Joined'), h('th', {}, 'Role'), h('th', {}, 'Status'))),
      h('tbody', {}, ...rows.map(([uid, u]) => {
        const current = state.roles[uid] || 'student';
        const status = ['suspended', 'muted'].filter((k) => isRestrictionActive(state[k][uid])).join(', ') || 'active';
        const select = h('select', {
          'aria-label': `Role for ${u.displayName}`, disabled: uid === user.uid,
          onchange: async (e) => {
            const next = e.target.value;
            const a = await ask({
              title: `Make ${u.displayName} a ${next}?`,
              body: next === 'admin' ? 'Admins can change everyone\'s roles, including yours.' : `They are a ${current} now.`,
              confirmLabel: 'Change role',
            });
            if (!a || !await act(roleUpdate({ by: user.uid, uid, role: next, logId: logId(), ts: ts() }), `${u.displayName} is now a ${next}.`)) {
              e.target.value = current;
            }
          },
        }, ...ROLES.map((r) => h('option', { value: r, selected: r === current }, r)));
        return h('tr', {},
          h('td', {}, u.displayName), h('td', { class: 'mono' }, u.rollNumber), h('td', { class: 'small dim' }, when(u.createdAt)),
          h('td', {}, select), h('td', { class: status === 'active' ? 'small dim' : 'small warnText' }, status));
      }))));
  }

  // ---------------- Admin: overview ----------------
  const overviewBox = $('#modOverview');
  function renderOverview() {
    if (!isAdmin) return;
    const s = summarize(state);
    const tile = (n, label) => h('div', { class: 'statTile' }, h('div', { class: 'statNum' }, String(n)), h('div', { class: 'small dim' }, label));
    overviewBox.replaceChildren(
      h('div', { class: 'statGrid' },
        tile(s.users, 'accounts'),
        tile(s.openReports, 'open reports'),
        tile(s.suspended, 'suspended now'),
        tile(s.muted, 'muted now'),
        tile(s.actionsThisWeek, 'moderator actions in 7 days')),
      h('p', { class: 'small dim' }, 'By role: ', Object.entries(s.roles).map(([r, n]) => `${n} ${r}`).join(' · ')));
  }

  return () => { unsubs.forEach((u) => u()); showResolved.removeEventListener('change', renderReports); showReviewed.removeEventListener('change', renderFlags); scanBtn.removeEventListener('click', onScan); importInput.removeEventListener('change', onImport); userFilter.removeEventListener('input', renderUsers); show(navBtn, false); };
}
