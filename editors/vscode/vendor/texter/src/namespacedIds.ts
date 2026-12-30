import * as vscode from 'vscode';

/**
 * Whether the editors write new IDs with the minecraft: namespace (`minecraft:stick`, `minecraft:add`) or
 * without it (`stick`, `add`): the calculator's new types, what completion puts in, and the keys and items
 * the item component editor writes. It was a setting of the calculator alone, which is read until this one
 * is set, as is that of Datapack ComputER.
 */
export function namespacedIds(): boolean {
  // Only what someone set, not the defaults an extension declares.
  const own = (section: string, name: string) => {
    const set = vscode.workspace.getConfiguration(section).inspect<unknown>(name);
    const value = set?.workspaceFolderValue ?? set?.workspaceValue ?? set?.globalValue;
    return typeof value === 'boolean' ? value : undefined;
  };
  return own('mcsTexter', 'namespacedIds') ?? own('mcsTexter.calculator', 'namespacedTypes') ?? own('datapackComputer', 'namespacedTypes') ?? true;
}

export const affectsNamespacedIds = (e: vscode.ConfigurationChangeEvent) =>
  e.affectsConfiguration('mcsTexter.namespacedIds') || e.affectsConfiguration('mcsTexter.calculator.namespacedTypes') || e.affectsConfiguration('datapackComputer.namespacedTypes');
