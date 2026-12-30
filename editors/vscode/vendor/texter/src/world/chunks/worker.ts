/** Makes parts of worlds beside the page, on a processor of its own. */
import type { WorldSpec } from './build.ts';
import { buffersOf, Maker, type Made, type Work } from './make.ts';

const maker = new Maker(), post = (m: unknown, moved: unknown[]) => (self as unknown as { postMessage(m: unknown, moved: unknown[]): void }).postMessage(m, moved);
self.onmessage = ({ data: m }: MessageEvent<{ client: number; rev: number; spec: WorldSpec } | { client: number; rev: number; key: string; work: Work }>) => {
  if ('spec' in m) { maker.world(m.client, m.rev, m.spec); return; }
  let made: Made | undefined;
  try { made = maker.make(m.client, m.rev, m.work); } catch (e) { console.error(e); }
  post({ client: m.client, rev: m.rev, key: m.key, made }, buffersOf(made));
};
