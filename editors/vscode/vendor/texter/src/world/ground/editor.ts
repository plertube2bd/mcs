/** Noise SettER: noise settings of a data pack (JSON in worldgen/noise_settings), and from 26.3 on the rules and conditions in files of their own, with the ground they make. */
import * as vscode from 'vscode';
import { t } from '../../lang.ts';
import type { WorldEditor } from '../feature.ts';
import { copyAndOpen, FOLDER, namedBy, openFile, opens, readFiles } from '../files.ts';
import { drawing } from '../settings.ts';
import { realAnswer, realClosed } from '../real/answer.ts';
import { answer } from '../standing.ts';

export const noiseSettings: WorldEditor = {
  kind: 'noiseSettings',
  folder: 'worldgen/noise_settings',
  folders: [FOLDER.rules, FOLDER.conditions],
  page: 'noiseSettings',
  prefix: 'ground.',
  also: ['noise.', 'density.', 'dimension.', 'seed.exact.'],
  lens: (file) => { const kind = namedBy(file)?.kind; return kind === 'rules' ? t('ground.lensRule') : kind === 'conditions' ? t('ground.lensCondition') : t('ground.lens'); },
  openFirst: () => t('ground.openFirst'),
  texts: (file) => ({ tabTitle: ((kind) => (kind === 'rules' ? t('ground.tabRule') : kind === 'conditions' ? t('ground.tabCondition') : t('ground.tabTitle')))(file && namedBy(file)?.kind), removed: t('ground.removed'), removedSave: t('ground.removedSave'), notJson: t('ground.notJson'), saveFailed: t('ground.saveFailed'), askSave: (id) => t('ground.askSave', id) }),
  closed: (uri) => realClosed(uri.toString()),
  async receive(message, file) {
    if (message.type === 'settings') file.post(drawing());
    await answer(message, (m) => file.post(m as never));
    await realAnswer(message, file.uri.toString(), (m) => file.post(m));
    if (message.type === 'files') file.post(await readFiles(['functions', 'noises', 'rules', 'conditions', 'biomes', 'settings', 'types', 'tags', 'worldTags', 'flatTags'], message, file.uri));
    if (message.type === 'copy') await copyAndOpen(message, file);
    if (message.type === 'open' && opens(message.kind)) await openFile(message.kind, String(message.id), file.uri);
    // The density function editor finds the function in the file.
    if (message.type === 'editDensity' && await file.saved()) await vscode.commands.executeCommand('mcsTexter.densities.editAt', file.uri, message.path);
  },
};
