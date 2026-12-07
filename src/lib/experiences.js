// Pure helpers for the senior experience portal (M4).
import { logEntry } from './moderation.js';

export const CATEGORIES = Object.freeze([
  { id: 'placement', label: 'Placement' },
  { id: 'internship', label: 'Internship' },
  { id: 'higher-studies', label: 'Higher studies' },
  { id: 'campus-life', label: 'Campus life' },
  { id: 'exams', label: 'Exams' },
  { id: 'other', label: 'Other' },
]);
export const categoryLabel = (id) => CATEGORIES.find((c) => c.id === id)?.label || id;

export const LIMITS = Object.freeze({ titleMin: 3, titleMax: 120, bodyMin: 20, bodyMax: 8000, maxTags: 8, questionMax: 1000, answerMax: 2000 });

/** "CSE, Google, off campus" -> { cse: true, google: true, 'off-campus': true } (max 8, rules-safe keys). */
export function parseTags(raw) {
  const out = {};
  for (const part of String(raw || '').split(',')) {
    const t = part.trim().toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 30);
    if (t && Object.keys(out).length < LIMITS.maxTags) out[t] = true;
  }
  return out;
}

export function validateExperience({ title, body, category, gradYear }) {
  const t = String(title || '').trim();
  const b = String(body || '').trim();
  if (t.length < LIMITS.titleMin || t.length > LIMITS.titleMax) return `Title must be ${LIMITS.titleMin}–${LIMITS.titleMax} characters.`;
  if (b.length < LIMITS.bodyMin) return `Write at least ${LIMITS.bodyMin} characters.`;
  if (b.length > LIMITS.bodyMax) return `Keep it under ${LIMITS.bodyMax} characters.`;
  if (!CATEGORIES.some((c) => c.id === category)) return 'Pick a category.';
  const y = Number(gradYear);
  if (!Number.isInteger(y) || y < 1990 || y > 2100) return 'Enter your graduation year, e.g. 2025.';
  return null;
}

/** Search title, body, author and tags; filter by category and bookmarks. Newest first. */
export function filterExperiences(list, { q = '', category = '', bookmarks = null } = {}) {
  const words = String(q).toLowerCase().split(/\s+/).filter(Boolean);
  return list
    .filter((e) => !category || e.category === category)
    .filter((e) => !bookmarks || bookmarks[e.id])
    .filter((e) => {
      if (!words.length) return true;
      const hay = `${e.title || ''} ${e.body || ''} ${e.name || ''} ${Object.keys(e.tags || {}).join(' ')} ${e.gradYear}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    })
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

export function submitUpdate({ key, uid, name, title, body, category, gradYear, tags, ts }) {
  const rec = { uid, name, title: title.trim(), body: body.trim(), category, gradYear: Number(gradYear), status: 'pending', createdAt: ts };
  if (tags && Object.keys(tags).length) rec.tags = tags;
  return { [`experiences/${key}`]: rec, [`rateLimit/${uid}`]: ts };
}

export function reviewUpdate({ by, eid, outcome, note, logId, ts }) {
  if (!['approved', 'rejected'].includes(outcome)) throw new Error(`Unknown outcome: ${outcome}`);
  const review = { by, at: ts, outcome, logId };
  if (note) review.note = String(note).slice(0, 500);
  return {
    [`auditLog/${logId}`]: logEntry(by, outcome === 'approved' ? 'approve' : 'reject', `experiences/${eid}`, ts, note),
    [`experiences/${eid}/status`]: outcome,
    [`experiences/${eid}/review`]: review,
  };
}

export function questionUpdate({ eid, key, uid, name, text, ts }) {
  return {
    [`experienceQuestions/${eid}/${key}`]: { uid, name, text, createdAt: ts },
    [`rateLimit/${uid}`]: ts,
  };
}
