/** PresetER: the world types of a data pack (JSON in worldgen/world_preset) and its presets of flat worlds (worldgen/flat_level_generator_preset). It has the page of DimensionER, for one dimension after another. */
import * as vscode from 'vscode';
import { look, texturesOf } from '../../item/core/look.ts';
import type { Obj } from '../../item/core/value.ts';
import { t } from '../../lang.ts';
import type { WorldEditor } from '../feature.ts';
import { FOLDER, namedBy } from '../files.ts';
import { noiseSettings } from '../ground/editor.ts';
import { gameFor } from '../models.ts';
import { listIn } from '../tagList.ts';

/** The picture of an item, from the installed game. */
async function picture(version: string, id: string) {
  const game = await gameFor(version), is = game.installed ? await look(game, { itemId: id, components: {} as Obj }).catch(() => null) : null, textures: Record<string, unknown> = {}, bare = is && { ...is, glint: false, lines: [], font: { glyphs: {}, spaces: {} } };
  if (bare) for (const p of texturesOf(bare)) { const x = await game.texture(p); if (x) textures[p] = x; }
  return { type: 'itemLook', version, id, look: bare, textures };
}

export const presets: WorldEditor = {
  kind: 'presets',
  folder: FOLDER.presets,
  folders: [FOLDER.flats],
  page: 'noiseSettings',
  prefix: 'preset.',
  also: ['realm.', 'ground.', 'noise.', 'density.', 'dimension.', 'seed.exact.', 'seed.copy'],
  lens: (file) => (namedBy(file)?.kind === 'flats' ? t('preset.lensFlat') : t('preset.lens')),
  openFirst: () => t('preset.openFirst'),
  texts: (file) => ({ tabTitle: file && namedBy(file)?.kind === 'flats' ? t('preset.tabFlat') : t('preset.tabTitle'), removed: t('ground.removed'), removedSave: t('ground.removedSave'), notJson: t('ground.notJson'), saveFailed: t('ground.saveFailed'), askSave: (id) => t('ground.askSave', id) }),
  closed: noiseSettings.closed,
  async receive(message, file) {
    if (message.type === 'itemLook') { file.post(await picture(String(message.version), String(message.id))); return; }
    if (message.type === 'openTag') { await vscode.commands.executeCommand('mcsTexter.tags.editId', message.registry, message.tag, file.uri); return; }
    // The page asks for the tag again in any case: what one ticked may not have come to be.
    if (message.type === 'listPreset') { try { await listIn(file.uri, String(message.registry), String(message.tag), String(message.id), message.on === true); } finally { file.post({ type: 'stale', kind: message.registry === 'worldgen/world_preset' ? 'worldTags' : 'flatTags', id: String(message.tag), listed: true }); } return; }
    await noiseSettings.receive?.(message, file);
  },
};
