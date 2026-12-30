/** DensitER: density functions of a data pack (JSON in worldgen/density_function), with what they make of the world. */
import { t } from '../../lang.ts';
import type { WorldEditor } from '../feature.ts';
import { copyAndOpen, FOLDER, openFile, readFiles } from '../files.ts';
import { drawing } from '../settings.ts';

export const densities: WorldEditor = {
  kind: 'densities',
  folder: FOLDER.functions,
  page: 'density',
  prefix: 'density.',
  also: ['noise.'],
  // A number is a density function, and so is the ID of another one.
  accepts: (json) => ['number', 'string'].includes(typeof json) || (typeof json === 'object' && json !== null && !Array.isArray(json)),
  part: 'density',
  lens: () => t('density.lens'),
  openFirst: () => t('density.openFirst'),
  texts: () => ({ tabTitle: t('density.tabTitle'), removed: t('density.removed'), removedSave: t('density.removedSave'), notJson: t('density.notJson'), saveFailed: t('density.saveFailed'), askSave: (id) => t('density.askSave', id), partLost: t('density.partLost'), partLostUnsaved: t('density.partLostUnsaved') }),
  async receive(message, file) {
    if (message.type === 'settings') file.post(drawing());
    if (message.type === 'files') file.post(await readFiles(['functions', 'noises'], message, file.uri));
    if (message.type === 'copy') await copyAndOpen(message, file);
    if (message.type === 'open' && (message.kind === 'functions' || message.kind === 'noises')) await openFile(message.kind, String(message.id), file.uri);
  },
};
