/** The page of Dimension TypER: the presets at the top, the tabs at the left, their values, and the picture at the right. */
import { tr } from '../../item/core/i18n.ts';
import { short } from '../../item/core/data.ts';
import { rangeText, type Field, type Issue, type Resolved } from '../../item/core/engine.ts';
import { clone, isObj, type Path, type Val } from '../../item/core/value.ts';
import { h, rich } from '../../item/webview/dom.ts';
import { form } from '../../item/webview/form.ts';
import PRESETS from '../../../data/world/dimensions.json';
import { icon } from '../webview/icons.ts';
import { named, worldPage, type Shell } from '../webview/shell.ts';
import { presetPicker } from '../webview/presetPick.ts';
import { preset, type Presets } from '../presets.ts';
import { attributeCards, unfold } from '../webview/attributes.ts';
import { problemsOf, TABS, tabOf, type Tab } from './core.ts';
import { picture } from './picture.ts';

type Struct = Extract<Resolved, { kind: 'struct' }>;
const presets = PRESETS as unknown as Presets;
let tab: Tab = 'geometry';

const fieldName = (key: string) => named('dimension.field.', key);
const pathOf = (p: Path) => JSON.stringify(p);

const side = h('div', { class: 'picture-side' });
let page: Shell;
const picker = presetPicker({ files: () => presets, version: () => page.version, json: () => page.draft, choose: (json) => page.change(json), label: (n) => named('dimension.preset.', n) });

function draw(shell: Shell, body: HTMLElement) {
  const { draft, engine } = shell, root = engine.resolve(shell.root(), draft) as Struct;
  const fields = (t: Tab) => TABS[t].map((key) => root.fields.find((f) => f.key === key)).filter((f): f is Field => !!f);
  const tabs = (Object.keys(TABS) as Tab[]).filter((t) => fields(t).length);
  if (!tabs.includes(tab)) tab = tabs[0];

  page = shell;
  picker.show();

  const previousValues = body.querySelector<HTMLElement>('.values');
  const sameTab = previousValues?.dataset.tab === tab;
  const valuesScroll = sameTab ? previousValues.scrollTop : 0;
  const cardsScroll = sameTab ? previousValues.querySelector('.attribute-cards')?.scrollTop ?? 0 : 0;
  const listScroll = previousValues?.querySelector('#side-list')?.scrollTop ?? 0;
  const bodyScroll = sameTab ? body.scrollTop : 0;
  const active = document.activeElement;
  const selectPath = sameTab && active instanceof HTMLSelectElement && previousValues.contains(active) ? active.dataset.path : undefined;
  const bad = (t: Tab) => shell.issues.some((i) => tabOf(String(i.path[0])) === t && i.severity === 'error');
  const nav = h('nav', { class: 'tabs-side', role: 'tablist' }, ...tabs.map((t) => {
    const count = t === 'attributes' && isObj(draft.attributes) ? Object.keys(draft.attributes).length : 0;
    const b = h('button', { type: 'button', role: 'tab', 'aria-selected': String(t === tab), class: bad(t) ? 'has-error' : '', onclick: () => { tab = t; draw(shell, body); } });
    b.append(icon(t), h('span', {}, named('dimension.tab.', t)), ...(count ? [h('small', {}, `(${count})`)] : []));
    return b;
  }));
  const values = h('section', { class: `values${tab === 'attributes' ? ' wide' : ''}`, 'data-tab': tab }, h('h2', {}, tab === 'geometry' ? tr('dimension.geometry') : named('dimension.tab.', tab)),
    ...(tab === 'attributes' ? attributeCards(shell, fields('attributes')[0], Object.keys(presets).map((n) => preset(presets, n, shell.version)), () => redraw(shell)) : fields(tab).map((f) => field(shell, f))));
  side.replaceChildren(picture(draft));
  body.className = 'dimension';
  body.replaceChildren(picker.el, nav, values, side);
  if (selectPath !== undefined) {
    const select = [...values.querySelectorAll('select[data-path]')].find((control) => control.getAttribute('data-path') === selectPath);
    if (select instanceof HTMLSelectElement) select.focus({ preventScroll: true });
  }
  values.scrollTop = valuesScroll;
  const cards = values.querySelector('.attribute-cards');
  if (cards) cards.scrollTop = cardsScroll;
  const list = values.querySelector('#side-list');
  if (list) list.scrollTop = listScroll;
  if (sameTab) body.scrollTop = bodyScroll;
}

/** A value with its name above it, as in the settings of an app; the key and what it does are said under the mouse. */
function field(shell: Shell, f: Field): HTMLElement {
  const p: Path = [f.key], has = Object.hasOwn(shell.draft, f.key), value = shell.draft[f.key], r = shell.engine.resolve(f.type, value);
  const about = [f.key, f.desc, r.kind === 'number' && r.range ? rangeText(r.range) : undefined].filter(Boolean).join('\n\n');
  const problem = h('div', { class: 'field-problem', 'data-problem': pathOf(p) });
  if (r.kind === 'bool') {
    // One that is not there is off; off again, it goes.
    const box = h('input', { type: 'checkbox', checked: value === true, 'data-path': pathOf(p), onchange: () => shell.set(p, box.checked ? true : f.optional ? undefined : false) });
    return h('div', { class: 'dim-field field-of' }, h('label', { class: 'round-check', title: about }, box, fieldName(f.key)), problem);
  }
  const head = h('div', { class: 'dim-label', title: about }, h('span', {}, fieldName(f.key)), h('code', {}, f.key),
    f.optional && has && r.kind !== 'enum' ? h('button', { type: 'button', class: 'icon danger', title: tr('component.removeValue', f.key), onclick: () => shell.set(p, undefined) }, '✕') : undefined);
  let control: HTMLElement;
  if (r.kind === 'enum' && f.optional) {
    const pick = h('select', { 'data-path': pathOf(p), onchange: () => shell.set(p, pick.value || undefined) }, h('option', { value: '' }, tr('dimension.default')), ...r.values.map((v) => h('option', { value: String(v.value) }, String(v.value))));
    pick.value = typeof value === 'string' ? short(value) : '';
    control = pick;
  } else control = has ? form(shell.host, f.type, p) : h('button', { type: 'button', class: 'unset', 'data-path': pathOf(p), onclick: () => shell.set(p, start(shell, f)) }, '+ ' + tr('dimension.add'));
  return h('div', { class: `dim-field field-of${has || f.optional ? '' : ' missing'}` }, head, control, problem);
}
/** What a value starts as: that of the first dimension of the game that has it. */
function start(shell: Shell, f: Field): Val {
  for (const name of Object.keys(presets)) { const v = preset(presets, name, shell.version)?.[f.key]; if (v !== undefined) return clone(v); }
  return shell.engine.generate(f.type);
}

// ---- the page ------------------------------------------------------------------------------------------------

const redraw = (shell: Shell) => draw(shell, document.getElementById('body')!);

/** Below a value what is wrong with it. */
function showProblems(shell: Shell) {
  for (const el of document.querySelectorAll<HTMLElement>('[data-problem]')) {
    const own = shell.issues.filter((i) => i.path.length && pathOf(i.path.slice(0, 1)) === el.dataset.problem);
    el.replaceChildren(...own.slice(0, 3).map((i) => h('div', { class: `issue sev-${i.severity}` }, h('span', { class: 'sev-icon' }, i.severity === 'error' ? '✖' : '▲'), h('span', { class: 'grow' }, ...rich(i.message)))));
  }
}

worldPage({
  resource: 'dimension_type',
  start: (shell) => preset(presets, 'overworld', shell.version)!,
  draw: (shell, body) => { draw(shell, body); showProblems(shell); },
  // The forms stay as they are while something is typed: only the picture, the preset and the problems follow.
  follow(shell) {
    side.replaceChildren(picture(shell.draft));
    showProblems(shell);
    page = shell;
    picker.show();
  },
  problems: ({ draft }) => problemsOf(draft).map((p): Issue => ({ path: p.path, severity: 'error', code: p.kind, message: p.kind === 'top' ? tr('dimension.tooHigh', p.max) : tr('dimension.logicalTooHigh', p.max) })),
  reveal: (path) => { tab = tabOf(String(path[0])); if (path[0] === 'attributes' && path[1] !== undefined) unfold(String(path[1])); },
});
