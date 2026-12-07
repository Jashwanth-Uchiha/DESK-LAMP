// Accessible confirmation dialog built on <dialog>. No inline handlers, so it works under the CSP.
import { $, h } from './dom.js';
import { DURATIONS } from './moderation.js';

/**
 * Ask the user to confirm an action, optionally with a reason and a duration.
 * Resolves to { reason, duration } on confirm, or null on cancel.
 */
export function ask({ title, body, confirmLabel = 'Confirm', danger = false, reason = false, reasonLabel = 'Reason', duration = false }) {
  const dlg = $('#appDialog');
  return new Promise((resolve) => {
    const reasonInput = reason
      ? h('textarea', { id: 'dlgReason', maxlength: '500', rows: '3', required: true })
      : null;
    const durationSelect = duration
      ? h('select', { id: 'dlgDuration' }, ...DURATIONS.map((d) => h('option', { value: d.id, selected: d.id === '1d' }, d.label)))
      : null;
    const err = h('p', { class: 'form-msg', role: 'alert' });
    const form = h('form', { method: 'dialog', class: 'dlg-form' },
      h('h2', { id: 'dlgTitle' }, title),
      body ? h('p', { class: 'dim dlg-body' }, body) : null,
      reasonInput ? h('label', { for: 'dlgReason' }, reasonLabel) : null,
      reasonInput,
      durationSelect ? h('label', { for: 'dlgDuration' }, 'For how long') : null,
      durationSelect,
      err,
      h('div', { class: 'dlg-buttons' },
        h('button', { type: 'button', class: 'btn-ghost', value: 'cancel', onclick: () => finish(null) }, 'Cancel'),
        h('button', { type: 'submit', class: danger ? 'btn danger' : 'btn' }, confirmLabel)));

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = reasonInput ? reasonInput.value.trim() : '';
      if (reasonInput && !text) { err.textContent = 'Add a short reason.'; reasonInput.focus(); return; }
      finish({ reason: text, duration: durationSelect ? durationSelect.value : null });
    });

    function onCancel(e) { e.preventDefault(); finish(null); }
    function finish(result) {
      dlg.removeEventListener('cancel', onCancel);
      dlg.close();
      dlg.replaceChildren();
      resolve(result);
    }

    dlg.setAttribute('aria-labelledby', 'dlgTitle');
    dlg.replaceChildren(form);
    dlg.addEventListener('cancel', onCancel);
    dlg.showModal();
    (reasonInput || form.querySelector('button[type=submit]')).focus();
  });
}
