// Rules tests for spam and duplicate flags (M7). Run with: npm run test:rules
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
const SPAM = 'FREE MONEY click here www.win.xyz';
const flag = (fields) => ({
  kind: 'post', targetId: 'p1', targetUid: 'ana', text: SPAM, score: 80, reasons: 'keywords,links', source: 'author', by: 'ana', createdAt: TS, ...fields,
});
/** Author posts an item and flags it in the same write, as the app does. */
const postWithFlag = (uid, pid, flagFields = {}, text = SPAM) => db(uid).ref().update({
  [`posts/${pid}`]: { uid, name: uid, text, createdAt: TS },
  [`rateLimit/${uid}`]: TS,
  [`autoFlags/post_${pid}`]: flag({ targetId: pid, targetUid: uid, by: uid, text, ...flagFields }),
});

beforeEach(async () => {
  await seedUser('ana'); await seedUser('ben'); await seedUser('mod', 'moderator');
});

describe('autoFlags', () => {
  it('the author flags their own new item in the same write', async () => {
    await assertSucceeds(postWithFlag('ana', 'p1'));
    await assertFails(db('ana').ref('autoFlags').orderByChild('createdAt').limitToLast(10).once('value'));
    await assertSucceeds(db('mod').ref('autoFlags').orderByChild('createdAt').limitToLast(10).once('value'));
  });
  it('rejects flags that do not match the item, or flag someone else', async () => {
    await assertFails(postWithFlag('ana', 'p2', { text: 'something else' }));
    await assertFails(postWithFlag('ana', 'p3', { targetId: 'p999' }));
    await assertFails(postWithFlag('ana', 'p4', { source: 'scan' }));
    await assertFails(postWithFlag('ana', 'p5', { score: 140 }));
    // ben can't flag ana's post (that's what reports are for)
    await seed({ 'posts/p6': { uid: 'ana', name: 'ana', text: SPAM, createdAt: 1 } });
    await assertFails(db('ben').ref().update({
      [`autoFlags/post_p6`]: flag({ targetId: 'p6', by: 'ben' }), [`rateLimit/ben`]: TS,
    }));
    await assertFails(db('ben').ref().update({
      [`autoFlags/post_p6`]: flag({ targetId: 'p6', by: 'ben', source: 'scan' }),
    }));
  });
  it('without the rate-limit stamp an author cannot write flags on their own', async () => {
    await seed({ 'posts/p7': { uid: 'ana', name: 'ana', text: SPAM, createdAt: 1 } });
    await assertFails(db('ana').ref('autoFlags/post_p7').set(flag({ targetId: 'p7' })));
  });
  it('moderators flag existing items from a scan or model file, once', async () => {
    await seed({
      'posts/p8': { uid: 'ana', name: 'ana', text: SPAM, createdAt: 1 },
      'rooms/general/messages/m1': { uid: 'ben', name: 'ben', text: 'hello hello hello', createdAt: 1 },
    });
    await assertSucceeds(db('mod').ref('autoFlags/post_p8').set(flag({ targetId: 'p8', source: 'scan', by: 'mod' })));
    await assertFails(db('mod').ref('autoFlags/post_p8').set(flag({ targetId: 'p8', source: 'model', by: 'mod' })));
    await assertSucceeds(db('mod').ref('autoFlags/chat_m1').set(flag({ kind: 'chat', targetId: 'm1', targetUid: 'ben', text: 'hello hello hello', source: 'model', by: 'mod' })));
    await assertFails(db('mod').ref('autoFlags/chat_p8').set(flag({ targetId: 'p8', source: 'scan', by: 'mod' }))); // id must be kind_targetId
    await assertFails(db('mod').ref('autoFlags/post_p9').set(flag({ targetId: 'p9', source: 'scan', by: 'mod' }))); // no such item
  });
  it('only moderators resolve a flag, with an audit-log entry; flags cannot be deleted', async () => {
    await postWithFlag('ana', 'p10');
    const resolve = (uid, logId, action = 'reviewFlag') => db(uid).ref().update({
      [`auditLog/${logId}`]: { by: uid, at: TS, action, target: 'autoFlags/post_p10' },
      'autoFlags/post_p10/resolution': { by: uid, at: TS, outcome: 'dismissed', logId },
    });
    await assertFails(resolve('ana', 'l1'));
    await assertFails(db('mod').ref('autoFlags/post_p10/resolution').set({ by: 'mod', at: TS, outcome: 'dismissed', logId: 'nolog' }));
    await assertFails(resolve('mod', 'l2', 'hide'));
    await assertSucceeds(resolve('mod', 'l3'));
    await assertFails(resolve('mod', 'l4')); // already resolved
    await assertFails(db('mod').ref('autoFlags/post_p10').remove());
    await assertFails(db('ana').ref('autoFlags/post_p10').remove());
  });
});
