/** The structures and the rare features of a world in 3D: which there are around one, what they are made of, and where the ground goes along with them. */
import { short } from '../../item/core/data.ts';
import { isObj, type Obj, type Val } from '../../item/core/value.ts';
import { groundIn } from '../biome/world.ts';
import type { Bend, Bends } from '../chunks/bends.ts';
import { cellOf, type Edit } from '../chunks/build.ts';
import { around as chunksAround, keyOf as chunkKey } from '../chunks/plan.ts';
import { loadPart, meshOf, partOf, type Part, type Tone } from '../chunks/standing.ts';
import type { Skins } from '../chunks/skins.ts';
import type { Extra } from '../chunks/view.ts';
import { seenBox, type Camera } from '../chunks/camera.ts';
import { build, placesOf } from '../feature/build.ts';
import { game as grown } from '../feature/game.ts';
import { Dice, listOf, typeOf } from '../feature/numbers.ts';
import { AIR, block, isAir, isSoft, placeOf as placeIn, Space, type Block, type Place } from '../feature/space.ts';
import { preset } from '../presets.ts';
import { Climates } from '../realm/climate.ts';
import { assemble, blocksOf, byGame, type Library } from '../structure/build.ts';
import { game } from '../structure/game.ts';
import { rigid } from '../structure/jigsaw.ts';
import { likeTag } from '../structure/processors.ts';
import { read, rings, spots } from '../structure/spread.ts';
import type { Template } from '../structure/template.ts';
import { Growth } from './features.ts';
import type { WorldFiles } from './protocol.ts';
import { Biomes, fits, Search, type SeedWorld } from './search.ts';
import { structuresOf, type Scene } from './world.ts';

export interface WorksHost {
  world(): SeedWorld | undefined; files(): WorldFiles; scene(): Scene | undefined; id(): string; seed(): string;
  skins: Skins;
  /** Asks for structure files, which come by `take`; with none for the names of all. */
  templates(ids: string[]): void;
  told(): void;
}
/** One structure or feature; its blocks are beside the corner of the chunk it begins in. */
interface Work {
  id: string; x: number; z: number; feature: boolean;
  low: Place; high: Place; bends?: { boxes: Bend[]; joints: [number, number, number][] };
  blocks: Map<number, Block>; solid?: Part; clear?: Part; rev: number; tint: (id: string) => Tone;
  /** The game makes it by itself: only where it is can be shown. */ unknown?: boolean;
}
const WAYS: Record<string, Bend['way']> = { beard_thin: 'thin', beard_box: 'box', bury: 'bury', encapsulate: 'capsule' };
/** So far from its first chunk a structure may go. */
const REACH = 9;
const EMPTY: Template = { size: [1, 1, 1], palettes: [[]], blocks: [], jigsaws: [] };

export class Works implements Extra {
  /** Structures and features are shown or not. */
  show = { structures: true, features: true };
  /** Chunks that are shown as the game made them, with all that stands there. */
  hidden?: (chunk: string) => boolean;
  private id = '';
  private readonly works = new Map<string, Work>();
  /** Chunks that were looked through for what begins there. */
  private readonly seen = new Set<string>();
  private readonly edits = new Map<string, Edit | null>();
  private readonly stamps = new Map<string, number>();
  private count = 0;
  private task?: Generator<void>;
  private camera: Camera = { x: 0, y: 0, z: 0 };
  private distance = 12;
  /** Whether what is below the ground is seen too. */
  private deep = false;
  private readonly templatesNow = new Map<string, Template | null>();
  private readonly wanted = new Set<string>();
  private readonly asked = new Set<string>();
  private names: string[] | undefined;
  private version = '';
  private again?: ReturnType<typeof setTimeout>;
  constructor(private readonly host: WorksHost) {}

  // ---- what comes from outside ------------------------------------------------------------------------------

  take(version: string, is: Record<string, Template | null>, names?: string[]) {
    if (version !== this.version) return;
    if (names) this.names = names;
    for (const [id, t] of Object.entries(is)) this.templatesNow.set(id, t);
    // Those that waited for them come first again.
    this.task = undefined;
    this.go();
  }
  /** All is made anew: another world, or other things of it are shown. */
  clear() { this.gone.push(...[...this.works.values()].flatMap((w) => [w.solid, w.clear]).filter((p) => p !== undefined)); this.works.clear(); this.cells.clear(); this.of.clear(); this.seen.clear(); this.task = undefined; for (const k of this.edits.keys()) this.stamps.set(k, ++this.count); this.edits.clear(); }
  private readonly gone: Part[] = [];
  lost() { this.gone.length = 0; for (const w of this.works.values()) { w.solid = w.clear = undefined; w.rev = -1; } }
  /** Where one is: what is around there is looked for, some of it with each picture. */
  update(camera: Camera, distance: number, deep: boolean) {
    const id = `${this.host.id()} ${JSON.stringify(this.show)}`, w = this.host.world();
    if (id !== this.id) { this.clear(); this.id = id; this.tools = undefined; }
    if (w && w.version !== this.version) { this.version = w.version; this.templatesNow.clear(); this.asked.clear(); this.names = undefined; this.host.templates([]); }
    if (deep !== this.deep) { this.deep = deep; this.seen.clear(); this.task = undefined; }
    this.camera = camera; this.distance = distance;
    this.go();
  }
  /** How many structures and features there are, for tests and for those who wait. */
  state() { return `${[...this.works.values()].filter((w) => !w.feature).length} ${[...this.works.values()].filter((w) => w.feature).length}${this.task ? ' …' : ''}`; }
  private go() {
    if (this.again) return;
    this.again = setTimeout(() => {
      this.again = undefined;
      const until = performance.now() + 9, had = this.count;
      try { this.task ??= this.look(); while (performance.now() < until) if (this.task.next().done) { this.task = undefined; break; } } catch (e) { console.error(e); this.task = undefined; return; }
      if (this.wanted.size) { const ids = [...this.wanted]; this.wanted.clear(); this.host.templates(ids); }
      if (this.count !== had) this.host.told();
      if (this.task) this.go();
    }, 4);
  }

  // ---- what there is ----------------------------------------------------------------------------------------

  private tools?: { search: Search; biomes: Biomes; ground: ReturnType<typeof groundIn>; growth: Growth; structures: Record<string, Obj>; lib: Library };
  private toolsNow() {
    if (this.tools) return this.tools;
    const w = this.host.world(), scene = this.host.scene(), files = this.host.files();
    if (!w || !scene) return undefined;
    const pool = (kind: 'pools' | 'processors', id: string) => files[kind]?.[id] ?? (id.startsWith('minecraft:') ? preset(game[kind], short(id), w.version) : undefined);
    const lib: Library = {
      pool: (id) => { const p = pool('pools', id); return isObj(p) ? p : undefined; },
      template: (id) => { const t = this.templatesNow.get(id); if (t === undefined) { if (!this.asked.has(id)) { this.asked.add(id); this.wanted.add(id); } return undefined; } return t ?? EMPTY; },
      processors: (id) => pool('processors', id) as Val | undefined, tag: likeTag, names: () => this.names ?? [],
    };
    return (this.tools = { search: new Search(w, []), biomes: new Biomes(w, w.entries ? new Climates(w.entries) : undefined, this.host.seed()), ground: groundIn(scene.spec), growth: new Growth(BigInt(this.host.seed())), structures: structuresOf(files, w.version), lib });
  }
  /** Looks for all that begins around one, the nearest first. */
  private *look(): Generator<void> {
    const w = this.host.world(), t = this.toolsNow();
    if (!w || !t) return;
    const cx = Math.floor(this.camera.x / 16), cz = Math.floor(this.camera.z / 16), far = this.distance + REACH, seed = BigInt(this.host.seed());
    for (const set of this.show.structures ? w.sets : []) {
      const spread = read(set.placement), other = spread.zone && w.sets.find((x) => x.id === spread.zone!.set);
      const all = spread.kind === 'concentric_rings' ? rings(spread, seed).filter((q) => Math.hypot(q.x - cx, q.z - cz) <= far) : spots(spread, [1], seed, [cx - far, cz - far], [cx + far, cz + far], other && read(other.placement));
      yield;
      for (const q of all.sort((a, b) => Math.hypot(a.x - cx, a.z - cz) - Math.hypot(b.x - cx, b.z - cz))) {
        const key = `${set.id} ${q.x} ${q.z}`;
        if (this.seen.has(key) || Math.hypot(q.x - cx, q.z - cz) > far) continue;
        const id = t.search.structureAt(set, this.host.seed(), q.x, q.z, t.biomes);
        yield;
        const json = id ? t.structures[id] : undefined;
        if (id && json) { const is = yield* this.structure(id, json, q.x, q.z); if (is === 'wait') continue; }
        this.seen.add(key);
      }
    }
    if (this.show.features) for (const c of chunksAround(cx, cz, this.distance)) {
      const key = `feature ${c.x} ${c.z}`;
      if (this.seen.has(key)) continue;
      for (const [id, f] of Object.entries(w.rare)) for (const p of t.growth.in(f, c.x, c.z)) {
        if (p.maybe || !fits(f.biomes, p, t.biomes)) continue;
        this.feature(id, f.shift ?? 0, p, c.x, c.z);
        yield;
      }
      this.seen.add(key);
      yield;
    }
  }
  private heights(x0: number, z0: number) {
    const { ground } = this.tools!, sea = this.host.scene()!.shape.sea, roofed = !!this.host.scene()!.roofed;
    const floorAt = (x: number, z: number) => (roofed ? ground.floorOf(x0 + x, z0 + z, 90) : ground.surfaceOf(x0 + x, z0 + z)).y + 1;
    return { floorAt, heightAt: (x: number, z: number) => (roofed ? floorAt(x, z) : Math.max(floorAt(x, z), sea > -1e8 ? sea : -1e9)) };
  }
  /** `wait`: a file it is made of is not here yet. */
  private *structure(id: string, json: Obj, cx: number, cz: number): Generator<void, 'wait' | undefined> {
    const t = this.tools!, x0 = cx * 16, z0 = cz * 16, h = this.heights(x0, z0), key = `${id} ${cx} ${cz}`;
    if (byGame(json)) { const y = h.heightAt(8, 8); this.works.set(key, { id, x: cx, z: cz, feature: false, unknown: true, low: [8, y, 8], high: [9, y + 1, 9], blocks: new Map(), rev: 0, tint: () => [1, 1, 1] }); return undefined; }
    if (!this.names) return 'wait';
    const made = assemble(json, t.lib, BigInt(this.host.seed()), { x: cx, z: cz, ...h });
    if (made.missing.size && [...made.missing].some((m) => m.startsWith('template ') && !this.templatesNow.has(m.slice(9)))) return 'wait';
    if (!made.pieces.length) return undefined;
    yield;
    const top = Math.max(...made.pieces.map((p) => p.box.y1));
    // What is deep in the ground is not seen from above it.
    if (!this.deep && !this.host.scene()!.roofed && top < h.floorAt(8, 8) - 12) return undefined;
    // Templates are asked for by the way, those of lists too.
    const { blocks } = blocksOf(made, t.lib, { seed: Number(BigInt.asUintN(20, BigInt(cx * 31 + cz))) });
    if (this.wanted.size) return 'wait';
    yield;
    const way = WAYS[short(String(json.terrain_adaptation ?? 'none'))];
    const bends = way && made.pieces.length ? {
      boxes: made.pieces.filter((p) => rigid(p.element)).map((p): Bend => ({ x0: p.box.x0 + x0, y0: p.box.y0, z0: p.box.z0 + z0, x1: p.box.x1 + x0, y1: p.box.y1, z1: p.box.z1 + z0, ground: p.box.y0 + p.ground, way })),
      joints: made.pieces.flatMap((p): [number, number, number][] => { const from = p.from === undefined ? undefined : made.pieces[p.from]; return p.joint && from ? [[p.joint[0] + x0, rigid(p.element) && rigid(from.element) ? from.box.y0 + from.ground : h.heightAt(p.joint[0], p.joint[2]), p.joint[2] + z0]] : []; }),
    } : undefined;
    yield* this.put(key, { id, x: cx, z: cz, feature: false, blocks, ...(bends ? { bends } : {}) }, made.pieces.filter((p) => rigid(p.element)).map((p) => p.box));
    return undefined;
  }
  private feature(id: string, shift: number, p: { x: number; z: number; ys?: number[]; blocks: [number, number][] }, cx: number, cz: number) {
    const w = this.host.world()!, t = this.tools!, files = this.host.files(), x0 = cx * 16, z0 = cz * 16, h = this.heights(x0, z0), json = files.placed[id] ?? (id.startsWith('minecraft:') ? preset(grown.placed, short(id), w.version) : undefined);
    if (!isObj(json) || (p.ys && !this.deep)) return;
    // Dungeons, springs and most else below the ground need a cave of the right form beside them: of many tries few come to something, and which these are only the game knows.
    if (p.ys) { const shape = typeof json.feature === 'string' ? files.features[json.feature] ?? preset(grown.shapes, short(json.feature), w.version) : json.feature; if (!/^(geode|fossil)$/.test(typeOf(shape as Val))) return; }
    const x = p.x - x0, z = p.z - z0, list = listOf(json.placement), at = list.findIndex((m) => typeOf(m) === 'in_square'), rest = list.slice(at + 1).filter((m) => !/^(biome|height_range|rarity_filter)$/.test(typeOf(m)));
    const shape = this.host.scene()!.shape, y = p.ys?.[0] ?? h.heightAt(x, z), known = new Map<number, { y: number; block: string }>();
    const under = (a: number, b: number) => { const k = (a + 512) * 1024 + b + 512; let s = known.get(k); if (!s) { const g = t.ground.surfaceOf(x0 + a, z0 + b); known.set(k, (s = { y: g.y, block: g.hit?.block ?? 'minecraft:stone' })); } return s; };
    const fill = (a: number, j: number, b: number): Block => { const s = under(a, b); return j === s.y ? block(s.block) : j < s.y ? block(j > s.y - 4 ? (/grass_block|podzol|mycelium/.test(s.block) ? 'dirt' : s.block) : j < 0 ? 'deepslate' : 'stone') : j < shape.sea ? { id: shape.fluid } : AIR; };
    const space = new Space(block('stone'), h.floorAt(x, z), fill), r = new Dice(Number(BigInt.asUintN(31, BigInt(p.x) * 341873n + BigInt(p.z) * 132897n + BigInt(this.host.seed()))));
    const lib = { placed: (n: string) => files.placed[n] ?? preset(grown.placed, short(n), w.version), feature: (n: string) => files.features[n] ?? preset(grown.shapes, short(n), w.version), state: (n: string) => files.states?.[n] ?? preset(grown.states, short(n), w.version) };
    const world = { space, r, lib, version: w.version, span: { bottom: shape.bottom, top: shape.top } };
    try { for (const q of placesOf(rest as Val, world, [x + shift, y, z + shift]).slice(0, 300)) { if (space.blocks.size > 20000) break; build(json.feature as Val, world, q, true); } } catch { return; }
    // Trees and the like are there without this; and what comes of nothing is not to be seen.
    if (![...space.blocks.values()].length) return;
    for (const _ of this.put(`${id} ${p.x} ${p.z}`, { id, x: cx, z: cz, feature: true, blocks: space.blocks }, [])) void _;
  }
  /** One more stands there: the chunks it is in are made anew. `boxes`: where nothing grows. */
  private *put(key: string, o: Pick<Work, 'id' | 'x' | 'z' | 'feature' | 'blocks' | 'bends'>, boxes: { x0: number; z0: number; x1: number; z1: number }[]): Generator<void> {
    const low = [1e9, 1e9, 1e9], high = [-1e9, -1e9, -1e9], x0 = o.x * 16, z0 = o.z * 16, by = new Map<string, { cells: number[]; bare: Uint8Array }>();
    const chunk = (cx: number, cz: number) => { const k = chunkKey(cx, cz); let c = by.get(k); if (!c) by.set(k, (c = { cells: [], bare: new Uint8Array(18 * 18) })); return c; };
    /** All chunks that have a column, or have it beside them. */
    const each = (x: number, z: number, run: (c: ReturnType<typeof chunk>, i: number, k: number) => void) => { const a = Math.floor(x / 16), b = Math.floor(z / 16), i = x - a * 16, k = z - b * 16; for (const p of i === 0 ? [0, -1] : i === 15 ? [0, 1] : [0]) for (const q of k === 0 ? [0, -1] : k === 15 ? [0, 1] : [0]) run(chunk(a + p, b + q), i - p * 16, k - q * 16); };
    const whole = new Map<Block, boolean>();
    let n = 0;
    for (const [k, b] of o.blocks) {
      if (++n % 2048 === 0) yield;
      const p = placeIn(k);
      let is = whole.get(b);
      if (is === undefined) { this.host.skins.want(b); whole.set(b, (is = !isAir(b) && !isSoft(b) && !/slab|stairs|fence|wall|door|pane|bars|chest|bed|lantern|torch|campfire|path|farmland|leaves|glass|ice$|chain|rail|carpet|pot|anvil|bell|lectern|grindstone|stonecutter|composter|cauldron|hopper|ladder|sign|banner|head|skull|spawner|vault|candle|button|plate|lever|scaffolding|cactus|dripstone|cluster|bud$|coral|egg|cake|shelf$/.test(short(b.id)))); }
      if (!isAir(b)) for (let i = 0; i < 3; i++) { low[i] = Math.min(low[i], p[i]); high[i] = Math.max(high[i], p[i] + 1); }
      each(x0 + p[0], z0 + p[2], (c, i, j) => { c.cells.push(cellOf(i, p[1], j, is!)); if (!o.feature && !isAir(b)) c.bare[(i + 1) * 18 + j + 1] = 1; });
    }
    for (const b of boxes) for (let x = b.x0; x <= b.x1; x++) for (let z = b.z0; z <= b.z1; z++) each(x0 + x, z0 + z, (c, i, j) => { c.bare[(i + 1) * 18 + j + 1] = 1; });
    if (low[0] > high[0]) return;
    const scene = this.host.scene()!, tints = scene.spec.ground?.flora?.by?.[this.tools!.biomes.of(x0 + 8, z0 + 8)]?.tints;
    const work: Work = { ...o, low: low as unknown as Place, high: high as unknown as Place, rev: -1, tint: (id) => { const s = short(id); return !tints || /(birch|spruce|mangrove|cherry|azalea|pale_oak)_leaves$|lily_pad|redstone_wire/.test(s) ? this.host.skins.tint(id) : s === 'water' ? tints[2] as Tone : /_leaves$|vine/.test(s) ? tints[1] as Tone : tints[0] as Tone; } };
    this.works.set(key, work);
    this.cells.set(key, by);
    const near = new Set(by.keys());
    // The ground rises some way beside it too.
    if (o.bends) for (const b of o.bends.boxes) for (let cx = Math.floor((b.x0 - 13) / 16); cx <= Math.floor((b.x1 + 13) / 16); cx++) for (let cz = Math.floor((b.z0 - 13) / 16); cz <= Math.floor((b.z1 + 13) / 16); cz++) near.add(chunkKey(cx, cz));
    for (const k of near) { const l = this.of.get(k) ?? []; l.push(key); this.of.set(k, l); this.edits.delete(k); this.stamps.set(k, ++this.count); }
  }
  /** Of each one, what it has in each chunk; and of each chunk, which there are. */
  private readonly cells = new Map<string, Map<string, { cells: number[]; bare: Uint8Array }>>();
  private readonly of = new Map<string, string[]>();
  stamp(key: string): number { return this.edits.has(key) || this.of.has(key) || this.stamps.has(key) ? this.stamps.get(key) ?? 0 : 0; }
  edit(key: string): Edit | undefined {
    const known = this.edits.get(key);
    if (known !== undefined) return known ?? undefined;
    const all = (this.of.get(key) ?? []).filter((k) => this.works.has(k)), stamp = this.stamps.get(key) ?? 0;
    if (!all.length) { const none = stamp ? { stamp, cells: new Int32Array(0), bare: new Uint8Array(18 * 18) } : null; this.edits.set(key, none); return none ?? undefined; }
    const cells: number[] = [], bare = new Uint8Array(18 * 18), bent = all.filter((k) => this.works.get(k)!.bends);
    for (const k of all) { const c = this.cells.get(k)?.get(key); if (!c) continue; for (const v of c.cells) cells.push(v); c.bare.forEach((v, i) => { if (v) bare[i] = 1; }); }
    const bends: Bends | undefined = bent.length ? { id: bent.sort().join('|'), boxes: bent.flatMap((k) => this.works.get(k)!.bends!.boxes), joints: bent.flatMap((k) => this.works.get(k)!.bends!.joints) } : undefined;
    const edit: Edit = { stamp, cells: Int32Array.from(cells), bare, ...(bends ? { bends } : {}) };
    this.edits.set(key, edit);
    return edit;
  }
  /** Those that only the game can make, and where they are. */
  unknown(): { id: string; x: number; y: number; z: number }[] { return [...this.works.values()].filter((w) => w.unknown && !this.hidden?.(chunkKey(w.x, w.z))).map((w) => ({ id: w.id, x: w.x * 16 + 8, y: w.low[1], z: w.z * 16 + 8 })); }

  // ---- how it is drawn --------------------------------------------------------------------------------------

  private program?: { gl: WebGL2RenderingContext; is: WebGLProgram };
  private making?: { work: Work; run: Generator<void, ReturnType<typeof partOf>> };
  draw(gl: WebGL2RenderingContext, view: Float32Array, camera: Camera, clear: boolean, air: { haze: readonly [number, number]; mist: readonly number[]; light: readonly number[]; edge: number }, sheet: WebGLTexture) {
    const { shelf } = this.host.skins;
    if (this.program?.gl !== gl) this.program = { gl, is: loadPart.program(gl) };
    for (const p of this.gone.splice(0)) loadPart.drop(gl, p);
    const all = [...this.works.values()].filter((w) => !w.unknown && !this.hidden?.(chunkKey(w.x, w.z))).map((w) => ({ w, dx: w.x * 16 - camera.x, dz: w.z * 16 - camera.z })).map((o) => ({ ...o, far: Math.hypot(o.dx + (o.w.low[0] + o.w.high[0]) / 2, o.dz + (o.w.low[2] + o.w.high[2]) / 2) })).filter((o) => o.far < air.edge + 110).sort((a, b) => a.far - b.far);
    if (!clear) {
      // The meshes, some of one with each picture; they are made anew when more textures come.
      const until = performance.now() + 8;
      while (performance.now() < until) {
        if (!this.making || !all.some((o) => o.w === this.making!.work)) { const next = all.find((o) => o.w.rev !== shelf.rev); this.making = next && { work: next.w, run: meshOf(next.w.blocks, shelf, next.w.tint) as Generator<void, ReturnType<typeof partOf>> }; if (this.making) this.making.work.rev = shelf.rev; }
        if (!this.making) break;
        const r = this.making.run.next();
        if (r.done) { const w = this.making.work; for (const p of [w.solid, w.clear]) if (p) loadPart.drop(gl, p); w.solid = loadPart(gl, r.value.solid); w.clear = loadPart(gl, r.value.clear); this.making = undefined; }
      }
      if (this.making || all.some((o) => o.w.rev !== shelf.rev)) this.host.told();
    }
    const p = this.program.is, u = (n: string) => gl.getUniformLocation(p, n);
    gl.useProgram(p);
    gl.uniformMatrix4fv(u('view'), false, view);
    gl.uniform2f(u('haze'), ...air.haze);
    gl.uniform3fv(u('mist'), air.mist as number[]);
    gl.uniform3fv(u('light'), air.light as number[]);
    gl.uniform1f(u('clear'), clear ? 1 : 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, sheet);
    for (const { w, dx, dz } of clear ? all.reverse() : all) {
      const part = clear ? w.clear : w.solid;
      if (!part || !seenBox(view, [dx + w.low[0], w.low[1] - camera.y, dz + w.low[2]], [dx + w.high[0], w.high[1] - camera.y, dz + w.high[2]])) continue;
      gl.uniform3f(u('shift'), dx, -camera.y, dz);
      gl.bindVertexArray(part.array);
      gl.drawArrays(gl.TRIANGLES, 0, part.count);
    }
  }
}
