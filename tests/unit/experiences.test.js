import { describe, it, expect } from 'vitest';
import { parseTags, validateExperience, filterExperiences, submitUpdate, reviewUpdate, questionUpdate } from '../../src/lib/experiences.js';

const TS = { '.sv': 'timestamp' };

describe('parseTags', () => {
  it('normalises to rules-safe keys, dedupes and caps at 8', () => {
    expect(parseTags('CSE, Google , off campus, C++!, cse')).toEqual({ cse: true, google: true, 'off-campus': true, c: true });
    expect(Object.keys(parseTags('a,b,c,d,e,f,g,h,i,j'))).toHaveLength(8);
    expect(parseTags('')).toEqual({});
  });
});

describe('validateExperience', () => {
  const ok = { title: 'My story', body: 'x'.repeat(30), category: 'placement', gradYear: '2025' };
  it('accepts a valid submission and matches the rules limits', () => {
    expect(validateExperience(ok)).toBeNull();
    expect(validateExperience({ ...ok, title: 'ab' })).toMatch(/Title/);
    expect(validateExperience({ ...ok, body: 'short' })).toMatch(/at least/);
    expect(validateExperience({ ...ok, category: 'x' })).toMatch(/category/);
    expect(validateExperience({ ...ok, gradYear: '25' })).toMatch(/graduation/);
  });
});

describe('filterExperiences', () => {
  const list = [
    { id: '1', title: 'Google internship', body: 'DSA prep', name: 'Asha', category: 'internship', tags: { cse: true }, gradYear: 2024, createdAt: 1 },
    { id: '2', title: 'GATE prep', body: 'Mock tests', name: 'Ravi', category: 'exams', tags: { gate: true }, gradYear: 2025, createdAt: 2 },
  ];
  it('searches all words across title, body, author and tags', () => {
    expect(filterExperiences(list, { q: 'google cse' }).map((e) => e.id)).toEqual(['1']);
    expect(filterExperiences(list, { q: 'ravi' }).map((e) => e.id)).toEqual(['2']);
  });
  it('filters by category and bookmarks, newest first', () => {
    expect(filterExperiences(list).map((e) => e.id)).toEqual(['2', '1']);
    expect(filterExperiences(list, { category: 'internship' }).map((e) => e.id)).toEqual(['1']);
    expect(filterExperiences(list, { bookmarks: { 2: true } }).map((e) => e.id)).toEqual(['2']);
  });
});

describe('update builders', () => {
  it('submissions start pending and stamp the rate limit', () => {
    const u = submitUpdate({ key: 'k', uid: 'u', name: 'N', title: ' T ', body: ' B ', category: 'exams', gradYear: '2025', tags: {}, ts: TS });
    expect(u['experiences/k']).toEqual({ uid: 'u', name: 'N', title: 'T', body: 'B', category: 'exams', gradYear: 2025, status: 'pending', createdAt: TS });
    expect(u['rateLimit/u']).toBe(TS);
  });
  it('a review sets status and review together with a matching log entry', () => {
    const u = reviewUpdate({ by: 'm', eid: 'e', outcome: 'rejected', note: 'names', logId: 'L', ts: TS });
    expect(u).toEqual({
      'auditLog/L': { by: 'm', at: TS, action: 'reject', target: 'experiences/e', note: 'names' },
      'experiences/e/status': 'rejected',
      'experiences/e/review': { by: 'm', at: TS, outcome: 'rejected', logId: 'L', note: 'names' },
    });
  });
  it('questions stamp the rate limit', () => {
    expect(questionUpdate({ eid: 'e', key: 'q', uid: 'u', name: 'N', text: 'Hi?', ts: TS })).toEqual({
      'experienceQuestions/e/q': { uid: 'u', name: 'N', text: 'Hi?', createdAt: TS }, 'rateLimit/u': TS,
    });
  });
});
