/**
 * What the pages of all editors of WorldER have: the header, the problems, the changes with undo and redo, and saving.
 * A page draws only its own part between them.
 */
import { setTexts, tr } from '../../item/core/i18n.ts';
import { compareVersions, GameData, setNamespacedIds, type RawData } from '../../item/core/data.ts';
import { Engine, type Issue, type Ref } from '../../item/core/engine.ts';
import { clone, get, isObj, set, type Obj, type Path, type Val } from '../../item/core/value.ts';
import { h } from '../../item/webview/dom.ts';
import { nameTag, type FormHost } from '../../item/webview/form.ts';
import { goesOn, undoKeys } from '../../item/webview/undo.ts';
import type { FileState, ToExtension, ToPage } from '../../forms/protocol.ts';

declare function acquireVsCodeApi(): { postMessage(m: unknown): void; getState(): any; setState(s: any): void };

/** A text built from an ID, or what stands in for it. */
export function named(prefix: string, key: string, or = key): string {
  const name = tr(prefix + key);
  return name === prefix + key ? or : name;
}

export interface Shell {
  /** The JSON of the page; it differs from the file while there are unsaved changes. */
  readonly draft: Obj;
  /** What the file has. */
  readonly saved: Obj;
  readonly engine: Engine;
  /** The known version of the game that the forms are for. */
  readonly version: string;
  readonly host: FormHost;
  /** namespace:path of the file. */
  readonly id: string;
  /** Where the file is. */
  readonly file: string;
  /** It is a part of what another tab has. */
  readonly within?: boolean;
  /** What it is, when it is a part of a file. */
  readonly part?: string;
  /** The type of the whole file, and its fields in this version. */
  root(): Ref;
  /** The type of something else, which is no file. */
  rootOf(resource: string, value: Obj): Ref;
  issues: Issue[];
  /** Takes another JSON; `redraw` draws the part of the page too. Changes of the same `hold` in a row are undone at once, such as those of a slider. */
  change(next: Obj, redraw?: boolean, hold?: string): void;
  set(path: Path, value: Val | undefined, redraw?: boolean): void;
  send(m: unknown): void;
  /** Looks for problems again, after something else than the file has changed. */
  recheck(): void;
}
export interface PageSpec {
  /** Of minecraft:resource[…] in the definitions. */
  resource: string | ((shell: Shell) => string);
  /** The type of something the definitions have no file for; `of`: that of a file. */
  root?(shell: Shell, value: Obj, of: Shell['rootOf']): Ref | undefined;
  /** What a new file starts as. */
  start(shell: Shell): Obj;
  /** What is edited of a file that is not an object, but something that `accepts` of its editor lets in. */
  box?(json: Val, shell: Shell): Obj;
  /** What was put into one so. */
  inner?(boxed: Obj, shell: Shell): Val | undefined;
  /** Draws the page into `body`. */
  draw(shell: Shell, body: HTMLElement): void;
  /** After a value was typed, when the forms stay as they are: what else shows it. */
  follow?(shell: Shell): void;
  /** Problems the definitions do not tell of. */
  problems?(shell: Shell): Issue[];
  /** Shows where a problem is, before the page looks for its field. */
  reveal?(path: Path): void;
  /** What the page calls a place in the file. */
  place?(path: Path): Path;
  /** Other messages of the extension. */
  receive?(m: any, shell: Shell): void;
}

export function worldPage(spec: PageSpec) {
  const vscode = acquireVsCodeApi(), send = (m: ToExtension | object) => vscode.postMessage(m), texts = new Map<object, string>();
  /** What is asked for again and again, such as whether anything is unsaved, is written out once: of a large file that takes its time. */
  const json = (v: unknown): string => {
    if (typeof v !== 'object' || v === null) return JSON.stringify(v ?? null);
    let text = texts.get(v);
    if (text === undefined) { text = JSON.stringify(v); if (text.length > 20_000) { if (texts.size > 3) texts.delete(texts.keys().next().value!); texts.set(v, text); } }
    return text;
  };
  let raw: RawData, file: FileState, engine: Engine | undefined, uri = '';
  let draft: Obj = {}, baseline: Obj = {}, conflict = false, saving = false, savedDraft = '', showIssues = false;
  let undoStack: Obj[] = [], redoStack: Obj[] = [], names: Record<string, string[]> = {};
  const dirty = () => json(draft) !== json(baseline);
  /** Whether the tab that this one has a part of is unsaved. What is no object is in one here, with a sign; `inner` is it without. */
  let outer = false;
  const inner = (v: Obj): Val => ('$' in v ? spec.inner?.(v, shell) ?? v : v);
  const boxed = (v: Val) => (isObj(v) || !spec.box ? v : { ...(spec.box(v, shell) as Obj), $: 1 }) as Obj;

  const version = () => { const known = raw.registries.versions.map((v) => v.id); return known.filter((v) => compareVersions(v, file.version) <= 0).at(-1) ?? known[0]; };
  function getEngine(): Engine {
    const v = version();
    if (engine?.data.version !== v) engine = new Engine(new GameData(raw, v));
    engine.data.workspace = names;
    return engine;
  }
  const rootFor = (value: Obj, resource = typeof spec.resource === 'string' ? spec.resource : spec.resource(shell)): Ref => {
    const all = raw.schema.disp['minecraft:resource'][resource];
    return { n: (all.find((x) => getEngine().data.active(x)) ?? all[0]).t, e: { frame: { value } } };
  };

  const whole = (value: Obj): Ref => spec.root?.(shell, value, (resource, v) => rootFor(v, resource)) ?? rootFor(value);
  const shell: Shell = {
    get draft() { return draft; },
    get saved() { return baseline; },
    get engine() { return getEngine(); },
    get version() { return version(); },
    get id() { return file.id; },
    get file() { return file.file; },
    get within() { return !!file.within; },
    get part() { return file.root; },
    root: () => whole(draft),
    rootOf: (resource, value) => rootFor(value, resource),
    issues: [],
    change, send,
    recheck() { check(); renderTop(); },
    set: (path, value, redraw = true) => change(set(draft, path, value) as Obj, redraw),
    host: {
      get engine() { return getEngine(); },
      snbt: false,
      get: (path) => get(draft, path),
      textButtons: true,
      editText(path) { if (complete()) send({ type: 'editText', path }); },
      editTag(path, registry, id) { if (complete()) send({ type: 'editTag', path, registry, id }); },
      set(path, value, rerender, typing) {
        let next = set(draft, path, value) as Obj;
        // An ID still being typed: the form follows it when it is chosen, entered or left.
        if (typing) { change(next, false); return; }
        // Another type or modifier: what the old one had and the new one has not goes, what the new one needs comes.
        if (['type', 'modifier'].includes(String(path.at(-1))) && typeof value === 'string') next = fitTo(next, path.slice(0, -1));
        if (json(next) === json(draft)) return;
        change(next, false);
        if (rerender) setTimeout(drawBody);
      },
    },
  };

  /** The object at `at` made to fit its type: unknown keys removed, missing required values added, wrong ones replaced. */
  function fitTo(value: Obj, at: Path): Obj {
    const same = (a: Path, b: Path) => a.length === b.length && a.every((x, i) => String(x) === String(b[i])), under = (i: Issue) => i.path.length === at.length + 1 && same(i.path.slice(0, -1), at);
    let next = value;
    for (let pass = 0; pass < 3; pass++) {
      const found = getEngine().validate(whole(next), next).filter((i) => (i.code === 'missing' && same(i.path, at)) || (['unknown', 'key', 'type'].includes(i.code) && under(i)));
      if (!found.length) break;
      for (const i of found) for (const op of (i.code === 'missing' ? i.fixes?.find((x) => x.preferred) ?? i.fixes?.[0] : i.code === 'type' ? i.fixes?.[0] : i.fixes?.at(-1))?.ops ?? []) next = set(next, op.path, op.value) as Obj;
    }
    return next;
  }

  // ---- editing ---------------------------------------------------------------------------------------------

  let held: { by?: string; at: number } = { at: 0 };
  function change(next: Obj, redraw = true, hold?: string) {
    showProblem(undefined);
    if (json(next) === json(draft)) return;
    const on = goesOn();
    // One drag is one step, however long it rests in between.
    // A large one is kept as it is and not copied: changes make new objects, so what stays is there only once.
    if (hold ? held.by !== hold || (!hold.startsWith('drag ') && Date.now() - held.at > 800) : !on) undoStack.push(kept());
    held = { by: hold, at: Date.now() };
    if (undoStack.length > 200) undoStack.shift();
    redoStack = [];
    draft = next;
    report();
    if (redraw) render(); else { check(); renderTop(); spec.follow?.(shell); }
  }
  const kept = () => (json(draft).length > 200_000 ? draft : clone(draft) as Obj);
  function report() {
    const d = dirty();
    if (file.within) { send({ type: 'dirty', dirty: d, json: inner(draft) }); vscode.setState({ uri, base: file.text }); return; }
    send({ type: 'dirty', dirty: d, json: d ? inner(draft) : undefined });
    vscode.setState({ uri, pending: d ? draft : undefined, base: file?.text });
  }
  function travel(from: Obj[], to: Obj[]) {
    if (file.error || !from.length) return;
    to.push(kept());
    draft = from.pop()!;
    held = { at: 0 };
    report();
    render();
  }
  const undo = () => travel(undoStack, redoStack), redo = () => travel(redoStack, undoStack);
  /** A value typed that the form could not take is not in the JSON, so that is said. */
  function complete(): boolean {
    const bad = body.querySelector<HTMLElement>('.invalid');
    if (!bad) return true;
    showProblem(tr('enchant.invalidInputs'));
    bad.scrollIntoView({ block: 'center' });
    bad.focus();
    return false;
  }
  /** An empty file can be saved as the new one it starts as. */
  const savable = () => !file.error && !saving && (dirty() || outer || file.empty);
  function save(): boolean {
    if (!savable() || !complete()) return false;
    saving = true;
    savedDraft = json(draft);
    if (!dirty() && !file.within) send({ type: 'dirty', dirty: true, json: draft });
    send({ type: 'save' });
    renderTop();
    return true;
  }
  function showProblem(text: string | undefined) {
    problemBar.textContent = text ?? '';
    problemBar.hidden = !text;
  }

  // ---- drawing ---------------------------------------------------------------------------------------------

  const top = h('header', { id: 'top' });
  const issuesBox = h('div', { id: 'issues', hidden: true });
  const lostBar = h('div', { class: 'banner lostbar', role: 'alert', hidden: true });
  const problemBar = h('div', { class: 'banner error', role: 'alert', hidden: true });
  const banner = h('div', { class: 'banner', hidden: true });
  const body = h('main', { id: 'body' });
  const output = h('pre', { class: 'output' }), outputBox = h('details', { class: 'output-box', ontoggle: () => showJson() }, h('summary', {}, 'JSON'), output);
  /** Only while it is open: a large one takes longer than all else. */
  const showJson = () => { output.textContent = outputBox.open ? JSON.stringify(inner(draft), null, 2) : ''; };
  document.getElementById('app')!.append(top, issuesBox, lostBar, problemBar, banner, body, outputBox);

  function check() {
    shell.issues = file.error ? [] : [...getEngine().validate(whole(draft), draft).filter((i) => i.severity !== 'info' && i.path[0] !== '$'), ...(spec.problems?.(shell) ?? [])]
      .sort((a, b) => Number(b.severity === 'error') - Number(a.severity === 'error'));
  }
  function render() {
    check();
    renderTop();
    banner.hidden = !conflict;
    banner.textContent = conflict ? tr('enchant.conflict') : '';
    lostBar.textContent = file.error ?? '';
    lostBar.hidden = !file.error;
    document.body.classList.toggle('is-lost', !!file.error);
    body.inert = !!file.error;
    drawBody();
  }
  function drawBody() {
    // Never read: nothing to show.
    if (file.error && !Object.keys(draft).length) { body.replaceChildren(); return; }
    spec.draw(shell, body);
  }
  function renderTop() {
    const versions = raw.registries.versions.map((v) => v.id).reverse(), { issues } = shell;
    const pick = h('select', { class: 'version', title: tr('enchant.minecraftVersion'), 'aria-label': tr('enchant.minecraftVersion'), onchange: (e: Event) => send({ type: 'version', version: (e.target as HTMLSelectElement).value }) },
      h('option', { value: 'Auto' }, `Auto (${file.choice.auto.version})`), ...versions.map((v) => h('option', { value: v }, v)));
    pick.value = file.choice.setting;
    const d = dirty() || outer, lost = !!file.error;
    top.replaceChildren(
      h('div', { class: 'title-block' },
        h('h1', {}, file.id, d ? h('span', { class: 'dot', title: tr('enchant.unsaved'), 'aria-label': tr('enchant.unsaved') }, '●') : undefined),
        h('button', { type: 'button', class: 'idchip', title: tr('enchant.showSource'), onclick: () => send({ type: 'showSource' }) }, file.file)),
      h('span', { class: 'grow' }),
      lost ? '' : h('button', { type: 'button', class: `state ${!issues.length ? 'good' : issues[0].severity === 'error' ? 'bad' : 'warn'}`, disabled: !issues.length, 'aria-expanded': String(showIssues && issues.length > 0),
        onclick: () => { showIssues = !showIssues; renderTop(); } }, issues.length ? tr('enchant.problems', issues.length) : tr('component.noProblems')),
      h('label', { class: 'versionpick' }, 'Minecraft', pick),
      h('button', { type: 'button', class: 'tool', title: tr('enchant.undo'), disabled: !undoStack.length || lost, onclick: undo }, '↶'),
      h('button', { type: 'button', class: 'tool', title: tr('enchant.redo'), disabled: !redoStack.length || lost, onclick: redo }, '↷'),
      h('button', { type: 'button', class: 'save-button', disabled: !savable(), title: tr('enchant.saveTip'), onclick: save }, tr('enchant.save')));
    showJson();
    issuesBox.hidden = !showIssues || !issues.length;
    issuesBox.replaceChildren(h('ul', { class: 'issue-list' }, ...issues.slice(0, 30).map((i) => h('li', { class: 'sev-' + i.severity },
      h('button', { type: 'button', class: 'link', onclick: () => show(i.path) }, i.path.join('.') || '/'), ' ', i.message))));
  }
  /** Goes to the field of a problem, or to the nearest one around it. */
  function show(from: Path) {
    spec.reveal?.(from);
    const path = spec.place?.(from) ?? from;
    drawBody();
    for (let n = path.length; n; n--) {
      const key = CSS.escape(JSON.stringify(path.slice(0, n))), el = body.querySelector<HTMLElement>(`[data-path="${key}"], [data-field="${key}"]`);
      if (el) { el.scrollIntoView({ block: 'center' }); el.focus(); return; }
    }
  }

  // ---- messages --------------------------------------------------------------------------------------------

  const fromFile = (next: FileState): Obj => (next.within ? clone(boxed(next.saved as Val)) as Obj : isObj(next.saved as Val) ? clone(next.saved as Val) as Obj : next.saved !== undefined && spec.box ? spec.box(next.saved as Val, shell) : clone(spec.start(shell)) as Obj);
  window.addEventListener('message', ({ data }: MessageEvent<ToPage>) => {
    try {
      receive(data);
    } catch (e) {
      // Said on the page, not a blank page: the tab can be closed and opened again.
      console.error(e);
      body.replaceChildren(h('div', { class: 'empty' }, tr('world.drawError', e instanceof Error ? e.message : String(e))));
    }
  });
  let started = false;
  function receive(data: ToPage) {
    switch (data.type) {
      case 'names':
        names = data.names;
        if (file) { check(); renderTop(); }
        break;
      case 'init':
        started = true;
        setTexts(data.texts.lang as never, data.texts.own, data.texts.english);
        document.documentElement.lang = data.texts.lang.split('_')[0];
        setNamespacedIds(data.namespacedIds);
        raw = data.raw;
        uri = data.uri;
        file = data;
        conflict = data.conflict;
        baseline = fromFile(data);
        draft = data.pending !== undefined && isObj(data.pending as Val) ? clone(data.pending as Val) as Obj : clone(baseline) as Obj;
        undoStack = [];
        redoStack = [];
        report();
        render();
        break;
      case 'update': {
        const wasDirty = dirty();
        file = data;
        uri = data.uri;
        conflict = data.conflict;
        // What was there stays on the page until it is back.
        if (file.error) { render(); break; }
        // Without unsaved changes the page follows the file.
        if (!wasDirty || !conflict) {
          baseline = fromFile(data);
          if (!wasDirty && json(draft) !== json(baseline)) { draft = clone(baseline) as Obj; undoStack = []; redoStack = []; }
          report();
        }
        render();
        break;
      }
      case 'saved':
        saving = false;
        file = data;
        uri = data.uri;
        conflict = false;
        baseline = fromFile(data);
        // Changed while it was written: those changes stay, unsaved.
        if (json(draft) === savedDraft) draft = clone(baseline) as Obj;
        report();
        check();
        renderTop();
        banner.hidden = true;
        break;
      case 'saveNow':
        if (!save()) send({ type: 'saveRefused', clean: !dirty() && !outer });
        break;
      case 'outer':
        outer = data.dirty;
        file = { ...file, id: data.id };
        renderTop();
        break;
      case 'within':
        if (json(inner(draft)) === json(data.json)) break;
        undoStack.push(clone(draft) as Obj);
        redoStack = [];
        held = { at: 0 };
        draft = clone(boxed(data.json as Val)) as Obj;
        report();
        render();
        break;
      case 'tagNamed':
        nameTag(shell.host, data.path, data.id);
        break;
      case 'saveFailed':
        saving = false;
        renderTop();
        break;
      default:
        spec.receive?.(data, shell);
    }
  }

  undoKeys({ undo: () => { if (file) undo(); }, redo: () => { if (file) redo(); }, now: () => draft });
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); }
  });

  send({ type: 'ready' });
  let tries = 0;
  const again = setInterval(() => { if (started || ++tries > 20) clearInterval(again); else send({ type: 'ready' }); }, 1500);
}
