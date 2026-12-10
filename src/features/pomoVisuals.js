// Draws the Pomodoro timer styles (dial, hourglass, candle, minutes) into #pomoStage.
// Shapes are built with DOM calls (never innerHTML); colours come from the stylesheet so
// they follow the theme. Geometry lives in ../lib/pomoVisuals.js.

import { h } from '../lib/dom.js';
import {
  DIAL, HOURGLASS, CANDLE, dialState, hourglassOutline, sandPaths, candleState, minuteCells,
} from '../lib/pomoVisuals.js';

const NS = 'http://www.w3.org/2000/svg';
function s(tag, attrs = {}, ...children) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) el.setAttribute(k, String(v));
  el.append(...children);
  return el;
}

function dial() {
  const { size, c, r } = DIAL;
  const ticks = s('g', { class: 'dial-ticks' });
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * 2 * Math.PI;
    const r1 = i % 5 === 0 ? 108 : 111;
    ticks.append(s('line', {
      x1: c + r1 * Math.sin(a), y1: c - r1 * Math.cos(a), x2: c + 115 * Math.sin(a), y2: c - 115 * Math.cos(a),
      class: i % 5 === 0 ? 'major' : '',
    }));
  }
  const arc = s('circle', { class: 'dial-arc', cx: c, cy: c, r, transform: `rotate(-90 ${c} ${c})` });
  const tip = s('g', { class: 'dial-tipWrap' }, s('circle', { class: 'dial-tip', cx: c, cy: c - r, r: 7 }));
  const svg = s('svg', { class: 'pomoVis vis-dial', viewBox: `0 0 ${size} ${size}`, 'aria-hidden': 'true', focusable: 'false' },
    s('circle', { class: 'dial-face', cx: c, cy: c, r: r + 18 }),
    ticks,
    s('circle', { class: 'dial-track', cx: c, cy: c, r }),
    arc, tip);
  return {
    el: svg,
    update(p, { running }) {
      const d = dialState(p);
      arc.style.strokeDasharray = `${d.circumference}`;
      arc.style.strokeDashoffset = `${d.offset}`;
      tip.style.transform = `rotate(${d.angle}deg)`;
      tip.classList.toggle('hidden', p >= 1);
      svg.classList.toggle('running', running);
    },
  };
}

let uid = 0;
function hourglass() {
  const id = `pomoHG${++uid}`;
  const { cx, neckY, h: H, wide } = HOURGLASS;
  const sandTop = s('path', { class: 'sand', fill: `url(#${id}-sand)` });
  const sandBottom = s('path', { class: 'sand', fill: `url(#${id}-sand)` });
  const stream = s('line', { class: 'stream', x1: cx, y1: neckY - 2, x2: cx, y2: neckY + H });
  const outline = hourglassOutline();
  const capY = [neckY - H - 12, neckY + H];
  const svg = s('svg', { class: 'pomoVis vis-hourglass', viewBox: '0 0 160 240', 'aria-hidden': 'true', focusable: 'false' },
    s('defs', {},
      s('linearGradient', { id: `${id}-sand`, x1: 0, y1: 0, x2: 0, y2: 1 },
        s('stop', { offset: '0', class: 'sand-hi' }), s('stop', { offset: '1', class: 'sand-lo' })),
      s('linearGradient', { id: `${id}-glass`, x1: 0, y1: 0, x2: 1, y2: 0 },
        s('stop', { offset: '0', class: 'glass-edge' }), s('stop', { offset: '.5', class: 'glass-mid' }), s('stop', { offset: '1', class: 'glass-edge' }))),
    s('path', { class: 'glass-body', d: outline, fill: `url(#${id}-glass)` }),
    sandTop, stream, sandBottom,
    s('path', { class: 'glass-rim', d: outline }),
    s('path', { class: 'glass-shine', d: `M${cx - wide + 9} ${neckY - H + 8}C${cx - wide + 10} ${neckY - 50} ${cx - 22} ${neckY - 26} ${cx - 10} ${neckY - 12}` }),
    s('path', { class: 'glass-shine', d: `M${cx - wide + 9} ${neckY + H - 8}C${cx - wide + 10} ${neckY + 50} ${cx - 22} ${neckY + 26} ${cx - 10} ${neckY + 12}` }),
    ...capY.map((y) => s('rect', { class: 'glass-cap', x: cx - wide - 12, y, width: (wide + 12) * 2, height: 12, rx: 5 })),
    s('rect', { class: 'glass-post', x: cx - wide - 8, y: capY[0] + 12, width: 4, height: H * 2 }),
    s('rect', { class: 'glass-post', x: cx + wide + 4, y: capY[0] + 12, width: 4, height: H * 2 }));
  return {
    el: svg,
    update(p, { running }) {
      const sp = sandPaths(p);
      sandTop.setAttribute('d', sp.top);
      sandBottom.setAttribute('d', sp.bottom);
      stream.setAttribute('y2', String(sp.streamEnd));
      svg.classList.toggle('running', running && sp.flowing);
    },
    flip() {
      svg.classList.add('flip');
      requestAnimationFrame(() => requestAnimationFrame(() => svg.classList.remove('flip')));
    },
  };
}

function candle() {
  const id = `pomoCD${++uid}`;
  const { base, x, w } = CANDLE;
  const body = s('rect', { class: 'candle-wax', x, width: w, rx: 4, fill: `url(#${id}-wax)` });
  const pool = s('ellipse', { class: 'candle-pool', cx: x + w / 2, rx: w / 2, ry: 5 });
  const drips = [[x + 6, 18], [x + w - 12, 28], [x + 18, 10]].map(([dx, len]) => s('rect', { class: 'candle-drip', x: dx, width: 6, height: len, rx: 3 }));
  const wick = s('line', { class: 'candle-wick', x1: x + w / 2, x2: x + w / 2 });
  const flame = s('g', { class: 'candle-flame' },
    s('circle', { class: 'flame-glow', cx: 0, cy: 0, r: 46, fill: `url(#${id}-glow)` }),
    s('path', { class: 'flame-outer', d: 'M0 -34C10 -18 13 -6 0 6C-13 -6 -10 -18 0 -34Z' }),
    s('path', { class: 'flame-inner', d: 'M0 -18C5 -10 6 -3 0 3C-6 -3 -5 -10 0 -18Z' }));
  const svg = s('svg', { class: 'pomoVis vis-candle', viewBox: '0 0 160 240', 'aria-hidden': 'true', focusable: 'false' },
    s('defs', {},
      s('linearGradient', { id: `${id}-wax`, x1: 0, y1: 0, x2: 1, y2: 0 },
        s('stop', { offset: '0', class: 'wax-edge' }), s('stop', { offset: '.45', class: 'wax-mid' }), s('stop', { offset: '1', class: 'wax-edge' })),
      s('radialGradient', { id: `${id}-glow` },
        s('stop', { offset: '0', class: 'glow-in' }), s('stop', { offset: '1', class: 'glow-out' }))),
    flame, body, ...drips, pool, wick,
    s('ellipse', { class: 'candle-dish', cx: x + w / 2, cy: base + 6, rx: 52, ry: 9 }));
  return {
    el: svg,
    update(p, { running }) {
      const c = candleState(p);
      body.setAttribute('y', String(c.top));
      body.setAttribute('height', String(c.height));
      pool.setAttribute('cy', String(c.top + 1));
      wick.setAttribute('y1', String(c.top));
      wick.setAttribute('y2', String(c.top - 9));
      flame.setAttribute('transform', `translate(${x + w / 2} ${c.top - 10})`);
      drips.forEach((d, i) => {
        const len = Number(d.getAttribute('height'));
        d.setAttribute('y', String(c.top + 2));
        d.classList.toggle('hidden', c.height < len + 6 || (i === 2 && c.height < 60));
      });
      svg.classList.toggle('lit', running && p < 1);
      svg.classList.toggle('out', p >= 1);
    },
  };
}

function minutes() {
  const grid = h('div', { class: 'pomoVis vis-minutes', 'aria-hidden': 'true' });
  let cells = [];
  return {
    el: grid,
    update(p, { durationMs, remainingMs, running }) {
      const lit = minuteCells(durationMs, remainingMs);
      if (cells.length !== lit.length) {
        cells = lit.map(() => h('span', { class: 'min-cell' }, h('span', { class: 'min-fill' })));
        grid.replaceChildren(...cells);
        grid.classList.toggle('few', lit.length <= 6);
      }
      lit.forEach((v, i) => {
        cells[i].firstChild.style.transform = `scaleY(${v})`;
        cells[i].classList.toggle('now', v > 0 && v < 1);
      });
      grid.classList.toggle('running', running);
    },
  };
}

const BUILDERS = { dial, hourglass, candle, minutes };

/** Build every style into `stage` once; returns { update(state), flip() }. Only the selected one is shown (CSS). */
export function mountVisuals(stage) {
  const views = Object.fromEntries(Object.entries(BUILDERS).map(([k, make]) => [k, make()]));
  stage.prepend(...Object.values(views).map((v) => v.el));
  return {
    update(state) { for (const v of Object.values(views)) v.update(state.progress, state); },
    flip() { views.hourglass.flip(); },
    destroy() { for (const v of Object.values(views)) v.el.remove(); },
  };
}
