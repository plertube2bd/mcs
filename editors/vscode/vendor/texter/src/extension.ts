import * as vscode from 'vscode';
import { initLanguage } from './lang.ts';
import { initTabIcons } from './tabIcons.ts';
import { initGroupLocks } from './groupLock.ts';
import { registerCalculator } from './computer/feature.ts';
import { registerItemComponents } from './item/ext/feature.ts';
import { registerRecipes } from './recipe/feature.ts';
import { registerAdvancements } from './advancement/ext/feature.ts';
import { registerEnchantments } from './enchantment/feature.ts';
import { registerPredicates } from './predicate/feature.ts';
import { registerModifiers } from './modifier/feature.ts';
import { registerDialogs } from './dialog/feature.ts';
import { registerLoots } from './loot/feature.ts';
import { registerTags } from './tag/feature.ts';
import { registerWorld } from './world/feature.ts';
import { registerSeeds } from './world/seeds/panel.ts';
import { registerTextComponents } from './text/feature.ts';
import { registerPack } from './pack/feature.ts';
import { Maximizer } from './text/maximize.ts';
import { ProjectIndex } from './text/projectIndex.ts';

export function activate(context: vscode.ExtensionContext) {
  initLanguage(context.extensionUri);
  initTabIcons(context);
  initGroupLocks(context);
  // One of each for the text editor, the calculator, the item component editor and the recipe editor.
  const shared = { maximizer: new Maximizer(), project: new ProjectIndex() };
  context.subscriptions.push(shared.maximizer, shared.project);
  registerTextComponents(context, shared);
  registerCalculator(context, shared);
  registerItemComponents(context, shared);
  registerRecipes(context, shared);
  registerAdvancements(context, shared);
  registerEnchantments(context, shared);
  registerPredicates(context, shared);
  registerModifiers(context, shared);
  registerDialogs(context, shared);
  registerLoots(context, shared);
  registerTags(context, shared);
  registerWorld(context, shared);
  registerSeeds(context, shared.maximizer);
  registerPack(context, shared);
}

export function deactivate() {}
