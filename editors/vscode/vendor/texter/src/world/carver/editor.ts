/** CarvER: carvers of a data pack (JSON in worldgen/configured_carver, or worldgen/carver since 26.3), which make its caves and canyons. */
import { t } from '../../lang.ts';
import type { WorldEditor } from '../feature.ts';
import { copyAndOpen, FOLDER, openFile, opens } from '../files.ts';
import { realAnswer, realClosed } from '../real/answer.ts';
import { drawing } from '../settings.ts';
import { answer } from '../standing.ts';

export const carvers: WorldEditor = {
  kind: 'carvers',
  folder: FOLDER.newCarvers,
  folders: [FOLDER.carvers],
  page: 'carver',
  prefix: 'carver.',
  also: ['noise.', 'dimension.', 'feature.', 'biome.', 'density.', 'ground.', 'seed.exact.', 'seed.tall'],
  lens: () => t('carver.lens'),
  openFirst: () => t('carver.openFirst'),
  texts: () => ({ tabTitle: t('carver.tabTitle'), removed: t('ground.removed'), removedSave: t('ground.removedSave'), notJson: t('ground.notJson'), saveFailed: t('ground.saveFailed'), askSave: (id) => t('ground.askSave', id) }),
  closed: (uri) => realClosed(uri.toString()),
  async receive(message, file) {
    if (message.type === 'settings') file.post(drawing());
    await answer(message, (m) => file.post(m as never));
    await realAnswer(message, file.uri.toString(), (m) => file.post(m));
    if (message.type === 'copy') await copyAndOpen(message, file);
    if (message.type === 'open' && opens(message.kind)) await openFile(message.kind, String(message.id), file.uri);
  },
};
