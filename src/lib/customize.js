// Appearance settings: the preset themes, the customisation options, and the
// pure logic that turns a saved settings object into CSS variables and
// <html> data attributes. No DOM access here so it can be unit tested.
//
// Settings come from localStorage, which the user (or an extension) can edit,
// so everything is checked against these tables before it reaches the page.

export const THEMES = {
  desklamp: { label: 'Desk Lamp', bg: '#12151c', panel: '#191d27', panel2: '#1f2430', line: '#2b3141', accent: '#e8a33d', accentDim: '#8a6528', text: '#e9e7e1', textDim: '#8b90a0', green: '#6fae8c', mine: '#25532f' },
  daylight: { label: 'Daylight', bg: '#f2f0e8', panel: '#ffffff', panel2: '#eae7db', line: '#d9d5c6', accent: '#3f6b5e', accentDim: '#5d7a70', text: '#242320', textDim: '#5f5e55', green: '#3f6b5e', mine: '#d4e6d8' },
  forest: { label: 'Forest', bg: '#0f1712', panel: '#152019', panel2: '#1b2a21', line: '#26392c', accent: '#8fbf6d', accentDim: '#5f8f49', text: '#e7ece4', textDim: '#8fa08c', green: '#8fbf6d', mine: '#25532f' },
  ocean: { label: 'Ocean', bg: '#0b1420', panel: '#101d2e', panel2: '#152437', line: '#1f3247', accent: '#5ec8d8', accentDim: '#3a8a96', text: '#e7f2f5', textDim: '#7ea0ac', green: '#5ec8d8', mine: '#1d4a5a' },
  sunset: { label: 'Sunset', bg: '#1c1018', panel: '#241621', panel2: '#2c1b28', line: '#3d2436', accent: '#e6875a', accentDim: '#a85f3c', text: '#f3e6e0', textDim: '#b08a90', green: '#e6875a', mine: '#5a2f3a' },
};

/** Colours the user can pick directly. Everything else is derived from these. */
export const COLOR_SLOTS = [
  { key: 'accent', label: 'Accent' },
  { key: 'bg', label: 'Background' },
  { key: 'panel', label: 'Cards' },
  { key: 'text', label: 'Text' },
  { key: 'mine', label: 'My chat bubbles' },
];

/** Fonts are system stacks only: the CSP (font-src 'self') blocks web fonts. */
export const FONTS = {
  system: { label: 'System', stack: 'ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, "Helvetica Neue", Arial, sans-serif' },
  rounded: { label: 'Rounded', stack: 'ui-rounded, "SF Pro Rounded", "Nunito", "Varela Round", "Arial Rounded MT Bold", system-ui, sans-serif' },
  geometric: { label: 'Geometric', stack: '"Avenir Next", Avenir, Montserrat, Corbel, "URW Gothic", "Century Gothic", sans-serif' },
  humanist: { label: 'Humanist', stack: 'Seravek, "Gill Sans Nova", Ubuntu, Calibri, "DejaVu Sans", "Source Sans Pro", sans-serif' },
  serif: { label: 'Book serif', stack: '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif' },
  slab: { label: 'Slab', stack: 'Rockwell, "Roboto Slab", "Courier Prime", "DejaVu Serif", Georgia, serif' },
  mono: { label: 'Code', stack: 'ui-monospace, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace' },
  typewriter: { label: 'Typewriter', stack: '"American Typewriter", "Courier New", Courier, monospace' },
  hand: { label: 'Handwritten', stack: '"Bradley Hand", "Segoe Print", "Chalkboard SE", "Comic Neue", "Comic Sans MS", cursive' },
};
/** Heading font can follow the body font. */
export const DISPLAY_SAME = 'same';

export const BUTTON_SHAPES = {
  classic: { label: 'Classic', btn: 'var(--r-sm)', pill: '999px' },
  pill: { label: 'Pill', btn: '999px', pill: '999px' },
  rounded: { label: 'Rounded', btn: '10px', pill: '10px' },
  square: { label: 'Square', btn: '0px', pill: '0px' },
  leaf: { label: 'Leaf', btn: '16px 3px', pill: '16px 3px' },
  tab: { label: 'Tab', btn: '12px 12px 3px 3px', pill: '12px 12px 3px 3px' },
};
export const BUTTON_STYLES = {
  gradient: 'Gradient', flat: 'Flat', soft: 'Soft', outline: 'Outline', raised: '3D',
};
export const SURFACES = {
  glass: 'Glass', solid: 'Solid', outline: 'Outline', raised: 'Raised', block: 'Block',
};
export const DENSITIES = { compact: 'Compact', cozy: 'Cozy', roomy: 'Roomy' };
export const BUBBLES = { round: 'Round', soft: 'Soft', square: 'Square', cloud: 'Cloud' };

/**
 * Backgrounds for the page and for cards. Presets are CSS gradients (our own strings, never
 * user input) that mix in the theme's colours. 'photo' uses an image the user uploaded,
 * kept on this device as a data: URL (the CSP allows data: images, and nothing else).
 */
const tone = (c, pct) => `color-mix(in srgb, ${c} ${pct}%, transparent)`;
export const BACKDROPS = {
  none: { label: 'None', css: null },
  aurora: {
    label: 'Aurora',
    css: `radial-gradient(60% 55% at 15% 15%, ${tone('var(--amber)', 45)}, transparent 70%), radial-gradient(55% 60% at 90% 25%, ${tone('#38bdf8', 38)}, transparent 70%), radial-gradient(70% 60% at 50% 105%, ${tone('#a855f7', 40)}, transparent 70%), var(--bg)`,
  },
  dusk: { label: 'Dusk', css: 'linear-gradient(165deg, #1d1433 0%, #4a2148 45%, #a4475a 75%, #e99b63 100%)' },
  ocean: { label: 'Deep sea', css: 'linear-gradient(180deg, #06182b 0%, #0b3550 50%, #136a7c 80%, #2fa3a8 100%)' },
  meadow: { label: 'Meadow', css: 'linear-gradient(170deg, #0d1f17 0%, #183a26 50%, #3f6b35 80%, #9bb062 100%)' },
  paper: {
    label: 'Dots',
    css: `radial-gradient(${tone('var(--text)', 16)} 1.2px, transparent 1.7px) 0 0 / 22px 22px, var(--bg)`,
  },
  grid: {
    label: 'Grid',
    css: `linear-gradient(${tone('var(--text)', 8)} 1px, transparent 1px) 0 0 / 28px 28px, linear-gradient(90deg, ${tone('var(--text)', 8)} 1px, transparent 1px) 0 0 / 28px 28px, var(--bg)`,
  },
  photo: { label: 'My photo', css: null },
};
export const PHOTO = 'photo';
/** Largest stored photo (characters of data URL), so two photos fit easily in localStorage. */
export const PHOTO_MAX_CHARS = 2_500_000;
const PHOTO_RE = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

/** Only a base64 JPEG/PNG/WebP data URL of sane size can be used as a background. */
export function isPhotoDataUrl(v) {
  return typeof v === 'string' && v.length <= PHOTO_MAX_CHARS && PHOTO_RE.test(v);
}

export const LIMITS = { radius: [0, 28], scale: [85, 125], dim: [0, 85], blur: [0, 20], tint: [20, 95] };

export const DEFAULTS = Object.freeze({
  v: 1,
  theme: 'desklamp',
  colors: {},
  font: { ui: 'system', display: 'serif', scale: 100 },
  blocks: { radius: 18, surface: 'glass', density: 'cozy', glow: true },
  buttons: { shape: 'classic', style: 'gradient' },
  bubbles: 'round',
  backdrop: { page: 'none', cards: 'none', dim: 35, blur: 0, tint: 72 },
});

const HEX = /^#[0-9a-f]{6}$/i;
const pick = (v, table, fallback) => (typeof v === 'string' && Object.hasOwn(table, v) ? v : fallback);
const clampInt = (v, [lo, hi], fallback) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : fallback;
};

/** Return a complete, valid settings object from anything (junk → defaults). */
export function sanitize(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const font = r.font && typeof r.font === 'object' ? r.font : {};
  const blocks = r.blocks && typeof r.blocks === 'object' ? r.blocks : {};
  const buttons = r.buttons && typeof r.buttons === 'object' ? r.buttons : {};
  const backdrop = r.backdrop && typeof r.backdrop === 'object' ? r.backdrop : {};
  const colors = {};
  if (r.colors && typeof r.colors === 'object') {
    for (const { key } of COLOR_SLOTS) {
      const c = r.colors[key];
      if (typeof c === 'string' && HEX.test(c)) colors[key] = c.toLowerCase();
    }
  }
  const D = DEFAULTS;
  return {
    v: 1,
    theme: pick(r.theme, THEMES, D.theme),
    colors,
    font: {
      ui: pick(font.ui, FONTS, D.font.ui),
      display: font.display === DISPLAY_SAME ? DISPLAY_SAME : pick(font.display, FONTS, D.font.display),
      scale: clampInt(font.scale, LIMITS.scale, D.font.scale),
    },
    blocks: {
      radius: clampInt(blocks.radius, LIMITS.radius, D.blocks.radius),
      surface: pick(blocks.surface, SURFACES, D.blocks.surface),
      density: pick(blocks.density, DENSITIES, D.blocks.density),
      glow: typeof blocks.glow === 'boolean' ? blocks.glow : D.blocks.glow,
    },
    buttons: {
      shape: pick(buttons.shape, BUTTON_SHAPES, D.buttons.shape),
      style: pick(buttons.style, BUTTON_STYLES, D.buttons.style),
    },
    bubbles: pick(r.bubbles, BUBBLES, D.bubbles),
    backdrop: {
      page: pick(backdrop.page, BACKDROPS, D.backdrop.page),
      cards: pick(backdrop.cards, BACKDROPS, D.backdrop.cards),
      dim: clampInt(backdrop.dim, LIMITS.dim, D.backdrop.dim),
      blur: clampInt(backdrop.blur, LIMITS.blur, D.backdrop.blur),
      tint: clampInt(backdrop.tint, LIMITS.tint, D.backdrop.tint),
    },
  };
}

// ---------------- Colour maths ----------------

const toRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const toHex = (rgb) => `#${rgb.map((n) => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, '0')).join('')}`;

/** Mix two hex colours in sRGB; amount = share of `b` (0..1). Matches color-mix(in srgb …). */
export function mix(a, b, amount) {
  const A = toRgb(a); const B = toRgb(b);
  return toHex(A.map((v, i) => v + (B[i] - v) * amount));
}

/** WCAG relative luminance of a hex colour. */
export function luminance(hex) {
  const [r, g, b] = toRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two hex colours (1..21). */
export function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const LIGHT_INK = '#ffffff';
const DARK_INK = '#1a1a1a';
/** Text colour for content sitting on `bg`: whichever of white/near-black reads better. */
export function inkFor(bg) {
  return contrast(bg, LIGHT_INK) >= contrast(bg, DARK_INK) ? LIGHT_INK : DARK_INK;
}

/** The theme's colours with the user's overrides applied, plus derived shades. */
export function resolveColors(settings) {
  const s = sanitize(settings);
  const c = { ...THEMES[s.theme], ...s.colors };
  const o = s.colors;
  if (o.panel || o.text) {
    c.panel2 = mix(c.panel, c.text, 0.06);
    c.line = mix(c.panel, c.text, 0.14);
  }
  if (o.text || o.bg) c.textDim = mix(c.text, c.bg, 0.4);
  if (o.accent || o.bg) c.accentDim = mix(c.accent, c.bg, 0.4);
  c.onAccent = inkFor(c.accent);
  return c;
}

/** Readability problems with the chosen colours, as plain-language strings. */
export function colorWarnings(settings) {
  const c = resolveColors(settings);
  const out = [];
  if (contrast(c.text, c.bg) < 4.5) out.push('Text may be hard to read on the background.');
  if (contrast(c.text, c.panel) < 4.5) out.push('Text may be hard to read on cards.');
  if (contrast(c.text, c.mine) < 4.5) out.push('Your chat bubbles may be hard to read.');
  return out;
}

const COLOR_VARS = {
  bg: '--bg', panel: '--panel', panel2: '--panel-2', line: '--line', accent: '--amber', accentDim: '--amber-dim',
  text: '--text', textDim: '--text-dim', green: '--green', mine: '--mine', onAccent: '--on-accent',
};

/** CSS background value for a backdrop choice, or null for none (or a photo that isn't there). */
export function backdropCss(choice, photo) {
  if (choice === PHOTO) return isPhotoDataUrl(photo) ? `url("${photo}") center / cover no-repeat` : null;
  return BACKDROPS[choice]?.css ?? null;
}

/**
 * Everything the page needs to show these settings:
 *  vars  — CSS custom properties to set on <html>
 *  attrs — data-* attributes on <html> that switch whole style variants
 * `photos` = { page, cards }: uploaded images (data URLs), stored apart from the settings.
 */
export function buildAppearance(settings, photos = {}) {
  const s = sanitize(settings);
  const c = resolveColors(s);
  const vars = {};
  for (const [k, v] of Object.entries(COLOR_VARS)) vars[v] = c[k];

  vars['--font-ui'] = FONTS[s.font.ui].stack;
  vars['--font-display'] = s.font.display === DISPLAY_SAME ? FONTS[s.font.ui].stack : FONTS[s.font.display].stack;
  vars['--ui-scale'] = String(s.font.scale / 100);

  const R = s.blocks.radius;
  vars['--r-lg'] = `${R}px`;
  vars['--r'] = `${Math.round(R * 0.67)}px`;
  vars['--r-sm'] = `${Math.round(R * 0.5)}px`;

  const shape = BUTTON_SHAPES[s.buttons.shape];
  vars['--btn-r'] = shape.btn;
  vars['--pill-r'] = shape.pill;

  const b = s.backdrop;
  const pageBg = backdropCss(b.page, photos.page);
  const cardBg = backdropCss(b.cards, photos.cards);
  vars['--page-bg'] = pageBg || 'none';
  vars['--card-bg'] = cardBg || 'none';
  vars['--page-dim'] = `${b.dim}%`;
  vars['--page-blur'] = `${b.blur}px`;
  vars['--card-tint'] = `${b.tint}%`;

  const attrs = {
    'data-pagebg': pageBg ? 'on' : 'off',
    'data-cardbg': cardBg ? 'on' : 'off',
    'data-surface': s.blocks.surface,
    'data-density': s.blocks.density,
    'data-glow': s.blocks.glow ? 'on' : 'off',
    'data-btn': s.buttons.style,
    'data-bubble': s.bubbles,
  };
  return { vars, attrs };
}

/** Settings after the user picks a preset theme: colours reset, everything else kept. */
export function withTheme(settings, theme) {
  return sanitize({ ...sanitize(settings), theme, colors: {} });
}
