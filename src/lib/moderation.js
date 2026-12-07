// Pure builders for the multi-path updates the rules expect. Each moderator action is
// written together with its audit-log entry in ONE atomic update; the rules refuse a
// hide, suspension, mute or report resolution that arrives without its log entry.
// No Firebase imports here, so everything is unit-testable. Pass `ts` = serverTimestamp().

export const RATE_LIMIT_MS = 5000;

export const ACTIONS = Object.freeze([
  'hide', 'unhide', 'delete', 'suspend', 'unsuspend', 'mute', 'unmute', 'role', 'resolveReport', 'approve', 'reject', 'reviewFlag',
]);

export const ACTION_LABELS = Object.freeze({
  hide: 'Hid', unhide: 'Unhid', delete: 'Deleted', suspend: 'Suspended', unsuspend: 'Lifted suspension of',
  mute: 'Muted', unmute: 'Unmuted', role: 'Changed role of', resolveReport: 'Resolved',
  approve: 'Approved', reject: 'Rejected', reviewFlag: 'Reviewed flag',
});

/** Durations offered when restricting someone. `null` ms = until lifted by hand. */
export const DURATIONS = Object.freeze([
  { id: '1h', label: '1 hour', ms: 3600e3 },
  { id: '1d', label: '1 day', ms: 86400e3 },
  { id: '7d', label: '7 days', ms: 7 * 86400e3 },
  { id: '30d', label: '30 days', ms: 30 * 86400e3 },
  { id: 'forever', label: 'Until lifted', ms: null },
]);

export function untilFor(durationId, now = Date.now()) {
  const d = DURATIONS.find((x) => x.id === durationId);
  if (!d) throw new Error(`Unknown duration: ${durationId}`);
  return d.ms === null ? null : now + d.ms;
}

/** A restriction counts while it exists and has no `until`, or `until` is still ahead. Mirrors the rules. */
export function isRestrictionActive(rec, now = Date.now()) {
  if (!rec) return false;
  return typeof rec.until !== 'number' || rec.until > now;
}

export function feedTarget(kind, id) {
  if (kind === 'chat') return `rooms/general/messages/${id}`;
  if (kind === 'post') return `posts/${id}`;
  throw new Error(`Unknown kind: ${kind}`);
}

export function logEntry(by, action, target, ts, note) {
  if (!ACTIONS.includes(action)) throw new Error(`Unknown action: ${action}`);
  const e = { by, at: ts, action, target };
  if (note) e.note = String(note).slice(0, 500);
  return e;
}

/** New chat message or post, stamping the rate limit in the same write. */
export function createItemUpdate({ path, key, uid, name, text, ts }) {
  return {
    [`${path}/${key}`]: { uid, name, text, createdAt: ts },
    [`rateLimit/${uid}`]: ts,
  };
}

export function hideUpdate({ by, target, logId, ts, hidden = true, note }) {
  if (hidden) {
    return {
      [`auditLog/${logId}`]: logEntry(by, 'hide', target, ts, note),
      [`${target}/hidden`]: { by, at: ts, logId },
    };
  }
  return {
    [`auditLog/${logId}`]: logEntry(by, 'unhide', target, ts, note),
    [`${target}/hidden`]: null,
  };
}

export function deleteUpdate({ by, target, logId, ts, note }) {
  return {
    [`auditLog/${logId}`]: logEntry(by, 'delete', target, ts, note),
    [target]: null,
  };
}

/** kind: 'suspended' | 'muted'. `until` null = no end date. */
export function restrictUpdate({ by, kind, uid, reason, until, logId, ts }) {
  const action = kind === 'suspended' ? 'suspend' : kind === 'muted' ? 'mute' : null;
  if (!action) throw new Error(`Unknown restriction: ${kind}`);
  const rec = { reason, by, at: ts, logId };
  if (typeof until === 'number') rec.until = until;
  return {
    [`auditLog/${logId}`]: logEntry(by, action, `user/${uid}`, ts, reason),
    [`moderation/${kind}/${uid}`]: rec,
  };
}

export function liftUpdate({ by, kind, uid, logId, ts, note }) {
  const action = kind === 'suspended' ? 'unsuspend' : kind === 'muted' ? 'unmute' : null;
  if (!action) throw new Error(`Unknown restriction: ${kind}`);
  return {
    [`auditLog/${logId}`]: logEntry(by, action, `user/${uid}`, ts, note),
    [`moderation/${kind}/${uid}`]: null,
  };
}

export function roleUpdate({ by, uid, role, logId, ts }) {
  return {
    [`auditLog/${logId}`]: logEntry(by, 'role', `user/${uid}`, ts, `Set to ${role}`),
    [`roles/${uid}`]: role === 'student' ? null : role,
  };
}

export function reportUpdate({ by, key, kind, item, reason, ts }) {
  return {
    [`reports/${key}`]: {
      by, kind, targetId: item.id, targetUid: item.uid, text: item.text, reason, createdAt: ts,
    },
    [`rateLimit/${by}`]: ts,
  };
}

export function resolveUpdate({ by, reportId, outcome, logId, ts, note }) {
  if (!['dismissed', 'actioned'].includes(outcome)) throw new Error(`Unknown outcome: ${outcome}`);
  return {
    [`auditLog/${logId}`]: logEntry(by, 'resolveReport', `reports/${reportId}`, ts, note || outcome),
    [`reports/${reportId}/resolution`]: { by, at: ts, outcome, logId },
  };
}

/** Milliseconds the user still has to wait before their next message, given their last send. */
export function rateLimitWait(lastSentAt, now = Date.now()) {
  if (!lastSentAt) return 0;
  return Math.max(0, lastSentAt + RATE_LIMIT_MS - now);
}

/** Counts for the admin overview. */
export function summarize({ users = {}, roles = {}, reports = [], suspended = {}, muted = {}, log = [] }, now = Date.now()) {
  const roleCounts = { student: 0, senior: 0, counselor: 0, moderator: 0, admin: 0 };
  for (const uid of Object.keys(users)) {
    const r = roles[uid];
    roleCounts[roleCounts[r] !== undefined ? r : 'student'] += 1;
  }
  const active = (m) => Object.values(m).filter((r) => isRestrictionActive(r, now)).length;
  const weekAgo = now - 7 * 86400e3;
  return {
    users: Object.keys(users).length,
    roles: roleCounts,
    openReports: reports.filter((r) => !r.resolution).length,
    suspended: active(suspended),
    muted: active(muted),
    actionsThisWeek: log.filter((e) => typeof e.at === 'number' && e.at >= weekAgo).length,
  };
}
