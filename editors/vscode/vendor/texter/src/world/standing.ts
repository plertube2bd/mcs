/** What the 3D views of worlds ask for beside their own file: how blocks look, the files of structures, and all that a world is made of. */
import * as vscode from 'vscode';
import type { Block } from './feature/space.ts';
import { gameFor, makerFor } from './models.ts';
import { filesOf } from './seeds/panel.ts';
import { templateFor } from './structure/editor.ts';

const names = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
/** All structure files of the game. */
export async function templateNames(version: string): Promise<string[]> { const game = await gameFor(version); return ['structure', 'structures'].flatMap((f) => game.names(`data/minecraft/${f}/`).filter((n) => n.endsWith('.nbt')).map((n) => 'minecraft:' + n.slice(`data/minecraft/${f}/`.length, -4))); }
export async function answer(message: { type?: unknown; [key: string]: unknown }, post: (m: unknown) => void): Promise<void> {
  const version = String(message.version ?? '');
  if (message.type === 'looks' && Array.isArray(message.blocks)) post({ type: 'looks', version, ...(await (await makerFor(version)).looks(message.blocks as Block[], new Set())) });
  if (message.type === 'templates') {
    const ids = names(message.ids), near = vscode.Uri.file('/');
    // With none the names of all are told.
    if (!ids.length) post({ type: 'templates', version, is: {}, names: await templateNames(version) });
    for (let i = 0; i < Math.min(ids.length, 2000); i += 60) post({ type: 'templates', version, is: Object.fromEntries(await Promise.all(ids.slice(i, i + 60).map(async (id) => [id, await templateFor(id, version, near)]))) });
  }
  if (message.type === 'worldFiles') post({ type: 'worldFiles', files: await filesOf() });
}
