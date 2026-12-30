// The commands that clicks of a dialog run, looked at as the game would.
import type { Issue } from '../item/core/engine.ts';
import { short } from '../item/core/data.ts';
import { items, isObj, type Path, type Val } from '../item/core/value.ts';
import { t } from '../lang.ts';
import { commandProblem, type CommandProblem } from '../text/commandCheck.ts';
import type { Schema } from '../text/schema.ts';

function message(p: CommandProblem): string {
  switch (p.kind) {
    case 'empty': return t('dialog.commandEmpty');
    case 'unknown': return t('dialog.commandUnknown', p.word);
    case 'incomplete': return t('dialog.commandIncomplete', p.expected);
    case 'argument': return t('dialog.commandArgument', p.word, p.expected);
    case 'syntax': return t('dialog.commandSyntax', p.word);
    case 'id': return t('dialog.commandId', p.word);
    case 'extra': return t('dialog.commandExtra', p.word);
    case 'signed': return t('dialog.commandSigned', p.word);
  }
}

/** The commands of buttons, and those of clicks on texts. */
export function commandIssues(v: Val | undefined, schema: Schema, say = message, path: Path = []): Issue[] {
  const list = items(v);
  if (list) return list.flatMap((x, i) => commandIssues(x, schema, say, [...path, i]));
  if (!isObj(v)) return [];
  const type = typeof v.type === 'string' ? short(v.type) : v.action;
  const key = type === 'run_command' ? 'command' : type === 'dynamic/run_command' ? 'template' : undefined;
  const text = key ? v[key] : undefined;
  const found = typeof text === 'string' ? commandProblem(text, schema, true) : undefined;
  return [
    ...(found ? [{ path: [...path, key!], severity: found.kind === 'signed' ? 'warning' as const : 'error' as const, code: 'command', message: say(found) }] : []),
    ...Object.entries(v).flatMap(([k, x]) => commandIssues(x, schema, say, [...path, k])),
  ];
}
