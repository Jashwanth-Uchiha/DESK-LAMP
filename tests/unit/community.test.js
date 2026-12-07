import { describe, it, expect } from 'vitest';
import {
  isSpaceId, spaceId, spaceLabel, validateUrl, matches, sortAnswers, upcomingEvents,
  answerUpdate, acceptUpdate, mentorRequestUpdate, mentorReplyUpdate, parseLink,
} from '../../src/lib/community.js';

const TS = { '.sv': 'timestamp' };

describe('spaces', () => {
  it('builds and checks ids the same way as the rules', () => {
    expect(spaceId('cse', 2)).toBe('cse-2');
    expect(spaceId('general', 3)).toBe('general');
    expect(isSpaceId('cse-2')).toBe(true);
    expect(isSpaceId('cse-9')).toBe(false);
    expect(isSpaceId('CSE-2')).toBe(false);
    expect(spaceLabel('ece-3')).toBe('ECE · Year 3');
  });
});

describe('validateUrl', () => {
  it('accepts only https links', () => {
    expect(validateUrl('https://drive.google.com/file/d/1').error).toBeNull();
    expect(validateUrl('http://example.com').error).toMatch(/https/);
    expect(validateUrl('javascript:alert(1)').error).toBeTruthy();
    expect(validateUrl('not a link').error).toBeTruthy();
  });
});

describe('search and ordering', () => {
  it('matches every word across fields', () => {
    expect(matches({ title: 'Heap sort', subject: 'DSA' }, 'heap dsa', ['title', 'subject'])).toBe(true);
    expect(matches({ title: 'Heap sort' }, 'heap tree', ['title'])).toBe(false);
  });
  it('puts the accepted answer first, then votes', () => {
    const out = sortAnswers([
      { id: 'a', votes: { x: true, y: true }, createdAt: 1 },
      { id: 'b', createdAt: 2 },
      { id: 'c', votes: { x: true }, createdAt: 3 },
    ], 'b');
    expect(out.map((a) => a.id)).toEqual(['b', 'a', 'c']);
  });
  it('shows upcoming events soonest first, then recent past ones, for this audience', () => {
    const now = 100 * 86400e3;
    const out = upcomingEvents([
      { id: 'later', startsAt: now + 2e6, audience: 'all' },
      { id: 'soon', startsAt: now + 1e6, audience: 'cse-2' },
      { id: 'past', startsAt: now - 1e6, audience: 'all' },
      { id: 'old', startsAt: now - 30 * 86400e3, audience: 'all' },
      { id: 'other', startsAt: now + 1e6, audience: 'ece-1' },
    ], { space: 'cse-2', now });
    expect(out.map((e) => e.id)).toEqual(['soon', 'later', 'past']);
  });
});

describe('update builders with notifications', () => {
  const doubt = { uid: 'asker', title: 'What is a heap?' };
  it('answering someone else\'s doubt notifies them; answering your own does not', () => {
    const u = answerUpdate({ space: 'cse-2', did: 'd', key: 'a', uid: 'me', name: 'Me', text: 't', doubt, notifyKey: 'n', ts: TS });
    expect(u['notifications/asker/n']).toEqual({ kind: 'answer', text: 'Me answered "What is a heap?"', link: 'community:cse-2:d', createdAt: TS });
    expect(u['rateLimit/me']).toBe(TS);
    const own = answerUpdate({ space: 'cse-2', did: 'd', key: 'a', uid: 'asker', name: 'A', text: 't', doubt, notifyKey: 'n', ts: TS });
    expect(Object.keys(own).some((k) => k.startsWith('notifications/'))).toBe(false);
  });
  it('accepting notifies the answerer with a rate stamp', () => {
    const u = acceptUpdate({ space: 'cse-2', did: 'd', answer: { id: 'a', uid: 'helper' }, doubt, uid: 'asker', notifyKey: 'n', ts: TS });
    expect(u['spaces/cse-2/doubts/d/accepted']).toBe('a');
    expect(u['notifications/helper/n'].kind).toBe('accepted');
    expect(u['rateLimit/asker']).toBe(TS);
  });
  it('mentor requests index privately and notify the mentor; replies notify back', () => {
    const r = mentorRequestUpdate({ mentorUid: 'm', key: 'r', uid: 's', name: 'S', message: 'hi', notifyKey: 'n', ts: TS });
    expect(r['userData/s/mentorRequests/m:r']).toBe(true);
    expect(r['notifications/m/n'].kind).toBe('mentor');
    const p = mentorReplyUpdate({ mentorUid: 'm', mentorName: 'M', key: 'r', requesterUid: 's', outcome: 'accepted', replyNote: 'Fri', notifyKey: 'n2', ts: TS });
    expect(p['mentorRequests/m/r/response']).toEqual({ outcome: 'accepted', note: 'Fri', at: TS });
    expect(p['notifications/s/n2'].text).toBe('M accepted your mentoring request');
  });
  it('parses notification links', () => {
    expect(parseLink('community:cse-2:d1')).toEqual({ tab: 'community', parts: ['cse-2', 'd1'] });
  });
});

describe('best-effort notifications', () => {
  it('accept and mentor reply still work without a notification when rate-limited', () => {
    const a = acceptUpdate({ space: 's-1', did: 'd', answer: { id: 'a', uid: 'h' }, doubt: { title: 't' }, uid: 'me', notifyKey: null, ts: TS });
    expect(a).toEqual({ 'spaces/s-1/doubts/d/accepted': 'a' });
    const r = mentorReplyUpdate({ mentorUid: 'm', mentorName: 'M', key: 'r', requesterUid: 's', outcome: 'declined', notifyKey: null, ts: TS });
    expect(r).toEqual({ 'mentorRequests/m/r/response': { outcome: 'declined', at: TS } });
  });
});
