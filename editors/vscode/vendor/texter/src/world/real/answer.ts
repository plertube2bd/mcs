/** The chunks of the game for the 3D views of the editors: each page has one who gets them for it, until it is closed. */
import * as vscode from 'vscode';
import { blockOf } from '../chunks/names.ts';
import { makerFor } from '../models.ts';
import type { WorldFiles } from '../seeds/protocol.ts';
import { RealHost, type RealAsk } from './host.ts';

type Post = (m: unknown) => void;
type FilesIn = (files: [name: string, text: string][]) => WorldFiles;
let context: { ctx: vscode.ExtensionContext; filesIn: FilesIn } | undefined;
/** Which textures a page has already. */
export class Looks {
  private version = '';
  private readonly textures = new Set<string>();
  forget() { this.textures.clear(); }
  async answer(m: { version: string; blocks: string[] }, post: Post) {
    if (this.version !== m.version) { this.version = m.version; this.textures.clear(); }
    const is = await (await makerFor(m.version)).variants(m.blocks.slice(0, 400).filter((b) => typeof b === 'string').map(blockOf), this.textures);
    for (const k of Object.keys(is.textures)) this.textures.add(k);
    post({ type: 'realLooks', version: m.version, ...is });
  }
}
const pages = new Map<string, { host: RealHost; looks: Looks; post: Post }>();
export function prepare(ctx: vscode.ExtensionContext, filesIn: FilesIn) {
  context = { ctx, filesIn };
  const watcher = vscode.workspace.createFileSystemWatcher('**/data/*/{worldgen,dimension,dimension_type,structure,structures,tags}/**/*'), changed = () => { for (const p of pages.values()) p.host.changed(); };
  ctx.subscriptions.push(watcher, watcher.onDidChange(changed), watcher.onDidCreate(changed), watcher.onDidDelete(changed), { dispose: () => { for (const p of pages.values()) p.host.dispose(); pages.clear(); } });
}
/** What the page of a file asks for. */
export async function realAnswer(message: { type?: unknown; [key: string]: unknown }, id: string, post: Post): Promise<void> {
  if (!/^real(Ask|Agree|Retry|Rest|Looks)$/.test(String(message.type)) || !context) return;
  let p = pages.get(id);
  if (!p) { const own = { looks: new Looks(), post } as { host: RealHost; looks: Looks; post: Post }; own.host = new RealHost(context.ctx, (m) => own.post(m), context.filesIn); pages.set(id, (p = own)); }
  p.post = post;
  if (message.type === 'realAsk') { if (message.fresh) p.looks.forget(); p.host.ask(message as unknown as RealAsk); }
  if (message.type === 'realAgree') await p.host.agree();
  if (message.type === 'realRetry') p.host.retry();
  if (message.type === 'realRest') await p.host.rest();
  if (message.type === 'realLooks' && Array.isArray(message.blocks)) await p.looks.answer({ version: String(message.version), blocks: message.blocks as string[] }, post);
}
/** The page is closed. */
export function realClosed(id: string) { const p = pages.get(id); pages.delete(id); p?.host.dispose(); }
