import * as vscode from 'vscode';

/**
 * The calculator's settings, `mcsTexter.calculator.*`. Someone who set one in Datapack ComputER, which this
 * calculator came from, keeps that value until they set the new one.
 */
export function calcSetting<T>(name: 'openIn' | 'namespacedTypes' | 'codeLens' | 'samples', fallback: T): T {
  const config = vscode.workspace.getConfiguration('mcsTexter.calculator');
  const set = config.inspect<T>(name);
  if (set?.workspaceFolderValue !== undefined || set?.workspaceValue !== undefined || set?.globalValue !== undefined) {
    return config.get<T>(name, fallback);
  }
  const old = vscode.workspace.getConfiguration('datapackComputer').get<unknown>(name);
  if (name === 'openIn' && (old === 'newWindow' || old === 'beside')) return (old === 'newWindow' ? 'window' : 'beside') as T;
  if (name !== 'openIn' && old !== undefined && typeof old === typeof fallback) return old as T;
  return config.get<T>(name, fallback);
}

export const affectsCalculator = (e: vscode.ConfigurationChangeEvent) =>
  e.affectsConfiguration('mcsTexter.calculator') || e.affectsConfiguration('datapackComputer');
