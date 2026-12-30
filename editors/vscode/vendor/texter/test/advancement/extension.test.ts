import https from 'node:https';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { registerAdvancements } from '../../src/advancement/ext/feature.ts';
import { initLanguage } from '../../src/lang.ts';
const maximizer = { warm() {}, windowOpening() {}, maximize() {}, dispose() {} };
const activate = (context: never) => registerAdvancements(context, { maximizer: maximizer as never });

const fake = vscode as unknown as typeof import('./fakeVscode.ts');

// The test changes files: a copy of the pack, made new for each run, so that nothing is left in the repository.
// The game's own advancements come from a fixed answer, not the installed game or the network.
fake.pack.root = fs.mkdtempSync(path.join(os.tmpdir(), 'advancement-pack-'));
fs.cpSync(path.resolve('test', 'advancement', 'pack'), fake.pack.root, { recursive: true });
fake.settings['mcsTexter.minecraftFolder'] = fs.mkdtempSync(path.join(os.tmpdir(), 'no-game-'));
const VANILLA_ROOT = { display: { icon: { id: 'minecraft:grass_block' }, title: { translate: 'advancements.story.root.title' }, description: '', background: 'minecraft:gui/advancements/backgrounds/stone', show_toast: false, announce_to_chat: false }, criteria: { crafting_table: { trigger: 'minecraft:inventory_changed' } } };
// Requests go by https first.
https.request = (() => { throw new Error('no network in the tests'); }) as unknown as typeof https.request;
globalThis.fetch = (async (url: string) => (String(url).endsWith('/story/root.json')
  ? { ok: true, status: 200, text: async () => JSON.stringify(VANILLA_ROOT) }
  : { ok: false, status: 404, text: async () => '' })) as unknown as typeof fetch;
test.after(() => fs.rmSync(fake.pack.root, { recursive: true, force: true }));

test('the open command opens the editor of the sample pack', async () => {
  const context = { subscriptions: [] as unknown[], extensionUri: fake.Uri.file(path.resolve('.')), extensionPath: path.resolve('.'), workspaceState: { get: () => undefined, update: async () => {} } };
  initLanguage(context.extensionUri as never);
  activate(context as never);
  assert.ok(fake.registered.has('mcsTexter.advancements.open'));
  await fake.commands.executeCommand('mcsTexter.advancements.open');
  assert.deepEqual(fake.messages, []);
  assert.equal(fake.panels.length, 1);
  const panel = fake.panels[0];
  assert.match(panel.webview.html, /advancement\.js/);
  // Opened without a file: the first advancement chosen from the list.
  assert.equal(panel.title, "example:hidden/first_join - 발전과제");
  // The page says it is ready and gets the advancements.
  await panel.webview.receive!({ type: 'ready' });
  for (let i = 0; i < 50 && !panel.webview.posted.length; i++) await new Promise(r => setTimeout(r, 20));
  assert.deepEqual(fake.messages, []);
  const init = panel.webview.posted.find(m => m.type === 'init');
  assert.ok(init, 'init was posted');
  assert.equal(init.nodes.length, 6);
  assert.equal(init.version.version, '26.3');
  assert.ok(init.registries.item.length > 1000);

  // ID fields complete from the lists the page gives, as the other editors complete theirs; several are joined by commas.
  await panel.webview.receive!({ type: 'ids', name: 'item', ids: ['minecraft:diamond', 'minecraft:diamond_sword', 'minecraft:dirt'] });
  await panel.webview.receive!({ type: 'complete', id: 7, question: { context: { type: 'advancementIds', list: 'item' }, input: 0, text: 'minecraft:dirt, dia', cursor: 19 } });
  const answer = panel.webview.posted.find(m => m.type === 'completions' && m.id === 7);
  assert.ok(answer, 'completions were posted');
  const texts = answer.answer.items.map((i: { text: string }) => i.text);
  assert.ok(texts.includes('minecraft:diamond') && texts.includes('minecraft:diamond_sword') && !texts.includes('minecraft:dirt'), texts.join());
  assert.ok(answer.answer.items.every((i: { start: number }) => i.start === 16));

  // Each advancement file gets a window of its own, moved out of the main window.
  const file = path.join(fake.pack.root, 'data', 'example', 'advancement', 'story', 'dragon.json');
  await fake.commands.executeCommand('mcsTexter.advancements.edit', fake.Uri.file(file));
  assert.equal(fake.panels.length, 2);
  assert.equal(fake.panels[1].title, 'example:story/dragon - 발전과제');
  assert.match(fake.panels[1].webview.html, /FOCUS_ID = "example:story\/dragon"/);
  assert.ok(fake.commandsRun.some(c => c.id === 'workbench.action.moveEditorToNewWindow'));
  // The same file again: the same window.
  await fake.commands.executeCommand('mcsTexter.advancements.edit', fake.Uri.file(file));
  assert.equal(fake.panels.length, 2);
  // Another file: another window.
  await fake.commands.executeCommand('mcsTexter.advancements.edit', fake.Uri.file(path.join(fake.pack.root, 'data', 'example', 'advancement', 'story', 'eat.json')));
  assert.equal(fake.panels.length, 3);

  // The parent dialog opens the parent in a window of its own; one not in the pack only says so.
  const before = fake.panels.length;
  // The page says it is ready when it is drawn; the window knows the files of the pack from then on.
  await fake.panels[1].webview.receive!({ type: 'ready' });
  for (let i = 0; i < 50 && !fake.panels[1].webview.posted.some(m => m.type === 'init'); i++) await new Promise(r => setTimeout(r, 20));
  await fake.panels[1].webview.receive!({ type: 'openAdvancement', id: 'example:story/diamonds' });
  for (let i = 0; i < 50 && fake.panels.length === before; i++) await new Promise(r => setTimeout(r, 20));
  assert.equal(fake.panels.length, before + 1);
  assert.equal(fake.panels.at(-1)!.title, 'example:story/diamonds - 발전과제');
  // Not in the pack: the file is made first (with the folders of its namespace), then opened.
  // A vanilla one is a copy of the game's own (from the installed jar, or misode/mcmeta).
  const made = [path.join(fake.pack.root, 'data', 'minecraft'), path.join(fake.pack.root, 'data', 'other')];
  try {
    await fake.panels[1].webview.receive!({ type: 'openAdvancement', id: 'minecraft:story/root' });
    for (let i = 0; i < 100 && fake.panels.length === before + 1; i++) await new Promise(r => setTimeout(r, 30));
    const vanilla = path.join(fake.pack.root, 'data', 'minecraft', 'advancement', 'story', 'root.json');
    assert.ok(fs.existsSync(vanilla), 'the vanilla advancement is copied');
    const json = JSON.parse(fs.readFileSync(vanilla, 'utf8'));
    assert.ok(json.criteria && json.display, 'with the content of the game');
    assert.equal(fake.panels.at(-1)!.title, 'minecraft:story/root - 발전과제');
    await fake.panels[1].webview.receive!({ type: 'openAdvancement', id: 'other:quests/first' });
    for (let i = 0; i < 100 && fake.panels.at(-1)!.title !== 'other:quests/first - 발전과제'; i++) await new Promise(r => setTimeout(r, 30));
    const other = path.join(fake.pack.root, 'data', 'other', 'advancement', 'quests', 'first.json');
    assert.ok(fs.existsSync(other));
    assert.ok(JSON.parse(fs.readFileSync(other, 'utf8')).criteria);
    // It is asked where; given up, nothing is made, and with another ID the page hears of it.
    assert.deepEqual(fake.input.asked, ['data/minecraft/advancement/story/root.json', 'data/other/advancement/quests/first.json']);
    fake.input.answer = null;
    await fake.panels[1].webview.receive!({ type: 'openAdvancement', id: 'other:quests/second' });
    await new Promise(r => setTimeout(r, 50));
    assert.deepEqual(fs.readdirSync(path.dirname(other)), ['first.json']);
    fake.input.answer = 'data/other/advancement/quests/third.json';
    await fake.panels[1].webview.receive!({ type: 'openAdvancement', id: 'other:quests/second' });
    for (let i = 0; i < 100 && fake.panels.at(-1)!.title !== 'other:quests/third - 발전과제'; i++) await new Promise(r => setTimeout(r, 30));
    assert.deepEqual(fs.readdirSync(path.dirname(other)), ['first.json', 'third.json']);
    assert.ok(fake.panels[1].webview.posted.some(m => m.type === 'madeAs' && m.from === 'other:quests/second' && m.id === 'other:quests/third'));
    fake.input.answer = undefined;
    // An ID that would lead out of the pack makes nothing, there or anywhere.
    const outside = path.join(fake.pack.root, '..', 'escaped.json');
    await fake.panels[1].webview.receive!({ type: 'openAdvancement', id: 'other:../../../../escaped' });
    await new Promise(r => setTimeout(r, 100));
    assert.equal(fs.existsSync(outside), false);
    // Already there: opened as it is, nothing made again.
    const count = fake.panels.length;
    await fake.panels[1].webview.receive!({ type: 'openAdvancement', id: 'other:quests/first' });
    await new Promise(r => setTimeout(r, 50));
    assert.equal(fake.panels.length, count);
    // Deleted without the watcher telling: the disk decides, so it is made again, and the page hears it was gone.
    fs.rmSync(other);
    const posted = fake.panels[1].webview.posted.length;
    await fake.panels[1].webview.receive!({ type: 'openAdvancement', id: 'other:quests/first' });
    for (let i = 0; i < 100 && !fs.existsSync(other); i++) await new Promise(r => setTimeout(r, 20));
    assert.ok(fs.existsSync(other), 'made again');
    assert.ok(JSON.parse(fs.readFileSync(other, 'utf8')).criteria);
    assert.ok(fake.panels[1].webview.posted.slice(posted).some(m => m.type === 'external' && m.removed.includes('other:quests/first')));
    // The title of the display opens in the text component editor, in the file of the advancement.
    await fake.panels[0].webview.receive!({ type: 'editText', id: 'example:story/dragon', key: 'title' });
    for (let i = 0; i < 100 && !fake.commandsRun.some(c => c.id === 'mcsTexter.editTextComponentAt'); i++) await new Promise(r => setTimeout(r, 20));
    const textER = fake.commandsRun.find(c => c.id === 'mcsTexter.editTextComponentAt');
    assert.ok(textER, 'TextER was asked');
    assert.ok(String(textER.args[0]).endsWith('/story/dragon.json'), String(textER.args[0]));
    assert.deepEqual(textER.args[3], ['display', 'title']);
    // A parent deleted unseen: checked on the disk when the page asks, gone for the page, and told (in the window that has read the pack).
    const diamonds = path.join(fake.pack.root, 'data', 'example', 'advancement', 'story', 'diamonds.json');
    const kept = fs.readFileSync(diamonds);
    fs.rmSync(diamonds);
    try {
      const at = fake.panels[0].webview.posted.length;
      await fake.panels[0].webview.receive!({ type: 'verify', ids: ['example:story/diamonds'] });
      for (let i = 0; i < 100 && !fake.panels[0].webview.posted.slice(at).some(m => m.type === 'external'); i++) await new Promise(r => setTimeout(r, 20));
      const told = fake.panels[0].webview.posted.slice(at);
      assert.ok(told.some(m => m.type === 'external' && m.removed.includes('example:story/diamonds')), JSON.stringify(told).slice(0, 300));
      const messages = fake.messages as string[];
      assert.ok(messages.some(m => m.startsWith('warning:') && m.includes('example:story/diamonds')), messages.join(' | '));
    } finally {
      fs.writeFileSync(diamonds, kept);
    }
  } finally {
    for (const d of made) fs.rmSync(d, { recursive: true, force: true });
  }

  // "발전과제 수정" above advancement files only.
  const provider = fake.lenses[0];
  const shown = provider.provideCodeLenses({ uri: fake.Uri.file(file) });
  assert.deepEqual(shown.map((l: any) => [l.command.title, l.command.command]), [['발전과제 수정 (AdvancementER)', 'mcsTexter.advancements.edit'], ['Tree로 보기', 'mcsTexter.advancements.tree']]);
  assert.deepEqual(provider.provideCodeLenses({ uri: fake.Uri.file(path.join(fake.pack.root, 'pack.mcmeta')) }), []);
  // While AdvancementER is installed it shows its own lens there: one is enough.
  fake.installed.add('ddavid050a.advancementer');
  assert.deepEqual(provider.provideCodeLenses({ uri: fake.Uri.file(file) }), []);
  fake.installed.clear();
});
