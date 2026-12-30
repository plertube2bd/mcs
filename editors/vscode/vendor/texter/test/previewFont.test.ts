import test from 'node:test';
import assert from 'node:assert/strict';
import * as vscode from 'vscode';
import { previewFont } from '../src/previewFont.ts';

test('the font of the previews: the setting, or what was chosen where it was before', () => {
  const workspace = vscode.workspace as any, before = workspace.getConfiguration;
  const font = (set: unknown, items?: unknown, componenter?: unknown) => {
    workspace.getConfiguration = (section: string) => ({
      get: (k: string) => (section === 'itemComponenter' ? componenter : k === 'items.tooltipFont' ? items : 'editor'),
      inspect: () => ({ defaultValue: 'editor', globalValue: set }),
    });
    return previewFont();
  };
  try {
    assert.equal(font(undefined), 'editor');
    assert.equal(font('minecraft'), 'minecraft');
    assert.equal(font(undefined, 'minecraft'), 'minecraft');
    assert.equal(font('editor', 'minecraft'), 'editor');
    assert.equal(font(undefined, undefined, 'minecraft'), 'minecraft');
  } finally { workspace.getConfiguration = before; }
});
