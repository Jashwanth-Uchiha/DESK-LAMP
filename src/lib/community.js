// Pure helpers for the academic community (M5): spaces, doubts, resources, events, mentors, notifications.

/** Edit this list to match your college's branches. Ids: 2–10 lowercase letters. */
export const BRANCHES = Object.freeze([
  { id: 'cse', label: 'CSE' }, { id: 'it', label: 'IT' }, { id: 'ece', label: 'ECE' }, { id: 'eee', label: 'EEE' },
  { id: 'mech', label: 'Mechanical' }, { id: 'civil', label: 'Civil' }, { id: 'chem', label: 'Chemical' }, { id: 'aiml', label: 'AI & ML' },
]);
export const YEARS = Object.freeze([1, 2, 3, 4]);
export const RESOURCE_KINDS = Object.freeze([
  { id: 'notes', label: 'Notes' }, { id: 'paper', label: 'Past paper' }, { id: 'video', label: 'Video' }, { id: 'book', label: 'Book' }, { id: 'link', label: 'Link' },
]);
export const LIMITS = Object.freeze({ doubtTitleMin: 5, doubtTitleMax: 150, doubtBodyMax: 4000, answerMax: 4000, subjectMax: 60, resourceTitleMax: 150, urlMax: 500, eventTitleMax: 150, eventDetailsMax: 2000, locationMax: 120, mentorSubjectsMax: 200, mentorMessageMax: 500 });

const SPACE_RE = /^([a-z]{2,10}-[1-5]|general)$/;
export const isSpaceId = (id) => SPACE_RE.test(String(id));
export const spaceId = (branch, year) => (branch === 'general' ? 'general' : `${branch}-${year}`);
export function spaceLabel(id) {
  if (id === 'general') return 'General (everyone)';
  if (id === 'all') return 'Everyone';
  const [b, y] = String(id).split('-');
  const label = BRANCHES.find((x) => x.id === b)?.label || b.toUpperCase();
  return `${label} · Year ${y}`;
}

/** Only plain https links, so a resource can never run script or point at a local file. */
export function validateUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return { url: s, error: 'Paste a link.' };
  if (s.length > LIMITS.urlMax) return { url: s, error: 'That link is too long.' };
  let u;
  try { u = new URL(s); } catch { return { url: s, error: 'That doesn\'t look like a link.' }; }
  if (u.protocol !== 'https:') return { url: s, error: 'Use an https:// link.' };
  if (/[\s<>"]/.test(s)) return { url: s, error: 'That link has characters that are not allowed.' };
  return { url: s, error: null };
}

/** All words must appear somewhere in the given fields. */
export function matches(item, q, fields) {
  const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = fields.map((f) => String(item[f] ?? '')).join(' ').toLowerCase();
  return words.every((w) => hay.includes(w));
}

/** Accepted answer first, then most votes, then oldest. */
export function sortAnswers(answers, acceptedId) {
  const votes = (a) => Object.keys(a.votes || {}).length;
  return [...answers].sort((a, b) => (b.id === acceptedId) - (a.id === acceptedId) || votes(b) - votes(a) || (a.createdAt || 0) - (b.createdAt || 0));
}

/** Upcoming first (soonest), then the last 7 days of past ones. Filters by audience. */
export function upcomingEvents(list, { space, now = Date.now() } = {}) {
  const weekAgo = now - 7 * 86400e3;
  return list
    .filter((e) => e.audience === 'all' || e.audience === space)
    .filter((e) => e.startsAt >= weekAgo)
    .sort((a, b) => (a.startsAt < now) - (b.startsAt < now) || (a.startsAt >= now ? a.startsAt - b.startsAt : b.startsAt - a.startsAt));
}

const note = (kind, text, link, ts) => ({ kind, text: String(text).slice(0, 200), link, createdAt: ts });

export function doubtUpdate({ space, key, uid, name, title, body, subject, ts }) {
  const rec = { uid, name, title: title.trim(), body: (body || '').trim(), createdAt: ts };
  if (subject && subject.trim()) rec.subject = subject.trim().slice(0, LIMITS.subjectMax);
  return { [`spaces/${space}/doubts/${key}`]: rec, [`rateLimit/${uid}`]: ts };
}

/** An answer, plus a notification to the asker when it isn't their own doubt. */
export function answerUpdate({ space, did, key, uid, name, text, doubt, notifyKey, ts }) {
  const u = {
    [`doubtAnswers/${space}/${did}/${key}`]: { uid, name, text, createdAt: ts },
    [`rateLimit/${uid}`]: ts,
  };
  if (doubt && doubt.uid && doubt.uid !== uid) {
    u[`notifications/${doubt.uid}/${notifyKey}`] = note('answer', `${name} answered "${doubt.title}"`, `community:${space}:${did}`, ts);
  }
  return u;
}

export function acceptUpdate({ space, did, answer, doubt, uid, notifyKey, ts }) {
  const u = { [`spaces/${space}/doubts/${did}/accepted`]: answer.id };
  // The notification is best-effort: it needs a rate-limit stamp, so it's left out (notifyKey null) when that would fail.
  if (answer.uid !== uid && notifyKey) {
    u[`rateLimit/${uid}`] = ts;
    u[`notifications/${answer.uid}/${notifyKey}`] = note('accepted', `Your answer to "${doubt.title}" was accepted`, `community:${space}:${did}`, ts);
  }
  return u;
}

export function resourceUpdate({ space, key, uid, name, title, url, kind, subject, ts }) {
  const rec = { uid, name, title: title.trim(), url, kind, createdAt: ts };
  if (subject && subject.trim()) rec.subject = subject.trim().slice(0, LIMITS.subjectMax);
  return { [`spaces/${space}/resources/${key}`]: rec, [`rateLimit/${uid}`]: ts };
}

export function eventRecord({ uid, name, kind, title, details, location, startsAt, audience, ts }) {
  const rec = { uid, name, kind, title: title.trim(), startsAt, audience, createdAt: ts };
  if (details && details.trim()) rec.details = details.trim();
  if (location && location.trim()) rec.location = location.trim();
  return rec;
}

export function mentorRequestUpdate({ mentorUid, key, uid, name, message, notifyKey, ts }) {
  return {
    [`mentorRequests/${mentorUid}/${key}`]: { uid, name, message, createdAt: ts },
    [`userData/${uid}/mentorRequests/${mentorUid}:${key}`]: true,
    [`notifications/${mentorUid}/${notifyKey}`]: note('mentor', `${name} asked you for mentoring`, 'community:mentors', ts),
    [`rateLimit/${uid}`]: ts,
  };
}

export function mentorReplyUpdate({ mentorUid, mentorName, key, requesterUid, outcome, replyNote, notifyKey, ts }) {
  const response = { outcome, at: ts };
  if (replyNote) response.note = String(replyNote).slice(0, 500);
  const u = { [`mentorRequests/${mentorUid}/${key}/response`]: response };
  if (notifyKey) {
    u[`notifications/${requesterUid}/${notifyKey}`] = note('mentorReply', `${mentorName} ${outcome} your mentoring request`, 'community:mentors', ts);
    u[`rateLimit/${mentorUid}`] = ts;
  }
  return u;
}

/** For the experience portal: notify the author of a new question, or the asker of an answer. */
export function experienceNotification({ kind, toUid, text, eid, ts }) {
  return note(kind, text, `seniors:${eid}`, ts);
}

/** "community:cse-2:abc" -> { tab: 'community', parts: ['cse-2', 'abc'] } */
export function parseLink(link) {
  const [tab, ...parts] = String(link || '').split(':');
  return { tab, parts };
}
