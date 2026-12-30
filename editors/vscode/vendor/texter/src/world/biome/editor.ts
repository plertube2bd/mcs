/** BiomER: biomes of a data pack (JSON in worldgen/biome), in tabs, with a picture of how they look. */
import { t } from '../../lang.ts';
import type { WorldEditor } from '../feature.ts';
import { copyAndOpen, openFile, opens, readFiles } from '../files.ts';
import { drawing } from '../settings.ts';
import { realAnswer, realClosed } from '../real/answer.ts';
import { answer } from '../standing.ts';

export const biomes: WorldEditor = {
  kind: 'biomes',
  folder: 'worldgen/biome',
  page: 'biome',
  prefix: 'biome.',
  also: ['dimension.', 'ground.drag', 'noise.', 'density.plane', 'feature.edit', 'feature.copyTip', 'carver.edit', 'feature.tries', 'seed.exact.'],
  lens: () => t('biome.lens'),
  openFirst: () => t('biome.openFirst'),
  texts: () => ({ tabTitle: t('biome.tabTitle'), removed: t('ground.removed'), removedSave: t('ground.removedSave'), notJson: t('ground.notJson'), saveFailed: t('ground.saveFailed'), askSave: (id) => t('ground.askSave', id) }),
  closed: (uri) => realClosed(uri.toString()),
  async receive(message, file) {
    if (message.type === 'settings') file.post(drawing());
    await answer(message, (m) => file.post(m as never));
    await realAnswer(message, file.uri.toString(), (m) => file.post(m));
    if (message.type === 'files') file.post(await readFiles(['features', 'shapes', 'newShapes', 'carvers', 'newCarvers', 'biomes'], message, file.uri));
    if (message.type === 'copy') await copyAndOpen(message, file);
    if (message.type === 'open' && opens(message.kind)) await openFile(message.kind, String(message.id), file.uri);
  },
};
