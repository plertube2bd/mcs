/** A world that the server of the game makes, without anyone in it: it is told which chunks to make, and these are read from its files. Nothing of VS Code here. */
import { type ChildProcess, spawn } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { copyPack } from './save.ts';

/** So many chunks at a time to each side: they are made and kept together. */
export const GROUP = 8;
export interface ServerSetup { java: string; jar: string; /** Its libraries, the same for all worlds. */ shared: string; /** Of this world alone. */ folder: string; seed: string; structures: boolean; packs: { name: string; from: string }[]; /** Dimensions of its own, which no pack has. */ dimensions?: Record<string, unknown>; /** Files that go before those of all packs, as they are in an editor now. */ extra?: Record<string, string>; memory?: number }
export interface Bytes { x: number; z: number; data: Uint8Array; /** When it was written, in seconds. */ at?: number }
const PROPERTIES = (s: ServerSetup) => ['level-name=world', `level-seed=${s.seed}`, `generate-structures=${s.structures}`, 'online-mode=false', 'enforce-secure-profile=false', 'server-ip=127.0.0.1', 'server-port=0', 'max-players=0', 'white-list=true', 'enforce-whitelist=true', 'view-distance=2', 'simulation-distance=2', 'pause-when-empty-seconds=0', 'function-permission-level=4', 'max-tick-time=-1', 'sync-chunk-writes=false', 'spawn-protection=0', 'enable-status=false', 'motd=Datapack EditER', ''].join('\n');
/** What would change the world by itself, or make a mess of the log; one of the two names is of another version. */
const QUIET = ['random_tick_speed 0', 'randomTickSpeed 0', 'spawn_mobs false', 'doMobSpawning false', 'advance_weather false', 'doWeatherCycle false', 'advance_time false', 'doDaylightCycle false', 'mob_griefing false', 'mobGriefing false', 'fire_spread_radius_around_player 0', 'doFireTick false', 'spawn_wardens false', 'doWardenSpawning false'];
/** What an editor may give of its own. */
export const OWN = /^data\/[a-z0-9_.-]+\/[a-z0-9_./-]+\.json$/;
/** It stops by itself when nothing has been heard for so long, as when the editor was ended. */
const ALONE = 180;
export class Server {
  private child?: ChildProcess;
  private rest = '';
  private readonly heard = new Set<(line: string) => void>();
  private readonly last: string[] = [];
  private over?: Error;
  private beat?: ReturnType<typeof setInterval>;
  constructor(private readonly setup: ServerSetup) {}
  get running() { return !!this.child && !this.over; }
  private get level() { return path.join(this.setup.folder, 'world'); }
  /** Until chunks can be asked for. */
  async start(): Promise<void> {
    const { setup } = this, own = path.join(this.level, 'datapacks', 'editer-watch'), put = async (f: string, text: string) => { await fs.mkdir(path.dirname(f), { recursive: true }); await fs.writeFile(f, text); };
    await put(path.join(setup.folder, 'server.properties'), PROPERTIES(setup));
    await put(path.join(setup.folder, 'eula.txt'), 'eula=true\n');
    await put(path.join(own, 'pack.mcmeta'), JSON.stringify({ pack: { description: 'Datapack EditER', pack_format: 48, supported_formats: [4, 9999], min_format: 4, max_format: 9999 } }));
    for (const f of ['function', 'functions']) await put(path.join(own, 'data', 'editer', f, 'end.mcfunction'), 'stop\n');
    for (const p of setup.packs) { const to = path.join(this.level, 'datapacks', p.name); if (!await fs.stat(to).then(() => true, () => false)) await copyPack(p.from, to); }
    for (const [id, v] of Object.entries(setup.dimensions ?? {})) { const m = /^([a-z0-9_.-]+):([a-z0-9_./-]+)$/.exec(id); if (m && !id.includes('..')) await put(path.join(own, 'data', m[1], 'dimension', ...`${m[2]}.json`.split('/')), JSON.stringify(v)); }
    for (const [name, text] of Object.entries(setup.extra ?? {})) if (OWN.test(name) && !name.includes('..')) await put(path.join(own, ...name.split('/')), text);
    const env = { ...process.env };
    delete env._JAVA_OPTIONS; delete env.JAVA_TOOL_OPTIONS;
    const child = (this.child = spawn(setup.java, [`-Xmx${setup.memory ?? (os.totalmem() < 10e9 ? 2 : 3)}G`, `-DbundlerRepoDir=${setup.shared}`, '-jar', setup.jar, '--nogui'], { cwd: setup.folder, env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }));
    const end = (why: string) => { if (this.over) return; this.over = new Error(why); clearInterval(this.beat); for (const h of [...this.heard]) h('\0'); };
    child.on('error', (e) => end(e.message));
    child.on('exit', (code) => end(this.why() || `exit ${code}`));
    child.stdin!.on('error', () => undefined);
    child.stderr!.on('data', () => undefined);
    child.stdout!.setEncoding('utf8').on('data', (d: string) => { this.rest += d; const lines = this.rest.split('\n'); this.rest = lines.pop()!; for (const l of lines) { const t = l.trimEnd(); this.last.push(t); if (this.last.length > 400) this.last.splice(0, 200); for (const h of [...this.heard]) h(t); } });
    await this.until(/\bDone \([\d.,]+/, 180000);
    for (const r of QUIET) this.send(`gamerule ${r}`);
    this.alive();
    this.beat = setInterval(() => this.alive(), 30000);
  }
  /** What it says of its end, for one to read. */
  private why(): string {
    const plain = this.last.map((l) => l.replace(/^\[[^\]]*\] \[[^\]]*\]: ?/, '')).filter((l) => l && !/^\s*at |^\s*\.\.\. |authlib|Discovery/i.test(l)), i = plain.findIndex((l) => /Failed to load|Exception|ERROR\]|Error/.test(l));
    if (i < 0) return '';
    // First what is wrong with which file; the headings above it come after that.
    const all = plain.slice(i, i + 40).map((l) => l.replace(/^[\w.$]+(?:Exception|Error): /, '').replace(/ResourceKey\[[^/\]]*\/ ([^\]]*)\]/g, '$1')), first = all.filter((l) => /Unbound|Failed to (?:parse|load registries)|No key|Unknown|Not a |missing|Missing|not present/.test(l));
    return [...new Set([...first, ...all])].slice(0, 8).map((l) => l.trim().slice(0, 400)).join('\n');
  }
  private alive() { this.send(`schedule function editer:end ${ALONE}s replace`); }
  private send(line: string) { if (this.running) this.child!.stdin!.write(line + '\n'); }
  private until(what: RegExp, ms: number, each?: (line: string) => void): Promise<RegExpExecArray> {
    return new Promise((resolve, reject) => {
      const done = () => { clearTimeout(timer); this.heard.delete(hear); }, hear = (l: string) => { if (this.over) { done(); reject(this.over); return; } each?.(l); const m = what.exec(l); if (m) { done(); resolve(m); } }, timer = setTimeout(() => { done(); reject(new Error(`no answer: ${what.source}`)); }, ms);
      this.heard.add(hear);
      if (this.over) hear('');
    });
  }
  private turn = 0;
  /** Makes all chunks of some groups; when it is done they are in the files. */
  async make(dimension: string, groups: readonly (readonly [number, number])[]): Promise<void> {
    const left = new Set<string>(), area = ([a, b]: readonly [number, number]) => `${a * GROUP * 16} ${b * GROUP * 16} ${a * GROUP * 16 + GROUP * 16 - 1} ${b * GROUP * 16 + GROUP * 16 - 1}`;
    for (const g of groups) { this.send(`execute in ${dimension} run forceload add ${area(g)}`); for (let i = 0; i < GROUP; i++) for (let k = 0; k < GROUP; k++) left.add(`${g[0] * GROUP + i} ${g[1] * GROUP + k}`); }
    for (const until = Date.now() + 240000; left.size;) {
      const n = ++this.turn;
      for (const c of left) { const [x, z] = c.split(' ').map(Number); this.send(`execute in ${dimension} if loaded ${x * 16} 0 ${z * 16} run say there ${c}`); }
      this.send(`say asked ${n}`);
      await this.until(new RegExp(`\\] asked ${n}$`), 240000, (l) => { const m = /\] there (-?\d+ -?\d+)$/.exec(l); if (m) left.delete(m[1]); });
      if (Date.now() > until) throw new Error('chunks');
      if (left.size) await new Promise((r) => setTimeout(r, 60));
    }
    // What the game does at once when one comes near: water flows out of springs, and sand falls. Those who live there would open doors meanwhile.
    this.send('kill @e');
    const ran = this.until(/Sprint completed|Unknown or incomplete command/, 120000);
    this.send('tick sprint 100');
    if (/Unknown/.test((await ran)[0])) await new Promise((r) => setTimeout(r, 5000));
    this.alive();
    for (const g of groups) this.send(`execute in ${dimension} run forceload remove ${area(g)}`);
    const saved = this.until(/Saved the game/, 120000);
    this.send('save-all flush');
    await saved;
  }
  async stop(): Promise<void> {
    const c = this.child;
    if (!c || this.over) return;
    clearInterval(this.beat);
    // One that is only beginning has nothing to keep yet.
    if (!this.beat) { c.kill(); await new Promise<void>((done) => { if (this.over) done(); else c.once('exit', () => done()); }); return; }
    await new Promise<void>((done) => { const t = setTimeout(() => { c.kill(); done(); }, 15000); c.once('exit', () => { clearTimeout(t); done(); }); this.send('stop'); });
  }
  kill() { clearInterval(this.beat); this.child?.kill(); }
}
/** Where the region files of a dimension of a world are: the folders have been others from version to version. */
export async function regionsOf(world: string, dimension: string): Promise<string | undefined> {
  const [space, name] = dimension.split(':'), old: Record<string, string> = { 'minecraft:overworld': '', 'minecraft:the_nether': 'DIM-1', 'minecraft:the_end': 'DIM1' };
  for (const f of [path.join(world, 'dimensions', space, ...name.split('/'), 'region'), ...(dimension in old ? [path.join(world, old[dimension], 'region')] : [])]) if (await fs.stat(f).then((s) => s.isDirectory(), () => false)) return f;
  return undefined;
}
/** The chunks of a group as they are packed in a region file: how, and then what. */
export async function readGroup(regions: string, [a, b]: readonly [number, number]): Promise<Bytes[]> {
  const out: Bytes[] = [], rx = (a * GROUP) >> 5, rz = (b * GROUP) >> 5, file = await fs.open(path.join(regions, `r.${rx}.${rz}.mca`), 'r');
  try {
    const head = Buffer.alloc(8192);
    await file.read(head, 0, 8192, 0);
    for (let i = 0; i < GROUP; i++) for (let k = 0; k < GROUP; k++) {
      const x = a * GROUP + i, z = b * GROUP + k, at = ((x & 31) + (z & 31) * 32) * 4, from = head.readUIntBE(at, 3) * 4096, room = head[at + 3] * 4096, when = head.readUInt32BE(at + 4096);
      if (!from || !room) continue;
      const all = Buffer.alloc(room);
      await file.read(all, 0, room, from);
      const long = all.readUInt32BE(0);
      if (all[4] & 128) { try { out.push({ x, z, at: when, data: new Uint8Array(Buffer.concat([Buffer.of(all[4] & 127), await fs.readFile(path.join(regions, `c.${x}.${z}.mcc`))])) }); } catch { /* it is written later */ } } else if (long > 1 && long + 4 <= room) out.push({ x, z, at: when, data: new Uint8Array(all.subarray(4, 4 + long)) });
    }
  } finally { await file.close(); }
  return out;
}
