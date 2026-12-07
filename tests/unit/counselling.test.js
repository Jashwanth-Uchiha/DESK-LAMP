import { describe, it, expect } from 'vitest';
import { makeAlias, sortSessions, requestUpdate, claimUpdate } from '../../src/lib/counselling.js';

const TS = { '.sv': 'timestamp' };

describe('makeAlias', () => {
  it('builds "Adjective Animal NN" and never includes anything about the user', () => {
    expect(makeAlias(() => 0)).toBe('Quiet Owl 10');
    expect(makeAlias(() => 0.999)).toMatch(/^Clear Turtle 99$/);
    expect(makeAlias()).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+ \d{2}$/);
  });
});

describe('sortSessions', () => {
  it('puts waiting requests first, then active, then ended, newest first', () => {
    const out = sortSessions([
      { id: 'a', status: 'closed', createdAt: 9 },
      { id: 'b', status: 'active', createdAt: 1 },
      { id: 'c', status: 'open', createdAt: 2 },
      { id: 'd', status: 'open', createdAt: 5 },
    ]);
    expect(out.map((s) => s.id)).toEqual(['d', 'c', 'b', 'a']);
  });
});

describe('update builders', () => {
  it('a request links the owner privately and stamps the rate limit', () => {
    expect(requestUpdate({ uid: 'u', sid: 's', alias: 'Calm Fox 12', topic: 't', preferredTime: '', ts: TS })).toEqual({
      'counselling/owners/s': 'u',
      'counselling/sessions/s': { alias: 'Calm Fox 12', topic: 't', status: 'open', createdAt: TS },
      'userData/u/counselling/s': true,
      'rateLimit/u': TS,
    });
    expect(requestUpdate({ uid: 'u', sid: 's', alias: 'a', topic: 't', preferredTime: 'evenings', ts: TS })['counselling/sessions/s'].preferredTime).toBe('evenings');
  });
  it('the session record never contains the student uid', () => {
    const u = requestUpdate({ uid: 'student-uid', sid: 's', alias: 'a', topic: 't', ts: TS });
    expect(JSON.stringify(u['counselling/sessions/s'])).not.toContain('student-uid');
  });
  it('claiming sets status, counselor and their name together', () => {
    expect(claimUpdate({ sid: 's', counselorUid: 'c', counselorName: 'Dr C' })).toEqual({
      'counselling/sessions/s/status': 'active',
      'counselling/sessions/s/counselorUid': 'c',
      'counselling/sessions/s/counselorName': 'Dr C',
    });
  });
});
