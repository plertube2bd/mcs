/**
 * Builds definitions/<version>.json: where text components can appear in that version, and what can be
 * completed there: the command tree, the IDs of registries and the keys of NBT. The newest version also
 * writes definitions/lang/en_us.json, the translation keys.
 *
 *   node tools/update-definitions.mjs 26.3
 *
 * Sources:
 *   https://github.com/SpyglassMC/vanilla-mcdoc  (data formats; MIT, see definitions/NOTICE.md)
 *   https://github.com/misode/mcmeta             (the game's own command report)
 * Pass --symbols=<file> and --commands=<file> to use local copies.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const version = process.argv.slice(2).find(a => !a.startsWith('--'));
const option = name => process.argv.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3);
if (!/^\d+(\.\d+)+$/.test(version ?? '')) throw new Error('Usage: node tools/update-definitions.mjs <release version>');

async function load(local, url) {
  if (local) return JSON.parse(fs.readFileSync(local, 'utf8'));
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response.json();
}
const symbols = await load(option('symbols'), 'https://raw.githubusercontent.com/SpyglassMC/vanilla-mcdoc/generated/symbols.json');
const commands = await load(option('commands'), `https://raw.githubusercontent.com/misode/mcmeta/${version}-summary/commands/data.json`);

// ---------- data formats ----------

const TEXT = '::java::util::text::Text';
const mcdoc = symbols.mcdoc;
const dispatchers = symbols['mcdoc/dispatcher'];

function compareVersions(a, b) {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
}
/** "since" is inclusive, "until" exclusive. */
function present(attributes) {
  return (attributes ?? []).every(a => {
    const limit = a.value?.value?.value;
    if (a.name === 'since') return compareVersions(version, limit) >= 0;
    if (a.name === 'until') return compareVersions(version, limit) < 0;
    return true;
  });
}

/** Compiled named types. See src/text/schema.ts for the notation. */
const types = {};
/** Returns undefined for a type that does not exist in this version. */
function compile(type, env = {}) {
  if (!type || !present(type.attributes)) return undefined;
  switch (type.kind) {
    case 'reference': {
      if (type.path in env) return env[type.path];
      if (type.path === TEXT) return 'T';
      return named(type.path, [], env);
    }
    case 'concrete':
      return named(type.child.path, type.typeArgs.map(a => compile(a, env) ?? 0));
    case 'template': throw new Error('unapplied template');
    case 'struct':
      return { s: type.fields.flatMap(f => field(f, env)) };
    case 'list': {
      const item = compile(type.item, env);
      return item === undefined ? 0 : { l: item };
    }
    case 'tuple':
      return { l: { u: type.items.map(i => compile(i, env) ?? 0) } };
    case 'union': {
      const members = type.members.map(m => compile(m, env)).filter(m => m !== undefined);
      return members.length === 0 ? undefined : members.length === 1 ? members[0] : { u: members };
    }
    case 'dispatcher':
      return { d: type.registry.replace(/^minecraft:/, ''), i: indices(type.parallelIndices) };
    case 'indexed':
      return { x: compile(type.child, env), i: indices(type.parallelIndices) };
    case 'literal': return { v: type.value.value };
    // Before 1.21.5, data holds components as strings of JSON.
    case 'string': return type.attributes?.some(a => a.name === 'text_component') ? 'J' : 's';
    case 'boolean': case 'byte': case 'short': case 'int': case 'long': case 'float': case 'double': return 'n';
    case 'enum': return type.enumKind === 'string' ? 's' : 'n';
    default: return 0; // any, numeric arrays, ...
  }
}
function field(f, env) {
  if (!present(f.attributes)) return [];
  const type = compile(f.type, env);
  if (type === undefined) return [];
  if (f.kind === 'spread') return [['...', type]];
  if (typeof f.key === 'string') return [f.optional ? [f.key, type, 1] : [f.key, type]];
  return [[null, type]]; // any key
}
function indices(list) {
  return list.map(i => (i.kind === 'static' ? i.value : i.accessor.map(a => (typeof a === 'string' ? a : '%' + a.keyword))));
}
function named(name, args) {
  const definition = mcdoc[name];
  if (!definition) return 0;
  const key = args.length ? name + '<' + args.map(a => JSON.stringify(a)).join(',') + '>' : name;
  if (!(key in types)) {
    types[key] = 0; // for recursion
    const template = definition.kind === 'template';
    const env = template ? Object.fromEntries(definition.typeParams.map((p, i) => [p.path, args[i] ?? 0])) : {};
    types[key] = (present(definition.attributes) && compile(template ? definition.child : definition, env)) || 0;
  }
  return '#' + key;
}

const registries = {};
for (const [name, cases] of Object.entries(dispatchers)) {
  const out = {};
  for (const [key, type] of Object.entries(cases)) {
    const compiled = type.kind === 'template' ? 0 : compile(type);
    if (compiled !== undefined) out[key] = compiled;
  }
  registries[name.replace(/^minecraft:/, '')] = out;
}
const PACK = compile({ kind: 'reference', path: '::java::pack::Pack' });
if (!PACK) throw new Error('The pack.mcmeta format was not found.');

const keybinds = mcdoc['::java::util::text::Keybind'].values.filter(v => present(v.attributes)).map(v => v.value)
  .sort((a, b) => a.startsWith('key.debug.') - b.startsWith('key.debug.'));

// Keep only what can lead to a text component.
const reaching = new Set(); // type names and "@registry"
function reaches(t) {
  if (t === 'T' || t === 'J') return true;
  if (typeof t === 'string') return t[0] === '#' && reaching.has(t.slice(1));
  if (!t) return false;
  if (t.s) return t.s.some(f => reaches(f[1]));
  if (t.l) return reaches(t.l);
  if (t.u) return t.u.some(reaches);
  if (t.d) return reaching.has('@' + t.d);
  if (t.x) return reaches(t.x);
  return false;
}
for (let changed = true; changed;) {
  changed = false;
  const mark = (name, yes) => { if (yes && !reaching.has(name)) { reaching.add(name); changed = true; } };
  for (const [name, t] of Object.entries(types)) mark(name, reaches(t));
  for (const [name, cases] of Object.entries(registries)) mark('@' + name, Object.values(cases).some(reaches));
}

/** The outline of a type that holds no text: enough to tell union members apart. */
function outline(t, depth = 0) {
  if (typeof t === 'string') return t[0] !== '#' ? t : depth > 3 ? 0 : outline(types[t.slice(1)], depth + 1);
  if (!t) return 0;
  if (t.s) return { s: t.s.map(([k, v, o]) => (k === '...' ? [k, outline(v, depth + 1)] : [k, v && v.v !== undefined ? v : 0, ...(o ? [1] : [])])) };
  if (t.l) return { l: 0 };
  if (t.u) return { u: t.u.map(m => outline(m, depth + 1)) };
  return t.v !== undefined ? t : 0;
}
function prune(t) {
  if (!reaches(t)) return t && t.v !== undefined ? t : 0;
  if (typeof t === 'string') return t;
  if (t.s) return { s: t.s.map(([k, v, o]) => [k, k === '...' && !reaches(v) ? outline(v) : prune(v), ...(o ? [1] : [])]) };
  if (t.l) return { l: prune(t.l) };
  if (t.u) return { u: t.u.map(m => (reaches(m) ? prune(m) : outline(m))) };
  return t;
}

// Short names, and only types that are used.
const outTypes = [];
const numbers = new Map();
function number(t) {
  if (typeof t === 'string' && t[0] === '#') {
    const name = t.slice(1);
    if (!numbers.has(name)) {
      numbers.set(name, outTypes.length);
      const at = outTypes.push(0) - 1;
      outTypes[at] = number(prune(types[name]));
    }
    return '#' + numbers.get(name);
  }
  if (Array.isArray(t)) return t.map(number);
  if (t && typeof t === 'object') return Object.fromEntries(Object.entries(t).map(([k, v]) => [k, k === 'i' || k === 'v' || k === 'd' ? v : number(v)]));
  return t;
}
const outRegistries = {};
for (const [name, cases] of Object.entries(registries)) {
  if (!reaching.has('@' + name)) continue;
  outRegistries[name] = Object.fromEntries(Object.entries(cases).filter(([k, t]) => reaches(t) || k[0] === '%').map(([k, t]) => [k, number(prune(t))]));
}
const pack = number(prune(PACK));

// ---------- commands ----------

const nodes = [];
const ids = new Map();
/** Equal subtrees are stored once. */
function node(source) {
  const out = {};
  if (source.type === 'argument') {
    // Since 26.4 the report has "argument": { type, ...properties } in place of "parser" and "properties",
    // and the types of Brigadier are named like the others. They are read as before.
    const argument = source.argument ?? { ...source.properties, type: source.parser };
    const type = argument.type.replace(/^minecraft:/, '');
    const STRINGS = { word: 'word', quoted_string: 'phrase', greedy_string: 'greedy' };
    if (STRINGS[type]) { out.p = 'brigadier:string'; out.q = STRINGS[type]; }
    else if (source.argument && ['bool', 'double', 'float', 'integer', 'long'].includes(type)) out.p = 'brigadier:' + type;
    else out.p = type;
    if (argument.type === 'brigadier:string' && source.properties?.type) out.q = source.properties.type;
    if (argument.registry) out.g = argument.registry.replace(/^minecraft:/, '');
  }
  if (source.executable) out.x = 1;
  if (source.redirect) out.r = source.redirect;
  else if (source.type === 'literal' && !source.children && !source.executable) out.r = []; // "run": any command
  if (source.children) out.c = Object.fromEntries(Object.entries(source.children).map(([k, v]) => [k, node(v)]));
  const key = JSON.stringify(out);
  if (!ids.has(key)) ids.set(key, nodes.push(out) - 1);
  return ids.get(key);
}
const commandRoot = node(commands);

// ---------- sprites ----------

// Texts cannot hold sprites before.
if (compareVersions(version, '1.21.9') >= 0) {
  const mcmeta = `https://raw.githubusercontent.com/misode/mcmeta/${version}-`;
  const textures = await load(undefined, mcmeta + 'registries/texture/data.json');
  const strip = id => id.replace(/^minecraft:/, '');
  const sprites = {};
  for (const atlas of (await load(undefined, mcmeta + 'registries/atlas/data.json')).map(strip)) {
    const { sources } = await load(undefined, `${mcmeta}assets-json/assets/minecraft/atlases/${atlas}.json`);
    const groups = [];
    for (const source of sources) {
      switch (strip(source.type)) {
        case 'directory': {
          const folder = source.source + '/';
          groups.push([folder, source.prefix, textures.filter(t => t.startsWith(folder)).map(t => t.slice(folder.length))]);
          break;
        }
        case 'single': {
          const texture = strip(source.resource), sprite = strip(source.sprite ?? source.resource);
          // Told apart only by the end they share.
          groups.push(texture === sprite ? ['', '', [sprite]] : [null, '', [sprite]]);
          break;
        }
        case 'paletted_permutations': // made by the game, so there is no picture
          groups.push([null, '', source.textures.flatMap(t => Object.keys(source.permutations).map(p => strip(t) + (source.separator ?? '_') + p))]);
          break;
        default: console.warn(`${atlas}: ${source.type} is not supported`);
      }
    }
    sprites[atlas] = groups.filter(g => g[2].length);
  }
  const spriteFile = path.join(root, 'definitions', 'sprites', version + '.json');
  fs.mkdirSync(path.dirname(spriteFile), { recursive: true });
  fs.writeFileSync(spriteFile, JSON.stringify(sprites) + '\n');
  console.log(`${path.relative(root, spriteFile)}: ${(fs.statSync(spriteFile).size / 1024).toFixed(0)} KB, ` + Object.entries(sprites).map(([a, g]) => `${a} ${g.reduce((n, x) => n + x[2].length, 0)}`).join(', '));
}

// ---------- entity types ----------

const entityTypes = await load(undefined, `https://raw.githubusercontent.com/misode/mcmeta/${version}-registries/entity_type/data.json`);

// ---------- what can be completed ----------

const mcmetaOf = branch => `https://raw.githubusercontent.com/misode/mcmeta/${version}-${branch}/`;
async function loadIf(url) {
  const response = await fetch(url);
  return response.ok ? response.json() : undefined;
}
/** Registries whose IDs are offered; those a version does not have are left out. */
const ID_LISTS = ['item', 'block', 'dialog', 'data_component_type', 'mob_effect', 'enchantment', 'attribute', 'damage_type', 'particle_type',
  'worldgen/biome', 'worldgen/structure', 'point_of_interest_type', 'world_clock', 'timeline', 'test_instance', 'jukebox_song', 'instrument', 'trim_material', 'trim_pattern'];
const idLists = {};
for (const name of ID_LISTS) {
  const list = await loadIf(mcmetaOf('registries') + name + '/data.json');
  if (Array.isArray(list)) idLists[name] = list;
}

/** The keys of NBT: each struct is { key: "" (anything else), "n" (struct n), "[" or "[n" (a list of it) }. */
const nbt = { structs: [], entity: {}, blockEntity: '' };
const structFor = new Map();
function nbtRef(type, depth = 0) {
  if (!type || !present(type.attributes) || depth > 40) return '';
  switch (type.kind) {
    case 'reference': case 'concrete': {
      const p = type.kind === 'reference' ? type.path : type.child.path;
      if (!structFor.has(p)) {
        const definition = mcdoc[p];
        if (!definition || !present(definition.attributes)) return '';
        const at = nbt.structs.push({}) - 1;
        structFor.set(p, String(at));
        const inner = nbtRef(definition.kind === 'template' ? definition.child : definition, depth + 1);
        // Not a struct after all: use what it is.
        if (!/^\d+$/.test(inner)) { structFor.set(p, inner); nbt.structs[at] = null; }
        else nbt.structs[at] = nbt.structs[Number(inner)];
      }
      return structFor.get(p);
    }
    case 'struct': case 'union': {
      const keys = fieldsOf(type, depth);
      if (!Object.keys(keys).length) return '';
      return String(nbt.structs.push(keys) - 1);
    }
    case 'list': {
      const item = nbtRef(type.item, depth + 1);
      return '[' + item;
    }
    case 'dispatcher': {
      const index = type.parallelIndices[0];
      const cases = dispatchers[type.registry] ?? {};
      if (index?.kind === 'static' && cases[index.value]) return nbtRef(cases[index.value], depth + 1);
      return '';
    }
    default: return '';
  }
}
function fieldsOf(type, depth) {
  const keys = {};
  const add = (more) => { for (const [k, v] of Object.entries(more)) if (!(k in keys) || (!keys[k] && v)) keys[k] = v; };
  if (type.kind === 'union') {
    for (const m of type.members) if (present(m.attributes)) add(spreadOf(m, depth));
    return keys;
  }
  for (const f of type.fields) {
    if (!present(f.attributes)) continue;
    if (f.kind === 'spread') add(spreadOf(f.type, depth));
    else if (typeof f.key === 'string') add({ [f.key]: nbtRef(f.type, depth + 1) });
  }
  return keys;
}
/** The keys of a type that is spread into a struct. */
function spreadOf(type, depth) {
  const ref = nbtRef(type, depth + 1);
  return /^\d+$/.test(ref) ? nbt.structs[Number(ref)] ?? {} : {};
}
for (const [id, type] of Object.entries(dispatchers['minecraft:entity'] ?? {})) {
  if (id.startsWith('%') || type.kind === 'template') continue;
  const ref = nbtRef(type);
  if (ref) nbt.entity[id] = ref;
}
const blockEntityKeys = {};
for (const [id, type] of Object.entries(dispatchers['minecraft:block_entity'] ?? {})) {
  if (id.startsWith('%') || type.kind === 'template') continue;
  const ref = nbtRef(type);
  if (/^\d+$/.test(ref)) Object.assign(blockEntityKeys, nbt.structs[Number(ref)]);
}
nbt.blockEntity = String(nbt.structs.push(blockEntityKeys) - 1);
// Only what is used, and each struct once.
{
  const used = new Map();
  const keep = [];
  const visit = ref => {
    const m = /^(\[?)(\d*)$/.exec(ref);
    if (!m || m[2] === '') return ref;
    const old = Number(m[2]);
    if (!used.has(old)) {
      used.set(old, keep.push(null) - 1);
      const keys = nbt.structs[old] ?? {};
      keep[used.get(old)] = Object.fromEntries(Object.entries(keys).map(([k, v]) => [k, visit(v)]));
    }
    return m[1] + used.get(old);
  };
  for (const id of Object.keys(nbt.entity)) nbt.entity[id] = visit(nbt.entity[id]);
  nbt.blockEntity = visit(nbt.blockEntity);
  nbt.structs = keep;
}

// The translation keys of the newest version are offered for all.
{
  const newest = fs.readdirSync(path.join(root, 'definitions')).filter(f => /^\d.*\.json$/.test(f)).map(f => f.slice(0, -5)).concat(version).sort(compareVersions).pop();
  if (newest === version) {
    const lang = await loadIf(mcmetaOf('assets-json') + 'assets/minecraft/lang/en_us.json');
    if (lang) {
      fs.mkdirSync(path.join(root, 'definitions', 'lang'), { recursive: true });
      fs.writeFileSync(path.join(root, 'definitions', 'lang', 'en_us.json'), JSON.stringify(Object.keys(lang)) + '\n');
    }
  }
}

// ---------- output ----------

const file = path.join(root, 'definitions', version + '.json');
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, JSON.stringify({ version, types: outTypes, registries: outRegistries, pack, keybinds, entityTypes, ids: idLists, nbt, commands: { root: commandRoot, nodes } }) + '\n');

const manifestFile = path.join(root, 'package.json');
const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
const setting = manifest.contributes.configuration.properties['datapackTexter.minecraftVersion'];
setting.enum = ['Auto', ...fs.readdirSync(path.dirname(file)).filter(f => /^\d.*\.json$/.test(f)).map(f => f.slice(0, -5)).sort((a, b) => compareVersions(b, a))];
fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 2) + '\n');
console.log(`${path.relative(root, file)}: ${(fs.statSync(file).size / 1024).toFixed(0)} KB, ${outTypes.length} types, ${nodes.length} command nodes`);
console.log('Also add a new version and its data pack format to src/text/versions.ts.');
console.log('Resources with text:', Object.keys(outRegistries.resource).join(', '));
