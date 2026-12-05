import * as vscode from 'vscode';
import { initLanguage } from './l10n.ts';
import { registerCalculator } from './computer/feature.ts';
import { registerTextComponents } from './text/feature.ts';
import { Maximizer } from './text/maximize.ts';
import { ProjectIndex } from './text/projectIndex.ts';

export function activate(context: vscode.ExtensionContext) {
  initLanguage(context.extensionUri);
  // One of each for the text editor and the calculator.
  const shared = { maximizer: new Maximizer(), project: new ProjectIndex() };
  context.subscriptions.push(shared.maximizer, shared.project);
  registerTextComponents(context, shared);
  registerCalculator(context, shared);
}

export function deactivate() {}
