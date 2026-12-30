/** The settings that the pictures of WorldER have in common, for each of their pages: one for all editors. */
import * as vscode from 'vscode';

export const DRAWING = ['mcsTexter.3d', 'mcsTexter.2d'];
export function drawing() {
  const own = vscode.workspace.getConfiguration('mcsTexter');
  return { type: 'settings', inverted3d: own.get<boolean>('3d.inverted', false),
    renderDistance: own.get<number>('3d.renderDistance', 16), moveSpeed2d: own.get<number>('2d.moveSpeed', 1) };
}
