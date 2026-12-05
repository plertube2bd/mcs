import * as vscode from 'vscode';
import fs from 'node:fs';
import { complete, type CompletionData } from './complete.ts';
import type { Completions, Question } from './completions.ts';
import type { ProjectIndex } from './projectIndex.ts';
import type { Definitions } from './schema.ts';
import type { SpriteList } from './protocol.ts';

/** Answers what can be written in a field, from the extension's own data and the project's files. */
export class Completer implements vscode.Disposable {
  private lang?: string[];

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly sprites: (version: string) => Promise<SpriteList>,
    private readonly project: ProjectIndex,
  ) {}

  dispose() {}

  async complete(question: Question, definitions: Definitions): Promise<Completions> {
    const data: CompletionData = {
      version: definitions.version,
      commands: definitions.commands,
      ids: definitions.ids ?? {},
      entityTypes: definitions.entityTypes ?? [],
      nbt: definitions.nbt,
      lang: question.context.type === 'ids' && question.context.list === 'translation' ? this.translationKeys() : [],
      sprites: question.context.type === 'sprite' || (question.context.type === 'ids' && question.context.list === 'atlas') ? (await this.sprites(definitions.version)).atlases : [],
      project: await this.project.facts(),
    };
    return { items: complete(question.context, question.text, question.cursor, data) };
  }

  private translationKeys(): string[] {
    if (!this.lang) {
      try {
        this.lang = JSON.parse(fs.readFileSync(vscode.Uri.joinPath(this.extensionUri, 'definitions', 'lang', 'en_us.json').fsPath, 'utf8'));
      } catch (e) {
        console.error(e);
      }
    }
    return this.lang ?? [];
  }
}
