/**
 * Every form of every trigger in every version: what clicking its chips, modes and types makes
 * must be what the game takes, as the definitions say (checked against them directly, not against the forms).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Json } from '../../src/advancement/core/model.ts';
import { caseValue, defaultOf, inVersion, makeChoice, predicateRoot, resolve, type S } from '../../src/advancement/core/schema.ts';
import { newCriterion, triggerConditions, triggerIds } from '../../src/advancement/core/mcdoc.ts';
import { validateAdvancement, validateConditions } from '../../src/advancement/core/validate.ts';
import { TRIGGERS, fieldsFor, triggerFor, triggersFor } from '../../src/advancement/core/triggers.ts';
import { VERSIONS } from '../../src/advancement/core/versions.ts';
import { L, setTexts, tr } from '../../src/advancement/core/texts.ts';
import englishTexts from '../../lang/en_us.json';

// Problems are written in English, as the tests read them.
setTexts('en_us', englishTexts, englishTexts);

type Obj = { [k: string]: Json };

/** Values a form can make: its default, and that with each thing one can add (fields, keys, modes, types), `depth` levels down. */
function variants(s: S, version: string, depth: number): Json[] {
  const r = resolve(s, version);
  const base = defaultOf(r, version);
  const out: Json[] = [base];
  if (depth <= 0) return out;
  switch (r.k) {
    case 'struct':
      for (const f of r.fields) {
        if (!inVersion(version, f)) continue;
        for (const v of variants(f.s, version, depth - 1)) out.push({ ...(base as Obj), [f.key]: v });
      }
      break;
    case 'dispatch':
      for (const c of r.cases) {
        const value = caseValue(r.key, c, version) as Obj;
        out.push(value);
        for (const f of c.fields) if (!f.required && f.key !== r.key) for (const v of variants(f.s, version, depth - 1)) out.push({ ...value, [f.key]: v });
      }
      break;
    case 'choice':
      for (const o of r.options) {
        if ('raw' in o.label && o.label.raw === 'JSON') continue;
        out.push(makeChoice(o, version));
        if (!o.sub) out.push(...variants(o.s, version, depth - 1).slice(1));
      }
      break;
    case 'map':
      for (const k of [...(r.chips ?? []), ...(r.keyOptions ?? [])].slice(0, 40)) {
        const vs = r.valueFor ? r.valueFor(k, version) : r.value;
        for (const v of variants(vs, version, depth - 1)) out.push({ [k]: v });
      }
      break;
    case 'list':
      for (const v of variants(r.of, version, depth - 1)) out.push([v]);
      break;
    default: break;
  }
  return out;
}

const VERSIONS_TO_CHECK = VERSIONS;

/** Every issue but the empty values that a new form leaves to fill in. */
const notEmpty = (i: { message: unknown }) => !(typeof i.message === 'object' && i.message !== null && (i.message as { key?: string }).key === 'advancement.issue.empty');

test('every form of every trigger makes what the game takes', () => {
  const failures: string[] = [];
  let checked = 0;
  for (const version of VERSIONS_TO_CHECK) {
    for (const id of triggerIds(version)) {
      const s = triggerConditions(id, version);
      assert.ok(s, `${version} ${id}: no conditions form`);
      for (const v of variants(s!, version, 3)) {
        checked++;
        // A new form has its IDs and names still to fill in: said, but nothing else may be wrong.
        const issues = validateConditions(id, v, version).filter(notEmpty);
        if (issues.length) failures.push(`${version} ${id} ${JSON.stringify(v).slice(0, 160)} → ${issues.slice(0, 2).map(i => `${i.path}: ${tr(i.message)}`).join('; ')}`);
      }
    }
  }
  console.log(`checked ${checked} values`);
  assert.deepEqual(failures.slice(0, 30), [], `${failures.length} values the game would refuse`);
});

test('entity conditions in 26.3 and later use type, before that condition', () => {
  const player = (version: string) => {
    const s = resolve(triggerConditions('using_item', version)!, version);
    assert.equal(s.k, 'struct');
    const f = (s as { fields: { key: string; s: S }[] }).fields.find(x => x.key === 'player')!;
    return defaultOf(f.s, version) as Obj;
  };
  assert.deepEqual(player('26.4'), { type: 'minecraft:entity_properties', entity: 'this', predicate: {} });
  assert.deepEqual(player('26.3'), { type: 'minecraft:entity_properties', entity: 'this', predicate: {} });
  // Before 26.3 an entity in a criterion is the entity predicate itself.
  assert.deepEqual(player('1.21.4'), {});
  // What 0.7.1 wrote: refused in 26.4, as Spyglass says.
  const old = validateConditions('using_item', { player: { condition: 'minecraft:entity_properties', entity: 'this', predicate: {} } }, '26.4').map(i => tr(i.message));
  assert.equal(old[0], 'Missing key "type"');
  assert.deepEqual(validateConditions('using_item', { player: { condition: 'minecraft:entity_properties', entity: 'this', predicate: {} } }, '26.2'), []);
});

test('the list of triggers and their required conditions match the definitions', () => {
  for (const version of VERSIONS) {
    assert.deepEqual(triggersFor(version).map(t => 'minecraft:' + t.id).sort(), triggerIds(version), version);
    for (const t of TRIGGERS) {
      const def = triggerFor(version, t.id);
      if (!def || !triggerIds(version).includes('minecraft:' + t.id)) continue;
      const s = resolve(triggerConditions(t.id, version)!, version) as { fields?: { key: string; required?: boolean }[] };
      const mine = fieldsFor(version, def).filter(f => f.required).map(f => f.key).sort();
      const theirs = (s.fields ?? []).filter(f => f.required).map(f => f.key).sort();
      assert.deepEqual(mine, theirs, `${version} ${t.id}`);
    }
  }
});

test('a new criterion of every trigger is valid as it is', () => {
  for (const version of VERSIONS) for (const id of triggerIds(version)) {
    const c = newCriterion(id, version);
    assert.deepEqual(validateConditions(id, c.conditions, version).filter(notEmpty), [], `${version} ${id} ${JSON.stringify(c)}`);
  }
  assert.deepEqual(newCriterion('minecraft:recipe_unlocked', '26.3'), { trigger: 'minecraft:recipe_unlocked', conditions: { recipes: '' } });
  assert.deepEqual(newCriterion('minecraft:tick', '26.3'), { trigger: 'minecraft:tick' });
});

test('the sample pack is valid', () => {
  const root = path.resolve('test/advancement/pack/data/example/advancement');
  const files: string[] = [];
  (function walk(d: string) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else files.push(p); } })(root);
  for (const f of files) assert.deepEqual(validateAdvancement(JSON.parse(fs.readFileSync(f, 'utf8')), '26.3'), [], f);
});

test('terms of all_of and any_of start as a list and take several conditions', () => {
  for (const version of ['26.4', '26.3', '1.21.4']) {
    const player = (resolve(triggerConditions('using_item', version)!, version) as { fields: { key: string; s: S }[] }).fields.find(f => f.key === 'player')!;
    // Find the all_of case of the loot conditions the player takes.
    const find = (s: S): { key: string; cases: { id: string; fields: { key: string; s: S }[] }[] } | undefined => {
      const r = resolve(s, version);
      if (r.k === 'dispatch') return r;
      if (r.k === 'choice') for (const o of r.options) { const x = find(o.s); if (x) return x; }
      if (r.k === 'list') return find(r.of);
      return undefined;
    };
    const lootCondition = find(player.s)!;
    const allOf = lootCondition.cases.find(c => c.id === 'minecraft:all_of')!;
    const terms = defaultOf(allOf.fields.find(f => f.key === 'terms')!.s, version) as Json[];
    assert.ok(Array.isArray(terms) && terms.length === 1, `${version} ${JSON.stringify(terms)}`);
    // A new term is a condition, as the player is: entity_properties of this.
    assert.equal((terms[0] as { [k: string]: Json })[version === '1.21.4' ? 'condition' : 'type'], 'minecraft:entity_properties', version);
    const key = version === '1.21.4' ? 'condition' : 'type';
    const two = { player: version === '1.21.4' ? [{ condition: 'minecraft:all_of', terms: [terms[0], terms[0]] }] : { type: 'minecraft:all_of', terms: [terms[0], { [key]: 'minecraft:random_chance', chance: 0.5 }, 'example:my_predicate'] } };
    assert.deepEqual(validateConditions('using_item', two, version), [], version);
  }
});

test('an empty ID is said', () => {
  const issues = validateConditions('allay_drop_item_on_block', { player: { type: 'minecraft:random_chance_with_enchanted_bonus', unenchanted_chance: 0, enchanted_chance: 0, enchantment: '' } } as never, '26.4');
  assert.ok(issues.some((i) => tr(i.message) === tr(L('advancement.issue.empty'))), issues.map((i) => i.path + ': ' + tr(i.message)).join('; '));
});

test('conditions of a criterion that the predicate editor can edit', () => {
  const one = { type: 'minecraft:random_chance', chance: 0.5 }, before = { condition: 'minecraft:random_chance', chance: 0.5 };
  const player = (version: string) => {
    const s = triggerConditions('minecraft:tick', version)!;
    const r = resolve(s, version);
    assert.equal(r.k, 'struct');
    return r.k === 'struct' ? r.fields.find(f => f.key === 'player')!.s : s;
  };
  assert.equal(predicateRoot(player('26.4'), one, '26.4'), 'ref');
  assert.equal(predicateRoot(player('26.4'), 'my:pred', '26.4'), undefined);
  assert.equal(predicateRoot(player('1.21.5'), [before], '1.21.5'), 'list');
  // The description of an entity, which is no condition.
  assert.equal(predicateRoot(player('1.21.5'), { type: 'minecraft:pig' }, '1.21.5'), undefined);
});

test('what an item has to be is edited in the predicate editor, wherever a criterion asks for it', () => {
  const field = (trigger: string, key: string, version: string) => {
    const r = resolve(triggerConditions('minecraft:' + trigger, version)!, version);
    return r.k === 'struct' ? r.fields.find(f => f.key === key)!.s : r;
  };
  for (const version of ['1.21', '1.21.11', '26.4']) {
    assert.equal(predicateRoot(field('consume_item', 'item', version), {}, version), 'item');
    assert.equal(predicateRoot(field('consume_item', 'item', version), undefined, version), undefined);
    const items = resolve(field('inventory_changed', 'items', version), version);
    assert.equal(items.k, 'list');
    if (items.k === 'list') assert.equal(predicateRoot(items.of, { items: 'minecraft:apple' }, version), 'item');
    assert.equal(predicateRoot(field('inventory_changed', 'slots', version), {}, version), undefined);
  }
});

test('components an entity or a block has to have are edited in the other editors before 26.3 too', () => {
  const at = (s: S, version: string, ...keys: string[]): S => {
    if (!keys.length) return s;
    const r = resolve(s, version);
    const [key, ...rest] = keys;
    const structs = r.k === 'choice' ? r.options.map(o => resolve(o.s, version)) : [r];
    for (const x of structs) if (x.k === 'struct') { const f = x.fields.find(y => y.key === key); if (f) return at(f.s, version, ...rest); }
    throw new Error('no ' + key);
  };
  const v = '1.21.11', conditions = triggerConditions('minecraft:tick', v)!;
  assert.equal(predicateRoot(at(conditions, v, 'player', 'predicates'), {}, v), 'components');
  assert.equal(predicateRoot(at(conditions, v, 'player', 'components'), {}, v), 'exact');
  assert.equal(predicateRoot(at(conditions, v, 'player', 'location', 'block', 'predicates'), {}, v), 'components');
  assert.equal(predicateRoot(at(conditions, v, 'player', 'location', 'block', 'components'), {}, v), 'exact');
  assert.equal(predicateRoot(at(conditions, v, 'player', 'location'), {}, v), undefined);
});
