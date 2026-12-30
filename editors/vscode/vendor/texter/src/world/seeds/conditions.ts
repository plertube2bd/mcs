/** The conditions of a search as a text that one can keep in a file, and read again. Nothing of the page here. */
import { full } from '../../item/core/data.ts';
import { HEIGHTS } from './pillars.ts';

export interface Condition { kind: 'structure' | 'biome' | 'feature' | 'slime' | 'pillars'; id: string; ids: string[]; x: number; z: number; radius: number; not: boolean; y?: number; heights?: (number | null)[] }
export interface Conditions { rows: Condition[]; version?: string; dimension?: string; built?: boolean; random?: boolean }
const HEAD = 'Seed ReversER';

export function writeConditions(c: Conditions): string {
  const line = (r: Condition) => {
    if (r.kind === 'pillars') return `pillars ${(r.heights ?? []).map((v) => v ?? '?').join(' ')}`;
    const what = r.kind === 'structure' || r.kind === 'feature' ? ' ' + full(r.id) : r.kind === 'biome' ? ' ' + r.ids.join(',') : '';
    return `${r.not ? 'no ' : ''}${r.kind}${what} ${r.kind === 'feature' ? 'block' : 'chunk'} ${r.x} ${r.z} radius ${r.radius}${r.kind === 'biome' && r.y !== undefined ? ` y ${r.y}` : ''}`;
  };
  return [HEAD, `version ${c.version}`, `dimension ${c.dimension}`, `structures ${c.built ? 'on' : 'off'}`, `random ${c.random ? 'on' : 'off'}`, '', ...c.rows.map(line)].join('\n') + '\n';
}

const ID = '#?[a-z0-9_.-]+(?::[a-z0-9_./-]+)?', LINE = new RegExp(`^(no )?(?:(structure|feature|biome) (${ID}(?:,${ID})*)|(slime)) (block|chunk) (-?\\d{1,8}) (-?\\d{1,8})(?: radius (\\d{1,4}))?(?: y (-?\\d{1,4}))?$`);
/** What such a text asks for, and the lines that are not understood; nothing when there is no condition in it. */
export function readConditions(text: string): (Conditions & { wrong: string[] }) | undefined {
  const out: Conditions & { wrong: string[] } = { rows: [], wrong: [] };
  for (const raw of text.split(/\r?\n/)) {
    const t = raw.trim().replace(/\s+/g, ' '), is = LINE.exec(t), set = /^(version|dimension|structures|random) (\S+)$/.exec(t), tall = /^pillars((?: (?:\d+|\?)){10})$/.exec(t);
    if (!t || t === HEAD || t.startsWith('```')) continue;
    if (set) { if (set[1] === 'version') out.version = set[2]; else if (set[1] === 'dimension') out.dimension = full(set[2]); else if (set[1] === 'structures') out.built = set[2] !== 'off'; else out.random = set[2] === 'on'; continue; }
    if (tall) { const heights = tall[1].trim().split(' ').map((v) => (v === '?' ? null : Number(v))); if (heights.every((v) => v === null || HEIGHTS.includes(v))) { out.rows.push({ kind: 'pillars', id: '', ids: [], x: 0, z: 0, radius: 0, not: false, heights }); continue; } }
    if (!is) { out.wrong.push(t); continue; }
    const kind = (is[2] ?? is[4]) as Condition['kind'], names = (is[3] ?? '').split(',').filter(Boolean).map((v) => (v.startsWith('#') ? '#' + full(v.slice(1)) : full(v)));
    if (kind !== 'biome' && names.some((v, i) => i || v.startsWith('#'))) { out.wrong.push(t); continue; }
    // A block where a chunk is meant, and the other way round, is told by its word.
    const scale = kind === 'feature' ? (is[5] === 'chunk' ? 16 : 1) : is[5] === 'block' ? 1 / 16 : 1, at = (v: string) => Math.floor(Number(v) * scale) + 0;
    out.rows.push({ kind, id: kind === 'biome' || kind === 'slime' ? '' : names[0], ids: kind === 'biome' ? names : [], x: at(is[6]), z: at(is[7]), radius: Math.min(kind === 'feature' ? 300 : 1000, Number(is[8] ?? 0)), not: !!is[1], ...(kind === 'biome' && is[9] !== undefined ? { y: Number(is[9]) } : {}) });
  }
  return out.rows.length ? out : undefined;
}
