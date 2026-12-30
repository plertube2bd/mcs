/** NoisER: noises of a data pack (JSON in worldgen/noise, or written out in other files of WorldER), with four ways to see them. */
import { t } from '../../lang.ts';
import type { WorldEditor } from '../feature.ts';
import { drawing } from '../settings.ts';

export const noises: WorldEditor = {
  kind: 'noises',
  folder: 'worldgen/noise',
  page: 'noise',
  prefix: 'noise.',
  lens: () => t('noise.lens'),
  openFirst: () => t('noise.openFirst'),
  texts: () => ({ tabTitle: t('noise.tabTitle'), removed: t('noise.removed'), removedSave: t('noise.removedSave'), notJson: t('noise.notJson'), saveFailed: t('noise.saveFailed'), askSave: (id) => t('noise.askSave', id), partLost: t('noise.partLost'), partLostUnsaved: t('noise.partLostUnsaved') }),
  async receive(message, file) {
    if (message.type === 'settings') file.post(drawing());
  },
};
