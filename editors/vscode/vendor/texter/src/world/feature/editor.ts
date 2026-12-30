/** FeaturER: features of a data pack (JSON in worldgen/configured_feature, or worldgen/feature since 26.3) and placed ones (worldgen/placed_feature), and what gives them their blocks (worldgen/block_state_provider), each kind with a form and a picture of its own. */
import { t } from '../../lang.ts';
import type { WorldEditor } from '../feature.ts';
import { copyAndOpen, FOLDER, namedBy, openFile, opens, readFiles } from '../files.ts';
import { drawing } from '../settings.ts';
import { makerFor } from '../models.ts';
import type { Block } from './space.ts';

export const features: WorldEditor = {
  kind: 'features',
  folder: FOLDER.features,
  folders: [FOLDER.shapes, FOLDER.newShapes, FOLDER.states],
  page: 'feature',
  prefix: 'feature.',
  also: ['dimension.', 'ground.drag', 'noise.', 'biome.', 'density.openNoise'],
  lens: (file) => { const kind = namedBy(file)?.kind; return kind === 'features' ? t('feature.lensPlaced') : kind === 'states' ? t('feature.lensState') : t('feature.lens'); },
  openFirst: () => t('feature.openFirst'),
  texts: (file) => ({ tabTitle: ((kind) => (kind === 'features' ? t('feature.tabPlaced') : kind === 'states' ? t('feature.tabState') : t('feature.tabTitle')))(file && namedBy(file)?.kind), removed: t('ground.removed'), removedSave: t('ground.removedSave'), notJson: t('ground.notJson'), saveFailed: t('ground.saveFailed'), askSave: (id) => t('ground.askSave', id), partLost: t('feature.partLost'), partLostUnsaved: t('feature.partLostUnsaved') }),
  async receive(message, file) {
    if (message.type === 'settings') file.post(drawing());
    if (message.type === 'files') file.post(await readFiles(['features', 'shapes', 'newShapes', 'states'], message, file.uri));
    if (message.type === 'copy') await copyAndOpen(message, file);
    if (message.type === 'open' && opens(message.kind)) await openFile(message.kind, String(message.id), file.uri);
    if (message.type === 'looks' && Array.isArray(message.blocks)) file.post({ type: 'looks', version: message.version, ...(await (await makerFor(String(message.version))).looks(message.blocks as Block[], new Set(Array.isArray(message.known) ? message.known as string[] : []))) });
  },
};
