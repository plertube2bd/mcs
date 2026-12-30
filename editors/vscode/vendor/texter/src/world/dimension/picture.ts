/** The picture of a dimension: how high it is, how far portals reach, and roughly what is in it. */
import { tr } from '../../item/core/i18n.ts';
import type { Obj } from '../../item/core/value.ts';
import { h } from '../../item/webview/dom.ts';
import { view } from './core.ts';

const NS = 'http://www.w3.org/2000/svg';
function s(tag: string, attrs: Record<string, string | number>, ...children: (Element | string)[]): SVGElement {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  el.append(...children);
  return el;
}
const LEFT = 80, WIDTH = 193, TOP = 26, BOTTOM = 432, RIGHT = LEFT + WIDTH;
const ROCK = { overworld: ['#50453d', '#5d8a46'], nether: ['#5e2a2a', '#d8641d'], end: ['#d9dc9e', '#e6e8b4'] } as const;

export function picture(json: Obj): HTMLElement {
  const v = view(json), [rock, edge] = ROCK[v.kind];
  /** Where a height is; what is outside of the world is at its edge. */
  const at = (y: number) => Math.max(TOP, Math.min(BOTTOM, BOTTOM - ((y - v.min) / v.height) * (BOTTOM - TOP)));
  const rect = (y1: number, y2: number, fill: string, more: Record<string, string | number> = {}) => s('rect', { x: LEFT, y: y1, width: WIDTH, height: Math.max(0, y2 - y1), fill, ...more });
  const ground = at(v.ground), limit = at(v.limit + 1), parts: SVGElement[] = [rect(TOP, BOTTOM, v.sky)];
  const text = (x: number, y: number, words: string, anchor: string, cls = '') => s('text', { x, y, 'text-anchor': anchor, class: cls }, words);

  const roof = v.ceiling ? limit : TOP;
  if (v.light === 'sun' && !v.ceiling) parts.push(s('rect', { x: LEFT + 130, y: TOP + 36, width: 31, height: 31, fill: '#ffeaaf' }));
  if (v.light === 'moon' && !v.ceiling) parts.push(s('rect', { x: LEFT + 130, y: TOP + 36, width: 26, height: 26, fill: '#dfe6f5' }), ...[[24, 30], [66, 58], [98, 22], [44, 88], [150, 96]].map(([x, y]) => s('rect', { x: LEFT + x, y: TOP + y, width: 2, height: 2, fill: '#ffffff' })));
  if (v.clouds) {
    const y = Math.min(at(v.clouds.y), ground - 16);
    parts.push(...[[17, -16, 69], [102, 6, 76]].map(([x, dy, w]) => s('rect', { x: LEFT + x, y: Math.max(TOP + 2, y + dy), width: w, height: 12, fill: v.clouds!.color, 'fill-opacity': 0.75 })));
  }
  if (v.kind === 'end') {
    // Islands above nothing.
    parts.push(...[[96, 78, 0], [30, 22, -64], [165, 20, -40]].map(([x, r, dy]) => s('path', { d: `M${LEFT + x - r} ${ground + dy}h${r * 2}l${-r * 0.35} ${r * 0.45}l${-r * 0.4} ${r * 0.3}h${-r * 0.5}l${-r * 0.4} ${-r * 0.3}Z`, fill: rock })),
      s('rect', { x: LEFT + 88, y: ground - 46, width: 10, height: 46, fill: '#1c1426' }), s('rect', { x: LEFT + 128, y: ground - 32, width: 8, height: 32, fill: '#1c1426' }));
  } else {
    parts.push(rect(ground, BOTTOM, rock), rect(ground, Math.min(BOTTOM, ground + 13), edge));
    if (v.ceiling) parts.push(rect(roof, Math.min(ground, roof + Math.max(24, (ground - roof) * 0.22)), v.kind === 'nether' ? rock : '#5a5a5c'));
    parts.push(rect(ground + 13, BOTTOM, 'url(#grid)'), rect(BOTTOM - 20, BOTTOM, '#333333'));
    if (v.ceiling) parts.push(rect(roof, roof + 12, '#333333'));
  }
  // Above the limit there can be blocks, but nothing goes there by itself.
  if (limit > TOP) parts.push(rect(TOP, limit, v.ceiling ? '#101010' : 'url(#above)', v.ceiling ? { 'fill-opacity': 0.75 } : {}));
  parts.push(s('path', { d: `M${LEFT - 14} ${TOP}h14M${LEFT - 7} ${TOP}V${BOTTOM}M${LEFT - 14} ${BOTTOM}h14`, class: 'axis' }),
    s('path', { d: `M${LEFT} ${limit}H${RIGHT + 21}`, class: 'limit' }),
    text(LEFT - 24, TOP + 6, String(v.top), 'end'), text(LEFT - 24, BOTTOM + 5, String(v.min), 'end'),
    text(RIGHT + 12, limit - 9, tr('dimension.limit'), 'start', 'limit-text'));
  if (limit > TOP) parts.push(text(RIGHT + 12, limit + 20, String(v.limit), 'start', 'limit-text'));
  const svg = s('svg', { viewBox: `0 0 350 ${BOTTOM + 12}`, class: 'picture', role: 'img', 'aria-label': `${v.min} ~ ${v.top}` },
    s('defs', {}, s('pattern', { id: 'grid', width: 28, height: 28, patternUnits: 'userSpaceOnUse' }, s('path', { d: 'M28 0H0V28', fill: 'none', stroke: '#ffffff', 'stroke-opacity': 0.09 })),
      s('pattern', { id: 'above', width: 8, height: 8, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, s('path', { d: 'M0 0V8', stroke: '#000000', 'stroke-opacity': 0.35, 'stroke-width': 5 }))), ...parts);
  const box = h('div', { class: 'picture-box' }, h('h3', {}, tr('dimension.preview')));
  box.append(svg, h('p', { class: 'blocks' }, tr('world.blocks', v.height)));
  if (v.scale !== 1 && v.scale > 0) box.append(h('p', { class: 'hint center' }, tr('dimension.scaleOf', Number(v.scale.toFixed(5)))));
  box.append(h('p', { class: 'hint' }, tr('dimension.illustrative')));
  return box;
}
