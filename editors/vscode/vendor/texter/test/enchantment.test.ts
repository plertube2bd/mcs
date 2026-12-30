import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GameData, type RawData } from '../src/item/core/data.ts';
import { Engine, type Ref } from '../src/item/core/engine.ts';
import { ENCHANTMENT_PATH, enchantmentId } from '../src/enchantment/editor.ts';
import { addFormRegistries } from '../src/forms/registries.ts';

const load = (folder: string, name: string) => JSON.parse(fs.readFileSync(`data/${folder}/${name}.json`, 'utf8'));
const raw: RawData = { schema: load('enchantment', 'schema'), registries: load('item', 'registries'), items: load('item', 'items'), blocks: load('item', 'blocks') };
addFormRegistries(raw, load('enchantment', 'registries').reg);
const engine = new Engine(new GameData(raw, '26.4'));
const root = (value: unknown): Ref => {
  const d = raw.schema.disp['minecraft:resource'].enchantment.find((x) => engine.data.active(x))!;
  return { n: d.t, e: { frame: { value: value as never } } };
};

/** The enchantment of the mockup: a function run on the victim when an attack hits. */
const onHit = {
  description: '피격 감지',
  supported_items: '#minecraft:enchantable/weapon',
  weight: 1,
  max_level: 1,
  min_cost: { base: 1, per_level_above_first: 0 },
  max_cost: { base: 1, per_level_above_first: 0 },
  anvil_cost: 1,
  slots: ['mainhand'],
  effects: { 'minecraft:post_attack': [{ enchanted: 'attacker', affected: 'victim', effect: { type: 'minecraft:run_function', function: 'dda.pvp:combat/on_hit' } }] },
};

test('enchantment files are those of an enchantment folder, named by their place', () => {
  assert.ok(ENCHANTMENT_PATH.test('/w/pack/data/dda.pvp/enchantment/on_hit.json'));
  assert.ok(ENCHANTMENT_PATH.test('/w/pack/data/example/enchantment/sub/deep.json'));
  assert.equal(ENCHANTMENT_PATH.test('/w/pack/data/example/advancement/on_hit.json'), false);
  assert.equal(ENCHANTMENT_PATH.test('/w/pack/data/example/enchantment/notes.txt'), false);
  assert.equal(enchantmentId('/w/pack/data/dda.pvp/enchantment/on_hit.json'), 'dda.pvp:on_hit');
  assert.equal(enchantmentId('C:\\pack\\data\\example\\enchantment\\sub\\deep.json'), 'example:sub/deep');
});

test('the schema reads an enchantment as the game does', () => {
  const r = engine.resolve(root(onHit), onHit as never);
  assert.equal(r.kind, 'struct');
  const keys = r.kind === 'struct' ? r.fields.map((f) => f.key) : [];
  for (const k of ['description', 'supported_items', 'weight', 'max_level', 'min_cost', 'max_cost', 'anvil_cost', 'slots', 'effects']) assert.ok(keys.includes(k), k);
  const errors = engine.validate(root(onHit), onHit as never).filter((i) => i.severity === 'error');
  assert.deepEqual(errors.map((i) => i.path.join('.') + ': ' + i.message), []);
  // A value the game refuses is told.
  const bad = { ...onHit, weight: 0, max_level: 300 };
  const told = engine.validate(root(bad), bad as never).filter((i) => i.severity === 'error').map((i) => i.path.join('.'));
  assert.ok(told.includes('weight') && told.includes('max_level'), told.join());
});

test('every effect component of the version has a form, and a new enchantment has what is needed', () => {
  const r = engine.resolve(root(onHit), onHit as never);
  const effects = r.kind === 'struct' ? r.fields.find((f) => f.key === 'effects')! : undefined;
  assert.ok(effects);
  const map = engine.resolve(effects!.type, onHit.effects as never);
  assert.equal(map.kind, 'struct');
  const ids = Object.keys(raw.schema.disp['minecraft:effect_component']);
  assert.ok(ids.length >= 30, String(ids.length));
  for (const id of ids) {
    const d = map.kind === 'struct' ? engine.dynFor(map, 'minecraft:' + id) ?? map.dyn[0] : undefined;
    assert.ok(d, id);
    assert.notEqual(engine.resolve(engine.dynType(d!, 'minecraft:' + id)).kind, 'any', id);
  }
  const made = engine.generate(root({}));
  for (const k of ['description', 'supported_items', 'weight', 'max_level', 'min_cost', 'max_cost', 'anvil_cost', 'slots']) assert.ok(k in (made as object), k);
});

test('a new effect has a real type, from the types of its version', () => {
  const ids = engine.data.ids('enchantment_value_effect_type');
  assert.ok(ids.includes('minecraft:add') && ids.includes('minecraft:multiply'), ids.join());
  assert.ok(engine.data.ids('enchantment_entity_effect_type').includes('minecraft:run_function'));
  const r = engine.resolve(root(onHit), onHit as never);
  const effects = r.kind === 'struct' ? r.fields.find((f) => f.key === 'effects')! : undefined;
  const map = engine.resolve(effects!.type, {} as never);
  const d = map.kind === 'struct' ? engine.dynFor(map, 'minecraft:crossbow_charge_time') ?? map.dyn[0] : undefined;
  const made = engine.generate(engine.dynType(d!, 'minecraft:crossbow_charge_time')) as { type?: string };
  assert.notEqual(made.type, 'minecraft:example');
  assert.ok(ids.includes(String(made.type)), JSON.stringify(made));
});

test('one more of an effect is a whole effect, not one made of itself', () => {
  const r = engine.resolve(root(onHit), onHit as never);
  const effects = r.kind === 'struct' ? r.fields.find((f) => f.key === 'effects')! : undefined;
  const map = engine.resolve(effects!.type, onHit.effects as never);
  const d = map.kind === 'struct' ? engine.dynFor(map, 'minecraft:post_attack') ?? map.dyn[0] : undefined;
  const list = engine.resolve(engine.dynType(d!, 'minecraft:post_attack'), onHit.effects['minecraft:post_attack'] as never);
  assert.equal(list.kind, 'list');
  const one = engine.generate(list.kind === 'list' ? list.item : (undefined as never));
  const next = { ...onHit, effects: { 'minecraft:post_attack': [...onHit.effects['minecraft:post_attack'], one] } };
  const errors = engine.validate(root(next), next as never).filter((i) => i.severity === 'error');
  assert.deepEqual(errors.map((i) => i.path.join('.') + ': ' + i.message), []);
  assert.notEqual((one as { effect?: { type?: string } }).effect?.type, 'minecraft:all_of');
});

test('conditions and other types of the enchantment have their entries, and a new one shows its form', () => {
  for (const [name, entry] of [['loot_condition_type', 'minecraft:entity_properties'], ['entity_sub_predicate_type', 'minecraft:type_specific/player'], ['loot_number_provider_type', 'minecraft:constant'], ['int_provider_type', 'minecraft:uniform'], ['worldgen/biome', 'minecraft:plains'], ['biome', 'minecraft:plains']])
    assert.ok(engine.data.ids(name).includes(entry), name);
  // The requirements of damage_immunity: a condition of an entity, as AdvancementER makes one.
  const r = engine.resolve(root(onHit), onHit as never);
  const effects = r.kind === 'struct' ? r.fields.find((f) => f.key === 'effects')! : undefined;
  const map = engine.resolve(effects!.type, {} as never);
  const d = map.kind === 'struct' ? engine.dynFor(map, 'minecraft:damage_immunity') ?? map.dyn[0] : undefined;
  const list = engine.resolve(engine.dynType(d!, 'minecraft:damage_immunity'), [] as never);
  const item = list.kind === 'list' ? engine.resolve(list.item, {} as never) : undefined;
  const req = item?.kind === 'struct' ? item.fields.find((f) => f.key === 'requirements')! : undefined;
  assert.ok(req, 'requirements');
  const made = engine.generate(req!.type) as { type?: string; entity?: string; predicate?: object };
  assert.equal(made.type, 'minecraft:entity_properties');
  assert.equal(made.entity, 'this');
  const predicate = engine.resolve(req!.type, made as never);
  assert.equal(predicate.kind, 'struct');
  const p = predicate.kind === 'struct' ? predicate.fields.find((f) => f.key === 'predicate')! : undefined;
  const fields = p ? engine.resolve(p.type, {} as never) : undefined;
  // The chips of the predicate, what can be added: from 26.3 its keys are the types of sub predicates.
  assert.ok(fields?.kind === 'struct' && fields.dyn.length > 0);
  const keys = engine.data.ids('entity_sub_predicate_type');
  for (const k of ['equipment', 'flags', 'location', 'effects']) assert.ok(keys.includes('minecraft:' + k), k);
  assert.ok(keys.length <= 40, 'shown as chips: ' + keys.length);
});

test('a sound of a resource pack is offered, and written as the game finds it', () => {
  engine.data.workspace = { weighed_sound_event: ['a:my.sound', 'minecraft:own.sound', 'minecraft:entity.generic.eat'] };
  const sound = { n: { k: 'ref', p: '::java::data::util::SoundEventRef' }, e: {} } as never, found = (v: unknown) => engine.validate(sound, v as never);
  assert.deepEqual(['a:my.sound', 'own.sound', 'entity.generic.eat', 'b:other'].map((x) => engine.isPackSound(x)), [true, true, false, false]);
  assert.deepEqual(found('a:my.sound').map((i) => [i.code, i.fixes?.[0].ops[0].value]), [['sound', { sound_id: 'a:my.sound' }]]);
  assert.deepEqual([found({ sound_id: 'a:my.sound' }), found({ sound_id: 'minecraft:own.sound' }), found('minecraft:entity.generic.eat')], [[], [], []]);
  assert.ok(engine.suggestIds({ id: { registry: 'weighed_sound_event' } }).includes('a:my.sound'));
  engine.data.workspace = {};
});

test('names of the project are suggested where the game takes them, and an empty one is said', () => {
  engine.data.workspace = { '%objective': ['kills'], storage: ['dda:data'] };
  assert.deepEqual(engine.suggestIds({ objective: {} }), ['kills']);
  assert.ok(engine.suggestIds({ id: { registry: 'storage' } }).includes('dda:data'));
  const objective = { n: { k: 'str', at: { objective: {} } }, e: {} };
  assert.deepEqual(engine.validate(objective as never, '' as never).map((i) => i.code), ['empty']);
  assert.deepEqual(engine.validate(objective as never, 'kills' as never), []);
  engine.data.workspace = {};
});
