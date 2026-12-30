/** DimensionER: dimensions of a data pack (JSON in a dimension folder), with their biomes and the world they make. It has the page of Noise SettER. */
import { t } from '../../lang.ts';
import type { WorldEditor } from '../feature.ts';
import { noiseSettings } from '../ground/editor.ts';

export const dimensions: WorldEditor = {
  kind: 'dimensions',
  folder: 'dimension',
  page: 'noiseSettings',
  prefix: 'realm.',
  also: ['ground.', 'noise.', 'density.', 'dimension.', 'seed.exact.'],
  lens: () => t('realm.lens'),
  openFirst: () => t('realm.openFirst'),
  texts: () => ({ tabTitle: t('realm.tabTitle'), removed: t('ground.removed'), removedSave: t('ground.removedSave'), notJson: t('ground.notJson'), saveFailed: t('ground.saveFailed'), askSave: (id) => t('ground.askSave', id) }),
  receive: noiseSettings.receive, closed: noiseSettings.closed,
};
