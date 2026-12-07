// Spam and duplicate detection (M7). Flags things for a moderator to look at. It never
// hides, deletes or blocks anything on its own: a person decides.
//
// Runs in the browser because the Spark plan has no server. Two places use it:
//  * the author's own client, when a message or post is sent (catches pasted spam and
//    copy-paste flooding from normal clients), and
//  * a moderator's client, with "Scan recent" in Moderation > Flagged (catches anything a
//    modified client skipped).
// The offline scikit-learn model in ml/ produces a file in the same shape that a
// moderator can import (see flagsFromImport).
// No Firebase imports here, so everything is unit-testable.

export const FLAG_THRESHOLD = 50;
export const DUPLICATE_SIMILARITY = 0.8;
export const MIN_DUPLICATE_LENGTH = 20;
export const FLAG_SOURCES = Object.freeze(['author', 'scan', 'model']);

const KEYWORDS = [
  /\bfree (money|cash|recharge|iphone|gift)\b/, /\bclick (here|the link|below)\b/, /\bearn (rs\.?|₹|\$)?\s?\d/,
  /\b(earn|make) money\b/, /\bwork from home\b/, /\b(lottery|jackpot|you have won|winner)\b/,
  /\b(crypto|bitcoin|forex|trading signals?)\b/, /\binstant loan\b/, /\bguaranteed (returns?|profit|income)\b/,
  /\b(dm|whatsapp|telegram) me\b/, /\b(join|follow) (my|our) (channel|group|page)\b/, /\bpromo ?code\b/,
  /\b(limited|exclusive) offer\b/, /\bbuy now\b/, /\b100% (free|guaranteed)\b/, /\bsubscribe to my\b/,
];
const LINK = /(https?:\/\/|www\.)\S+|\b[a-z0-9-]+\.(com|in|net|org|xyz|io|ly|me|info|top|link|site|app)\b(\/\S*)?/gi;
const PHONE = /(?:\+?91[\s-]?)?\b[6-9]\d{4}[\s-]?\d{5}\b/;

export const REASON_LABELS = Object.freeze({
  links: 'many links', keywords: 'spam phrases', shouting: 'mostly capitals', repeated: 'repeated characters or words',
  phone: 'phone number with promotion', duplicate: 'same text posted again', model: 'spam model',
});

/** Lower-case, strip punctuation and extra spaces. Used for comparisons only. */
export function normalize(text) {
  return String(text ?? '').toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}\s]+/gu, ' ').replace(/\s+/g, ' ').trim();
}

/** Score 0–100 with the reasons behind it. Pure heuristics, no network. */
export function scoreText(text) {
  const raw = String(text ?? '');
  const reasons = [];
  let score = 0;
  const add = (reason, points) => { if (points > 0) { score += points; if (!reasons.includes(reason)) reasons.push(reason); } };

  const links = raw.match(LINK) || [];
  if (links.length >= 3) add('links', 40); else if (links.length === 2) add('links', 20); else if (links.length === 1 && raw.length < 60) add('links', 10);

  const lower = raw.toLowerCase();
  const hits = KEYWORDS.filter((re) => re.test(lower)).length;
  add('keywords', Math.min(60, hits * 30));

  const letters = raw.replace(/[^A-Za-z]/g, '');
  if (letters.length >= 15) {
    const caps = letters.replace(/[^A-Z]/g, '').length / letters.length;
    if (caps > 0.8) add('shouting', 25); else if (caps > 0.6) add('shouting', 10);
  }

  if (/(.)\1{9,}/u.test(raw)) add('repeated', 20);
  const words = normalize(raw).split(' ').filter(Boolean);
  if (words.length >= 8) {
    const counts = new Map();
    words.forEach((w) => counts.set(w, (counts.get(w) || 0) + 1));
    const top = Math.max(...counts.values());
    if (top / words.length > 0.4) add('repeated', 25);
  }

  if (PHONE.test(raw) && (hits > 0 || links.length > 0)) add('phone', 20);

  return { score: Math.min(100, score), reasons };
}

/** Word 3-grams (character 5-grams for short texts), for Jaccard similarity. */
export function shingles(text) {
  const n = normalize(text);
  const words = n.split(' ').filter(Boolean);
  const set = new Set();
  if (words.length >= 6) {
    for (let i = 0; i + 3 <= words.length; i += 1) set.add(words.slice(i, i + 3).join(' '));
  } else {
    const s = n.replace(/ /g, '');
    if (s.length < 5) { if (s) set.add(s); return set; }
    for (let i = 0; i + 5 <= s.length; i += 1) set.add(s.slice(i, i + 5));
  }
  return set;
}

export function similarity(a, b) {
  const A = a instanceof Set ? a : shingles(a);
  const B = b instanceof Set ? b : shingles(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const x of A) if (B.has(x)) inter += 1;
  return inter / (A.size + B.size - inter);
}

/**
 * The most similar earlier item ({id, text}) at or above DUPLICATE_SIMILARITY, or null.
 * Short texts ("thanks!", "ok") are never duplicates: people say those all the time.
 */
export function findDuplicate(text, others) {
  if (normalize(text).length < MIN_DUPLICATE_LENGTH) return null;
  const mine = shingles(text);
  let best = null;
  for (const o of others || []) {
    if (!o || typeof o.text !== 'string') continue;
    const s = similarity(mine, shingles(o.text));
    if (s >= DUPLICATE_SIMILARITY && (!best || s > best.similarity)) best = { id: o.id, similarity: s };
  }
  return best;
}

/**
 * Should this text be flagged? `recent` = earlier items ({id, text}) in the same feed.
 * Returns {score, reasons, matchId?} or null.
 */
export function assess(text, recent = []) {
  const { score, reasons } = scoreText(text);
  const dup = findDuplicate(text, recent);
  let total = score;
  const why = [...reasons];
  if (dup) { total = Math.max(total, Math.round(60 + 40 * (dup.similarity - DUPLICATE_SIMILARITY) / (1 - DUPLICATE_SIMILARITY))); why.push('duplicate'); }
  if (total < FLAG_THRESHOLD) return null;
  const out = { score: Math.min(100, total), reasons: why };
  if (dup?.id) out.matchId = dup.id;
  return out;
}

export const flagId = (kind, targetId) => `${kind}_${targetId}`;

/** The autoFlags record the rules expect. `ts` = serverTimestamp(). */
export function flagRecord({ kind, targetId, targetUid, text, assessment, source, by, ts }) {
  if (!['chat', 'post'].includes(kind)) throw new Error(`Unknown kind: ${kind}`);
  if (!FLAG_SOURCES.includes(source)) throw new Error(`Unknown source: ${source}`);
  const rec = {
    kind, targetId, targetUid, text, by, source, createdAt: ts,
    score: Math.max(0, Math.min(100, Math.round(assessment.score))),
    reasons: assessment.reasons.join(',').slice(0, 200) || 'model',
  };
  if (assessment.matchId) rec.matchId = assessment.matchId;
  return rec;
}

/**
 * Moderator scan: assess every item against the items posted before it (any author).
 * `items` = [{id, uid, text, createdAt, hidden}]; skips hidden items and ids in `already`.
 * Returns [{item, assessment}], newest first.
 */
export function scanItems(items, already = new Set()) {
  const sorted = [...(items || [])].filter((i) => i && typeof i.text === 'string').sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  const out = [];
  sorted.forEach((item, idx) => {
    if (item.hidden || already.has(item.id)) return;
    const a = assess(item.text, sorted.slice(Math.max(0, idx - 100), idx));
    if (a) out.push({ item, assessment: a });
  });
  return out.reverse();
}

/**
 * Parse the JSON written by ml/scan.py: {"flags": [{kind, targetId, score, reasons?}]}.
 * Drops anything malformed. Returns [{kind, targetId, assessment}].
 */
export function flagsFromImport(json) {
  let data = json;
  if (typeof json === 'string') { try { data = JSON.parse(json); } catch { return []; } }
  const list = Array.isArray(data?.flags) ? data.flags : [];
  return list
    .filter((f) => f && ['chat', 'post'].includes(f.kind) && typeof f.targetId === 'string' && /^[-_A-Za-z0-9]{1,40}$/.test(f.targetId)
      && typeof f.score === 'number' && f.score >= 0 && f.score <= 100)
    .map((f) => ({
      kind: f.kind,
      targetId: f.targetId,
      assessment: { score: f.score, reasons: ['model', ...(Array.isArray(f.reasons) ? f.reasons.filter((r) => r in REASON_LABELS && r !== 'model') : [])] },
    }));
}

export function describeReasons(reasons) {
  const list = Array.isArray(reasons) ? reasons : String(reasons || '').split(',').filter(Boolean);
  return list.map((r) => REASON_LABELS[r] || r).join(', ');
}

/** Moderator decision on a flag, with its audit-log entry. outcome: 'dismissed' | 'actioned'. */
export function flagResolveUpdate({ by, fid, outcome, logId, ts, note }) {
  if (!['dismissed', 'actioned'].includes(outcome)) throw new Error(`Unknown outcome: ${outcome}`);
  const log = { by, at: ts, action: 'reviewFlag', target: `autoFlags/${fid}` };
  if (note) log.note = String(note).slice(0, 500);
  return {
    [`auditLog/${logId}`]: log,
    [`autoFlags/${fid}/resolution`]: { by, at: ts, outcome, logId },
  };
}
