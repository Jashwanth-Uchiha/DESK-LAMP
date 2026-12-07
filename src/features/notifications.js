// Notification bell (M5). Others add notifications alongside their own rate-limited actions;
// only the owner can read, mark read or delete them (see database.rules.json).

import { ref, query, orderByChild, limitToLast, onValue, update, remove } from 'firebase/database';
import { $, h, show, stateLine } from '../lib/dom.js';
import { parseLink } from '../lib/community.js';

/** Switch to a tab and tell the feature which item to open. */
export function navigate(link) {
  const { tab, parts } = parseLink(link);
  const btn = document.querySelector(`nav.tabs [data-tab="${tab}"]`);
  if (!btn || btn.classList.contains('hidden')) return;
  btn.click();
  window.dispatchEvent(new CustomEvent('desklamp:navigate', { detail: { tab, parts } }));
}

export function mountNotifications({ db, user }) {
  const bell = $('#bell');
  const count = $('#bellCount');
  const panel = $('#bellPanel');
  show(bell, true);
  let items = [];

  const unsub = onValue(query(ref(db, `notifications/${user.uid}`), orderByChild('createdAt'), limitToLast(50)), (snap) => {
    items = [];
    snap.forEach((c) => { items.push({ id: c.key, ...c.val() }); });
    items.reverse();
    const unread = items.filter((n) => !n.read).length;
    count.textContent = unread ? String(unread) : '';
    bell.setAttribute('aria-label', unread ? `Notifications, ${unread} unread` : 'Notifications');
    render();
  }, () => {});

  function render() {
    if (!items.length) { panel.replaceChildren(stateLine('No notifications yet.')); return; }
    panel.replaceChildren(
      h('div', { class: 'bellHead' },
        h('span', { class: 'small dim' }, 'Notifications'),
        h('button', {
          type: 'button', class: 'link',
          onclick: () => {
            const u = {};
            items.filter((n) => !n.read).forEach((n) => { u[`notifications/${user.uid}/${n.id}/read`] = true; });
            if (Object.keys(u).length) update(ref(db), u).catch(() => {});
          },
        }, 'Mark all read')),
      ...items.map((n) => h('div', { class: n.read ? 'bellItem' : 'bellItem unread' },
        h('button', {
          type: 'button', class: 'bellLink',
          onclick: () => {
            if (!n.read) update(ref(db), { [`notifications/${user.uid}/${n.id}/read`]: true }).catch(() => {});
            togglePanel(false);
            navigate(n.link);
          },
        }, n.text, h('div', { class: 'small dim' }, new Date(n.createdAt).toLocaleString())),
        h('button', {
          type: 'button', class: 'link', 'aria-label': 'Dismiss',
          onclick: () => remove(ref(db, `notifications/${user.uid}/${n.id}`)).catch(() => {}),
        }, '✕'))));
  }

  function togglePanel(open = panel.classList.contains('hidden')) {
    show(panel, open);
    bell.setAttribute('aria-expanded', String(open));
  }
  const onBell = () => togglePanel();
  const onDoc = (e) => { if (!panel.contains(e.target) && !bell.contains(e.target)) togglePanel(false); };
  bell.addEventListener('click', onBell);
  document.addEventListener('click', onDoc);

  return () => {
    unsub();
    bell.removeEventListener('click', onBell);
    document.removeEventListener('click', onDoc);
    togglePanel(false);
    show(bell, false);
  };
}
