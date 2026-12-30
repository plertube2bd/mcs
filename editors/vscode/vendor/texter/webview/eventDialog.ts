import { eventChoices, eventCommandFor } from '../src/text/completions.ts';
import { actionsOf, checkEvent, EVENTS, readEvent, writeEvent, type EventKind, type EventValues } from '../src/text/events.ts';
import { isId } from '../src/erLinks.ts';
import { vscode } from './host.ts';
import { openDialog, reject } from './dialog.ts';
import { el } from './dom.ts';
import type { Environment } from './formatting.ts';
import { miniEditor, type MiniEditor } from './miniEditor.ts';
import { S } from './strings.ts';
import { suggest, type Suggest } from './suggest.ts';
import { currentVersion, has } from './version.ts';

export interface EventRequest {
  kind: EventKind;
  /** The event to change, if there is one. */
  source?: string;
  environment: Environment;
  onDone(source: string): void;
  onRemove?(): void;
  onClose(): void;
}

export function openEventDialog(request: EventRequest) {
  const { kind, source } = request;
  const existing = source === undefined ? undefined : readEvent(kind, source);
  const actions = actionsOf(kind, currentVersion());
  // Of another version, but it is there.
  if (existing && !actions.includes(existing.action)) actions.push(existing.action);
  /** What was entered for each action, so that looking at another one loses nothing. */
  const entered = new Map<string, EventValues>();
  if (existing) entered.set(existing.action, existing.values);

  let inputs = new Map<string, HTMLInputElement>();
  let editors = new Map<string, MiniEditor>();
  let suggests: Suggest[] = [];
  const area = el('div', { className: 'fields' });
  /** Since 26.3, a sign runs these only when it allows them; said wherever text may end up on one. */
  const signNote = el('p', { className: 'note signnote', hidden: true });
  const showSignNote = () => {
    const needed = kind === 'click' && has('signPermission') && ['run_command', 'show_dialog', 'custom'].includes(select.value);
    signNote.hidden = !needed;
    signNote.classList.toggle('warning', !!request.environment.onSign?.());
    signNote.textContent = request.environment.onSign?.() ? S.signNoteHere : S.signNote;
  };
  const problem = el('p', { className: 'problem', role: 'alert', hidden: true });
  const select = el('select', { onchange: () => { keep(); build(); showSignNote(); } },
    ...actions.map(a => el('option', { value: a, selected: a === existing?.action }, S.actions[a])));
  let action = existing?.action ?? actions[0];

  const read = (): EventValues => ({
    ...Object.fromEntries([...inputs].map(([name, i]) => [name, i.value])),
    ...Object.fromEntries([...editors].map(([name, e]) => [name, e.value()])),
  });
  const discard = () => {
    for (const e of editors.values()) e.destroy();
    for (const s of suggests) s.destroy();
    suggests = [];
  };
  function keep() {
    entered.set(action, read());
    action = select.value;
  }
  function build() {
    discard();
    inputs = new Map();
    editors = new Map();
    problem.hidden = true;
    const values = entered.get(action) ?? {};
    area.replaceChildren(...EVENTS[kind][action].map(field => {
      const label = S.eventFields[field.label];
      const heading = el('span', {}, label, ...(field.required ? [el('b', { title: S.required }, ' *')] : []));
      if (field.type === 'text') {
        const editor = miniEditor(values[field.name] ?? '', label, request.environment, () => { problem.hidden = true; });
        editors.set(field.name, editor);
        return el('div', { className: 'field' }, heading, editor.dom);
      }
      const input = el('input', { type: 'text', spellcheck: false, placeholder: field.placeholder ?? '', value: values[field.name] ?? '' });
      input.addEventListener('input', () => {
        input.setCustomValidity('');
        problem.hidden = true;
      });
      inputs.set(field.name, input);
      const fieldAction = action;
      const around = () => eventCommandFor(fieldAction, field.name);
      const choices = eventChoices(fieldAction, field.name);
      if (around() || choices.length) suggests.push(suggest(input, { around, always: () => choices }));
      const line = el('label', {}, heading, input);
      if (field.label !== 'dialog') return line;
      // One that is written out here has no file.
      const open = el('button', { type: 'button', className: 'secondary to-editor', onclick: () => { const id = input.value.trim(); vscode.postMessage({ type: 'editDialog', id: id.includes(':') ? id : 'minecraft:' + id }); } }, S.editInDialogER), seen = () => { open.hidden = !isId(input.value.trim()); };
      input.addEventListener('input', seen);
      seen();
      return el('div', { className: 'field' }, line, open);
    }), ...suggests.map(s => s.popup));
  }
  build();
  showSignNote();

  openDialog({
    title: kind === 'click' ? S.clickEvent : S.hoverEvent,
    body: [el('label', {}, el('span', {}, S.action), select), signNote, area, problem],
    submitLabel: S.apply,
    onRemove: request.onRemove,
    onClose: () => {
      discard();
      request.onClose();
    },
    onSubmit: () => {
      const values = read();
      for (const field of EVENTS[kind][action]) {
        const error = checkEvent(field, values[field.name], currentVersion());
        if (!error) continue;
        const input = inputs.get(field.name);
        if (input) reject(input, S[error]);
        else {
          problem.textContent = S[error];
          problem.hidden = false;
          editors.get(field.name)!.focus();
        }
        return false;
      }
      const result = writeEvent(kind, action, values, source);
      if (request.environment.json() && !isJson(result)) {
        problem.textContent = has('snbt') ? S.notJson : S.notJsonVersion;
        problem.hidden = false;
        return false;
      }
      request.onDone(result);
      return true;
    },
  });
}

function isJson(source: string): boolean {
  try {
    JSON.parse(source);
    return true;
  } catch {
    return false;
  }
}
