// "Customize" side panel: lets each person restyle the app (colours, fonts,
// block style, corner shape, button shape, chat bubbles). Changes apply live
// and are saved on this device only.
import { $, $$, h } from '../lib/dom.js';
import {
  THEMES, COLOR_SLOTS, FONTS, DISPLAY_SAME, BUTTON_SHAPES, BUTTON_STYLES, SURFACES, DENSITIES, BUBBLES,
  LIMITS, DEFAULTS, sanitize, resolveColors, colorWarnings, buildAppearance, withTheme,
  BACKDROPS, PHOTO, PHOTO_MAX_CHARS, isPhotoDataUrl, backdropCss,
} from '../lib/customize.js';

const STORE_KEY = 'uiCustom';
const LEGACY_THEME_KEY = 'theme';

let settings = load();
const listeners = new Set();

// Uploaded background photos are big, so they live under their own keys rather than in uiCustom.
const PHOTO_KEYS = { page: 'uiPhoto:page', cards: 'uiPhoto:cards' };
const photos = { page: null, cards: null };
for (const [target, key] of Object.entries(PHOTO_KEYS)) {
  try { const v = localStorage.getItem(key); if (isPhotoDataUrl(v)) photos[target] = v; } catch { /* ignore */ }
}

function load() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) return sanitize(JSON.parse(raw));
    // Before customisation existed only the theme name was stored.
    return sanitize({ theme: localStorage.getItem(LEGACY_THEME_KEY) });
  } catch { return sanitize(null); }
}

function save() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(settings));
    localStorage.setItem(LEGACY_THEME_KEY, settings.theme);
  } catch { /* storage unavailable: settings last for this visit */ }
}

export function getSettings() { return settings; }

/** Apply the current settings to <html>. setProperty is CSSOM, so the CSP allows it. */
export function applyAppearance() {
  const { vars, attrs } = buildAppearance(settings, photos);
  const root = document.documentElement;
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
  for (const [k, v] of Object.entries(attrs)) root.setAttribute(k, v);
  $$('.themeDot').forEach((d) => d.setAttribute('aria-checked', String(d.dataset.theme === settings.theme && !Object.keys(settings.colors).length)));
  listeners.forEach((fn) => fn(settings));
}

/** Replace settings (validated), apply and save. */
export function setSettings(next) {
  settings = sanitize(next);
  applyAppearance();
  save();
}

export function selectTheme(theme) { setSettings(withTheme(settings, theme)); }

const update = (fn) => { const next = structuredClone(settings); fn(next); setSettings(next); };

// ---------------- Panel ----------------

/** A row of toggle tiles; exactly one is pressed. `render(key)` builds the tile's preview. */
function choiceGroup(label, options, getValue, onPick, render, cls = '') {
  const group = h('div', { class: `cz-choices ${cls}`, role: 'group', 'aria-label': label });
  const buttons = Object.keys(options).map((key) => {
    const b = h('button', { type: 'button', class: 'cz-choice', 'data-key': key, 'aria-pressed': 'false', onclick: () => onPick(key) },
      render(key), h('span', { class: 'cz-choiceLabel' }, typeof options[key] === 'string' ? options[key] : options[key].label));
    return b;
  });
  group.append(...buttons);
  listeners.add(() => {
    const v = getValue();
    buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.key === v)));
  });
  return group;
}

function section(title, ...body) {
  return h('section', { class: 'cz-block' }, h('h3', { class: 'cz-head' }, title), ...body);
}

function themeSection() {
  return section('Start from a theme',
    choiceGroup('Theme', THEMES, () => (Object.keys(settings.colors).length ? '' : settings.theme), selectTheme,
      (key) => {
        const t = THEMES[key];
        return h('span', { class: 'cz-themeSwatch', style: { background: t.bg, borderColor: t.line } },
          h('span', { style: { background: t.panel } }), h('span', { style: { background: t.accent } }));
      }, 'cz-themes'),
    h('p', { class: 'dim small cz-note' }, 'Picking a theme resets your custom colours. Fonts and shapes stay.'));
}

function colorSection() {
  const rows = COLOR_SLOTS.map(({ key, label }) => {
    const id = `cz-color-${key}`;
    const input = h('input', {
      type: 'color', id, class: 'cz-color',
      oninput: (e) => update((s) => { s.colors[key] = e.target.value; }),
    });
    const hex = h('span', { class: 'mono small dim cz-hex' });
    const reset = h('button', {
      type: 'button', class: 'cz-reset', title: `Reset ${label.toLowerCase()} to the theme's colour`,
      'aria-label': `Reset ${label.toLowerCase()}`,
      onclick: () => update((s) => { delete s.colors[key]; }),
    }, '↺');
    listeners.add(() => {
      const value = resolveColors(settings)[key];
      if (input.value !== value) input.value = value;
      hex.textContent = value.toUpperCase();
      reset.classList.toggle('hidden', !settings.colors[key]);
    });
    return h('div', { class: 'cz-colorRow' }, input, h('label', { for: id, class: 'grow' }, label), hex, reset);
  });
  const warn = h('p', { class: 'cz-warn small', role: 'status', 'aria-live': 'polite' });
  listeners.add(() => { warn.textContent = colorWarnings(settings).join(' '); warn.classList.toggle('hidden', !warn.textContent); });
  return section('Colours', ...rows, warn);
}

function fontSection() {
  const fontPreview = (key) => h('span', { class: 'cz-fontSample', style: { fontFamily: FONTS[key].stack } }, 'Aa');

  const displaySelect = h('select', {
    id: 'cz-display', class: 'cz-select',
    onchange: (e) => update((s) => { s.font.display = e.target.value; }),
  }, h('option', { value: DISPLAY_SAME }, 'Same as text'),
  ...Object.entries(FONTS).map(([k, f]) => h('option', { value: k }, f.label)));

  const [lo, hi] = LIMITS.scale;
  const scaleOut = h('output', { class: 'small dim', for: 'cz-scale' });
  const scale = h('input', {
    type: 'range', id: 'cz-scale', class: 'cz-range', min: lo, max: hi, step: 5,
    oninput: (e) => update((s) => { s.font.scale = Number(e.target.value); }),
  });
  listeners.add(() => {
    displaySelect.value = settings.font.display;
    scale.value = settings.font.scale;
    scaleOut.textContent = `${settings.font.scale}%`;
  });

  return section('Text',
    h('div', { class: 'cz-label' }, 'Font'),
    choiceGroup('Font', FONTS, () => settings.font.ui, (k) => update((s) => { s.font.ui = k; }), fontPreview, 'cz-fonts'),
    h('div', { class: 'cz-field' }, h('label', { for: 'cz-display', class: 'cz-label' }, 'Headings'), displaySelect),
    h('div', { class: 'cz-field' }, h('div', { class: 'cz-labelRow' }, h('label', { for: 'cz-scale', class: 'cz-label' }, 'Size'), scaleOut), scale));
}

function blockSection() {
  const [lo, hi] = LIMITS.radius;
  const radiusOut = h('output', { class: 'small dim', for: 'cz-radius' });
  const radius = h('input', {
    type: 'range', id: 'cz-radius', class: 'cz-range', min: lo, max: hi, step: 1,
    oninput: (e) => update((s) => { s.blocks.radius = Number(e.target.value); }),
  });
  const glow = h('input', { type: 'checkbox', id: 'cz-glow', onchange: (e) => update((s) => { s.blocks.glow = e.target.checked; }) });
  listeners.add(() => {
    radius.value = settings.blocks.radius;
    radiusOut.textContent = `${settings.blocks.radius}px`;
    glow.checked = settings.blocks.glow;
  });

  return section('Blocks',
    h('p', { class: 'dim small cz-note' }, 'Cards, panels, the header and the tab bar.'),
    h('div', { class: 'cz-label' }, 'Style'),
    choiceGroup('Block style', SURFACES, () => settings.blocks.surface, (k) => update((s) => { s.blocks.surface = k; }),
      (k) => h('span', { class: `cz-surface cz-surface-${k}` }), 'cz-surfaces'),
    h('div', { class: 'cz-field' }, h('div', { class: 'cz-labelRow' }, h('label', { for: 'cz-radius', class: 'cz-label' }, 'Corner roundness'), radiusOut), radius),
    h('div', { class: 'cz-label' }, 'Spacing'),
    choiceGroup('Spacing', DENSITIES, () => settings.blocks.density, (k) => update((s) => { s.blocks.density = k; }), () => null, 'cz-segment'),
    h('label', { class: 'check cz-check', for: 'cz-glow' }, glow, 'Lamp glow behind the page'));
}

function buttonSection() {
  return section('Buttons',
    h('div', { class: 'cz-label' }, 'Shape'),
    choiceGroup('Button shape', BUTTON_SHAPES, () => settings.buttons.shape, (k) => update((s) => { s.buttons.shape = k; }),
      (k) => h('span', { class: 'cz-btnShape', style: { borderRadius: BUTTON_SHAPES[k].btn } }), 'cz-shapes'),
    h('div', { class: 'cz-label' }, 'Style'),
    choiceGroup('Button style', BUTTON_STYLES, () => settings.buttons.style, (k) => update((s) => { s.buttons.style = k; }),
      (k) => h('span', { class: `cz-btnStyle cz-btnStyle-${k}` }), 'cz-shapes'));
}

function bubbleSection() {
  return section('Chat bubbles',
    choiceGroup('Bubble shape', BUBBLES, () => settings.bubbles, (k) => update((s) => { s.bubbles = k; }),
      (k) => h('span', { class: `cz-bubble cz-bubble-${k}` }), 'cz-shapes'));
}

// ---------------- Backgrounds ----------------

/** Read an image file, shrink it to at most `maxSide` px and re-encode it as JPEG. */
function fileToPhoto(file, maxSide) {
  return new Promise((resolve, reject) => {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) { reject(new Error('Choose a JPEG, PNG or WebP image.')); return; }
    if (file.size > 25 * 1024 * 1024) { reject(new Error('That image is too large (over 25 MB).')); return; }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read that file.'));
    reader.onload = () => {
      const img = new Image(); // a data: URL, which the CSP allows (blob: URLs it doesn't)
      img.onerror = () => reject(new Error('Could not open that image.'));
      img.onload = () => {
        const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        for (const q of [0.82, 0.7, 0.55]) {
          const url = canvas.toDataURL('image/jpeg', q);
          if (url.length <= PHOTO_MAX_CHARS && isPhotoDataUrl(url)) { resolve(url); return; }
        }
        reject(new Error('That image is too detailed to store. Try a smaller one.'));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function setPhoto(target, url) {
  try {
    if (url) localStorage.setItem(PHOTO_KEYS[target], url);
    else localStorage.removeItem(PHOTO_KEYS[target]);
  } catch {
    throw new Error('Not enough space on this device to save the photo. Remove the other photo or try a smaller one.');
  }
  photos[target] = url;
}

function backdropPicker(target, label) {
  const note = h('p', { class: 'cz-warn small hidden', role: 'status', 'aria-live': 'polite' });
  const say = (text, isError = true) => {
    note.textContent = text;
    note.classList.toggle('hidden', !text);
    note.classList.toggle('cz-info', !isError);
  };
  const file = h('input', {
    type: 'file', accept: 'image/jpeg,image/png,image/webp', class: 'hidden', 'aria-hidden': 'true', tabindex: '-1',
    onchange: async (e) => {
      const f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!f) return;
      say('Preparing photo…', false);
      try {
        setPhoto(target, await fileToPhoto(f, target === 'page' ? 1920 : 1280));
        say('');
        update((s) => { s.backdrop[target] = PHOTO; });
      } catch (err) { say(err.message); }
    },
  });
  const pick = (key) => {
    if (key === PHOTO && !photos[target]) { file.click(); return; }
    update((s) => { s.backdrop[target] = key; });
  };
  const swatch = (key) => {
    const sw = h('span', { class: `cz-bgSwatch${key === 'none' ? ' cz-bgNone' : ''}` });
    if (key === PHOTO) {
      listeners.add(() => {
        sw.style.background = photos[target] ? backdropCss(PHOTO, photos[target]) : '';
        sw.textContent = photos[target] ? '' : '＋';
      });
    } else if (BACKDROPS[key].css) {
      sw.style.background = BACKDROPS[key].css;
    }
    return sw;
  };
  const upload = h('button', { type: 'button', class: 'btn-ghost cz-mini', onclick: () => file.click() }, 'Upload photo…');
  const remove = h('button', {
    type: 'button', class: 'btn-ghost cz-mini',
    onclick: () => {
      try { setPhoto(target, null); } catch { /* removing can't run out of space */ }
      say('');
      update((s) => { if (s.backdrop[target] === PHOTO) s.backdrop[target] = 'none'; });
    },
  }, 'Remove photo');
  listeners.add(() => remove.classList.toggle('hidden', !photos[target]));
  return [
    h('div', { class: 'cz-label' }, label),
    choiceGroup(`${label} background`, BACKDROPS, () => settings.backdrop[target], pick, swatch, 'cz-bgs'),
    h('div', { class: 'cz-row' }, upload, remove), file, note,
  ];
}

function rangeField(id, label, [lo, hi], get, set, unit) {
  const out = h('output', { class: 'small dim', for: id });
  const input = h('input', {
    type: 'range', id, class: 'cz-range', min: lo, max: hi, step: 1,
    oninput: (e) => update((s) => set(s, Number(e.target.value))),
  });
  listeners.add(() => { input.value = get(); out.textContent = `${get()}${unit}`; });
  return h('div', { class: 'cz-field' }, h('div', { class: 'cz-labelRow' }, h('label', { for: id, class: 'cz-label' }, label), out), input);
}

function backgroundSection() {
  const pageOpts = rangeField('cz-dim', 'Dim the page background', LIMITS.dim, () => settings.backdrop.dim, (s, v) => { s.backdrop.dim = v; }, '%');
  const blurOpts = rangeField('cz-blur', 'Blur', LIMITS.blur, () => settings.backdrop.blur, (s, v) => { s.backdrop.blur = v; }, 'px');
  const tintOpts = rangeField('cz-tint', 'Card tint (higher = easier to read)', LIMITS.tint, () => settings.backdrop.tint, (s, v) => { s.backdrop.tint = v; }, '%');
  listeners.add(() => {
    const pageOn = document.documentElement.getAttribute('data-pagebg') === 'on';
    const cardOn = document.documentElement.getAttribute('data-cardbg') === 'on';
    pageOpts.classList.toggle('hidden', !pageOn);
    blurOpts.classList.toggle('hidden', !pageOn);
    tintOpts.classList.toggle('hidden', !cardOn);
  });
  return section('Background',
    h('p', { class: 'dim small cz-note' }, 'Photos stay on this device. They are resized before saving.'),
    ...backdropPicker('page', 'Behind everything'), pageOpts, blurOpts,
    ...backdropPicker('cards', 'Cards'), tintOpts);
}

let panel; let opener;

function buildPanel() {
  const close = h('button', { type: 'button', class: 'cz-close', 'aria-label': 'Close customizer', onclick: closePanel }, '✕');
  panel = h('aside', {
    id: 'customizer', class: 'customizer hidden', role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': 'czTitle', tabindex: '-1',
    onkeydown: (e) => { if (e.key === 'Escape') { e.stopPropagation(); closePanel(); } },
  },
  h('header', { class: 'cz-top' },
    h('div', {}, h('h2', { id: 'czTitle' }, 'Customize'), h('p', { class: 'dim small' }, 'Changes apply instantly and are saved on this device.')),
    close),
  h('div', { class: 'cz-body' },
    themeSection(), colorSection(), backgroundSection(), fontSection(), blockSection(), buttonSection(), bubbleSection()),
  h('footer', { class: 'cz-foot' },
    h('button', {
      type: 'button', class: 'btn-ghost warnBtn',
      onclick: () => setSettings({ ...structuredClone(DEFAULTS), theme: settings.theme }),
    }, 'Reset everything'),
    h('button', { type: 'button', class: 'btn', onclick: closePanel }, 'Done')));
  document.body.append(panel);
}

function openPanel() {
  panel.classList.remove('hidden');
  document.body.classList.add('cz-open');
  opener.setAttribute('aria-expanded', 'true');
  panel.focus();
}

function closePanel() {
  if (panel.classList.contains('hidden')) return;
  panel.classList.add('hidden');
  document.body.classList.remove('cz-open');
  opener.setAttribute('aria-expanded', 'false');
  opener.focus();
}

/** Call once at startup: applies saved settings and wires the Customize button. */
export function initCustomizer() {
  applyAppearance();
  opener = $('#customizeBtn');
  if (!opener) return;
  buildPanel();
  applyAppearance(); // fill the new panel's controls
  opener.addEventListener('click', () => (panel.classList.contains('hidden') ? openPanel() : closePanel()));
}

/** Hide the panel (e.g. on sign-out). */
export function hideCustomizer() {
  if (!panel) return;
  panel.classList.add('hidden');
  document.body.classList.remove('cz-open');
  opener.setAttribute('aria-expanded', 'false');
}
