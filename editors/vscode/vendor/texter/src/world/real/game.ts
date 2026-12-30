/** Where the server of the game and its Java are. Nothing of VS Code here. */
import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import * as fs from 'node:fs/promises';
import * as https from 'node:https';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { get } from '../../net.ts';

const MANIFEST = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';
/** What the launcher says of a version: its server, and the Java it needs. */
export interface Release { server: { url: string; sha1: string; size: number }; java: { component: string; major: number } }
const ours = (url: unknown): url is string => typeof url === 'string' && /^https:\/\/([a-z-]+\.)*(mojang\.com|minecraft\.net)\//.test(url);
function releaseIn(json: any): Release | undefined {
  const s = json?.downloads?.server;
  return ours(s?.url) && /^[0-9a-f]{40}$/.test(s.sha1) ? { server: { url: s.url, sha1: s.sha1, size: Number(s.size) || 0 }, java: { component: String(json.javaVersion?.component ?? ''), major: Number(json.javaVersion?.majorVersion) || 8 } } : undefined;
}
/** From the files of the launcher, else from Mojang. */
export async function releaseOf(game: string, version: string): Promise<Release | undefined> {
  if (!/^[\w.-]+$/.test(version)) return undefined;
  try { const is = releaseIn(JSON.parse(await fs.readFile(path.join(game, 'versions', version, version + '.json'), 'utf8'))); if (is) return is; } catch { /* it is not installed */ }
  const all = JSON.parse((await get(MANIFEST, 15000)).text) as { versions?: { id: string; url: string }[] }, url = all.versions?.find((v) => v.id === version)?.url;
  return ours(url) ? releaseIn(JSON.parse((await get(url, 15000)).text)) : undefined;
}
const there = (f: string) => fs.stat(f).then((s) => s.isFile(), () => false);
const majorIn = (text: string) => { const m = /(\d+)(?:\.(\d+))?/.exec(text); return m ? (m[1] === '1' ? Number(m[2]) : Number(m[1])) : 0; };
/** A Java that can run it: that of the launcher, else one of the computer that is new enough. */
export async function javaFor(game: string, { component, major }: Release['java']): Promise<string | undefined> {
  const exe = process.platform === 'win32' ? 'java.exe' : 'java', env = process.env, roots = [path.join(game, 'runtime')], kind = process.platform === 'win32' ? (process.arch === 'arm64' ? 'windows-arm64' : 'windows-x64') : process.platform === 'darwin' ? (process.arch === 'arm64' ? 'mac-os-arm64' : 'mac-os') : 'linux';
  if (env.LOCALAPPDATA) roots.push(path.join(env.LOCALAPPDATA, 'Packages', 'Microsoft.4297127D64EC6_8wekyb3d8bbwe', 'LocalCache', 'Local', 'runtime'));
  for (const p of [env['ProgramFiles(x86)'], env.ProgramFiles]) if (p) roots.push(path.join(p, 'Minecraft Launcher', 'runtime'));
  if (process.platform === 'darwin') roots.push(path.join(os.homedir(), 'Library', 'Application Support', 'minecraft', 'runtime'));
  if (/^[\w-]+$/.test(component)) for (const r of roots) for (const k of [kind, 'windows-x64', 'mac-os']) for (const home of [path.join(r, component, k, component), path.join(r, component, k, component, 'jre.bundle', 'Contents', 'Home')]) { const f = path.join(home, 'bin', exe); if (await there(f)) return f; }
  for (const f of [...(env.JAVA_HOME ? [path.join(env.JAVA_HOME, 'bin', exe)] : []), exe]) {
    const said = await new Promise<string>((done) => { execFile(f, ['-version'], { timeout: 10000, windowsHide: true }, (e, out, err) => done(e ? '' : /version "([^"]+)"/.exec(err + out)?.[1] ?? '')); });
    if (majorIn(said) >= major) return f;
  }
  return undefined;
}
const sumOf = async (f: string) => createHash('sha1').update(await fs.readFile(f)).digest('hex');
/** Loads a file in a process of its own, which tells how much it has. With the debugger of VS Code at the extension (F5) requests from the extension itself neither answer nor fail. */
const LOADER = `const [url, to] = process.argv.slice(-2), fs = require('fs'); require('https').get(url, { headers: { 'user-agent': 'datapack-texter' } }, (r) => { if (r.statusCode !== 200) { console.error('HTTP ' + r.statusCode); process.exit(1); } const out = fs.createWriteStream(to), all = Number(r.headers['content-length']) || 0; let have = 0, told = 0; r.on('data', (d) => { have += d.length; if (Date.now() - told > 100) { told = Date.now(); console.log(have + ' ' + all); } }); r.on('error', (e) => { console.error(e.message); process.exit(1); }); out.on('error', (e) => { console.error(e.message); process.exit(1); }); out.on('finish', () => { console.log('done'); process.exit(0); }); r.pipe(out); }).on('error', (e) => { console.error(e.message); process.exit(1); });`;
type Load = (url: string, to: string, size: number, told: (part: number) => void, stop: AbortSignal) => Promise<void>;
/** Fails when nothing comes for so long, whatever the way does. */
const QUIET = 20000;
function guarded(stop: AbortSignal, run: (alive: () => void, done: (e?: Error) => void) => () => void): Promise<void> {
  return new Promise((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout>, over = false, end = () => {};
    const done = (e?: Error) => { if (over) return; over = true; clearTimeout(timer); stop.removeEventListener('abort', halt); end(); if (e) reject(e); else resolve(); }, halt = () => done(new Error('stopped')), alive = () => { clearTimeout(timer); timer = setTimeout(() => done(new Error('no answer')), QUIET); };
    stop.addEventListener('abort', halt);
    alive();
    end = run(alive, done);
  });
}
const apart: Load = (url, to, size, told, stop) => guarded(stop, (alive, done) => {
  const env: NodeJS.ProcessEnv = { ...process.env, ELECTRON_RUN_AS_NODE: '1' };
  delete env.VSCODE_INSPECTOR_OPTIONS;
  // What a debugger adds for it to come along into other processes.
  if (/bootloader|inspect|debug/i.test(env.NODE_OPTIONS ?? '')) delete env.NODE_OPTIONS;
  const child = spawn(process.execPath, ['-e', LOADER, url, to], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let wrong = '';
  child.stdout.setEncoding('utf8').on('data', (d: string) => { alive(); const m = /(\d+) (\d+)\s*$/.exec(d); if (m) told(Math.min(1, Number(m[1]) / (Number(m[2]) || size || 1))); });
  child.stderr.setEncoding('utf8').on('data', (d: string) => { wrong += d; });
  child.on('error', (e) => done(e));
  child.on('exit', (code) => done(code === 0 ? undefined : new Error(wrong.trim().split('\n').pop() || `exit ${code}`)));
  return () => { child.kill(); };
});
const within: Load = (url, to, size, told, stop) => guarded(stop, (alive, done) => {
  const request = https.get(url, { headers: { 'user-agent': 'datapack-texter' } }, (r) => {
    if (r.statusCode !== 200) { r.resume(); done(new Error(`HTTP ${r.statusCode}`)); return; }
    const out = createWriteStream(to), all = Number(r.headers['content-length']) || size || 1;
    let have = 0;
    r.on('data', (d: Buffer) => { alive(); have += d.length; told(Math.min(1, have / all)); });
    r.on('error', done); out.on('error', done); out.on('finish', () => done());
    r.pipe(out);
  });
  request.on('error', done);
  return () => { request.destroy(); };
});
/** The server as a file; it is downloaded once, and used only when it is what Mojang says it is. */
export async function serverFor(folder: string, { server }: Release, told: (part: number) => void, stop: AbortSignal, ways: readonly Load[] = [apart, within]): Promise<string> {
  const file = path.join(folder, 'server.jar'), part = file + '.part';
  if (await there(file) && await sumOf(file) === server.sha1) return file;
  await fs.mkdir(folder, { recursive: true });
  let wrong: unknown;
  // The second way goes through a proxy that is set in VS Code.
  for (const way of ways) {
    if (stop.aborted) break;
    told(0);
    try { await way(server.url, part, server.size, told, stop); if (await sumOf(part) !== server.sha1) throw new Error('sha1'); await fs.rename(part, file); return file; } catch (e) { wrong = e; await fs.rm(part, { force: true }).catch(() => undefined); }
  }
  throw wrong instanceof Error ? wrong : new Error('stopped');
}
