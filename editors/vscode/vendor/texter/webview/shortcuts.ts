import { pressed, readShortcuts, showShortcut, type Action, type Shortcuts, type ShortcutSettings } from '../src/text/shortcuts.ts';

/** The shortcuts that are set at the moment. */

const mac = /Mac/.test(navigator.platform);
let shortcuts: Shortcuts = readShortcuts({});

export function setShortcuts(settings: ShortcutSettings) {
  shortcuts = readShortcuts(settings);
}

export const isPressed = (action: Action, e: KeyboardEvent) => pressed(shortcuts[action], e, mac);

/** A label with its shortcut, for tooltips. */
export function withShortcut(label: string, action: Action): string {
  const keys = showShortcut(shortcuts[action], mac);
  return keys ? `${label} (${keys})` : label;
}
