import * as vscode from 'vscode';

/** The editors, by the last part of their view types. */
export const EDITORS = ['text', 'calculator', 'items', 'recipes', 'advancements', 'enchantments', 'predicates', 'modifiers', 'filters', 'dialogs', 'loots', 'tags', 'dimensionTypes', 'noises', 'densities', 'noiseSettings', 'dimensions', 'biomes', 'features', 'carvers', 'structures', 'presets', 'timelines', 'seeds', 'worldPredicates'] as const;
export type Editor = (typeof EDITORS)[number];

/**
 * The editors (text components, the calculator, items and recipes) share one window: whichever opens first makes it,
 * and the other opens its tabs beside.
 */

/** The editor of a tab. */
export function editorKind(tab: vscode.Tab): Editor | undefined {
  // VS Code puts a prefix of its own before the type.
  const input = tab.input;
  // Biome SourcER is a part of DimensionER.
  if (input instanceof vscode.TabInputWebview && input.viewType.endsWith('mcsTexter.biomeSources')) return 'dimensions';
  return input instanceof vscode.TabInputWebview ? EDITORS.find(e => input.viewType.endsWith('mcsTexter.' + e)) : undefined;
}
export const isEditorTab = (tab: vscode.Tab) => editorKind(tab) !== undefined;

/** Where the tabs of the editors are, if there are any. */
export function editorColumn(): vscode.ViewColumn | undefined {
  const groups = vscode.window.tabGroups.all.filter(g => g.tabs.some(isEditorTab));
  // Prefer one that shows an editor now.
  return (groups.find(g => g.isActive && g.activeTab && isEditorTab(g.activeTab))
    ?? groups.find(g => g.activeTab && isEditorTab(g.activeTab)) ?? groups[0])?.viewColumn;
}
