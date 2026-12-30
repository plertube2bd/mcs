/** The worlds of the game for World RenderER: what the page asks for is made by the server of the game, once one has agreed to its EULA, and sent as it is in its files. */
import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { t } from '../../lang.ts';
import { gameFolder } from '../../text/sprites.ts';
import { javaFor, releaseOf, serverFor } from './game.ts';
import type { WorldFiles } from '../seeds/protocol.ts';
import { markOf, isBlank, packFiles, readSave, savedGroup, savesIn, type Save } from './save.ts';
import { GROUP, OWN, readGroup, regionsOf, Server, type Bytes } from './server.ts';

/** What is asked for: a world, and the groups of its chunks that are missing, the nearest first. */
export interface RealAsk { key: string; version: string; seed: string; dimension: string; structures: boolean; groups: [number, number][]; /** The world that was opened comes first, and only what it does not have is made. */ save?: boolean; /** Files that an editor has now, by their names in a pack. */ extra?: Record<string, string>; /** The page is a new one, and has nothing yet. */ fresh?: boolean }
/** A world that was opened, with the files of its data packs. */
export interface OpenSave { name: string; seed: string; version: string; structures: boolean; place?: Save['place']; files: WorldFiles }
export type RealState = { is: 'consent'; size: number } | { is: 'loading'; part: number } | { is: 'starting' } | { is: 'making' } | { is: 'ready' } | { is: 'failed'; why: string } | { is: 'java'; major: number };
export type RealMessage = { type: 'real'; key: string; state: RealState } | { type: 'realChunks'; key: string; zoom: string; group: [number, number]; chunks: Bytes[]; /** Whether that is all of the group. */ whole: boolean } | { type: 'save'; save?: OpenSave };
const AGREED = 'real.eula', KEPT = 20, IDLE = 5 * 60000, LOOK = 3000;
/** What the game makes of a seed for the borders of biomes. */
export function zoomOf(seed: string): string { const b = Buffer.alloc(8); b.writeBigInt64LE(BigInt.asIntN(64, BigInt(seed))); return String(createHash('sha256').update(b).digest().readBigInt64LE(0)); }
/** A data pack, with what its files are. */
interface Here { name: string; from: string; files: [name: string, sum: string][] }
/** The data packs of the open folders. */
async function packsHere(): Promise<Here[]> {
  const out: Here[] = [];
  for (const uri of await vscode.workspace.findFiles('**/pack.mcmeta', '**/{node_modules,.git}/**', 200)) {
    if (uri.scheme !== 'file') continue;
    const from = path.dirname(uri.fsPath);
    if (!await fs.stat(path.join(from, 'data')).then((s) => s.isDirectory(), () => false)) continue;
    // Only what makes a world counts: with a change in a function it stays the same.
    const all = await vscode.workspace.findFiles(new vscode.RelativePattern(from, '**/data/*/{worldgen,dimension,dimension_type,structure,structures,tags}/**/*.{json,nbt}'), '**/{node_modules,.git,function,functions}/**', 20000), files: [string, string][] = [];
    if (!all.length) continue;
    for (const f of [uri.fsPath, ...all.map((u) => u.fsPath).sort()]) try { const n = path.relative(from, f).split(path.sep).join('/'), b = await fs.readFile(f); if (!isBlank(n, b)) files.push([n, createHash('sha1').update(b).digest('hex')]); } catch { /* it is gone */ }
    out.push({ name: `${out.length}-${path.basename(from).replace(/[^\w.-]+/g, '_')}`, from, files });
  }
  return out;
}
interface World { id: string; folder: string; seed: string; server?: Server; /** While it starts, and what went wrong with that. */ starting?: Promise<void>; broken?: Error; done: Record<string, string[]>; failed?: string; packs: { name: string; from: string }[]; dimensions?: Record<string, unknown>; extra?: Record<string, string> }
export class RealHost {
  /** The one whose server runs: there is one at a time, as it takes much of the computer. */
  private static running?: RealHost;
  private readonly folder: string;
  private want?: RealAsk;
  private world?: World;
  private busy = false;
  private static agreed = false;
  private static readonly all = new Set<RealHost>();
  private failed = '';
  private state = '';
  private idle?: ReturnType<typeof setTimeout>;
  private stop = new AbortController();
  constructor(private readonly ctx: vscode.ExtensionContext, private readonly post: (m: RealMessage) => void, private readonly filesIn: (files: [name: string, text: string][]) => WorldFiles) { this.folder = path.join(ctx.globalStorageUri.fsPath, 'real'); RealHost.agreed ||= ctx.globalState.get(AGREED) === true; RealHost.all.add(this); }
  private tell(state: RealState, key = this.want?.key) { const s = JSON.stringify([key, state]); if (!key || (s === this.state && state.is !== 'failed')) return; this.state = s; this.now = state; this.post({ type: 'real', key, state }); }
  private now?: RealState;
  /** One has agreed to the EULA, in the page itself: from now on that holds for all of them. */
  async agree(): Promise<void> {
    RealHost.agreed = true;
    for (const h of RealHost.all) void h.go();
    await this.ctx.globalState.update(AGREED, true);
  }
  private save?: Save & { marks: string[] };
  /** One is asked which world is opened: those of the game, or a folder. It is only read. */
  async openSave(versionFor: (name: string) => string): Promise<void> {
    const folder = path.join(gameFolder(), 'saves'), all = await savesIn(folder), other = { label: `$(folder-opened) ${t('seed.save.other')}`, description: '', folder: '' };
    const is = await vscode.window.showQuickPick([...all.map((s) => ({ label: s.name, description: s.version, detail: `${path.basename(s.folder)} · ${new Date(s.played).toLocaleString()}`, folder: s.folder })), other], { title: t('seed.save.pick'), matchOnDetail: true });
    if (!is) return;
    let from = is.folder;
    if (!from) { const f = await vscode.window.showOpenDialog({ title: t('seed.save.pick'), canSelectFolders: true, canSelectFiles: false, openLabel: t('seed.save.open') }); if (!f?.[0]) return; from = f[0].fsPath; }
    const save = await readSave(from);
    if (!save) { void vscode.window.showWarningMessage(t('seed.save.none')); return; }
    const texts: [string, string][] = [], marks: string[] = [], good: Save['packs'] = [];
    for (const p of save.packs) try { marks.push(await markOf(p.from)); const f = await packFiles(p.from); try { for (const n of f.names) if (n.endsWith('.json')) { const b = await f.read(n); if (b) texts.push([n, b.toString('utf8')]); } } finally { f.close(); } good.push(p); } catch { /* one that cannot be read is not a pack for the game either */ }
    const files = this.filesIn(texts), own = Object.fromEntries(Object.entries(save.dimensions).filter(([id]) => !(id in files.dimensions)));
    this.save = { ...save, packs: good, dimensions: own, marks };
    this.looked.clear(); this.sent.clear();
    this.post({ type: 'save', save: { name: save.name, seed: save.seed, version: versionFor(save.version), structures: save.structures, ...(save.place ? { place: save.place } : {}), files: { ...files, dimensions: { ...own as WorldFiles['dimensions'], ...files.dimensions } } } });
  }
  closeSave() { if (!this.save) return; this.save = undefined; clearInterval(this.eye); this.eye = undefined; this.looked.clear(); this.sent.clear(); this.post({ type: 'save' }); }
  /** Of each group that was read from the world, when its chunks were written. */
  private readonly looked = new Map<string, { group: [number, number]; at: Map<string, number> }>();
  private eye?: ReturnType<typeof setInterval>;
  private looking = false;
  /** While the game is played it saves now and then: what has changed is shown at once. */
  private async look(): Promise<void> {
    const w = this.want, { save } = this;
    if (this.looking || !w?.save || !save) return;
    this.looking = true;
    try {
      const regions = await regionsOf(save.folder, w.dimension);
      for (const [k, l] of [...this.looked]) {
        if (!regions || !k.startsWith(w.key + ' ')) continue;
        const f = path.join(regions, `r.${(l.group[0] * GROUP) >> 5}.${(l.group[1] * GROUP) >> 5}.mca`), at = (await fs.stat(f).catch(() => undefined))?.mtimeMs ?? 0;
        if (at === this.written.get(k)) continue;
        const chunks = await savedGroup(save.folder, w.dimension, l.group, l.at);
        if (this.save !== save || this.want?.key !== w.key) return;
        this.written.set(k, at);
        if (!chunks.length) continue;
        for (const c of chunks) l.at.set(`${c.x} ${c.z}`, c.at ?? 0);
        this.post({ type: 'realChunks', key: w.key, zoom: zoomOf(w.seed), group: l.group, chunks, whole: this.sent.has(k) });
      }
    } finally { this.looking = false; }
  }
  private readonly written = new Map<string, number>();
  retry() { this.failed = ''; if (this.world) this.world.failed = undefined; void this.go(); }
  ask(want: RealAsk) {
    if (!/^-?\d+$/.test(want.seed) || !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(want.dimension) || want.dimension.includes('..')) return;
    const other = want.key !== this.want?.key;
    if (want.fresh) this.forget();
    // What the page still has of another world it does not ask for again; what it asks for it has not.
    if (other) { this.failed = ''; this.state = ''; this.forget(); }
    this.want = want;
    // While it is still at something, that is told to the new one too.
    if (other && this.busy && (this.now?.is === 'loading' || this.now?.is === 'starting')) this.tell(this.now);
    this.closed = false;
    this.wait();
    this.bell();
    void this.go();
  }
  /** Something else is asked for. */
  private bell = () => {};
  private wait() { clearTimeout(this.idle); this.idle = setTimeout(() => void this.close(), IDLE); }
  /** Files of the packs have changed: their world is another one from now on. */
  changed() { this.packs = undefined; this.failed = ''; }
  private packs?: ReturnType<typeof packsHere>;
  /** It was ended on purpose in the middle of something: that is no failure. */
  private closed = false;
  /** The server is ended; the world stays for the next time. */
  async close() { this.closed = this.busy; this.bell(); clearTimeout(this.idle); clearInterval(this.eye); this.eye = undefined; this.stop.abort(); this.stop = new AbortController(); const s = this.world?.server; if (this.world) this.world.server = undefined; await s?.stop(); }
  /** Its page shows nothing of the game for now: nothing is made for it any more. */
  async rest() { this.want = undefined; this.state = ''; await this.close(); }
  dispose() { RealHost.all.delete(this); clearTimeout(this.idle); clearInterval(this.eye); this.stop.abort(); const s = this.world?.server; this.world = undefined; this.want = undefined; void s?.stop(); }
  /** One thing after the other, always what is asked for last. */
  private async go(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      for (;;) {
        const w = this.want;
        if (!w) return;
        if (this.closed) { this.closed = false; return; }
        if (this.failed) { this.tell({ is: 'failed', why: this.failed }); return; }
        try { if (!await this.step(w)) { if (this.want === w) return; } } catch (e) { if (this.closed) { this.closed = false; return; } if (this.want?.key !== w.key) continue; this.failed = (e instanceof Error ? e.message : String(e)) || 'error'; const s = this.world?.server; if (this.world) this.world.server = undefined; void s?.stop(); }
      }
    } finally { this.busy = false; }
  }
  /** Whether there may be more to do. */
  private async step(w: RealAsk): Promise<boolean> {
    const save = w.save ? this.save : undefined, extra = w.extra && Object.fromEntries(Object.entries(w.extra).filter(([n]) => OWN.test(n))), packs = save ? save.packs.map((p, i) => ({ ...p, mark: save.marks[i] })) : (await (this.packs ??= packsHere())).map((p) => ({ name: p.name, from: p.from, mark: createHash('sha1').update(JSON.stringify(p.files.filter(([n]) => !extra || !(n in extra)))).digest('hex') })), id = createHash('sha1').update(JSON.stringify([w.version, w.seed, w.structures, packs.map((p) => p.mark), ...(save ? [save.dimensions] : []), ...(extra ? [extra] : [])])).digest('hex').slice(0, 16);
    if (this.world?.id !== id) {
      const old = this.world?.server, folder = path.join(this.folder, w.version, 'worlds', id);
      this.world = { id, folder, seed: w.seed, packs, ...(save ? { dimensions: save.dimensions } : {}), ...(extra ? { extra } : {}), done: JSON.parse(await fs.readFile(path.join(folder, 'done.json'), 'utf8').catch(() => '{}')) as Record<string, string[]> };
      if (old) { this.tell({ is: 'starting' }); await old.stop(); return true; }
    }
    const world = this.world!, have = new Set(world.done[w.dimension] ?? []), left = w.groups.filter((g) => !this.sent.has(`${w.key} ${g.join(' ')}`)), old = left.filter((g) => have.has(g.join(' ')));
    // What the world has itself comes before all else.
    const unread = save ? left.filter((g) => !this.looked.has(`${w.key} ${g.join(' ')}`)) : [];
    if (save && unread.length) {
      this.eye ??= setInterval(() => void this.look(), LOOK);
      await Promise.all(unread.slice(0, 6).map(async (g) => {
        const k = `${w.key} ${g.join(' ')}`, chunks = await savedGroup(save.folder, w.dimension, g), whole = chunks.length === GROUP * GROUP;
        this.looked.set(k, { group: g, at: new Map(chunks.map((c) => [`${c.x} ${c.z}`, c.at ?? 0])) });
        if (whole) this.sent.add(k);
        if (chunks.length) this.post({ type: 'realChunks', key: w.key, zoom: zoomOf(w.seed), group: g, chunks, whole });
      }));
      return true;
    }
    // What was made before is there without the server.
    if (old.length) { const regions = await regionsOf(path.join(world.folder, 'world'), w.dimension); for (const g of old.slice(0, 4)) if (!regions || !await this.give(w, regions, g)) world.done[w.dimension] = world.done[w.dimension].filter((x) => x !== g.join(' ')); return true; }
    if (!left.length) { this.tell({ is: 'ready' }); return false; }
    if (world.broken) { const e = world.broken; world.broken = undefined; world.server = undefined; throw e; }
    if (!world.starting && !world.server?.running) {
      const release = await releaseOf(gameFolder(), w.version);
      if (!release) throw new Error(t('seed.exact.noServer', w.version));
      if (!RealHost.agreed) { this.tell({ is: 'consent', size: release.server.size }); return false; }
      const java = await javaFor(gameFolder(), release.java);
      if (!java) { this.tell({ is: 'java', major: release.java.major }); return false; }
      const shared = path.join(this.folder, w.version), jar = await serverFor(shared, release, (part) => this.tell({ is: 'loading', part: Math.round(part * 100) / 100 }), this.stop.signal);
      this.tell({ is: 'starting' });
      if (RealHost.running !== this) { const other = RealHost.running; RealHost.running = this; await other?.close(); }
      await this.tidy(world);
      const server = (world.server = new Server({ java, jar, shared, folder: world.folder, seed: w.seed, structures: w.structures, packs: world.packs, dimensions: world.dimensions, extra: world.extra }));
      world.starting = server.start().then(() => { world.starting = undefined; }, (e: Error) => { world.starting = undefined; world.broken = e; });
    }
    // What was made before is shown meanwhile, wherever one goes.
    if (world.starting) { this.tell({ is: 'starting' }); await Promise.race([world.starting, new Promise<void>((r) => { this.bell = r; })]); return true; }
    this.tell({ is: 'making' });
    this.wait();
    // Few at first, so that something is there soon, and then more at once.
    const some = left.slice(0, have.size < 1 ? 1 : have.size < 4 ? 2 : 4);
    await world.server!.make(w.dimension, some);
    const regions = await regionsOf(path.join(world.folder, 'world'), w.dimension);
    if (!regions) throw new Error('region');
    world.done[w.dimension] = [...have, ...some.map((g) => g.join(' '))];
    await fs.writeFile(path.join(world.folder, 'done.json'), JSON.stringify(world.done));
    for (const g of some) if (!await this.give(w, regions, g)) throw new Error('region');
    return true;
  }
  private readonly sent = new Set<string>();
  private async give(w: RealAsk, regions: string, g: [number, number]): Promise<boolean> {
    try { const chunks = await readGroup(regions, g); if (chunks.length < GROUP * GROUP) return false; this.sent.add(`${w.key} ${g.join(' ')}`); const k = `${w.key} ${g.join(' ')}`, own = this.looked.get(k)?.at; this.post({ type: 'realChunks', key: w.key, zoom: zoomOf(w.seed), group: g, chunks: own ? chunks.filter((c) => !own.has(`${c.x} ${c.z}`)) : chunks, whole: true }); return true; } catch { return false; }
  }
  /** The page has forgotten them, or is a new one. */
  forget(key?: string, groups?: [number, number][]) { if (!groups) { this.sent.clear(); this.looked.clear(); } else for (const g of groups) this.sent.delete(`${key} ${g.join(' ')}`); }
  /** Of the worlds that were made only the last ones are kept: they are only what the page shows. */
  private async tidy(world: World) {
    await fs.mkdir(world.folder, { recursive: true });
    await fs.writeFile(path.join(world.folder, 'done.json'), JSON.stringify(world.done));
    for (const v of await fs.readdir(this.folder).catch(() => [])) {
      const all = path.join(this.folder, v, 'worlds'), names = (await fs.readdir(all).catch(() => [])).filter((n) => /^[0-9a-f]{16}$/.test(n) && n !== world.id), aged = await Promise.all(names.map(async (n) => ({ n, at: (await fs.stat(path.join(all, n, 'done.json')).catch(() => undefined))?.mtimeMs ?? 0 })));
      for (const o of aged.sort((a, b) => b.at - a.at).slice(KEPT - 1)) await fs.rm(path.join(all, o.n), { recursive: true, force: true }).catch(() => undefined);
    }
  }
}
