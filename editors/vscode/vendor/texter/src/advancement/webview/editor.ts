/** The editor of a node of the advancement, opened as a dialog by double-clicking the node. */
import { FILE, isId, LINKS } from '../../erLinks.ts';
import { L } from '../core/texts.ts';
import {
  ID_PATTERN, criteriaNames, defaultBackground, displayOf, frameOf, fullId, iconOf, isObject, parentOf,
  plainText, problemsOf, requirementsOf, type Frame, type Json, type JsonObject,
} from '../core/model.ts';
import { fieldsFor, triggerFor, triggersFor } from '../core/triggers.ts';
import { atLeast } from '../core/versions.ts';
import { begin, current, edit, end, store, undo, type Transaction } from './store.ts';
import { idProblem, removePart, rename, renameCriterionNode, setFrame, setParent } from './ops.ts';
import { kindOf, partsOf, setGroups } from './parts.ts';
import { datalist, h, t, tr, vscode } from './ui.ts';
import { backgroundPicker } from './backgroundPicker.ts';
import { render, type FormContext } from './schemaForm.ts';
import { getAt, resolve, setAt, type S } from '../core/schema.ts';
import { newCriterion, triggerConditions } from '../core/mcdoc.ts';
import { validateConditions } from '../core/validate.ts';

/** Criteria whose conditions are shown as JSON. */
const rawMode = new Set<string>();

/** The open dialog, and the part it edits. */
let dialog: HTMLDialogElement | undefined;
let body: HTMLElement;
let titleEl: HTMLElement;
let removeButton: HTMLButtonElement;
let editing = '';
let tx: Transaction | undefined;
/** The node was made just before its dialog opened: cancelling takes it back too. */
let created = false;

const removable = (part: string) => ['criterion', 'group', 'rewards', 'parent', 'display'].includes(kindOf(part));

/** Opens the editor of a node as a dialog, as Datapack EditER edits its parts. */
export function openEditor(part: string, made = false) {
  if (dialog || !current()) return;
  editing = part;
  created = made;
  tx = begin();
  titleEl = h('h2', {});
  body = h('div', { class: 'fields editorbody' });
  removeButton = h('button', { type: 'button', class: 'secondary remove danger', onclick: () => { removePart(editing); close(true); } }, t('advancement.delete'));
  const ok = h('button', { type: 'submit', class: 'primary' }, t('advancement.ok'));
  const cancel = h('button', { type: 'button', class: 'secondary', onclick: () => close(false) }, t('advancement.cancel'));
  const form = h('form', { method: 'dialog' }, titleEl, body, h('div', { class: 'buttons' }, removeButton, cancel, ok));
  // Enter in a field confirms the dialog, as in the text component editor (a completion it picks stops it
  // first); not the Enter that finishes a Hangul syllable.
  // The field is applied first (its change can draw the form again), then the dialog is confirmed as OK does.
  form.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || (e.target as HTMLElement).tagName !== 'INPUT') return;
    e.preventDefault();
    if (e.isComposing) return;
    (e.target as HTMLElement).blur();
    close(true);
  });
  form.addEventListener('submit', e => { e.preventDefault(); (document.activeElement as HTMLElement | null)?.blur(); close(true); });
  dialog = h('dialog', { class: 'editor' }, form);
  dialog.addEventListener('cancel', e => { e.preventDefault(); close(false); });
  document.body.append(dialog);
  renderEditor(true);
  dialog.showModal();
  const first = body.querySelector<HTMLElement>('input:not([type=checkbox]), textarea');
  first?.focus();
  if (first instanceof HTMLInputElement) first.select();
}

function close(keep: boolean) {
  const d = dialog, x = tx;
  dialog = undefined;
  tx = undefined;
  d?.close();
  d?.remove();
  if (x) end(x, keep);
  if (!keep && created) undo();
  created = false;
}

export const editorOpen = () => !!dialog;

/** Rebuilds the form after changes it did not make itself, keeping the scroll position. */
export function renderEditor(force = false) {
  if (!dialog) return;
  const json = current()?.json;
  // A renamed criterion is still the one being edited.
  if (json && kindOf(editing) === 'criterion' && !criteriaNames(json).includes(editing.slice(2))) {
    const renamed = [...store.selected].find(k => k.startsWith('c:'));
    if (renamed) editing = renamed; else { close(true); return; }
  }
  // A part that is gone (such as a parent emptied in its own dialog) has nothing left to edit.
  if (json && kindOf(editing) !== 'criterion' && !partsOf(json).some(p => p.key === editing)) { close(true); return; }
  if (!force && document.activeElement && dialog.contains(document.activeElement) && document.activeElement !== dialog) return;
  const scroll = body.scrollTop;
  const [title, ...content] = build(editing);
  titleEl.replaceChildren(title);
  body.replaceChildren(...content);
  body.scrollTop = scroll;
  removeButton.hidden = !removable(editing);
}

// ---------- pieces ----------

function section(key: string, title: string, ...children: (Node | null | false)[]) {
  return h('div', { class: 'section', 'data-section': key }, h('h3', {}, title), h('div', { class: 'fields' }, ...children));
}

/** The tab background: faded, with a disabled cursor, where the game does not use it. */
function backgroundRow(unused: boolean, field: HTMLInputElement, set: (value: string) => void) {
  // Pictures of the game to choose from, as the Atlas of the text component editor offers sprites.
  const open = h('button', { type: 'button', class: 'secondary bgpick', title: t('advancement.pickBackgroundTip') }, t('advancement.pickBackground'));
  // In a popup of its own above the form, in the middle: a click puts a picture in, OK or a double click
  // keeps it, Cancel or Esc gives back what was there.
  open.addEventListener('click', () => {
    const before = field.value;
    const put = (value: string) => { field.value = value; set(value.trim()); };
    const close = (keep: boolean) => {
      if (!keep && field.value !== before) put(before);
      picker.destroy();
      popup.close();
      popup.remove();
    };
    const picker = backgroundPicker(field.value.trim(), (value, done) => { put(value); if (done) close(true); });
    const popup = h('dialog', { class: 'bgdialog' },
      h('h2', {}, t('advancement.background')), picker.dom,
      h('div', { class: 'buttons' },
        h('button', { type: 'button', class: 'secondary', onclick: () => close(false) }, t('advancement.cancel')),
        h('button', { type: 'button', class: 'primary', onclick: () => close(true) }, t('advancement.ok'))));
    popup.addEventListener('cancel', e => { e.preventDefault(); close(false); });
    document.body.append(popup);
    popup.showModal();
  });
  const control = h('div', { class: 'iconrow' }, field, open);
  if (!unused) return row(t('advancement.background'), control, t('advancement.backgroundTip'));
  field.disabled = true;
  open.disabled = true;
  const r = row(t('advancement.background'), control, t('advancement.backgroundUnused'));
  r.classList.add('unused');
  return r;
}

function row(label: string, control: Node, tip?: string, problem?: HTMLElement) {
  return h('label', { class: 'row', title: tip }, h('span', { class: 'name' }, label), control, problem ?? null);
}

function input(value: string, onInput: (v: string, el: HTMLInputElement) => void, opts: { list?: string; placeholder?: string; type?: string; field?: string; mono?: boolean } = {}) {
  const el = h('input', { type: opts.type ?? 'text', value, list: opts.list, placeholder: opts.placeholder, spellcheck: 'false', 'data-field': opts.field, class: opts.mono ? 'mono' : undefined });
  el.addEventListener('input', () => onInput(el.value, el));
  return el;
}

function check(label: string, checked: boolean, onChange: (v: boolean) => void, tip?: string) {
  const box = h('input', { type: 'checkbox', checked });
  box.addEventListener('change', () => onChange(box.checked));
  return h('label', { class: 'check', title: tip }, box, h('span', {}, label));
}

/** A JSON field: applied whenever it parses; `accept` may take text that is not JSON (such as an ID). */
function jsonArea(value: Json | undefined, onValid: (v: Json | undefined) => void, opts: { rows?: number; accept?: (s: string) => Json | undefined; placeholder?: string } = {}) {
  const text = value === undefined ? '' : typeof value === 'string' && opts.accept ? value : JSON.stringify(value, null, 2);
  const area = h('textarea', { rows: Math.min(12, Math.max(opts.rows ?? 2, text.split('\n').length)), spellcheck: 'false', class: 'mono', placeholder: opts.placeholder });
  area.value = text;
  const problem = h('div', { class: 'problem', hidden: true }, t('advancement.jsonBad'));
  area.addEventListener('input', () => {
    const s = area.value.trim();
    let v: Json | undefined;
    let ok = true;
    if (!s) v = undefined;
    else {
      try { v = JSON.parse(s); } catch {
        v = opts.accept?.(s);
        ok = v !== undefined;
      }
    }
    area.classList.toggle('invalid', !ok);
    problem.hidden = ok;
    if (ok) onValid(v);
  });
  return h('div', { class: 'jsonbox' }, area, problem);
}

/** Text components: plain text, or JSON when it looks like JSON. */
function componentInput(value: Json | undefined, onValid: (v: Json) => void, field: string, multiline = false) {
  const text = value === undefined ? '' : typeof value === 'string' ? value : JSON.stringify(value);
  const el = multiline ? h('textarea', { rows: 2, spellcheck: 'false', 'data-field': field }) : h('input', { type: 'text', spellcheck: 'false', 'data-field': field });
  el.value = text;
  const preview = h('div', { class: 'preview' });
  const showPreview = (v: Json) => { preview.textContent = typeof v === 'string' ? '' : '→ ' + plainText(v); preview.hidden = typeof v === 'string'; };
  showPreview(value ?? '');
  el.addEventListener('input', () => {
    const s = el.value;
    let v: Json = s;
    if (/^\s*[[{"]/.test(s)) {
      try { v = JSON.parse(s); el.classList.remove('invalid'); } catch { el.classList.add('invalid'); return; }
    } else el.classList.remove('invalid');
    showPreview(v);
    onValid(v);
  });
  return h('div', { class: 'component' }, el, preview);
}

/**
 * A text component of the display with a link to the text component editor, as the item component editor has:
 * what is here is kept and saved first, then TextER opens it in the file.
 */
function withTextER(field: HTMLElement, key: 'title' | 'description') {
  const open = h('button', { type: 'button', class: 'secondary textER', title: t('advancement.editInTextERTip'), onclick: () => { close(true); document.dispatchEvent(new CustomEvent('edittext', { detail: key })); } }, t('advancement.editInTextER'));
  return h('div', { class: 'textfield' }, field, open);
}

/** A list of IDs, one input each. */
/** `at`: where the list is in the advancement, for the way to the editor of each. */
function idList(values: string[], registry: string, onChange: (v: string[]) => void, at: string[]) {
  const list = datalist(registry, store.registries[registry] ?? []);
  const box = h('div', { class: 'idlist' });
  const current = [...values];
  const draw = () => {
    box.replaceChildren(
      ...current.map((v, i) => h('div', { class: 'idrow' },
        input(v, s => { current[i] = s; onChange(current.filter(Boolean)); }, { list, mono: true }),
        LINKS[registry] && isId(v) ? h('button', { type: 'button', class: 'secondary textER', title: t('advancement.editInTip'), onclick: () => document.dispatchEvent(new CustomEvent('edittag', { detail: { path: [...at, i], registry: FILE + registry, tag: v.includes(':') ? v : 'minecraft:' + v } })) }, t('advancement.editIn', LINKS[registry].name)) : null,
        h('button', { class: 'icon-button', title: t('advancement.delete'), onclick: () => { current.splice(i, 1); onChange(current.filter(Boolean)); draw(); } }, '×'))),
      h('button', { class: 'add', onclick: () => { current.push(''); draw(); (box.querySelector('.idrow:last-of-type input') as HTMLInputElement | null)?.focus(); } }, '+'),
    );
  };
  draw();
  return box;
}

const setOrDelete = (obj: JsonObject, key: string, v: Json | undefined) => { if (v === undefined || v === '') delete obj[key]; else obj[key] = v; };



// ---------- the form ----------

/** The title of the dialog: the first item of every form. */
function heading(title: string, sub?: string): Node {
  return h('span', { class: 'dtitle' }, title, sub ? h('span', { class: 'dsub' }, sub) : null);
}

function build(part: string): Node[] {
  const n = current();
  if (!n) return [heading(store.current), h('p', { class: 'note' }, store.gone ? t('advancement.fileDeleted') : tr(L('advancement.thisAdvancementFileIs')))];
  const json = n.json;
  if (!json) return [heading(n.id), h('p', { class: 'note' }, t('advancement.notJson'))];
  switch (kindOf(part)) {
    case 'criterion': return criterionForm(json, part.slice(2));
    case 'group': return groupForm(json, Number(part.slice(2)));
    case 'rewards': return rewardsForm(json);
    case 'parent': return parentForm(json);
    case 'display': return displayForm(json);
    default: return advancementForm(json);
  }
}

// ---------- the advancement ----------

/** The ID is where the file is: shown, faded and with a disabled cursor, but not edited here. */
function idRow(field: HTMLInputElement, problem: HTMLElement) {
  field.disabled = true;
  const r = row(t('advancement.id'), field, t('advancement.idLocked'), problem);
  r.classList.add('locked');
  return r;
}

function advancementForm(json: JsonObject): Node[] {
  const id = store.current;
  const problems = problemsOf(current()!, store.version.version, new Set(store.nodes.keys()));
  const idProblemEl = h('div', { class: 'problem', hidden: true });
  const idInput = input(id, (v, el) => {
    const p = idProblem(v, id);
    idProblemEl.textContent = p ?? '';
    idProblemEl.hidden = !p;
    el.classList.toggle('invalid', !!p);
  }, { mono: true, field: 'id' });
  const commitId = () => { const v = idInput.value.trim(); if (v !== id && !idProblem(v, id)) rename(v); };
  idInput.addEventListener('change', commitId);
  idInput.addEventListener('keydown', e => { if (e.key === 'Enter') commitId(); });
  const groups = requirementsOf(json);
  return [
    heading(t('advancement.tabTitle'), id),
    problems.length ? h('ul', { class: 'problems' }, problems.map(p => h('li', { class: p.level }, tr(p.text)))) : null,
    section('general', t('advancement.general'),
      idRow(idInput, idProblemEl),
      h('div', { class: 'note' }, t('advancement.doneWhenAll', groups.length)),
      check(t('advancement.telemetry'), json.sends_telemetry_event === true, v => edit(j => setOrDelete(j, 'sends_telemetry_event', v ? true : undefined), 'inspector'))),
  ].filter((x): x is NonNullable<typeof x> => !!x);
}

function parentForm(json: JsonObject): Node[] {
  const parent = parentOf(json) ?? '';
  const parentInput = input(parent, () => {}, { list: datalist('advancement', [...new Set([...[...store.nodes.keys()].sort(), ...(store.registries.advancement ?? [])])].filter(x => x !== store.current)), mono: true, placeholder: t('advancement.noParent') });
  parentInput.addEventListener('change', () => {
    const v = parentInput.value.trim();
    if (!v) setParent(undefined);
    else if (ID_PATTERN.test(fullId(v))) setParent(fullId(v));
  });
  // The parent opens in its own window, as "발전과제 수정" opens a file.
  const editButton = h('button', { type: 'button', class: 'secondary editparent', onclick: () => {
    const id = fullId(parentInput.value.trim());
    if (ID_PATTERN.test(id)) vscode.postMessage({ type: 'openAdvancement', id });
  } }, tr(L('advancement.edit')));
  const updateButton = () => {
    const v = parentInput.value.trim();
    const id = fullId(v);
    const ok = !!v && ID_PATTERN.test(id);
    editButton.disabled = !ok;
    // In the pack it opens; otherwise its file is made first (a copy of the game's own for minecraft:).
    editButton.title = !ok ? '' : store.nodes.has(id) ? t('advancement.openInEditor', id)
      : id.startsWith('minecraft:') ? t('advancement.makeFromGame', id)
      : t('advancement.makeNew', id);
    editButton.textContent = !ok || store.nodes.has(id) ? tr(L('advancement.edit')) : tr(L('advancement.makeAndEdit'));
  };
  parentInput.addEventListener('input', updateButton);
  updateButton();
  return [heading(t('advancement.parent')), section('parent', tr(L('advancement.parentKey')),
    h('div', { class: 'row' }, h('span', { class: 'name' }, t('advancement.parent')), h('div', { class: 'parentrow' }, parentInput, editButton)),
    h('div', { class: 'note' }, tr(L('advancement.withoutAParentThis'))))];
}

// ---------- display ----------

function displayForm(json: JsonObject): Node[] {
  const display = displayOf(json);
  if (!display) return [heading(t('advancement.display'))];
  const version = store.version.version;
  const icon = display.icon;
  const iconId = iconOf(json) ?? '';
  const img = store.icons.get(iconId);
  const iconObj: JsonObject = isObject(icon) ? icon : {}, parts = isObject(iconObj.components) ? Object.keys(iconObj.components).length : 0;
  const setDisplay = (fn: (d: JsonObject) => void, key: string) => edit(j => { if (isObject(j.display)) fn(j.display); }, 'inspector', key);
  return [heading(t('advancement.display')), section('display', t('advancement.display'),
    row(t('advancement.icon'), h('div', { class: 'iconrow' },
      h('div', { class: 'icon' + (img ? '' : ' letter') }, img ? h('img', { src: img, alt: '' }) : iconId.replace(/^.*[:/]/, '').charAt(0).toUpperCase()),
      input(iconId, v => setDisplay(d => {
        const old = isObject(d.icon) ? d.icon : {};
        const k = 'item' in old && !('id' in old) ? 'item' : 'id';
        d.icon = { ...old, [k]: v.trim() };
      }, 'icon'), { list: datalist('item', store.registries.item ?? []), mono: true, placeholder: 'minecraft:diamond' }),
      // The components of the icon with the forms of the item component editor: what is here is kept and saved first.
      h('button', { type: 'button', class: 'secondary editicon', title: t('advancement.editIconTip'), onclick: () => { close(true); document.dispatchEvent(new CustomEvent('editicon')); } }, t('advancement.editIcon')),
      parts ? h('span', { class: 'note' }, `(${parts})`) : undefined), t('advancement.iconTip')),
    row('count', input(iconObj.count === undefined ? '' : String(iconObj.count), v => setDisplay(d => {
      if (!isObject(d.icon)) return;
      const c = Number(v);
      if (v.trim() === '' || !Number.isInteger(c)) delete d.icon.count; else d.icon.count = c;
    }, 'count'), { type: 'number' })),
    row(t('advancement.title'), withTextER(componentInput(display.title, v => setDisplay(d => { d.title = v; }, 'title'), 'title'), 'title'), t('advancement.textTip')),
    row(t('advancement.description'), withTextER(componentInput(display.description, v => setDisplay(d => { d.description = v; }, 'description'), 'description', true), 'description'), t('advancement.textTip')),
    row(t('advancement.frame'), frameButtons(frameOf(json))),
    // Always there: with a parent the advancement does not start a tab, and the game does not use it, so it is
    // faded and cannot be written in, as the slots a recipe does not use.
    backgroundRow(!!parentOf(json), input(typeof display.background === 'string' ? display.background : '', v => setDisplay(d => setOrDelete(d, 'background', v.trim()), 'background'), { list: datalist('background', store.registries.background ?? []), mono: true, placeholder: defaultBackground(version, atLeast) }),
      v => setDisplay(d => setOrDelete(d, 'background', v), 'background')),
    h('div', { class: 'checks' },
      check(t('advancement.showToast'), display.show_toast !== false, v => setDisplay(d => setOrDelete(d, 'show_toast', v ? undefined : false), 'toast')),
      check(t('advancement.announce'), display.announce_to_chat !== false, v => setDisplay(d => setOrDelete(d, 'announce_to_chat', v ? undefined : false), 'chat')),
      check(t('advancement.hidden'), display.hidden === true, v => setDisplay(d => setOrDelete(d, 'hidden', v ? true : undefined), 'hidden'))),
  )];
}

function frameButtons(current: Frame) {
  const frames: Frame[] = ['task', 'goal', 'challenge'];
  return h('div', { class: 'frames' }, frames.map(f => h('button', {
    class: 'framebtn frame-' + f, 'aria-pressed': String(current === f), title: t(f), onclick: () => setFrame(f),
  }, h('span', { class: 'mini' }), t(f))));
}

// ---------- criteria ----------

const triggerList = () => datalist('trigger', triggersFor(store.version.version).map(x => 'minecraft:' + x.id));

function criterionForm(json: JsonObject, name: string): Node[] {
  const criteria = isObject(json.criteria) ? json.criteria : {};
  const c = isObject(criteria[name]) ? criteria[name] as JsonObject : {};
  const trigger = typeof c.trigger === 'string' ? c.trigger : '';
  const def = triggerFor(store.version.version, trigger);

  const nameProblem = h('div', { class: 'problem', hidden: true });
  const nameInput = input(name, (v, el) => {
    const bad = !v.trim() ? '!' : v !== name && criteriaNames(json).includes(v) ? t('advancement.nameTaken') : '';
    nameProblem.textContent = bad; nameProblem.hidden = !bad; el.classList.toggle('invalid', !!bad);
  }, { mono: true });
  const commit = () => { const v = nameInput.value.trim(); if (v && v !== name && !criteriaNames(json).includes(v)) renameCriterionNode(name, v); };
  nameInput.addEventListener('change', commit);
  nameInput.addEventListener('keydown', e => { if (e.key === 'Enter') commit(); });

  const triggerInput = input(trigger, () => {}, { list: triggerList(), mono: true, placeholder: 'minecraft:impossible' });
  triggerInput.addEventListener('change', () => {
    const v = triggerInput.value.trim();
    if (v === trigger) return;
    edit(j => {
      const cc = (j.criteria as JsonObject)[name];
      if (!isObject(cc)) return;
      cc.trigger = v ? fullId(v) : '';
      // Conditions of another trigger mostly do not fit; player conditions do. What the new one needs is filled in.
      const player = isObject(cc.conditions) ? cc.conditions.player : undefined;
      delete cc.conditions;
      Object.assign(cc, newCriterion(cc.trigger, store.version.version));
      if (player !== undefined) { if (!isObject(cc.conditions)) cc.conditions = {}; (cc.conditions as JsonObject).player = player; }
    }, 'other');
  });

  const fields = def ? fieldsFor(store.version.version, def) : [];
  // The conditions as a form drawn from the schema of the trigger; it reads and writes the criterion as it is now.
  const live = (): JsonObject | undefined => { const cc = current()?.json?.criteria; const x = isObject(cc) ? cc[name] : undefined; return isObject(x) ? x : undefined; };
  const ctx: FormContext = {
    version: store.version.version,
    registries: { ...store.registries, advancement: [...store.nodes.keys()].sort() },
    get: path => getAt(live(), path),
    set: (path, value, structural) => edit(j => {
      const cc = (j.criteria as JsonObject)[name];
      if (!isObject(cc)) return;
      setAt(cc, path, value);
      if (isObject(cc.conditions) && !Object.keys(cc.conditions).length) delete cc.conditions;
    }, structural ? 'other' : 'inspector', structural ? '' : 'cond|' + name + '|' + path.join('/')),
    editTag: (path, registry, tag) => document.dispatchEvent(new CustomEvent('edittag', { detail: { path: ['criteria', name, ...path], registry, tag } })),
    editPredicate: (path, root) => { close(true); document.dispatchEvent(new CustomEvent('editpredicate', { detail: { path: ['criteria', name, ...path], root } })); },
  };
  const raw = rawMode.has(name);
  const toggleRaw = h('button', { type: 'button', class: 'sf-raw', 'aria-pressed': String(raw), title: tr(L('advancement.showTheConditionsAs')), onclick: () => {
    if (raw) rawMode.delete(name); else rawMode.add(name);
    renderEditor(true);
  } }, tr(L('advancement.raw')));
  // What the game would refuse, as its definitions say; drawn again with the form.
  const issues = def ? validateConditions(trigger, c.conditions, store.version.version) : [];
  const issueList = issues.length ? h('ul', { class: 'problems' }, issues.slice(0, 8).map(i => h('li', { class: 'error' }, `${i.path.replace(/^conditions\.?/, '') || 'conditions'}: ${tr(i.message)}`))) : null;
  const conditionsBody = raw
    ? jsonArea(isObject(c.conditions) ? c.conditions : undefined, v => edit(j => {
      const cc = (j.criteria as JsonObject)[name];
      if (isObject(cc)) setOrDelete(cc, 'conditions', isObject(v) ? v : undefined);
    }, 'inspector', 'raw|' + name), { rows: 8 })
    : conditionsForm(trigger, fields, ctx);
  const groups = requirementsOf(json);
  const member = groups.map((g, i) => (g.includes(name) ? i + 1 : 0)).filter(Boolean);
  return [
    heading(name, tr(L('advancement.criterion'))),
    section('criterion', tr(L('advancement.criterion')),
      row(t('advancement.criterionName'), nameInput, undefined, nameProblem),
      row(t('advancement.trigger'), triggerInput),
      def ? h('div', { class: 'doc' }, tr(def.doc)) : null,
      h('div', { class: 'note' }, member.length
        ? t('advancement.linkedTo', member.join(', '))
        : tr(L('advancement.notLinkedToA')))),
    h('div', { class: 'section' }, h('h3', { class: 'withtool' }, h('span', {}, t('advancement.conditions')), toggleRaw), issueList, conditionsBody),
  ].filter((x): x is NonNullable<typeof x> => !!x);
}

/** The form of the conditions of a trigger, from the definitions of the game; Korean notes where this extension has them. */
function conditionsForm(trigger: string, fields: ReturnType<typeof fieldsFor>, ctx: FormContext): HTMLElement {
  const version = store.version.version;
  const s = triggerConditions(trigger, version);
  if (!s) return render({ k: 'json' }, ['conditions'], ctx);
  const r = resolve(s, version);
  if (r.k === 'struct' && !r.fields.length) return h('div', { class: 'note' }, tr(L('advancement.thisTriggerHasNo')));
  const withNotes: S = r.k === 'struct'
    ? { k: 'struct', fields: r.fields.map(f => ({ ...f, doc: fields.find(x => x.key === f.key)?.doc ?? f.doc })) }
    : r;
  return render(withNotes, ['conditions'], ctx);
}

// ---------- requirements ----------

function groupForm(json: JsonObject, index: number): Node[] {
  const groups = requirementsOf(json);
  const g = groups[index] ?? [];
  const names = criteriaNames(json);
  const toggle = (name: string, on: boolean) => edit(j => {
    const next = requirementsOf(j).map((x, i) => (i === index ? (on ? [...x, name] : x.filter(y => y !== name)) : x));
    setGroups(j, next);
  }, 'other');
  return [
    heading(t('advancement.requirementN', index + 1), g.length > 1 ? tr(L('advancement.oneOfTheseOR')) : tr(L('advancement.thisCriterionIsNeeded'))),
    section('group', tr(L('advancement.criteriaInIt')),
      ...names.map(name => check(name, g.includes(name), on => toggle(name, on))),
      h('div', { class: 'note' }, tr(L('advancement.youCanAlsoDrag')))),
  ];
}

// ---------- rewards ----------

function rewardsForm(json: JsonObject): Node[] {
  const rewards = isObject(json.rewards) ? json.rewards : {};
  const set = (key: string, v: Json | undefined) => edit(j => {
    const r = isObject(j.rewards) ? j.rewards : {};
    setOrDelete(r, key, Array.isArray(v) && !v.length ? undefined : v);
    j.rewards = r;
  }, 'inspector', 'reward|' + key);
  const list = (v: Json | undefined) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : typeof v === 'string' ? [v] : []);
  return [heading(t('advancement.rewards')), section('rewards', t('advancement.rewards'),
    row(t('advancement.experience'), input(typeof rewards.experience === 'number' ? String(rewards.experience) : '', v => { const n = Number(v); set('experience', v.trim() === '' || !Number.isInteger(n) ? undefined : n); }, { type: 'number' })),
    row(t('advancement.recipes'), idList(list(rewards.recipes), 'recipe', v => set('recipes', v), ['rewards', 'recipes'])),
    row(t('advancement.loot'), idList(list(rewards.loot), 'loot_table', v => set('loot', v), ['rewards', 'loot'])),
    row(t('advancement.function'), input(typeof rewards.function === 'string' ? rewards.function : '', v => set('function', v.trim() || undefined), { list: datalist('function', store.registries.function ?? []), mono: true, placeholder: 'namespace:reward' })),
    h('div', { class: 'note' }, tr(L('advancement.orderExperienceLootRecipes'))),
  )];
}

