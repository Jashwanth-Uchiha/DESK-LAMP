// Support tab: anonymous counselling (M3).
// Students open a request under a pseudonym; a counselor claims it and they chat privately.
// The rules keep the student's identity from counselors, and keep moderators and admins out entirely.

import {
  ref, query, orderByChild, limitToLast, onValue, push, update, set, serverTimestamp,
} from 'firebase/database';
import { $, h, setMsg, stateLine } from '../lib/dom.js';
import { ask } from '../lib/dialog.js';
import { dbErrorMessage } from '../lib/errors.js';
import { cleanText } from '../lib/validation.js';
import {
  makeAlias, sortSessions, requestUpdate, claimUpdate, STATUS_LABELS, LIMITS, HELPLINES,
} from '../lib/counselling.js';
import { markSent, secondsToWait } from './feed.js';

const when = (ms) => (typeof ms === 'number' ? new Date(ms).toLocaleString() : '');
const CAMPUS_HELP = (import.meta.env.VITE_CAMPUS_HELP || '').trim();

export function renderHelpCard(box, { open = false } = {}) {
  box.replaceChildren(h('details', { class: 'helpCard', open },
    h('summary', {}, 'Need help right now?'),
    h('p', { class: 'small' }, 'Desk Lamp counselling is not an emergency service. If you are in danger or thinking about harming yourself, contact one of these now:'),
    h('ul', { class: 'helpList' },
      ...HELPLINES.map((l) => h('li', {},
        h('b', {}, l.name), ': ', h('a', { href: `tel:${l.number}` }, l.number), h('span', { class: 'dim small' }, ` ${l.note}`))),
      CAMPUS_HELP ? h('li', {}, h('b', {}, 'Your college: '), CAMPUS_HELP) : null),
    h('p', { class: 'small dim' }, 'You can also tell a friend, a warden or a teacher you trust.')));
}

export function mountSupport({ db, user, profile, role, canPost }) {
  const body = $('#supportBody');
  renderHelpCard($('#helpCard'));
  if (!canPost) {
    body.replaceChildren(stateLine('Verify your email to use counselling.'));
    return () => {};
  }
  const isCounselor = role === 'counselor';
  const unsubs = [];
  let chatUnsub = null;
  let sessions = new Map();     // sid -> session (with id)
  let openSid = null;           // session shown in the chat view
  const sessionUnsubs = new Map();

  const msgLine = h('p', { class: 'form-msg', role: 'status', 'aria-live': 'polite' });
  const say = (t, ok) => setMsg(msgLine, t, ok);
  const listBox = h('div');
  const availBox = h('div');
  const chatBox = h('div', { class: 'hidden' });
  const mainBox = h('div');

  // ---------------- Available counselors (everyone) ----------------
  unsubs.push(onValue(ref(db, 'counselling/availability'), (snap) => {
    const list = [];
    snap.forEach((c) => { list.push({ uid: c.key, ...c.val() }); });
    const on = list.filter((a) => a.available);
    availBox.replaceChildren(
      h('h3', { class: 'subhead' }, 'Counselors'),
      on.length
        ? h('ul', { class: 'availList' }, ...on.map((a) => h('li', {}, h('span', { class: 'dot on', 'aria-hidden': 'true' }), a.displayName, a.note ? h('span', { class: 'dim small' }, ` · ${a.note}`) : null)))
        : stateLine('No counselor is marked available right now. You can still leave a request; it waits in the queue.'));
  }, () => availBox.replaceChildren()));

  // ---------------- Student view ----------------
  function studentView() {
    const topic = h('textarea', { id: 'cTopic', maxlength: String(LIMITS.topicMax), rows: '3', placeholder: 'A few words about what is on your mind. You can share more in the chat.' });
    const time = h('input', { id: 'cTime', maxlength: String(LIMITS.preferredTimeMax), placeholder: 'Optional: when suits you, e.g. weekday evenings' });
    const form = h('form', { class: 'stack' },
      h('label', { for: 'cTopic' }, 'What would you like to talk about?'), topic,
      h('label', { for: 'cTime' }, 'Preferred time'), time,
      h('button', { type: 'submit', class: 'btn' }, 'Request a counselor'));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const t = cleanText(topic.value, LIMITS.topicMax);
      if (t.error) { say(t.error); return; }
      const wait = secondsToWait();
      if (wait) { say(`Wait ${wait} s and try again.`); return; }
      const sid = push(ref(db, 'counselling/sessions')).key;
      const alias = makeAlias();
      try {
        await update(ref(db), requestUpdate({ uid: user.uid, sid, alias, topic: t.value, preferredTime: time.value.trim().slice(0, LIMITS.preferredTimeMax), ts: serverTimestamp() }));
        markSent();
        topic.value = ''; time.value = '';
        say(`Request sent. You are "${alias}" in this conversation.`, true);
      } catch (err) { say(dbErrorMessage(err, { denied: 'Could not send the request. Wait a few seconds and try again.' })); }
    });

    mainBox.replaceChildren(
      h('div', { class: 'notice' },
        h('b', {}, 'How this works. '),
        'Counselors see a random name, never your name or roll number, unless you choose to share it. ',
        'Only you and the counselor who takes your request can read the conversation. Moderators and admins cannot. ',
        'If a counselor is worried about your safety, they will point you to the help numbers above.'),
      availBox, form, msgLine, h('h3', { class: 'subhead' }, 'Your conversations'), listBox);

    // Follow each of my sessions (the index is private to me).
    unsubs.push(onValue(ref(db, `userData/${user.uid}/counselling`), (snap) => {
      const ids = new Set(Object.keys(snap.val() || {}));
      for (const [sid, un] of sessionUnsubs) if (!ids.has(sid)) { un(); sessionUnsubs.delete(sid); sessions.delete(sid); }
      for (const sid of ids) {
        if (sessionUnsubs.has(sid)) continue;
        sessionUnsubs.set(sid, onValue(ref(db, `counselling/sessions/${sid}`), (s) => {
          if (s.exists()) sessions.set(sid, { id: sid, ...s.val() }); else sessions.delete(sid);
          renderList();
          if (openSid === sid) renderChatHeader();
        }, () => {}));
      }
      renderList();
    }, (err) => listBox.replaceChildren(stateLine(dbErrorMessage(err), true))));
  }

  // ---------------- Counselor view ----------------
  function counselorView() {
    const avail = h('input', { type: 'checkbox', id: 'cAvail' });
    const note = h('input', { id: 'cNote', maxlength: String(LIMITS.noteMax), placeholder: 'Hours, e.g. Mon–Fri 4–6 pm' });
    const saveBtn = h('button', { type: 'submit', class: 'btn-ghost' }, 'Save');
    const availForm = h('form', { class: 'availForm' },
      h('label', { class: 'check' }, avail, ' I am available for new conversations'),
      h('label', { for: 'cNote', class: 'sr-only' }, 'Availability note'), note, saveBtn);
    availForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await set(ref(db, `counselling/availability/${user.uid}`), {
          displayName: profile.displayName, available: avail.checked, note: note.value.trim().slice(0, LIMITS.noteMax), updatedAt: serverTimestamp(),
        });
        say('Availability saved.', true);
      } catch (err) { say(dbErrorMessage(err)); }
    });
    unsubs.push(onValue(ref(db, `counselling/availability/${user.uid}`), (s) => {
      const v = s.val();
      if (v) { avail.checked = !!v.available; note.value = v.note || ''; }
    }, () => {}));

    mainBox.replaceChildren(
      h('div', { class: 'notice' },
        h('b', {}, 'Counselor view. '),
        'Students appear under a random name. You only see a conversation once you take it, and nobody else can read it. ',
        'If you believe a student is at risk, use "Flag urgent help" (they will see the help numbers) and follow your college\'s safeguarding procedure.'),
      availForm, msgLine, h('h3', { class: 'subhead' }, 'Requests and your conversations'), listBox);

    unsubs.push(onValue(query(ref(db, 'counselling/sessions'), orderByChild('createdAt'), limitToLast(200)), (snap) => {
      sessions = new Map();
      snap.forEach((c) => { sessions.set(c.key, { id: c.key, ...c.val() }); });
      renderList();
      if (openSid) renderChatHeader();
    }, (err) => listBox.replaceChildren(stateLine(dbErrorMessage(err, { denied: 'Only counselors can see the queue. Sign out and back in if your role just changed.' }), true))));
  }

  // ---------------- Shared list ----------------
  function renderList() {
    let list = sortSessions([...sessions.values()]);
    if (isCounselor) list = list.filter((s) => s.status === 'open' || s.counselorUid === user.uid);
    if (!list.length) {
      listBox.replaceChildren(stateLine(isCounselor ? 'No requests waiting.' : 'No conversations yet.'));
      return;
    }
    listBox.replaceChildren(...list.map((s) => {
      const canClaim = isCounselor && s.status === 'open';
      return h('article', { class: `sessionRow ${s.status}` },
        h('div', { class: 'grow' },
          h('div', {}, h('b', {}, s.alias), h('span', { class: `tag ${s.status}` }, STATUS_LABELS[s.status] || s.status),
            s.urgent ? h('span', { class: 'tag urgent' }, 'urgent') : null),
          h('div', { class: 'small sessionTopic' }, s.topic),
          h('div', { class: 'small dim' }, when(s.createdAt),
            s.preferredTime ? ` · prefers ${s.preferredTime}` : '',
            s.counselorName && !isCounselor ? ` · with ${s.counselorName}` : '',
            s.sharedName && isCounselor ? ` · shared name: ${s.sharedName}` : '')),
        canClaim
          ? h('button', {
            type: 'button', class: 'btn',
            onclick: async () => {
              try {
                await update(ref(db), claimUpdate({ sid: s.id, counselorUid: user.uid, counselorName: profile.displayName }));
                openChat(s.id);
              } catch (err) { say(dbErrorMessage(err, { denied: 'Another counselor took this request first.' })); }
            },
          }, 'Take request')
          : h('button', { type: 'button', class: 'btn-ghost', onclick: () => openChat(s.id) }, 'Open'));
    }));
  }

  // ---------------- Chat ----------------
  const chatHead = h('div', { class: 'chatHead' });
  const chatLog = h('div', { class: 'cLog', 'aria-live': 'polite', 'aria-label': 'Conversation' });
  const chatInput = h('textarea', { id: 'cInput', rows: '2', maxlength: String(LIMITS.messageMax), placeholder: 'Write a message…' });
  const chatForm = h('form', { class: 'postForm' }, h('label', { for: 'cInput', class: 'sr-only' }, 'Message'), chatInput, h('button', { type: 'submit', class: 'btn' }, 'Send'));
  const chatMsg = h('p', { class: 'form-msg', role: 'alert' });
  chatBox.append(chatHead, chatLog, chatForm, chatMsg);
  const me = isCounselor ? 'counselor' : 'student';

  chatForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const t = cleanText(chatInput.value, LIMITS.messageMax);
    if (t.error) { setMsg(chatMsg, t.error); return; }
    try {
      await push(ref(db, `counselling/messages/${openSid}`), { from: me, text: t.value, createdAt: serverTimestamp() });
      chatInput.value = ''; setMsg(chatMsg, '');
    } catch (err) { setMsg(chatMsg, dbErrorMessage(err, { denied: 'This conversation has ended.' })); }
  });

  function openChat(sid) {
    openSid = sid;
    chatUnsub?.();
    mainBox.classList.add('hidden');
    chatBox.classList.remove('hidden');
    chatLog.replaceChildren(stateLine('Loading…'));
    renderChatHeader();
    chatUnsub = onValue(query(ref(db, `counselling/messages/${sid}`), limitToLast(500)), (snap) => {
      const items = [];
      snap.forEach((c) => { items.push(c.val()); });
      const s = sessions.get(sid);
      if (!items.length) {
        chatLog.replaceChildren(stateLine(isCounselor ? 'No messages yet. Say hello.' : 'No messages yet. Add more detail while you wait, if you like.'));
        return;
      }
      chatLog.replaceChildren(...items.map((m) => h('div', { class: m.from === me ? 'cMsg mine' : 'cMsg' },
        h('div', { class: 'small dim' }, m.from === 'counselor' ? (s?.counselorName || 'Counselor') : (isCounselor ? (s?.sharedName || s?.alias || 'Student') : 'You'), ' · ', when(m.createdAt)),
        h('div', { class: 'cText' }, m.text))));
      chatLog.scrollTop = chatLog.scrollHeight;
    }, (err) => chatLog.replaceChildren(stateLine(dbErrorMessage(err), true)));
  }

  function closeChat() {
    chatUnsub?.(); chatUnsub = null; openSid = null;
    chatBox.classList.add('hidden');
    mainBox.classList.remove('hidden');
  }

  function renderChatHeader() {
    const s = sessions.get(openSid);
    if (!s) { chatHead.replaceChildren(h('button', { type: 'button', class: 'link', onclick: closeChat }, '← Back')); return; }
    const closed = s.status === 'closed';
    chatForm.querySelectorAll('textarea,button').forEach((el) => { el.disabled = closed; });
    const base = `counselling/sessions/${s.id}`;
    const btn = (label, fn, cls = 'btn-ghost') => h('button', { type: 'button', class: cls, onclick: fn }, label);
    const actions = [];
    if (!closed) {
      actions.push(btn('End conversation', async () => {
        if (!await ask({ title: 'End this conversation?', body: 'Neither of you can send messages after this. You can start a new request any time.', confirmLabel: 'End' })) return;
        try { await set(ref(db, `${base}/status`), 'closed'); } catch (err) { setMsg(chatMsg, dbErrorMessage(err)); }
      }));
      if (!isCounselor && !s.sharedName) {
        actions.push(btn('Share my name', async () => {
          if (!await ask({ title: 'Share your display name?', body: `The counselor will see "${profile.displayName}" instead of "${s.alias}". This can't be undone for this conversation.`, confirmLabel: 'Share' })) return;
          try { await set(ref(db, `${base}/sharedName`), profile.displayName); } catch (err) { setMsg(chatMsg, dbErrorMessage(err)); }
        }));
      }
      if (!s.urgent) {
        actions.push(btn(isCounselor ? 'Flag urgent help' : 'I need urgent help', async () => {
          if (isCounselor && !await ask({ title: 'Flag urgent help?', body: 'The student will see emergency help numbers at the top of this conversation. Follow your college\'s safeguarding procedure as well.', confirmLabel: 'Flag' })) return;
          try { await set(ref(db, `${base}/urgent`), { by: me, at: serverTimestamp() }); } catch (err) { setMsg(chatMsg, dbErrorMessage(err)); }
        }, 'btn-ghost warnBtn'));
      }
    }
    const urgentBox = h('div');
    if (s.urgent && !isCounselor) renderHelpCard(urgentBox, { open: true });
    chatHead.replaceChildren(...[
      btn('← Back', closeChat, 'link'),
      h('div', { class: 'chatTitle' },
        h('b', {}, isCounselor ? (s.sharedName || s.alias) : `You are "${s.alias}"`),
        h('span', { class: `tag ${s.status}` }, STATUS_LABELS[s.status] || s.status),
        s.urgent ? h('span', { class: 'tag urgent' }, 'urgent') : null),
      h('p', { class: 'small sessionTopic' }, s.topic),
      !isCounselor && s.counselorName ? h('p', { class: 'small dim' }, `Counselor: ${s.counselorName}`) : null,
      urgentBox,
      actions.length ? h('div', { class: 'modActions' }, ...actions) : null,
    ].filter(Boolean)); // native replaceChildren would print "null"
  }

  body.replaceChildren(mainBox, chatBox);
  if (isCounselor) counselorView(); else studentView();

  return () => {
    unsubs.forEach((u) => u());
    sessionUnsubs.forEach((u) => u());
    chatUnsub?.();
  };
}
