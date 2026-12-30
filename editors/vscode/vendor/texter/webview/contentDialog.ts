import { fieldsOf, KINDS, kindMissing, writeContent, type Field, type Kind, type Values } from '../src/text/contents.ts';
import { commandFor } from '../src/text/completions.ts';
import { openDialog, reject } from './dialog.ts';
import { el } from './dom.ts';
import { scoreLists } from './scoreLists.ts';
import { spritePicker } from './spritePicker.ts';
import { knows } from './sprites.ts';
import { S } from './strings.ts';
import { suggest } from './suggest.ts';
import { currentVersion } from './version.ts';

export interface DialogRequest {
  kind: Kind;
  /** Offered for the Keybind content. */
  keybinds: string[];
  /** Present when changing an existing component. */
  existing?: { source: string; values: Values };
  /** It was of another kind; what it had is not carried over. */
  converted?: boolean;
  onDone(source: string): void;
  onRemove?(): void;
  onClose(): void;
}

export function openContentDialog(request: DialogRequest) {
  const { kind, existing } = request;
  const form = fieldsOf(kind, currentVersion());
  const inputs = new Map<string, HTMLInputElement | HTMLTextAreaElement>();
  const hint = (f: Field) =>
    f.type === 'list' ? S.listHint : f.type === 'component' ? S.componentHint : '';
  const control = (f: Field, value: string | boolean | undefined) => {
    if (f.type === 'bool') return el('input', { type: 'checkbox', checked: value ?? f.default!, title: hint(f) });
    const common = { title: hint(f), required: !!f.required, spellcheck: false, placeholder: f.placeholder ?? '', value: value ?? '' };
    if (f.type === 'list') return el('textarea', { ...common, rows: 3 });
    return el('input', { ...common, type: 'text' });
  };
  const rows = form.map(field => {
    const input = control(field, existing?.values[field.name]);
    inputs.set(field.name, input);
    input.addEventListener('input', () => { for (const i of inputs.values()) i.setCustomValidity(''); });
    const label = S.fields[field.label];
    return field.type === 'bool'
      ? el('label', { className: 'check' }, input, label)
      : el('label', {}, el('span', {}, label, ...(field.required ? [el('b', { title: S.required }, ' *')] : [])), input);
  });

  const sprites = kind === 'Atlas' ? spriteModes(inputs, rows, !!existing) : undefined;
  /** What a field is completed as. */
  function around(name: string) {
    const values = Object.fromEntries([...inputs].map(([n, i]) => [n, i.value]));
    return commandFor(kind, form.find(f => f.name === name)!, values);
  }
  const scores = kind === 'Score' ? scoreLists(inputs.get('score.name') as HTMLInputElement, inputs.get('score.objective') as HTMLInputElement, rows, around) : undefined;
  const suggests = scores ? [] : form.filter(f => f.type === 'string' || f.type === 'component').map(f => suggest(inputs.get(f.name) as HTMLInputElement,
    f.name === 'keybind' ? { always: () => request.keybinds, list: true } : { around: () => around(f.name) }));
  // An existing one can become another kind; what both have is kept.
  const kindSelect = existing ? el('select', { className: 'kindselect', 'aria-label': S.contentKind, title: S.contentKind, onchange: () => convert(kindSelect!.value as Kind) },
    ...(Object.keys(KINDS) as Kind[]).map(k => {
      const since = kindMissing(k, currentVersion());
      return el('option', { value: k, selected: k === kind, disabled: !!since && k !== kind }, since ? `${k} (${S.needsVersion.replace('{0}', since)})` : k);
    })) : undefined;
  let converting = false;
  function convert(to: Kind) {
    const values: Values = {};
    for (const [name, input] of inputs) values[name] = input.type === 'checkbox' ? (input as HTMLInputElement).checked : input.value;
    converting = true;
    dialog.close();
    openContentDialog({ ...request, kind: to, converted: true, existing: { source: '', values: carry(values, kind, to) } });
  }
  const dialog = openDialog({
    title: kind,
    titleControl: kindSelect,
    body: [...((sprites ?? scores)?.body ?? rows), ...suggests.flatMap(s => [...s.list, s.popup])],
    submitLabel: existing ? S.apply : S.insert,
    onRemove: request.onRemove,
    onClose: () => {
      (sprites ?? scores)?.destroy();
      for (const s of suggests) s.destroy();
      // The dialog of the other kind takes over.
      if (!converting) request.onClose();
    },
    onSubmit: () => {
      const values: Values = {};
      for (const [name, input] of inputs) values[name] = input.type === 'checkbox' ? (input as HTMLInputElement).checked : input.value;
      // Typed spaces around an identifier are never meant.
      for (const f of form) if (f.required) values[f.name] = String(values[f.name]).trim();
      const empty = form.find(f => f.required && values[f.name] === '');
      if (empty && sprites?.choosing()) {
        sprites.missing();
        return false;
      }
      if (empty) {
        reject(inputs.get(empty.name)!, S.required);
        return false;
      }
      // Converted, nothing of the old kind may stay behind.
      request.onDone(writeContent(kind, values, request.converted ? undefined : existing?.source, currentVersion()));
      return true;
    },
  });
  sprites?.focus();
}

/** The Atlas form: a list to choose from, or fields to write in. Both fill the same inputs. */
function spriteModes(inputs: Map<string, HTMLInputElement | HTMLTextAreaElement>, rows: HTMLElement[], editing: boolean) {
  const sprite = inputs.get('sprite')!, atlas = inputs.get('atlas')!;
  const [spriteRow, atlasRow, ...others] = rows;
  const problem = el('p', { className: 'problem', role: 'alert', hidden: true }, S.chooseSprite);
  let choosing = true;
  let touched = false;
  const picker = spritePicker({ sprite: sprite.value, atlas: atlas.value }, (picked, done) => {
    sprite.value = picked.sprite;
    atlas.value = picked.atlas;
    touched = true;
    problem.hidden = true;
    if (done) sprite.form!.requestSubmit();
  }, () => {
    // A sprite of a resource pack that is not open is not in the list, so it has to be written.
    if (editing && !touched && !knows({ sprite: sprite.value, atlas: atlas.value })) show(false);
  });
  const fields = el('div', { className: 'fields' }, spriteRow, atlasRow);
  const mode = (label: string, list: boolean) => el('button', { type: 'button', className: 'mode', onclick: () => { touched = true; show(list); } }, label);
  const fromList = mode(S.chooseFromList, true), written = mode(S.writeSprite, false);
  function show(list: boolean) {
    choosing = list;
    picker.dom.hidden = !list;
    fields.hidden = list;
    problem.hidden = true;
    // Fields that cannot be seen must not be checked by the browser.
    sprite.required = !list;
    fromList.setAttribute('aria-pressed', String(list));
    written.setAttribute('aria-pressed', String(!list));
    if (picker.dom.isConnected) (list ? picker : sprite).focus();
  }
  show(true);
  return {
    body: [el('div', { className: 'modes', role: 'group' }, fromList, written), picker.dom, fields, problem, ...others],
    focus: () => (choosing ? picker : sprite).focus(),
    choosing: () => choosing,
    missing: () => { problem.hidden = false; },
    destroy: () => picker.destroy(),
  };
}

/** Fields that mean the same in another kind: a target, an NBT path, the options of NBT, a fallback. */
const SAME: string[][] = [['score.name', 'selector', 'entity'], ['nbt'], ['interpret'], ['plain'], ['separator'], ['fallback']];

function carry(values: Values, from: Kind, to: Kind): Values {
  const out: Values = {};
  for (const field of KINDS[to]) {
    const group = SAME.find(g => g.includes(field.name)) ?? [field.name];
    const source = KINDS[from].find(f => group.includes(f.name) && values[f.name] !== undefined && values[f.name] !== '');
    if (source && typeof values[source.name] === (field.type === 'bool' ? 'boolean' : 'string')) out[field.name] = values[source.name];
  }
  return out;
}
