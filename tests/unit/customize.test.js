import { describe, it, expect } from 'vitest';
import {
  THEMES, FONTS, BUTTON_SHAPES, DEFAULTS, sanitize, mix, contrast, inkFor, resolveColors,
  colorWarnings, buildAppearance, withTheme, BACKDROPS, isPhotoDataUrl, backdropCss,
} from '../../src/lib/customize.js';

describe('sanitize', () => {
  it('turns junk into the defaults', () => {
    for (const junk of [null, undefined, 42, 'x', [], {}]) {
      expect(sanitize(junk)).toEqual({ ...DEFAULTS, colors: {} });
    }
  });

  it('keeps valid choices', () => {
    const s = sanitize({
      theme: 'ocean', colors: { accent: '#FF0088' },
      font: { ui: 'rounded', display: 'same', scale: 110 },
      blocks: { radius: 4, surface: 'block', density: 'roomy', glow: false },
      buttons: { shape: 'leaf', style: 'raised' }, bubbles: 'cloud',
    });
    expect(s.theme).toBe('ocean');
    expect(s.colors).toEqual({ accent: '#ff0088' });
    expect(s.font).toEqual({ ui: 'rounded', display: 'same', scale: 110 });
    expect(s.blocks).toEqual({ radius: 4, surface: 'block', density: 'roomy', glow: false });
    expect(s.buttons).toEqual({ shape: 'leaf', style: 'raised' });
    expect(s.bubbles).toBe('cloud');
  });

  it('rejects values that could inject CSS, and unknown keys', () => {
    const s = sanitize({
      theme: '__proto__',
      colors: { accent: 'red; background:url(x)', bg: '#12345', text: 'var(--x)', evil: '#000000' },
      font: { ui: 'toString', display: 'Comic"; }', scale: 'big' },
      blocks: { radius: 9999, surface: 'glass;x', glow: 'yes' },
      buttons: { shape: 'constructor' },
    });
    expect(s.theme).toBe(DEFAULTS.theme);
    expect(s.colors).toEqual({});
    expect(s.font).toEqual(DEFAULTS.font);
    expect(s.blocks.radius).toBe(28);
    expect(s.blocks.surface).toBe('glass');
    expect(s.blocks.glow).toBe(true);
    expect(s.buttons.shape).toBe('classic');
  });

  it('clamps numbers into range', () => {
    expect(sanitize({ font: { scale: 10 } }).font.scale).toBe(85);
    expect(sanitize({ font: { scale: 300 } }).font.scale).toBe(125);
    expect(sanitize({ blocks: { radius: -5 } }).blocks.radius).toBe(0);
    expect(sanitize({ blocks: { radius: 12.6 } }).blocks.radius).toBe(13);
  });
});

describe('colour maths', () => {
  it('mixes like color-mix in srgb', () => {
    expect(mix('#000000', '#ffffff', 0.5)).toBe('#808080');
    expect(mix('#ff0000', '#0000ff', 0)).toBe('#ff0000');
    expect(mix('#ff0000', '#0000ff', 1)).toBe('#0000ff');
  });

  it('computes WCAG contrast', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 0);
    expect(contrast('#777777', '#777777')).toBeCloseTo(1, 5);
  });

  it('picks readable button text for any accent', () => {
    expect(inkFor('#3f6b5e')).toBe('#ffffff'); // Daylight green
    expect(inkFor('#e8a33d')).toBe('#1a1a1a'); // Desk Lamp amber
    expect(inkFor('#e6875a')).toBe('#1a1a1a'); // Sunset orange
    expect(inkFor('#1e3a8a')).toBe('#ffffff');
  });
});

describe('resolveColors', () => {
  it('returns the preset unchanged apart from button ink', () => {
    const c = resolveColors({ theme: 'forest' });
    const { label, ...preset } = THEMES.forest;
    expect(c).toEqual({ ...preset, label, onAccent: inkFor(preset.accent) });
  });

  it('derives the dependent shades from overrides', () => {
    const c = resolveColors({ theme: 'desklamp', colors: { panel: '#000000', text: '#ffffff' } });
    expect(c.panel2).toBe(mix('#000000', '#ffffff', 0.06));
    expect(c.line).toBe(mix('#000000', '#ffffff', 0.14));
    expect(c.textDim).toBe(mix('#ffffff', THEMES.desklamp.bg, 0.4));
    expect(c.accentDim).toBe(THEMES.desklamp.accentDim); // accent untouched
  });

  it('warns about unreadable colour combinations', () => {
    expect(colorWarnings({ theme: 'desklamp' })).toEqual([]);
    const w = colorWarnings({ colors: { text: '#15181f' } });
    expect(w.join(' ')).toMatch(/background/);
    expect(w.join(' ')).toMatch(/cards/);
  });
});

describe('buildAppearance', () => {
  it('produces the CSS variables and data attributes for the page', () => {
    const { vars, attrs } = buildAppearance({
      theme: 'daylight', font: { ui: 'mono', display: 'same', scale: 90 },
      blocks: { radius: 12, surface: 'outline', density: 'compact', glow: false },
      buttons: { shape: 'leaf', style: 'outline' }, bubbles: 'square',
    });
    expect(vars['--amber']).toBe(THEMES.daylight.accent);
    expect(vars['--on-accent']).toBe('#ffffff');
    expect(vars['--font-ui']).toBe(FONTS.mono.stack);
    expect(vars['--font-display']).toBe(FONTS.mono.stack);
    expect(vars['--ui-scale']).toBe('0.9');
    expect([vars['--r-lg'], vars['--r'], vars['--r-sm']]).toEqual(['12px', '8px', '6px']);
    expect(vars['--btn-r']).toBe(BUTTON_SHAPES.leaf.btn);
    expect(attrs).toEqual({
      'data-pagebg': 'off', 'data-cardbg': 'off',
      'data-surface': 'outline', 'data-density': 'compact', 'data-glow': 'off', 'data-btn': 'outline', 'data-bubble': 'square',
    });
  });

  it('defaults reproduce the original look', () => {
    const { vars } = buildAppearance(null);
    expect([vars['--r-lg'], vars['--r'], vars['--r-sm']]).toEqual(['18px', '12px', '9px']);
    expect(vars['--btn-r']).toBe('var(--r-sm)');
    expect(vars['--pill-r']).toBe('999px');
  });
});

describe('withTheme', () => {
  it('switches preset, drops custom colours, keeps the rest', () => {
    const s = withTheme({ theme: 'desklamp', colors: { accent: '#ff0000' }, buttons: { shape: 'pill' } }, 'sunset');
    expect(s.theme).toBe('sunset');
    expect(s.colors).toEqual({});
    expect(s.buttons.shape).toBe('pill');
  });
});

describe('backgrounds', () => {
  const photo = `data:image/jpeg;base64,${'A'.repeat(400)}==`;
  it('accepts only base64 jpeg/png/webp data URLs', () => {
    expect(isPhotoDataUrl(photo)).toBe(true);
    expect(isPhotoDataUrl('data:image/svg+xml;base64,AAAA')).toBe(false);
    expect(isPhotoDataUrl('https://example.com/a.jpg')).toBe(false);
    expect(isPhotoDataUrl('data:image/png;base64,AA");background:url(x')).toBe(false);
    expect(isPhotoDataUrl(`data:image/png;base64,${'A'.repeat(3_000_000)}`)).toBe(false);
    expect(isPhotoDataUrl(42)).toBe(false);
  });
  it('sanitizes backdrop settings', () => {
    expect(sanitize({ backdrop: { page: 'dusk', cards: 'photo', dim: 500, blur: -4, tint: 'x' } }).backdrop)
      .toEqual({ page: 'dusk', cards: 'photo', dim: 85, blur: 0, tint: DEFAULTS.backdrop.tint });
    expect(sanitize({ backdrop: { page: 'url(evil)' } }).backdrop.page).toBe('none');
  });
  it('builds page and card backgrounds, falling back when the photo is missing', () => {
    const { vars, attrs } = buildAppearance({ backdrop: { page: 'photo', cards: 'aurora', dim: 40, blur: 6, tint: 60 } }, { page: photo });
    expect(vars['--page-bg']).toBe(`url("${photo}") center / cover no-repeat`);
    expect(vars['--card-bg']).toBe(BACKDROPS.aurora.css);
    expect([vars['--page-dim'], vars['--page-blur'], vars['--card-tint']]).toEqual(['40%', '6px', '60%']);
    expect(attrs['data-pagebg']).toBe('on');
    const none = buildAppearance({ backdrop: { page: 'photo' } }, {});
    expect(none.attrs['data-pagebg']).toBe('off');
    expect(none.vars['--page-bg']).toBe('none');
    expect(backdropCss('photo', 'javascript:alert(1)')).toBeNull();
  });
});
