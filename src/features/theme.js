import { $, h } from '../lib/dom.js';
import { THEMES } from '../lib/customize.js';
import { getSettings, selectTheme, applyAppearance } from './customize.js';

export { THEMES };

/** Switch to a preset theme (clears custom colours, keeps fonts and shapes). */
export function applyTheme(name) { selectTheme(name); }

export function initThemePicker() {
  const row = $('#themeRow');
  row.replaceChildren(...Object.entries(THEMES).map(([key, t]) => h('button', {
    type: 'button', role: 'radio', class: 'themeDot', 'data-theme': key,
    'aria-label': `${t.label} theme`, title: t.label, 'aria-checked': String(getSettings().theme === key),
    style: { background: t.accent, boxShadow: `inset 0 0 0 7px ${t.bg}` },
    onclick: () => applyTheme(key),
  })));
  applyAppearance();
}
