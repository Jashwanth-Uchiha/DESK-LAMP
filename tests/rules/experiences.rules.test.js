// Rules tests for the senior experience portal (M4). Run with: npm run test:rules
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
const exp = (uid, extra = {}) => ({
  uid, name: uid, title: 'My placement story', body: 'x'.repeat(40), category: 'placement',
  gradYear: 2025, tags: { 'cse': true, 'google': true }, status: 'pending', createdAt: TS, ...extra,
});
const submit = (uid, extra) => db(uid).ref().update({ [`experiences/e${++n}`]: exp(uid, extra), [`rateLimit/${uid}`]: TS });
const seeded = (uid, status, extra = {}) => ({ ...exp(uid, extra), status, createdAt: 1 });
const approved = (d) => d.ref('experiences').orderByChild('status').equalTo('approved').limitToLast(100).once('value');
const review = (mod, eid, outcome, extra = {}) => db(mod).ref().update({
  [`auditLog/L${++n}`]: { by: mod, at: TS, action: outcome === 'approved' ? 'approve' : 'reject', target: `experiences/${eid}` },
  [`experiences/${eid}/status`]: outcome,
  [`experiences/${eid}/review`]: { by: mod, at: TS, outcome, logId: `L${n}`, ...extra },
});

beforeEach(async () => {
  await seedUser('sen', 'senior');
  await seedUser('stu');
  await seedUser('mod', 'moderator');
  await seedUser('root', 'admin');
});

describe('submitting', () => {
  it('seniors and admins can submit; students cannot', async () => {
    await assertSucceeds(submit('sen'));
    await assertSucceeds(submit('root'));
    await assertFails(submit('stu'));
  });
  it('new experiences must be pending, well-formed and in the author\'s name', async () => {
    await assertFails(submit('sen', { status: 'approved' }));
    await assertFails(submit('sen', { name: 'Someone Famous' }));
    await assertFails(submit('sen', { body: 'too short' }));
    await assertFails(submit('sen', { category: 'gossip' }));
    await assertFails(submit('sen', { gradYear: 1800 }));
    await assertFails(submit('sen', { tags: { 'Bad Tag!': true } }));
    await assertFails(submit('sen', { extra: 1 }));
  });
  it('muted seniors cannot submit; submissions are rate-limited', async () => {
    await assertSucceeds(submit('sen'));
    await assertFails(submit('sen'));
    await seed({ 'moderation/muted/root': { reason: 'x', by: 'mod', at: 1 } });
    await assertFails(submit('root'));
  });
});

describe('visibility', () => {
  beforeEach(async () => {
    await seed({ 'experiences/a': seeded('sen', 'approved'), 'experiences/p': seeded('sen', 'pending') });
  });
  it('verified users read approved experiences only through the approved query', async () => {
    await assertSucceeds(approved(db('stu')));
    await assertFails(approved(db('stu', false)));
    await assertFails(db('stu').ref('experiences').orderByChild('status').equalTo('pending').limitToLast(10).once('value'));
    await assertFails(db('stu').ref('experiences').limitToLast(10).once('value'));
    await assertFails(db('stu').ref('experiences/p').once('value'));
  });
  it('authors can list their own submissions; moderators can see the pending queue', async () => {
    await assertSucceeds(db('sen').ref('experiences').orderByChild('uid').equalTo('sen').limitToLast(50).once('value'));
    await assertFails(db('stu').ref('experiences').orderByChild('uid').equalTo('sen').limitToLast(50).once('value'));
    await assertSucceeds(db('mod').ref('experiences').orderByChild('status').equalTo('pending').limitToLast(50).once('value'));
  });
});

describe('reviewing', () => {
  beforeEach(async () => { await seed({ 'experiences/p': seeded('sen', 'pending') }); });
  it('moderators approve or reject with a log entry', async () => {
    await assertSucceeds(review('mod', 'p', 'approved'));
    await seed({ 'experiences/q': seeded('sen', 'pending') });
    await assertSucceeds(review('mod', 'q', 'rejected', { note: 'Please remove names' }));
  });
  it('the author and students cannot approve; status cannot change without a review', async () => {
    await assertFails(review('sen', 'p', 'approved'));
    await assertFails(review('stu', 'p', 'approved'));
    await assertFails(db('mod').ref('experiences/p/status').set('approved'));
  });
  it('content cannot be edited after submission; the author or a moderator can delete', async () => {
    await assertFails(db('sen').ref('experiences/p/title').set('Changed'));
    await assertFails(db('stu').ref('experiences/p').remove());
    await assertSucceeds(db('sen').ref('experiences/p').remove());
  });
});

describe('questions and bookmarks', () => {
  beforeEach(async () => {
    await seed({ 'experiences/a': seeded('sen', 'approved'), 'experiences/p': seeded('sen', 'pending') });
  });
  const q = (uid, eid = 'a', text = 'How did you prepare?') => db(uid).ref().update({
    [`experienceQuestions/${eid}/q${++n}`]: { uid, name: uid, text, createdAt: TS },
    [`rateLimit/${uid}`]: TS,
  });
  it('anyone verified can ask on an approved experience, not a pending one', async () => {
    await assertSucceeds(q('stu'));
    await assertFails(q('mod', 'p'));
    await assertFails(q('root', 'a', ''));
  });
  it('only the author answers; questions are readable on approved experiences', async () => {
    await seed({ 'experienceQuestions/a/q1': { uid: 'stu', name: 'stu', text: 'How?', createdAt: 1 } });
    await assertFails(db('stu').ref('experienceQuestions/a/q1/answer').set({ text: 'me', at: TS }));
    await assertSucceeds(db('sen').ref('experienceQuestions/a/q1/answer').set({ text: 'Practice daily.', at: TS }));
    await assertSucceeds(db('stu').ref('experienceQuestions/a').once('value'));
    await assertFails(db('stu').ref('experienceQuestions/p').once('value'));
  });
  it('bookmarks are private to their owner', async () => {
    await assertSucceeds(db('stu').ref('userData/stu/bookmarks/a').set(true));
    await assertFails(db('sen').ref('userData/stu/bookmarks/a').set(true));
    await assertFails(db('sen').ref('userData/stu/bookmarks').once('value'));
  });
});
