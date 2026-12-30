// What the page needs to draw a dialog as the game does: its texts read, the font, the sprites of the buttons and the
// items, from the installed game and the resource packs of the workspace.
import * as vscode from 'vscode';
import * as jsonc from 'jsonc-parser';
import { full } from '../item/core/data.ts';
import { fontFor, look, texturesOf, type Look } from '../item/core/look.ts';
import type { Val } from '../item/core/value.ts';
import { GameAssets, type TextureData } from '../item/ext/assets.ts';
import type { PreviewFont } from '../previewFont.ts';
import { compareVersions } from '../text/versions.ts';
import { SINCE } from './core.ts';
import type { Picture } from './protocol.ts';
import { lettersOf, sceneOf } from './scene.ts';

const gui = (p: string) => `assets/minecraft/textures/gui/${p}.png`;
const SPRITES = [
  ...['widget/button', 'widget/checkbox', 'widget/checkbox_selected', 'widget/slider', 'widget/slider_handle', 'widget/text_field', 'dialog/warning_button'].flatMap((s) => [s, s + '_highlighted']),
  'widget/scroller', 'widget/scroller_background', 'tooltip/background', 'tooltip/frame',
].map((s) => gui('sprites/' + s)).concat(gui('inworld_menu_background'));
/** Numbers of sliders, and what is typed when the dialog is tried out. */
const ALWAYS = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('') + '…';
const ID = /^[a-z0-9_.-]+:[a-z0-9_./-]+$/;
/** At most this many dialogs of a list are read. */
const MOST = 100;

export class DialogPictures {
  private readonly assets = new Map<string, Promise<GameAssets>>();
  private readonly looks = new Map<string, Promise<Look | null>>();

  /** Forgets what was read, after the game or the resource packs may have changed. */
  forget() {
    for (const a of this.assets.values()) void a.then((x) => x.close());
    this.assets.clear();
    this.looks.clear();
  }
  private open(version: string) {
    let a = this.assets.get(version);
    if (!a) { a = GameAssets.open(version); this.assets.set(version, a); }
    return a;
  }

  private async read(a: GameAssets, folder: string, id: string): Promise<any> {
    const [ns, p] = full(id).split(':');
    if (!ID.test(full(id)) || p.split('/').includes('..')) return undefined;
    const own = (await vscode.workspace.findFiles(`**/data/${ns}/${folder}/${p}.json`, '**/node_modules/**', 1))[0];
    if (own) try { return jsonc.parse(Buffer.from(await vscode.workspace.fs.readFile(own)).toString('utf8'), [], { allowTrailingComma: true }); } catch { /* that of the game */ }
    return a.json(`data/${ns}/${folder}/${p}.json`);
  }
  /** The dialogs an ID, a tag or a list of them names. */
  private async dialogs(a: GameAssets, ref: unknown, seen = new Set<string>()): Promise<{ id: string; json?: any }[]> {
    if (Array.isArray(ref)) {
      const out: { id: string; json?: any }[] = [];
      for (const x of ref.slice(0, MOST)) out.push(...await this.dialogs(a, x, seen));
      return out.slice(0, MOST);
    }
    if (typeof ref === 'object' && ref !== null) return [{ id: '', json: ref }];
    if (typeof ref !== 'string' || !ref) return [];
    if (!ref.startsWith('#')) return [{ id: ref, json: await this.read(a, 'dialog', ref) }];
    if (seen.has(ref)) return [];
    seen.add(ref);
    const values: unknown = (await this.read(a, 'tags/dialog', ref.slice(1)))?.values;
    return this.dialogs(a, (Array.isArray(values) ? values : []).map((v) => (typeof v === 'string' ? v : v?.id)), seen);
  }

  async draw(version: string, json: unknown, have: string[], turn: number, drawn: PreviewFont): Promise<Omit<Picture, 'issues'>> {
    // What the game had no dialogs for is shown as the first version that has them.
    const v = compareVersions(version, SINCE) < 0 ? SINCE : version;
    const a = await this.open(v);
    const lang = await a.lang();
    const scene = await sceneOf(json as Val, lang, (ref) => this.dialogs(a, ref));
    const font = await fontFor(a, ALWAYS + lettersOf(scene));
    const known = new Set(have), textures: Record<string, TextureData> = {}, looks: Picture['looks'] = {};
    const add = async (paths: string[]) => { for (const p of paths) if (!known.has(p) && !textures[p]) { const t = await a.texture(p); if (t) textures[p] = t; } };
    await add([...SPRITES, ...Object.values(font.glyphs).map((g) => g.tex)]);
    await Promise.all(scene.body.map(async (b, i) => {
      if (b.kind !== 'item') return;
      const key = `${v} ${JSON.stringify(b.item)}`;
      let l = this.looks.get(key);
      if (!l) { if (this.looks.size > 500) this.looks.clear(); l = look(a, { itemId: b.item.id, components: b.item.components }).catch(() => null); this.looks.set(key, l); }
      looks[i] = await l;
      if (looks[i]) await add(texturesOf(looks[i]!));
    }));
    return { type: 'picture', turn, scene, font, drawn, looks, textures, installed: a.installed, version: v };
  }
}
