/** Makes the faces of the chunks of the game beside the page. */
import { decode, inflate, States, type Decoded } from './chunk.ts';
import { Mesher, type Fluids, type Mesh, type RealLook, type RealSpec } from './mesh.ts';

export type Told = { type: 'spec'; rev: number; spec: RealSpec; fresh: boolean } | { type: 'looks'; looks: Record<string, RealLook>; fluids?: Fluids } | { type: 'chunk'; key: string; data: Uint8Array } | { type: 'drop'; keys: string[] } | { type: 'job'; rev: number; key: string; x: number; z: number };
export type Answer = { rev: number; key: string; mesh?: Mesh; needs?: string[]; failed?: string };
const states = new States(), mesher = new Mesher(states), packed = new Map<string, Uint8Array>(), ready = new Map<string, Decoded>(), KEPT = 140;
let rev = -1;
async function chunkAt(x: number, z: number): Promise<Decoded | undefined> {
  const key = `${x} ${z}`, known = ready.get(key), data = packed.get(key);
  if (known) { ready.delete(key); ready.set(key, known); return known; }
  if (!data) return undefined;
  const is = decode(await inflate(data), states);
  ready.set(key, is);
  if (ready.size > KEPT) ready.delete(ready.keys().next().value!);
  return is;
}
const post = (m: Answer) => (self as unknown as { postMessage(m: unknown, moved: unknown[]): void }).postMessage(m, m.mesh ? [m.mesh.main.buffer, m.mesh.fine.buffer, m.mesh.deep.buffer, m.mesh.water.buffer] : []);
// One after the other: what a job is made from may not change in its middle.
let line: Promise<void> = Promise.resolve();
self.onmessage = ({ data: m }: MessageEvent<Told>) => {
  line = line.then(async () => {
    if (m.type === 'spec') { rev = m.rev; mesher.set(m.spec); if (m.fresh) { packed.clear(); ready.clear(); } }
    if (m.type === 'looks') mesher.learn(m.looks, m.fluids);
    if (m.type === 'chunk') { packed.set(m.key, m.data); ready.delete(m.key); }
    if (m.type === 'drop') for (const k of m.keys) { packed.delete(k); ready.delete(k); }
    if (m.type !== 'job') return;
    if (m.rev !== rev) { post({ rev: m.rev, key: m.key }); return; }
    const nine: (Decoded | undefined)[] = [];
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) nine.push(await chunkAt(m.x + a, m.z + b));
    if (!nine[4]) { post({ rev: m.rev, key: m.key }); return; }
    const needs = [...new Set(nine.flatMap((c) => (c ? mesher.lacks(c) : [])))];
    post(needs.length ? { rev: m.rev, key: m.key, needs } : { rev: m.rev, key: m.key, mesh: mesher.mesh(nine) });
  }).catch((e: unknown) => { console.error(e); if (m.type === 'job') post({ rev: m.rev, key: m.key, failed: String(e) }); });
};
