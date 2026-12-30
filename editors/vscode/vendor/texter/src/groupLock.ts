import * as vscode from 'vscode';

/**
 * The editor groups of the windows the editors of Datapack EditER open in, which they lock so that files opened
 * meanwhile go to the main window. The lock is of the group, not of the editor: when no editor of ours is left in
 * the group (files only), it is unlocked again, as soon as the group is the active one (the command works on that).
 */
const locked = new Set<vscode.TabGroup>();

const isOurs = (tab: vscode.Tab) => tab.input instanceof vscode.TabInputWebview && tab.input.viewType.includes('mcsTexter.');

/** Locks the active group, the one an editor was just moved into. */
export async function lockActiveGroup(): Promise<void> {
  await vscode.commands.executeCommand('workbench.action.lockEditorGroup').then(undefined, () => undefined);
  locked.add(vscode.window.tabGroups.activeTabGroup);
}

function check() {
  const all = vscode.window.tabGroups.all;
  for (const group of [...locked]) {
    // Closed, with its window.
    if (!all.includes(group)) { locked.delete(group); continue; }
    if (group.tabs.some(isOurs) || !group.isActive) continue;
    locked.delete(group);
    void vscode.commands.executeCommand('workbench.action.unlockEditorGroup').then(undefined, () => undefined);
  }
}

export function initGroupLocks(ctx: vscode.ExtensionContext) {
  // Windows of our editors brought back after a restart are locked as VS Code kept them: groups of our editors only.
  for (const group of vscode.window.tabGroups.all) if (group.tabs.length && group.tabs.every(isOurs)) locked.add(group);
  ctx.subscriptions.push(
    vscode.window.tabGroups.onDidChangeTabs(check),
    vscode.window.tabGroups.onDidChangeTabGroups(check),
  );
}
