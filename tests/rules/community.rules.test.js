// Rules tests for the academic community (M5). Run with: npm run test:rules
import { readFileSync } from 'node:fs';
import { describe, it, beforeAll, afterAll, beforeEach } from 'vitest';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';

const TS = { '.sv': 'timestamp' };
let env;
beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-desk-lamp',
    database: { rules: readFileSync(process.env.RULES_FILE || 'database.rules.json', 'utf8') },
  });
});
afterAll(async () => { await env?.cleanup(); });
beforeEach(async () => { await env.clearDatabase(); });

const db = (uid, verified = true) => env.authenticatedContext(uid, { email_verified: verified }).database();
const seed = (data) => env.withSecurityRulesDisabled((ctx) => ctx.database().ref().update(data));
async function seedUser(uid, role) {
  await seed({
    [`users/${uid}`]: { displayName: uid, rollNumber: `${uid.toUpperCase()}01`, createdAt: 1 },
    [`publicProfiles/${uid}`]: { displayName: uid },
    ...(role ? { [`roles/${uid}`]: role } : {}),
  });
}
let n = 0;
const write = (uid, path, value, extra = {}) => db(uid).ref().update({ [path]: value, [`rateLimit/${uid}`]: TS, ...extra });
const by = (uid, fields) => ({ uid, name: uid, createdAt: TS, ...fields });
const latest = (d, path) => d.ref(path).orderByChild('createdAt').limitToLast(50).once('value');

beforeEach(async () => {
  await seedUser('ana'); await seedUser('ben'); await seedUser('sen', 'senior');
  await seedUser('mod', 'moderator'); await seedUser('root', 'admin');
});

describe('doubts and answers', () => {
  it('verified users ask doubts in a valid space; bounded reads only', async () => {
    await assertSucceeds(write('ana', `spaces/cse-2/doubts/d${++n}`, by('ana', { title: 'What is a heap?', body: 'Confused about heapify.' })));
    await assertFails(write('ben', `spaces/CSE 2/doubts/d${++n}`, by('ben', { title: 'Bad space', body: '' })));
    await assertFails(write('ben', `spaces/cse-9/doubts/d${++n}`, by('ben', { title: 'Bad year', body: '' })));
    await assertFails(write('ben', `spaces/cse-2/doubts/d${++n}`, by('ben', { title: 'hey', body: '' })));
    await assertFails(write('ben', `spaces/cse-2/doubts/d${++n}`, by('ana', { title: 'Impersonated', body: '' })));
    await assertSucceeds(latest(db('ben'), 'spaces/cse-2/doubts'));
    await assertFails(db('ben').ref('spaces/cse-2/doubts').once('value'));
    await assertFails(latest(db('ben', false), 'spaces/cse-2/doubts'));
  });
  it('anyone can answer; only the asker accepts, and only an existing answer', async () => {
    await seed({
      'spaces/cse-2/doubts/d1': { uid: 'ana', name: 'ana', title: 'What is a heap?', body: '', createdAt: 1 },
    });
    await assertSucceeds(write('ben', 'doubtAnswers/cse-2/d1/a1', by('ben', { text: 'A tree with the heap property.' })));
    await assertFails(write('sen', 'doubtAnswers/cse-2/missing/a1', by('sen', { text: 'orphan' })));
    await assertFails(db('ben').ref('spaces/cse-2/doubts/d1/accepted').set('a1'));
    await assertFails(db('ana').ref('spaces/cse-2/doubts/d1/accepted').set('nope'));
    await assertSucceeds(db('ana').ref('spaces/cse-2/doubts/d1/accepted').set('a1'));
    await assertSucceeds(db('ana').ref('doubtAnswers/cse-2/d1/a1/votes/ana').set(true));
    await assertFails(db('ana').ref('doubtAnswers/cse-2/d1/a1/votes/ben').set(true));
    await assertFails(db('ana').ref('doubtAnswers/cse-2/d1/a1/text').set('edited'));
  });
  it('muted users cannot ask or answer; authors and moderators delete', async () => {
    await seed({
      'moderation/muted/ben': { reason: 'x', by: 'mod', at: 1 },
      'spaces/cse-2/doubts/d1': { uid: 'ana', name: 'ana', title: 'What is a heap?', body: '', createdAt: 1 },
    });
    await assertFails(write('ben', `spaces/cse-2/doubts/d${++n}`, by('ben', { title: 'Muted question', body: '' })));
    await assertFails(write('ben', 'doubtAnswers/cse-2/d1/a9', by('ben', { text: 'muted answer' })));
    await assertFails(db('ben').ref('spaces/cse-2/doubts/d1').remove());
    await assertSucceeds(db('mod').ref('spaces/cse-2/doubts/d1').remove());
  });
});

describe('resources', () => {
  it('only https links of known kinds', async () => {
    const r = (fields) => by('ana', { title: 'DBMS notes', kind: 'notes', url: 'https://drive.google.com/x', ...fields });
    await assertSucceeds(write('ana', `spaces/general/resources/r${++n}`, r()));
    await assertFails(write('ben', `spaces/general/resources/r${++n}`, r({ uid: 'ben', name: 'ben', url: 'javascript:alert(1)' })));
    await assertFails(write('ben', `spaces/general/resources/r${++n}`, r({ uid: 'ben', name: 'ben', url: 'http://insecure.example' })));
    await assertFails(write('ben', `spaces/general/resources/r${++n}`, r({ uid: 'ben', name: 'ben', kind: 'malware' })));
  });
});

describe('events and announcements', () => {
  const ev = (uid, kind = 'event', extra = {}) => by(uid, { kind, title: 'Hackathon', startsAt: Date.now() + 86400e3, audience: 'all', ...extra });
  it('seniors post events; only moderators and admins post announcements; students neither', async () => {
    await assertSucceeds(db('sen').ref('events/e1').set(ev('sen')));
    await assertFails(db('sen').ref('events/e2').set(ev('sen', 'announcement')));
    await assertSucceeds(db('mod').ref('events/e3').set(ev('mod', 'announcement')));
    await assertFails(db('ana').ref('events/e4').set(ev('ana')));
    await assertFails(db('mod').ref('events/e5').set(ev('mod', 'event', { audience: 'everyone!' })));
  });
  it('everyone verified reads events with a bounded query', async () => {
    await assertSucceeds(db('ana').ref('events').orderByChild('startsAt').limitToLast(100).once('value'));
    await assertFails(db('ana').ref('events').once('value'));
  });
});

describe('mentorship', () => {
  const mentor = (uid, extra = {}) => ({ name: uid, subjects: 'DSA, DBMS', available: true, updatedAt: TS, ...extra });
  it('only seniors (or admins) list themselves as mentors', async () => {
    await assertSucceeds(db('sen').ref('mentors/sen').set(mentor('sen')));
    await assertFails(db('ana').ref('mentors/ana').set(mentor('ana')));
    await assertFails(db('sen').ref('mentors/sen').set(mentor('Famous Person')));
    await assertSucceeds(db('ana').ref('mentors').once('value'));
  });
  it('students request an available mentor; the mentor responds once; requesters see their own', async () => {
    await seed({ 'mentors/sen': { name: 'sen', subjects: 'DSA', available: true, updatedAt: 1 } });
    await assertSucceeds(write('ana', 'mentorRequests/sen/r1', by('ana', { message: 'Can you help with DP?' })));
    await assertFails(write('sen', 'mentorRequests/sen/r2', by('sen', { message: 'myself' })));
    await assertSucceeds(db('sen').ref('mentorRequests/sen').once('value'));
    await assertFails(db('ben').ref('mentorRequests/sen').once('value'));
    await assertSucceeds(db('ana').ref('mentorRequests/sen/r1').once('value'));
    await assertFails(db('ben').ref('mentorRequests/sen/r1').once('value'));
    await assertFails(db('ana').ref('mentorRequests/sen/r1/response').set({ outcome: 'accepted', at: TS }));
    await assertSucceeds(db('sen').ref('mentorRequests/sen/r1/response').set({ outcome: 'accepted', note: 'Friday 5 pm, library', at: TS }));
    await assertFails(db('sen').ref('mentorRequests/sen/r1/response').set({ outcome: 'declined', at: TS }));
  });
  it('cannot request an unavailable mentor', async () => {
    await seed({ 'mentors/sen': { name: 'sen', subjects: 'DSA', available: false, updatedAt: 1 } });
    await assertFails(write('ana', 'mentorRequests/sen/r1', by('ana', { message: 'hi' })));
  });
});

describe('notifications', () => {
  const note = (extra = {}) => ({ kind: 'answer', text: 'ben answered your doubt', link: 'community:cse-2:d1', createdAt: TS, ...extra });
  it('others may add one only with a rate-limit stamp; owners read, mark read and delete', async () => {
    await assertFails(db('ben').ref('notifications/ana/n1').set(note()));
    await assertSucceeds(write('ben', 'notifications/ana/n1', note()));
    await assertFails(db('ben').ref('notifications/ana').once('value'));
    await assertSucceeds(db('ana').ref('notifications/ana').once('value'));
    await assertSucceeds(db('ana').ref('notifications/ana/n1/read').set(true));
    await assertFails(db('ana').ref('notifications/ana/n1/text').set('changed'));
    await assertFails(db('ben').ref('notifications/ana/n1').remove());
    await assertSucceeds(db('ana').ref('notifications/ana/n1').remove());
  });
  it('rejects bad kinds and links', async () => {
    await assertFails(write('ben', 'notifications/ana/n2', note({ kind: 'phish' })));
    await assertFails(write('ben', 'notifications/ana/n3', note({ link: 'https://evil.example' })));
  });
});

describe('private follows', () => {
  it('spaces and mentor-request index are owner-only and well-formed', async () => {
    await assertSucceeds(db('ana').ref('userData/ana/spaces/cse-2').set(true));
    await assertFails(db('ana').ref('userData/ana/spaces/bad space').set(true));
    await assertSucceeds(db('ana').ref('userData/ana/mentorRequests/sen:r1').set(true));
    await assertFails(db('ben').ref('userData/ana/spaces/cse-2').set(true));
  });
});
