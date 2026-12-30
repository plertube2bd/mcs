/** Biome SourcER: which biome is where in a dimension. It is a part of a dimension or of a world preset, opened from there. */
import { t } from '../../lang.ts';
import type { WorldEditor } from '../feature.ts';
import { copyAndOpen, openFile, readFiles } from '../files.ts';

export const biomeSources: WorldEditor = {
  kind: 'biomeSources',
  // They have no files of their own.
  folder: '',
  page: 'biomeSource',
  prefix: 'realm.',
  also: ['noise.fit'],
  lens: () => '',
  openFirst: () => t('realm.sourceOpenFirst'),
  texts: () => ({ tabTitle: 'Biome Source', removed: t('ground.removed'), removedSave: t('ground.removedSave'), notJson: t('ground.notJson'), saveFailed: t('realm.sourceSaveFailed'), askSave: (id) => t('ground.askSave', id), partLost: t('realm.sourceLost'), partLostUnsaved: t('realm.sourceLostUnsaved') }),
  async receive(message, file) {
    if (message.type === 'files') file.post(await readFiles(['biomes', 'tags'], message, file.uri));
    // The page names the copy itself: only this source takes it, and not another dimension of the same file.
    if (message.type === 'copy') await copyAndOpen(message, { uri: file.uri, post: (m) => file.post((m as { type?: string }).type === 'copied' ? { ...(m as object), type: 'named' } : m) });
    if (message.type === 'open' && message.kind === 'biomes') await openFile('biomes', String(message.id), file.uri);
  },
};
