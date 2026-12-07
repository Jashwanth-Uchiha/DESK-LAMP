// Rules tests for anonymous counselling (M3). Run with: npm run test:rules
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
/** How the app opens a request: owner link, session, private index and rate-limit stamp in one write. */
const request = (uid, fields = {}, sid = `s${++n}`) => db(uid).ref().update({
  [`counselling/owners/${sid}`]: uid,
  [`counselling/sessions/${sid}`]: { alias: 'Quiet Owl', topic: 'Exam stress', status: 'open', createdAt: TS, ...fields },
  [`userData/${uid}/counselling/${sid}`]: true,
  [`rateLimit/${uid}`]: TS,
});
const session = (status = 'open', extra = {}) => ({ alias: 'Quiet Owl', topic: 'Exam stress', status, createdAt: 1, ...extra });
const claim = (uid, sid = 's1') => db(uid).ref(`counselling/sessions/${sid}`).update({ status: 'active', counselorUid: uid, counselorName: uid });

beforeEach(async () => {
  await seedUser('stu');
  await seedUser('other');
  await seedUser('coun', 'counselor');
  await seedUser('coun2', 'counselor');
  await seedUser('mod', 'moderator');
  await seedUser('root', 'admin');
});

describe('requests', () => {
  it('a verified student can open a request', async () => {
    await assertSucceeds(request('stu'));
  });
  it('unverified users, extra fields and claiming someone else\'s sid are refused', async () => {
    await assertFails(db('stu', false).ref().update({
      'counselling/owners/x': 'stu',
      'counselling/sessions/x': session('open', { createdAt: TS }),
      'rateLimit/stu': TS,
    }));
    await assertFails(request('stu', { uid: 'stu' }));
    await assertFails(request('stu', { status: 'active' }));
    await assertFails(db('stu').ref('counselling/owners/taken').set('other'));
    await seed({ 'counselling/owners/s1': 'other', 'counselling/sessions/s1': session() });
    await assertFails(db('stu').ref('counselling/owners/s1').set('stu'));
  });
  it('requests are rate-limited', async () => {
    await assertSucceeds(request('stu'));
    await assertFails(request('stu'));
  });
});

describe('anonymity and privacy', () => {
  beforeEach(async () => {
    await seed({ 'counselling/owners/s1': 'stu', 'counselling/sessions/s1': session(), 'userData/stu/counselling/s1': true });
  });
  it('counselors see the queue but never who owns a session', async () => {
    await assertSucceeds(db('coun').ref('counselling/sessions').orderByChild('createdAt').limitToLast(50).once('value'));
    await assertFails(db('coun').ref('counselling/owners/s1').once('value'));
    await assertFails(db('coun').ref('counselling/owners').once('value'));
  });
  it('students, moderators and admins cannot list sessions or read owners', async () => {
    for (const uid of ['other', 'mod', 'root']) {
      await assertFails(db(uid).ref('counselling/sessions').orderByChild('createdAt').limitToLast(50).once('value'));
      await assertFails(db(uid).ref('counselling/sessions/s1').once('value'));
      await assertFails(db(uid).ref('counselling/owners/s1').once('value'));
      await assertFails(db(uid).ref('counselling/messages/s1').once('value'));
    }
  });
  it('the student can read their own session and owner link', async () => {
    await assertSucceeds(db('stu').ref('counselling/sessions/s1').once('value'));
    await assertSucceeds(db('stu').ref('counselling/owners/s1').once('value'));
  });
});

describe('claiming, messaging and ending', () => {
  beforeEach(async () => {
    await seed({ 'counselling/owners/s1': 'stu', 'counselling/sessions/s1': session() });
  });
  it('only a counselor can claim an open session, and only for themselves', async () => {
    await assertFails(claim('stu'));
    await assertFails(claim('mod'));
    await assertFails(db('coun').ref('counselling/sessions/s1').update({ status: 'active', counselorUid: 'coun2' }));
    await assertSucceeds(claim('coun'));
    await assertFails(claim('coun2'));
  });
  it('only the student and the assigned counselor can read and write messages, in their own voice', async () => {
    await claim('coun');
    const m = (from, text = 'hi') => ({ from, text, createdAt: TS });
    await assertSucceeds(db('stu').ref('counselling/messages/s1').push(m('student')));
    await assertSucceeds(db('coun').ref('counselling/messages/s1').push(m('counselor')));
    await assertFails(db('stu').ref('counselling/messages/s1').push(m('counselor')));
    await assertFails(db('coun').ref('counselling/messages/s1').push(m('student')));
    await assertFails(db('coun2').ref('counselling/messages/s1').push(m('counselor')));
    await assertFails(db('coun2').ref('counselling/messages/s1').once('value'));
    await assertSucceeds(db('coun').ref('counselling/messages/s1').once('value'));
    await assertSucceeds(db('stu').ref('counselling/messages/s1').once('value'));
    await assertFails(db('stu').ref('counselling/messages/s1').push(m('student', 'x'.repeat(2001))));
  });
  it('the student can write before a counselor joins', async () => {
    await assertSucceeds(db('stu').ref('counselling/messages/s1').push({ from: 'student', text: 'more detail', createdAt: TS }));
  });
  it('either side can end a session; nobody else can; closed is final', async () => {
    await claim('coun');
    await assertFails(db('coun2').ref('counselling/sessions/s1/status').set('closed'));
    await assertFails(db('other').ref('counselling/sessions/s1/status').set('closed'));
    await assertSucceeds(db('stu').ref('counselling/sessions/s1/status').set('closed'));
    await assertFails(db('coun').ref('counselling/sessions/s1/status').set('active'));
    await assertFails(db('stu').ref('counselling/messages/s1').push({ from: 'student', text: 'hi', createdAt: TS }));
  });
  it('an unassigned counselor cannot close someone else\'s open request', async () => {
    await assertFails(db('coun2').ref('counselling/sessions/s1/status').set('closed'));
  });
  it('the counselor or student can flag urgent help; the student can share their name', async () => {
    await claim('coun');
    await assertSucceeds(db('coun').ref('counselling/sessions/s1/urgent').set({ by: 'counselor', at: TS }));
    await assertFails(db('coun').ref('counselling/sessions/s1/sharedName').set('stu'));
    await assertFails(db('stu').ref('counselling/sessions/s1/sharedName').set('Someone Else'));
    await assertSucceeds(db('stu').ref('counselling/sessions/s1/sharedName').set('stu'));
    await assertFails(db('other').ref('counselling/sessions/s1/urgent').set({ by: 'student', at: TS }));
  });
  it('session details cannot be edited after creation', async () => {
    await assertFails(db('stu').ref('counselling/sessions/s1/topic').set('changed'));
    await assertFails(db('stu').ref('counselling/sessions/s1').remove());
  });
});

describe('availability and private index', () => {
  it('counselors publish availability under their own name; students read it', async () => {
    const a = (name = 'coun') => ({ displayName: name, available: true, note: 'Mon-Fri 4-6 pm', updatedAt: TS });
    await assertSucceeds(db('coun').ref('counselling/availability/coun').set(a()));
    await assertFails(db('coun').ref('counselling/availability/coun').set(a('Dr Fake')));
    await assertFails(db('stu').ref('counselling/availability/stu').set(a('stu')));
    await assertFails(db('coun').ref('counselling/availability/coun2').set(a('coun2')));
    await assertSucceeds(db('stu').ref('counselling/availability').once('value'));
    await assertFails(db('stu', false).ref('counselling/availability').once('value'));
  });
  it('a student can only index sessions they own', async () => {
    await seed({ 'counselling/owners/s1': 'stu', 'counselling/owners/s2': 'other' });
    await assertSucceeds(db('stu').ref('userData/stu/counselling/s1').set(true));
    await assertFails(db('stu').ref('userData/stu/counselling/s2').set(true));
  });
});
