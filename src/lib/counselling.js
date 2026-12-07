// Pure helpers for anonymous counselling. No Firebase imports, so they are unit-testable.

const ADJECTIVES = ['Quiet', 'Gentle', 'Bright', 'Calm', 'Steady', 'Kind', 'Brave', 'Patient', 'Curious', 'Hopeful', 'Warm', 'Clear'];
const ANIMALS = ['Owl', 'Heron', 'Otter', 'Fox', 'Sparrow', 'Panda', 'Deer', 'Dolphin', 'Robin', 'Koala', 'Lynx', 'Turtle'];

/** A friendly pseudonym such as "Calm Heron 42". `rand` is injectable for tests. */
export function makeAlias(rand = Math.random) {
  const pick = (list) => list[Math.floor(rand() * list.length) % list.length];
  return `${pick(ADJECTIVES)} ${pick(ANIMALS)} ${10 + Math.floor(rand() * 90)}`;
}

export const LIMITS = Object.freeze({ topicMax: 500, preferredTimeMax: 100, messageMax: 2000, noteMax: 200 });

export const STATUS_LABELS = Object.freeze({
  open: 'Waiting for a counselor',
  active: 'In progress',
  closed: 'Ended',
});

/** Open first, then active, then closed; newest first within each. */
export function sortSessions(list) {
  const rank = { open: 0, active: 1, closed: 2 };
  return [...list].sort((a, b) => (rank[a.status] ?? 3) - (rank[b.status] ?? 3) || (b.createdAt || 0) - (a.createdAt || 0));
}

/** The multi-path write that opens a request. `ts` = serverTimestamp(). */
export function requestUpdate({ uid, sid, alias, topic, preferredTime, ts }) {
  const session = { alias, topic, status: 'open', createdAt: ts };
  if (preferredTime) session.preferredTime = preferredTime;
  return {
    [`counselling/owners/${sid}`]: uid,
    [`counselling/sessions/${sid}`]: session,
    [`userData/${uid}/counselling/${sid}`]: true,
    [`rateLimit/${uid}`]: ts,
  };
}

export function claimUpdate({ sid, counselorUid, counselorName }) {
  return {
    [`counselling/sessions/${sid}/status`]: 'active',
    [`counselling/sessions/${sid}/counselorUid`]: counselorUid,
    [`counselling/sessions/${sid}/counselorName`]: counselorName,
  };
}

/**
 * Help lines shown on the urgent-help panel. National numbers checked December 2026;
 * set VITE_CAMPUS_HELP to add your college's own counselling contact.
 */
export const HELPLINES = Object.freeze([
  { name: 'Emergency (police, ambulance, fire)', number: '112', note: 'If you or someone else is in immediate danger.' },
  { name: 'Tele-MANAS (Government of India)', number: '14416', note: 'Free, 24×7 mental health support in many languages. Also 1-800-891-4416.' },
]);
