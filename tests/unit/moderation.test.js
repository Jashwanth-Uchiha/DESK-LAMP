import { describe, it, expect } from 'vitest';
import {
  untilFor, isRestrictionActive, feedTarget, createItemUpdate, hideUpdate, deleteUpdate, restrictUpdate,
  liftUpdate, roleUpdate, reportUpdate, resolveUpdate, rateLimitWait, summarize, RATE_LIMIT_MS,
} from '../../src/lib/moderation.js';

const TS = { '.sv': 'timestamp' };

describe('restrictions', () => {
  it('computes an end time from a duration, or none for "until lifted"', () => {
    expect(untilFor('1h', 1000)).toBe(1000 + 3600e3);
    expect(untilFor('forever', 1000)).toBeNull();
    expect(() => untilFor('1y')).toThrow();
  });
  it('treats a record without `until` as active and an expired one as inactive (same as the rules)', () => {
    expect(isRestrictionActive(null)).toBe(false);
    expect(isRestrictionActive({ reason: 'x' }, 10)).toBe(true);
    expect(isRestrictionActive({ until: 11 }, 10)).toBe(true);
    expect(isRestrictionActive({ until: 10 }, 10)).toBe(false);
  });
});

describe('update builders', () => {
  it('a new item stamps the rate limit in the same write', () => {
    expect(createItemUpdate({ path: 'posts', key: 'k', uid: 'u', name: 'N', text: 't', ts: TS })).toEqual({
      'posts/k': { uid: 'u', name: 'N', text: 't', createdAt: TS },
      'rateLimit/u': TS,
    });
  });
  it('hide links the record to a log entry with the same target; unhide removes it', () => {
    const t = feedTarget('chat', 'm1');
    expect(t).toBe('rooms/general/messages/m1');
    expect(hideUpdate({ by: 'mod', target: t, logId: 'L', ts: TS, note: 'spam' })).toEqual({
      'auditLog/L': { by: 'mod', at: TS, action: 'hide', target: t, note: 'spam' },
      [`${t}/hidden`]: { by: 'mod', at: TS, logId: 'L' },
    });
    expect(hideUpdate({ by: 'mod', target: t, logId: 'L', ts: TS, hidden: false })[`${t}/hidden`]).toBeNull();
  });
  it('delete clears the item and logs it', () => {
    expect(deleteUpdate({ by: 'mod', target: 'posts/p', logId: 'L', ts: TS })).toEqual({
      'auditLog/L': { by: 'mod', at: TS, action: 'delete', target: 'posts/p' },
      'posts/p': null,
    });
  });
  it('restrict adds `until` only when there is one; lift logs the matching action', () => {
    const forever = restrictUpdate({ by: 'm', kind: 'muted', uid: 'u', reason: 'r', until: null, logId: 'L', ts: TS });
    expect(forever['moderation/muted/u']).toEqual({ reason: 'r', by: 'm', at: TS, logId: 'L' });
    expect(forever['auditLog/L'].action).toBe('mute');
    const timed = restrictUpdate({ by: 'm', kind: 'suspended', uid: 'u', reason: 'r', until: 99, logId: 'L', ts: TS });
    expect(timed['moderation/suspended/u'].until).toBe(99);
    expect(timed['auditLog/L']).toMatchObject({ action: 'suspend', target: 'user/u' });
    expect(liftUpdate({ by: 'm', kind: 'suspended', uid: 'u', logId: 'L', ts: TS })).toMatchObject({
      'auditLog/L': { action: 'unsuspend' }, 'moderation/suspended/u': null,
    });
    expect(() => restrictUpdate({ kind: 'banned' })).toThrow();
  });
  it('setting someone back to student removes their role entry', () => {
    expect(roleUpdate({ by: 'a', uid: 'u', role: 'student', logId: 'L', ts: TS })['roles/u']).toBeNull();
    expect(roleUpdate({ by: 'a', uid: 'u', role: 'senior', logId: 'L', ts: TS })['roles/u']).toBe('senior');
  });
  it('a report copies the item text and author, and stamps the rate limit', () => {
    const u = reportUpdate({ by: 'r', key: 'k', kind: 'post', item: { id: 'p', uid: 'a', text: 'bad' }, reason: 'rude', ts: TS });
    expect(u['reports/k']).toEqual({ by: 'r', kind: 'post', targetId: 'p', targetUid: 'a', text: 'bad', reason: 'rude', createdAt: TS });
    expect(u['rateLimit/r']).toBe(TS);
  });
  it('resolving a report logs it; only known outcomes', () => {
    expect(resolveUpdate({ by: 'm', reportId: 'r', outcome: 'dismissed', logId: 'L', ts: TS })).toEqual({
      'auditLog/L': { by: 'm', at: TS, action: 'resolveReport', target: 'reports/r', note: 'dismissed' },
      'reports/r/resolution': { by: 'm', at: TS, outcome: 'dismissed', logId: 'L' },
    });
    expect(() => resolveUpdate({ outcome: 'ignored' })).toThrow();
  });
});

describe('rateLimitWait', () => {
  it('counts down from the last send', () => {
    expect(rateLimitWait(0, 100)).toBe(0);
    expect(rateLimitWait(1000, 1000)).toBe(RATE_LIMIT_MS);
    expect(rateLimitWait(1000, 1000 + RATE_LIMIT_MS + 1)).toBe(0);
  });
});

describe('summarize', () => {
  it('counts accounts by role, open reports, active restrictions and recent actions', () => {
    const now = 10 * 86400e3;
    const s = summarize({
      users: { a: {}, b: {}, c: {} },
      roles: { a: 'admin', b: 'moderator', x: 'admin' },
      reports: [{}, { resolution: {} }],
      suspended: { c: { until: now + 1 }, d: { until: now - 1 } },
      muted: { b: {} },
      log: [{ at: now - 1 }, { at: now - 8 * 86400e3 }],
    }, now);
    expect(s).toEqual({
      users: 3, roles: { student: 1, senior: 0, counselor: 0, moderator: 1, admin: 1 },
      openReports: 1, suspended: 1, muted: 1, actionsThisWeek: 1,
    });
  });
});
