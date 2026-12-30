/** TimelinER: how the sky, the light and rules of the game go through the day (JSON in a timeline folder of a data pack), and the world clocks they follow (world_clock). */
import * as vscode from 'vscode';
import * as jsonc from 'jsonc-parser';
import { draftKey, drafts } from '../../drafts.ts';
import { full } from '../../item/core/data.ts';
import { isObj, type Obj, type Val } from '../../item/core/value.ts';
import { t } from '../../lang.ts';
import { openId } from '../../openId.ts';
import type { WorldEditor } from '../feature.ts';
import { FOLDER, namedBy } from '../files.ts';
import { gameFor } from '../models.ts';
import { listIn } from '../tagList.ts';

/** All timelines and tags of them in the open data packs, as editors have them before they are saved. That of the same data pack goes before those of others. */
async function packs(near: vscode.Uri) {
  const own = /^(.*?)\/data\/[^/]+\//.exec(near.path)?.[1], timelines: Record<string, Val> = {}, tags: Record<string, Val[]> = {};
  const found = (await vscode.workspace.findFiles('**/data/*/{timeline,tags/timeline}/**/*.json', '**/{node_modules,.git}/**', 2000)).sort((a, b) => Number(own !== undefined && b.path.startsWith(own + '/')) - Number(own !== undefined && a.path.startsWith(own + '/')));
  await Promise.all(found.map(async (uri) => {
    const what = namedBy(uri.path);
    if (!what) return;
    let json = drafts.json(draftKey(uri)) as Val | undefined;
    if (json === undefined) {
      const open = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString());
      try { json = jsonc.parse(open ? open.getText() : Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8'), [], { allowTrailingComma: true }) as Val; } catch { return; }
    }
    return { ...what, json };
  })).then((all) => { for (const x of all) if (x && isObj(x.json as Val)) { if (x.kind === 'timelines') timelines[x.id] ??= x.json as Obj; else (tags[x.id] ??= []).push(x.json as Obj); } });
  return { type: 'timelineFiles', timelines, tags };
}
const PHASES = ['full_moon', 'waning_gibbous', 'third_quarter', 'waning_crescent', 'new_moon', 'waxing_crescent', 'first_quarter', 'waxing_gibbous'];
/** The pictures of the sun and the moon, from the installed game. */
async function sky(version: string) {
  const game = await gameFor(version), of = async (p: string) => (game.installed ? await game.texture(`assets/minecraft/textures/environment/${p}.png`) : undefined);
  const moons = await Promise.all(PHASES.map(async (p) => [p, await of(`celestial/moon/${p}`)] as const));
  return { type: 'skyPictures', sun: (await of('celestial/sun')) ?? (await of('sun')), moons: Object.fromEntries(moons.filter(([, x]) => x)) };
}
const clock = (file?: string) => !!file && namedBy(file)?.kind === 'clocks';

export const timelines: WorldEditor = {
  kind: 'timelines',
  folder: FOLDER.timelines,
  folders: [FOLDER.clocks],
  page: 'timeline',
  prefix: 'timeline.',
  also: ['dimension.attribute.', 'component.editInTagER'],
  lens: (file) => (clock(file) ? t('timeline.lensClock') : t('timeline.lens')),
  openFirst: () => t('timeline.openFirst'),
  texts: (file) => ({ tabTitle: clock(file) ? t('timeline.tabClock') : t('timeline.tabTitle'), removed: t('ground.removed'), removedSave: t('ground.removedSave'), notJson: t('ground.notJson'), saveFailed: t('timeline.saveFailed'), askSave: (id) => t('ground.askSave', id) }),
  async receive(message, file) {
    if (message.type === 'timelineFiles') { file.post(await packs(file.uri)); return; }
    if (message.type === 'skyPictures') { file.post(await sky(String(message.version))); return; }
    if (message.type === 'openTag') { await vscode.commands.executeCommand('mcsTexter.tags.editId', 'timeline', message.tag, file.uri); return; }
    if (message.type === 'openTimeline') { await openId('timeline', full(String(message.id)), file.uri); return; }
    // The page asks again in any case: what one ticked may not have come to be.
    if (message.type === 'listTimeline') { try { await listIn(file.uri, 'timeline', String(message.tag), String(message.id), message.on === true); } finally { file.post({ type: 'stale', kind: 'timelineTags' }); } }
  },
};
