// Per-item actions on chat messages and discussion posts: report, delete, and the
// moderator tools (hide, mute or suspend the author). Every moderator action is written
// with its audit-log entry in one update; see src/lib/moderation.js.

import { ref, push, update, remove, serverTimestamp } from 'firebase/database';
import { h } from '../lib/dom.js';
import { ask } from '../lib/dialog.js';
import { dbErrorMessage } from '../lib/errors.js';
import {
  feedTarget, hideUpdate, deleteUpdate, restrictUpdate, reportUpdate, untilFor,
} from '../lib/moderation.js';
import { markSent, secondsToWait } from './feed.js';

export const isModRole = (role) => role === 'moderator' || role === 'admin';

const newLogId = (db) => push(ref(db, 'auditLog')).key;

/**
 * Build the "⋯" menu for one item. `say(text, ok)` shows a status line near the feed.
 * kind: 'chat' | 'post'. Returns null when there is nothing to offer.
 */
export function itemMenu({ db, user, role }, kind, item, say) {
  const mine = item.uid === user.uid;
  const mod = isModRole(role);
  const target = feedTarget(kind, item.id);
  const noun = kind === 'chat' ? 'message' : 'post';
  const buttons = [];

  const run = async (fn, okText, deniedText) => {
    try { await fn(); if (okText) say(okText, true); }
    catch (e) { say(dbErrorMessage(e, { denied: deniedText })); }
  };

  if (!mine && !item.hidden) {
    buttons.push(['Report', async () => {
      const wait = secondsToWait();
      if (wait) { say(`Wait ${wait} s before sending another report.`); return; }
      const a = await ask({
        title: `Report this ${noun}`,
        body: 'Moderators will see the text and your reason. The author will not see who reported it.',
        reason: true, reasonLabel: 'What is wrong with it?', confirmLabel: 'Send report',
      });
      if (!a) return;
      const key = push(ref(db, 'reports')).key;
      await run(async () => {
        await update(ref(db), reportUpdate({ by: user.uid, key, kind, item, reason: a.reason, ts: serverTimestamp() }));
        markSent();
      }, 'Thanks. A moderator will look at it.', 'Could not send the report. Wait a few seconds and try again.');
    }]);
  }

  if (mine) {
    buttons.push(['Delete', async () => {
      const a = await ask({ title: `Delete your ${noun}?`, body: 'This cannot be undone.', confirmLabel: 'Delete', danger: true });
      if (a) await run(() => remove(ref(db, target)), 'Deleted.');
    }]);
  }

  if (mod && !mine) {
    buttons.push([item.hidden ? 'Unhide' : 'Hide', async () => {
      const a = await ask(item.hidden
        ? { title: `Unhide this ${noun}?`, body: 'Everyone will see it again.', confirmLabel: 'Unhide' }
        : { title: `Hide this ${noun}?`, body: 'Its text is replaced with "Hidden by a moderator" in the app.', reason: true, confirmLabel: 'Hide' });
      if (!a) return;
      await run(() => update(ref(db), hideUpdate({
        by: user.uid, target, logId: newLogId(db), ts: serverTimestamp(), hidden: !item.hidden, note: a.reason,
      })), item.hidden ? 'Unhidden.' : 'Hidden.');
    }]);
    buttons.push(['Delete', async () => {
      const a = await ask({ title: `Delete this ${noun}?`, body: `By ${item.name}. This cannot be undone.`, reason: true, confirmLabel: 'Delete', danger: true });
      if (!a) return;
      await run(() => update(ref(db), deleteUpdate({ by: user.uid, target, logId: newLogId(db), ts: serverTimestamp(), note: a.reason })), 'Deleted.');
    }]);
    for (const [kindName, label, verb] of [['muted', 'Mute author', 'mute'], ['suspended', 'Suspend author', 'suspend']]) {
      buttons.push([label, async () => {
        const a = await ask({
          title: `${verb === 'mute' ? 'Mute' : 'Suspend'} ${item.name}?`,
          body: verb === 'mute'
            ? 'They can read and vote, but cannot post or chat.'
            : 'They cannot post, chat, vote or report. Their private tasks and timer still work.',
          reason: true, duration: true, confirmLabel: verb === 'mute' ? 'Mute' : 'Suspend', danger: true,
        });
        if (!a) return;
        await run(() => update(ref(db), restrictUpdate({
          by: user.uid, kind: kindName, uid: item.uid, reason: a.reason, until: untilFor(a.duration),
          logId: newLogId(db), ts: serverTimestamp(),
        })), `${item.name} is ${kindName}.`, "You can't restrict moderators or admins.");
      }]);
    }
  }

  if (!buttons.length) return null;
  const details = h('details', { class: 'itemMenu' },
    h('summary', { 'aria-label': `Actions for this ${noun}` }, '⋯'),
    h('div', { class: 'itemMenuList', role: 'group' },
      ...buttons.map(([label, fn]) => h('button', {
        type: 'button',
        onclick: (e) => { e.currentTarget.closest('details').open = false; fn(); },
      }, label))));
  return details;
}
