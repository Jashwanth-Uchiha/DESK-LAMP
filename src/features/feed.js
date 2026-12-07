// Shared realtime "feed" logic for chat messages and discussion posts.
// Each item is its own record (push id), so concurrent writes never clobber each other,
// and each vote is its own key (votes/{uid}: true), so voting is conflict-free.

import { ref, query, orderByChild, limitToLast, onValue, push, set, remove, update, serverTimestamp } from 'firebase/database';
import { createItemUpdate, rateLimitWait } from '../lib/moderation.js';
import { assess, flagId, flagRecord } from '../lib/spam.js';

/** Subscribe to the newest `limit` items at `path`. Returns an unsubscribe function. */
export function subscribeFeed(db, path, limit, onItems, onError) {
  const q = query(ref(db, path), orderByChild('createdAt'), limitToLast(limit));
  return onValue(q, (snap) => {
    const items = [];
    snap.forEach((child) => { items.push(toItem(child.key, child.val())); });
    onItems(items);
  }, onError);
}

export function toItem(id, v) {
  const votes = v && typeof v.votes === 'object' && v.votes ? v.votes : {};
  return {
    id,
    uid: v?.uid,
    name: typeof v?.name === 'string' ? v.name : 'Unknown',
    text: typeof v?.text === 'string' ? v.text : '',
    createdAt: typeof v?.createdAt === 'number' ? v.createdAt : 0,
    hidden: !!v?.hidden,
    votes,
    voteCount: Object.keys(votes).length,
  };
}

export function sortItems(items, mode) {
  const copy = [...items];
  if (mode === 'top') copy.sort((a, b) => b.voteCount - a.voteCount || b.createdAt - a.createdAt);
  else copy.sort((a, b) => b.createdAt - a.createdAt);
  return copy;
}

/**
 * One atomic write: the item plus the rateLimit stamp the rules require. If the text looks
 * like spam or repeats a recent item in `recent`, a flag for moderators goes in the same
 * write. The item is still posted: only a moderator decides what happens to it.
 */
export function addItem(db, path, { uid, name, text, kind, recent = [] }) {
  const key = push(ref(db, path)).key; // generates an id locally; nothing is written yet
  const ts = serverTimestamp();
  const updates = createItemUpdate({ path, key, uid, name, text, ts });
  const assessment = kind ? assess(text, recent) : null;
  if (assessment) {
    updates[`autoFlags/${flagId(kind, key)}`] = flagRecord({ kind, targetId: key, targetUid: uid, text, assessment, source: 'author', by: uid, ts });
  }
  return update(ref(db), updates);
}

export function setVote(db, path, itemId, uid, on) {
  const r = ref(db, `${path}/${itemId}/votes/${uid}`);
  return on ? set(r, true) : remove(r);
}

// The rules refuse a second message, post or report within RATE_LIMIT_MS. Track the
// last successful send so the UI can say "wait N seconds" instead of a generic error.
let lastSentAt = 0;
export function markSent(now = Date.now()) { lastSentAt = now; }
export function secondsToWait(now = Date.now()) { return Math.ceil(rateLimitWait(lastSentAt, now) / 1000); }
