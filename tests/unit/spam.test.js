import { describe, it, expect } from 'vitest';
import {
  normalize, scoreText, similarity, findDuplicate, assess, flagRecord, scanItems, flagsFromImport,
  describeReasons, flagResolveUpdate, flagId, FLAG_THRESHOLD,
} from '../../src/lib/spam.js';

describe('scoreText', () => {
  it('leaves ordinary student messages alone', () => {
    for (const t of [
      'Does anyone have the DBMS notes from Tuesday?',
      'The lab is moved to room 204, see https://college.edu/notice',
      'thanks!!', 'OK', 'Exam schedule is out on the portal, check it before Friday.',
      'Can someone explain why heapify is O(n) and not O(n log n)?',
    ]) expect(scoreText(t).score, t).toBeLessThan(FLAG_THRESHOLD);
  });
  it('scores obvious spam high, with reasons', () => {
    const r = scoreText('EARN 5000 DAILY!!! Work from home, click here www.cash.xyz bit.ly/abc tinyurl.com/x WhatsApp me 9876543210');
    expect(r.score).toBeGreaterThanOrEqual(FLAG_THRESHOLD);
    expect(r.reasons).toEqual(expect.arrayContaining(['links', 'keywords', 'phone']));
  });
  it('notices shouting', () => {
    expect(scoreText('THIS IS THE BEST DEAL EVER DO NOT MISS IT').reasons).toContain('shouting');
  });
  it('catches floods of repeated words or characters', () => {
    expect(scoreText('buy buy buy buy buy buy buy buy buy now').reasons).toContain('repeated');
    expect(scoreText('hellooooooooooooooo').reasons).toContain('repeated');
  });
  it('caps at 100 and handles junk input', () => {
    expect(scoreText('free money click here buy now promo code lottery crypto '.repeat(5)).score).toBeLessThanOrEqual(100);
    expect(scoreText(undefined)).toEqual({ score: 0, reasons: [] });
    expect(normalize('  Héllo,   WORLD!! ')).toBe('héllo world');
  });
});

describe('duplicates', () => {
  const earlier = [
    { id: 'a', text: 'Selling my old engineering mechanics textbook, message me if interested' },
    { id: 'b', text: 'Anyone up for badminton at 6?' },
  ];
  it('finds near-identical text but ignores short replies', () => {
    expect(findDuplicate('Selling my old engineering mechanics textbook!! message me if interested', earlier)).toMatchObject({ id: 'a' });
    expect(findDuplicate('Anyone up for badminton at 6?', earlier)).toMatchObject({ id: 'b' });
    expect(findDuplicate('thanks', [{ id: 'c', text: 'thanks' }])).toBeNull();
    expect(findDuplicate('Selling a calculator, barely used', earlier)).toBeNull();
    expect(similarity('', 'x')).toBe(0);
  });
  it('assess flags a repeat even when the text itself is clean', () => {
    const a = assess('Anyone up for badminton at 6?', earlier);
    expect(a).toMatchObject({ matchId: 'b', reasons: ['duplicate'] });
    expect(a.score).toBeGreaterThanOrEqual(FLAG_THRESHOLD);
    expect(assess('Anyone up for chess after class?', earlier)).toBeNull();
  });
});

describe('records and updates', () => {
  it('builds the flag record the rules expect', () => {
    const rec = flagRecord({ kind: 'post', targetId: 'p1', targetUid: 'u', text: 't', assessment: { score: 77.6, reasons: ['links', 'duplicate'], matchId: 'p0' }, source: 'author', by: 'u', ts: 1 });
    expect(rec).toEqual({ kind: 'post', targetId: 'p1', targetUid: 'u', text: 't', by: 'u', source: 'author', createdAt: 1, score: 78, reasons: 'links,duplicate', matchId: 'p0' });
    expect(() => flagRecord({ kind: 'doubt', assessment: { score: 1, reasons: [] }, source: 'author' })).toThrow();
    expect(() => flagRecord({ kind: 'post', assessment: { score: 1, reasons: [] }, source: 'robot' })).toThrow();
    expect(flagId('chat', 'm1')).toBe('chat_m1');
  });
  it('resolution goes with its audit-log entry', () => {
    expect(flagResolveUpdate({ by: 'm', fid: 'post_p1', outcome: 'dismissed', logId: 'L', ts: 1, note: 'ok' })).toEqual({
      'auditLog/L': { by: 'm', at: 1, action: 'reviewFlag', target: 'autoFlags/post_p1', note: 'ok' },
      'autoFlags/post_p1/resolution': { by: 'm', at: 1, outcome: 'dismissed', logId: 'L' },
    });
    expect(() => flagResolveUpdate({ outcome: 'banned' })).toThrow();
    expect(describeReasons('links,duplicate')).toBe('many links, same text posted again');
  });
});

describe('scanItems', () => {
  it('compares each item with the ones before it and skips hidden or already-flagged items', () => {
    const items = [
      { id: '1', uid: 'a', text: 'Join my telegram channel for free recharge, click here', createdAt: 1 },
      { id: '2', uid: 'b', text: 'When is the next placement talk happening?', createdAt: 2 },
      { id: '3', uid: 'c', text: 'When is the next placement talk happening??', createdAt: 3 },
      { id: '4', uid: 'a', text: 'Join my telegram channel for free recharge, click here', createdAt: 4, hidden: true },
    ];
    const ids = scanItems(items).map((r) => r.item.id);
    expect(ids).toEqual(['3', '1']);
    expect(scanItems(items, new Set(['1'])).map((r) => r.item.id)).toEqual(['3']);
  });
});

describe('flagsFromImport', () => {
  it('keeps only well-formed entries and marks them as model flags', () => {
    const out = flagsFromImport(JSON.stringify({ flags: [
      { kind: 'post', targetId: 'p1', score: 91, reasons: ['links', 'bogus'] },
      { kind: 'doubt', targetId: 'x', score: 50 },
      { kind: 'chat', targetId: '../../roles', score: 50 },
      { kind: 'chat', targetId: 'm1', score: 300 },
    ] }));
    expect(out).toEqual([{ kind: 'post', targetId: 'p1', assessment: { score: 91, reasons: ['model', 'links'] } }]);
    expect(flagsFromImport('not json')).toEqual([]);
  });
});
