// Rules tests for weekly goals, learning progress and opt-in sharing (M6).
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
beforeEach(async () => {
  await env.clearDatabase();
  await env.withSecurityRulesDisabled((ctx) => ctx.database().ref().update({
    'publicProfiles/ana': { displayName: 'ana' }, 'publicProfiles/ben': { displayName: 'ben' },
  }));
});
const db = (uid, verified = true) => env.authenticatedContext(uid, { email_verified: verified }).database();

describe('weekly goals', () => {
  const goal = (extra = {}) => ({ text: 'Solve 10 DP problems', target: 10, done: 0, createdAt: TS, ...extra });
  it('owner adds and updates goals within limits', async () => {
    await assertSucceeds(db('ana').ref('userData/ana/goals/2026-W50/g1').set(goal()));
    await assertSucceeds(db('ana').ref('userData/ana/goals/2026-W50/g1/done').set(4));
    await assertFails(db('ana').ref('userData/ana/goals/2026-W50/g1/done').set(11));
    await assertFails(db('ana').ref('userData/ana/goals/2026-W50/g2').set(goal({ target: 0 })));
    await assertFails(db('ana').ref('userData/ana/goals/week50/g3').set(goal()));
    await assertFails(db('ben').ref('userData/ana/goals/2026-W50/g4').set(goal()));
    await assertFails(db('ben').ref('userData/ana/goals').once('value'));
  });
});

describe('learning progress', () => {
  it('done cannot exceed total; owner only', async () => {
    const sub = (extra = {}) => ({ name: 'DBMS', total: 12, done: 3, updatedAt: TS, ...extra });
    await assertSucceeds(db('ana').ref('userData/ana/subjects/s1').set(sub()));
    await assertFails(db('ana').ref('userData/ana/subjects/s2').set(sub({ done: 13 })));
    await assertFails(db('ana').ref('userData/ana/subjects/s3').set(sub({ updatedAt: 1 })));
    await assertFails(db('ben').ref('userData/ana/subjects/s4').set(sub()));
  });
});

describe('opt-in sharing', () => {
  const share = (name = 'ana', extra = {}) => ({ name, week: '2026-W50', focus: 12, goalsDone: 3, goalsTotal: 5, streak: 4, updatedAt: TS, ...extra });
  it('only the owner shares, under their own name, with sane numbers; verified users read', async () => {
    await assertSucceeds(db('ana').ref('sharedProgress/ana').set(share()));
    await assertFails(db('ana').ref('sharedProgress/ana').set(share('Topper')));
    await assertFails(db('ana').ref('sharedProgress/ana').set(share('ana', { goalsDone: 6 })));
    await assertFails(db('ana').ref('sharedProgress/ana').set(share('ana', { focus: 5000 })));
    await assertFails(db('ben').ref('sharedProgress/ana').set(share()));
    await assertSucceeds(db('ben').ref('sharedProgress').once('value'));
    await assertFails(db('ben', false).ref('sharedProgress').once('value'));
    await assertSucceeds(db('ana').ref('sharedProgress/ana').remove());
    await assertSucceeds(db('ana').ref('userData/ana/settings/shareProgress').set(true));
    await assertFails(db('ana').ref('userData/ana/settings/other').set(true));
  });
});
