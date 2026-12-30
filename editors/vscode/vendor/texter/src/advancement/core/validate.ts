/**
 * Checks a value against the definitions of the game (data/mcdoc.json) as Spyglass would:
 * missing and unknown keys, wrong kinds of values, unknown types of dispatched structs.
 * It reads the definitions as they are, not the forms made from them, so that it also checks those.
 */
import { L, type Text } from './texts.ts';
import type { Json } from './model.ts';
import { defs, dispatchFor, disp, type MField, type MNode, type Params } from './mcdoc.ts';
import { inVersion } from './schema.ts';

export interface Issue { path: string; message: Text }

const MIN_MAX = '::java::data::util::MinMaxBounds';
const isObj = (v: unknown): v is { [k: string]: Json } => typeof v === 'object' && v !== null && !Array.isArray(v);
const active = (version: string, x: { s?: string; u?: string }) => inVersion(version, { since: x.s, until: x.u });
const short = (id: string) => id.replace(/^minecraft:/, '');
const join = (path: string, key: string | number) => (typeof key === 'number' ? `${path}[${key}]` : path ? `${path}.${key}` : key);

class Checker {
  issues: Issue[] = [];
  constructor(readonly version: string) {}

  private add(path: string, message: Text) { this.issues.push({ path, message }); }

  /** The entry of a dispatcher by a value: %none when there is none, %unknown when it is not listed. */
  private dispatched(registry: string, key: Json | undefined): { t: MNode } | undefined | null {
    if (typeof key !== 'string') return dispatchFor(registry, '%none', this.version) ?? dispatchFor(registry, '%unknown', this.version);
    const d = dispatchFor(registry, key, this.version);
    if (d) return d;
    // Listed, but not in this version.
    if (disp[registry]?.[short(key)]) return null;
    return dispatchFor(registry, '%unknown', this.version) ?? null;
  }

  check(value: Json | undefined, node: MNode | undefined, params: Params, path: string, key?: string): void {
    if (!node) return;
    switch (node.k) {
      case 'any': return;
      case 'ref': {
        if (node.p === MIN_MAX) {
          const int = node.a?.[0]?.t !== 'float' && node.a?.[0]?.t !== 'double';
          const num = (v: Json | undefined, p: string) => { if (typeof v !== 'number' || (int && !Number.isInteger(v))) this.add(p, (int ? L('advancement.issue.integer') : L('advancement.issue.number'))); };
          if (typeof value === 'number') return num(value, path);
          if (!isObj(value)) return this.add(path, L('advancement.issue.numberOrRange'));
          for (const [k, v] of Object.entries(value)) {
            if (k === 'min' || k === 'max') num(v, join(path, k));
            else this.add(join(path, k), L('advancement.issue.unknownKey', k));
          }
          return;
        }
        const def = node.p ? defs[node.p] : undefined;
        if (!def) return;
        const next: Params = new Map(params);
        def.ps?.forEach((name, i) => { const a = node.a?.[i]; if (a) next.set(name, a); });
        return this.check(value, def.t, next, path, key);
      }
      case 'param': return this.check(value, node.n ? params.get(node.n) : undefined, params, path, key);
      case 'union': {
        const members = (node.m ?? []).filter(m => active(this.version, m));
        if (!members.length) return;
        // As Spyglass does: the members of the kind of the value come first (an object is not judged as a string).
        const kind = (v: Json | undefined) => (Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v);
        const fits = members.filter(m => { const k = this.kindOf(m, params); return k === 'any' || k === kind(value); });
        let best: Issue[] | undefined;
        for (const m of fits.length ? fits : members) {
          const sub = new Checker(this.version);
          sub.check(value, m, params, path, key);
          if (!sub.issues.length) return;
          if (!best || sub.issues.length < best.length) best = sub.issues;
        }
        this.issues.push(...best!);
        return;
      }
      case 'str':
        if (typeof value !== 'string') this.add(path, L('advancement.issue.string'));
        // An ID or a name the game looks up, left empty.
        else if (value === '' && node.at && (node.at.id !== undefined || ['objective', 'team', 'tag', 'score_holder', 'nbt_path', 'entity'].some(a => node.at![a] !== undefined))) this.add(path, L('advancement.issue.empty'));
        return;
      case 'bool': if (typeof value !== 'boolean') this.add(path, L('advancement.issue.boolean')); return;
      case 'num': {
        const int = node.t !== 'float' && node.t !== 'double';
        if (typeof value !== 'number' || (int && !Number.isInteger(value))) this.add(path, (int ? L('advancement.issue.integer') : L('advancement.issue.number')));
        return;
      }
      case 'enum': {
        const values = (node.v ?? []).filter((x: { s?: string; u?: string }) => active(this.version, x)).map((x: { v: Json }) => x.v);
        if (!values.includes(value)) this.add(path, L('advancement.issue.oneOf', values.map(String).join(', ')));
        return;
      }
      case 'lit': if (value !== node.v) this.add(path, L('advancement.issue.literal', JSON.stringify(node.v))); return;
      case 'list': case 'arr': {
        if (!Array.isArray(value)) return this.add(path, L('advancement.issue.list'));
        const [min, max] = node.len ?? [null, null];
        if (min !== null && value.length < min) this.add(path, L('advancement.issue.atLeast', min));
        if (max !== null && max !== undefined && value.length > max) this.add(path, L('advancement.issue.atMost', max));
        const item: MNode = node.k === 'list' ? node.i! : { k: 'num', t: node.t };
        value.forEach((v, i) => this.check(v, item, params, join(path, i)));
        return;
      }
      case 'disp': {
        const ix = node.ix?.[0];
        if (!ix || typeof node.r !== 'string') return;
        const k = ix.st ?? (ix.dy?.[0] === '%key' ? key : undefined);
        if (k === undefined) return;
        const d = this.dispatched(node.r, k);
        if (d) this.check(value, d.t, new Map(), path);
        return;
      }
      case 'struct': return this.struct(value, node, params, path);
      default: return;
    }
  }

  private struct(value: Json | undefined, node: MNode, params: Params, path: string) {
    if (!isObj(value)) return this.add(path, L('advancement.issue.object'));
    const known = new Map<string, { t?: MNode; params: Params; optional: boolean }>();
    const dyns: { f: MField; params: Params }[] = [];
    const collect = (n: MNode, p: Params, depth: number) => {
      if (depth > 20) return;
      for (const f of n.f ?? []) {
        if (!active(this.version, f)) continue;
        if (f.key !== undefined) known.set(f.key, { t: f.t, params: p, optional: !!f.o });
        else if (f.dyn) dyns.push({ f, params: p });
        else if (f.spread) {
          const sp = f.spread;
          if (sp.k === 'disp' && typeof sp.r === 'string') {
            const ix = sp.ix?.[0];
            const k = ix?.st ?? (ix?.dy?.length === 1 ? value[ix.dy[0]] : undefined);
            const d = this.dispatched(sp.r, k);
            if (d === null) { this.add(join(path, ix?.dy?.[0] ?? ''), L('advancement.issue.notInVersion', String(k))); continue; }
            const target = d ? this.resolve(d.t, new Map()) : undefined;
            if (target?.node.k === 'struct') collect(target.node, target.params, depth + 1);
            continue;
          }
          const r = this.resolve(sp, p);
          if (r?.node.k === 'struct') collect(r.node, r.params, depth + 1);
        }
      }
    };
    collect(node, params, 0);
    for (const [k, f] of known) {
      if (k in value) this.check(value[k], f.t, f.params, join(path, k));
      else if (!f.optional) this.add(path, L('advancement.issue.missingKey', k));
    }
    for (const k of Object.keys(value)) {
      if (known.has(k)) continue;
      if (!dyns.length) { this.add(join(path, k), L('advancement.issue.unknownKey', k)); continue; }
      // Keys of a kind: the first that fits.
      const d = dyns[0];
      this.check(value[k], d.f.t, d.params, join(path, k), k);
    }
  }

  /** The kind of JSON value a type takes. */
  private kindOf(node: MNode, params: Params): string {
    const r = this.resolve(node, params);
    if (!r) return 'any';
    switch (r.node.k) {
      case 'str': return 'string';
      case 'num': return 'number';
      case 'bool': return 'boolean';
      case 'list': case 'arr': return 'array';
      case 'struct': return 'object';
      case 'enum': return typeof r.node.v?.[0]?.v === 'number' ? 'number' : 'string';
      case 'lit': return typeof r.node.v;
      default: return 'any';
    }
  }

  private resolve(node: MNode, params: Params): { node: MNode; params: Params } | undefined {
    let n: MNode | undefined = node, p = params;
    for (let i = 0; i < 20 && n; i++) {
      if (n.k === 'ref' && n.p && defs[n.p] && n.p !== MIN_MAX) {
        const def: { t: MNode; ps?: string[] } = defs[n.p];
        const next: Params = new Map(p);
        def.ps?.forEach((name: string, j: number) => { const a = n!.a?.[j]; if (a) next.set(name, a); });
        n = def.t; p = next;
      } else if (n.k === 'param' && n.n && p.get(n.n)) n = p.get(n.n);
      else if (n.k === 'union') {
        const m = (n.m ?? []).filter(x => active(this.version, x));
        if (m.length !== 1) return { node: n, params: p };
        n = m[0];
      } else return { node: n, params: p };
    }
    return undefined;
  }
}

/** Problems of a value of a type of the definitions. */
export function validate(value: Json | undefined, node: MNode, version: string): Issue[] {
  const c = new Checker(version);
  c.check(value, node, new Map(), '');
  return c.issues;
}

/** Problems of a whole advancement. */
export function validateAdvancement(json: Json, version: string): Issue[] {
  const d = dispatchFor('minecraft:resource', 'advancement', version);
  return d ? validate(json, d.t, version) : [];
}

/** Problems of the conditions of a trigger. */
export function validateConditions(trigger: string, conditions: Json | undefined, version: string): Issue[] {
  const d = dispatchFor('minecraft:trigger', trigger, version);
  if (!d) return [];
  return validate(conditions === undefined ? {} : { conditions }, d.t, version);
}
