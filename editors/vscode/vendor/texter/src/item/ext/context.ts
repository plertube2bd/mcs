// Loads data, detects versions and analyses documents.
import { setTexts, tr } from '../core/i18n.ts';
import { joinNames, packFileIds, projectNames } from '../../projectLists.ts';
import { withExtraRegistries } from '../../extraRegistries.ts';
import type { ProjectIndex } from '../../text/projectIndex.ts';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { GameData, short, versionForFormat, type RawData, type WorkspaceIds } from '../core/data.ts';
import { Engine, type Issue } from '../core/engine.ts';
import { locateFunction, locateJson, type Located, type Target } from '../core/locate.ts';
import { validateComponents, type Context } from '../core/rules.ts';
import { nodeAt } from '../core/value.ts';
import { onDidChangeLanguage, textsFor } from '../../lang.ts';
import { spriteName } from './spriteName.ts';
import * as mcs from '../../../../../src/mcsView.ts';
import { affectsItems, itemSetting } from './settings.ts';

/** The texts of the item component editor in the language set, for the extension. */
export function useLanguage() {
	const t = textsFor('component.');
	setTexts(t.lang, t.own, t.english);
}

export interface Analysis { version: string; engine: Engine; located: Located; issues: { target: Target; issue: Issue; start: number; end: number }[] }

const LEGACY_FOLDERS: Record<string, string> = { recipes: 'recipe', loot_tables: 'loot_table', advancements: 'advancement', predicates: 'predicate', item_modifiers: 'item_modifier', items: 'item', blocks: 'block', entity_types: 'entity_type', fluids: 'fluid', game_events: 'game_event' };

export class Workbench {
	readonly raw: RawData;
	private engines = new Map<string, Engine>();
	private packs = new Map<string, any>();
	private cache = new Map<string, { docVersion: number; game: string; result: Analysis }>();
	workspaceIds: WorkspaceIds = {};
	readonly onDidChange: vscode.Event<void>;
	private changed = new vscode.EventEmitter<void>();

	constructor(readonly ctx: vscode.ExtensionContext, private readonly project?: ProjectIndex) {
		// The language of Datapack EditER (`mcsTexter.language`), with its texts from lang/.
		useLanguage();
		const load = (n: string) => JSON.parse(fs.readFileSync(path.join(ctx.extensionPath, 'data', 'item', `${n}.json`), 'utf8'));
		this.raw = { schema: load('schema'), registries: load('registries'), items: load('items'), blocks: load('blocks') };
		// Biomes, structures, types of conditions, … that the item data has not.
		try { this.raw.registries.reg = withExtraRegistries(this.raw.registries.reg, JSON.parse(fs.readFileSync(path.join(ctx.extensionPath, 'data', 'enchantment', 'registries.json'), 'utf8')).reg); } catch { /* without them */ }
		this.onDidChange = this.changed.event;
		ctx.subscriptions.push(this.changed);

		const meta = vscode.workspace.createFileSystemWatcher('**/pack.mcmeta');
		const reset = () => { this.packs.clear(); this.refresh(); };
		meta.onDidChange(reset); meta.onDidCreate(reset); meta.onDidDelete(reset);
		const files = vscode.workspace.createFileSystemWatcher('**/{data,assets}/**/*.{json,png}', false, true, false);
		let timer: NodeJS.Timeout | undefined;
		const rescan = () => { clearTimeout(timer); timer = setTimeout(() => void this.scan(), 1000); };
		files.onDidCreate(rescan); files.onDidDelete(rescan);
		ctx.subscriptions.push(meta, files, { dispose: () => clearTimeout(timer) }, vscode.workspace.onDidChangeConfiguration((e) => { if (affectsItems(e)) this.refresh(); }),
			onDidChangeLanguage(() => { useLanguage(); this.refresh(); }));
		// Names in the functions (scoreboards, storages, …) are suggested too.
		if (project) ctx.subscriptions.push(project.onDidChange(rescan));
		void this.scan();
	}

	refresh() {
		this.cache.clear();
		this.changed.fire();
	}

	engine(version: string): Engine {
		let e = this.engines.get(version);
		if (!e) {
			e = new Engine(new GameData(this.raw, version));
			e.data.workspace = this.workspaceIds;
			this.engines.set(version, e);
		}
		return e;
	}
	known = (id: string) => short(id.replace(/^!/, '')) in this.raw.schema.disp['minecraft:data_component'];

	supports(doc: vscode.TextDocument): 'json' | 'mcfunction' | undefined {
		if (doc.languageId === 'mcfunction' || doc.uri.path.endsWith('.mcfunction') || mcs.isMcs(doc.uri)) return 'mcfunction';
		if ((doc.languageId === 'json' || doc.languageId === 'jsonc') && (doc.isUntitled || /\/data\/[^/]+\/.+\.json$/.test(doc.uri.path))) return 'json';
		return undefined;
	}

	// ---- version ------------------------------------------------------------------------------

	/** Version and where it comes from. */
	version(uri?: vscode.Uri): { version: string; source: string } {
		const conf = itemSetting('version', 'auto', uri);
		if (this.raw.registries.versions.some((v) => v.id === conf)) return { version: conf, source: tr('component.setting') };
		const project = uri && mcs.projectVersion(uri);
		if (project) {
			const v = project.localeCompare('1.20.5', 'en', { numeric: true }) < 0 ? '1.20.5' : project;
			if (this.raw.registries.versions.some((x) => x.id === v)) return { version: v, source: 'mcs.json' };
		}
		const start = uri?.scheme === 'file' ? path.dirname(uri.fsPath) : vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
		for (let dir = start; dir; ) {
			const pack = this.pack(dir);
			if (pack) {
				const f = this.packFormat(pack, dir, uri);
				if (f) return { version: versionForFormat(this.raw, f[0], f[1]), source: `pack.mcmeta (${f.join('.')})` };
				break;
			}
			const up = path.dirname(dir);
			if (up === dir) break;
			dir = up;
		}
		return { version: GameData.latest(this.raw), source: tr('component.default') };
	}
	private pack(dir: string): any {
		if (!this.packs.has(dir)) {
			let v: any;
			try { v = JSON.parse(fs.readFileSync(path.join(dir, 'pack.mcmeta'), 'utf8').replace(/^﻿/, '')); } catch { /* none, or being edited */ }
			this.packs.set(dir, v);
		}
		return this.packs.get(dir);
	}
	private packFormat(meta: any, dir: string, uri?: vscode.Uri): [number, number] | undefined {
		const pick = (o: any): [number, number] | undefined => {
			const pair = (x: any): [number, number] | undefined => (typeof x === 'number' ? [x, 0] : Array.isArray(x) && typeof x[0] === 'number' ? [x[0], x[1] ?? 0] : undefined);
			const s = o?.supported_formats ?? o?.formats;
			return pair(o?.max_format) ?? (typeof s === 'number' ? [s, 0] : Array.isArray(s) ? [s[1] ?? s[0], 0] : s && typeof s.max_inclusive === 'number' ? [s.max_inclusive, 0] : undefined) ?? pair(o?.pack_format);
		};
		const rel = uri?.scheme === 'file' ? path.relative(dir, uri.fsPath).split(path.sep)[0] : undefined;
		const overlay = Array.isArray(meta?.overlays?.entries) ? meta.overlays.entries.find((e: any) => e?.directory === rel) : undefined;
		return (overlay && pick(overlay)) ?? pick(meta?.pack);
	}

	// ---- analysis -----------------------------------------------------------------------------

	locate(doc: vscode.TextDocument): Located {
		return this.analyse(doc)?.located ?? { targets: [], errors: [] };
	}
	analyse(doc: vscode.TextDocument): Analysis | undefined {
		const kind = this.supports(doc);
		if (!kind) return undefined;
		const { version } = this.version(doc.uri);
		const key = doc.uri.toString();
		const hit = this.cache.get(key);
		if (hit && hit.docVersion === doc.version && hit.game === version) return hit.result;
		const text = mcs.text(doc);
		const engine = this.engine(version);
		const located: Located = text.length > 4_000_000 ? { targets: [], errors: [] } : kind === 'json' ? locateJson(text, this.known) : locateFunction(text, this.known);
		const issues: Analysis['issues'] = [];
		for (const target of located.targets) {
			if (!target.entries.length) continue;
			for (const issue of validateComponents(engine, context(target))) issues.push({ target, issue, ...issueRange(target, issue) });
		}
		const result: Analysis = { version, engine, located, issues };
		this.cache.set(key, { docVersion: doc.version, game: version, result });
		return result;
	}
	forget(doc: vscode.TextDocument) { this.cache.delete(doc.uri.toString()); }

	// ---- ids defined by the workspace ---------------------------------------------------------

	async scan() {
		const ids: Record<string, Set<string>> = {};
		const add = (reg: string, ns: string, p: string) => (ids[reg] ??= new Set()).add(`${ns}:${p}`);
		const regs = Object.keys(this.raw.registries.reg).filter((r) => r.includes('/') && !r.startsWith('tag/'));
		try {
			for (const uri of await vscode.workspace.findFiles('**/{data,assets}/*/**/*.{json,png,ogg}', '**/node_modules/**', 30000)) {
				const m = /\/(data|assets)\/([a-z0-9_.-]+)\/([^/]+)\/(.+)\.(json|png|ogg)$/.exec(uri.path);
				if (!m) {
					const s = /\/assets\/([a-z0-9_.-]+)\/sounds\.json$/.exec(uri.path);
					if (s && uri.scheme === 'file') {
						try { for (const k of Object.keys(JSON.parse(fs.readFileSync(uri.fsPath, 'utf8')))) add('weighed_sound_event', s[1], k); } catch { /* invalid sounds.json */ }
					}
					continue;
				}
				let [, side, ns, folder, rest] = m;
				if (side === 'assets') {
					const reg = { items: 'item_definition', equipment: 'equipment', models: 'model', textures: 'texture', font: 'font', sounds: 'sound' }[folder];
					if (reg) add(reg, ns, rest);
					const sprite = folder === 'textures' ? spriteName(rest) : undefined;
					if (sprite) add('sprite', ns, sprite);
					continue;
				}
				let prefix = '';
				if (folder === 'tags') {
					prefix = 'tag/';
					const i = rest.indexOf('/');
					if (i < 0) continue;
					folder = rest.slice(0, i);
					rest = rest.slice(i + 1);
				}
				const nested = regs.find((r) => `${folder}/${rest}`.startsWith(r + '/'));
				if (nested) add(prefix + nested, ns, `${folder}/${rest}`.slice(nested.length + 1));
				else add(prefix + (LEGACY_FOLDERS[folder] ?? folder), ns, rest);
			}
		} catch { /* no workspace */ }
		const names = this.project ? await projectNames(this.project).catch(() => ({})) : {}, files = await (this.project ? this.project.fileIds() : packFileIds());
		this.workspaceIds = joinNames(Object.fromEntries(Object.entries(ids).map(([k, v]) => [k, [...v].sort()])), files, names);
		for (const e of this.engines.values()) e.data.workspace = this.workspaceIds;
		this.refresh();
	}
}

export const context = (t: Target): Context => ({ components: t.components, itemId: t.itemId, count: t.kind === 'command' ? undefined : t.count, predicate: t.predicate });

/** Source range an issue should be shown at. */
export function issueRange(t: Target, issue: Issue): { start: number; end: number } {
	const entry = [...t.entries].reverse().find((e) => e.key === issue.path[0]);
	if (!entry) return { start: t.start, end: t.end };
	if (!entry.value) return { start: entry.keyStart, end: entry.keyEnd };
	const { node, prop } = nodeAt(entry.value, issue.path.slice(1));
	if (issue.path.length === 1 && (issue.onKey || issue.code === 'missing')) return { start: entry.keyStart, end: entry.keyEnd };
	if (prop && (issue.onKey || issue.code === 'missing')) return { start: prop.keyStart, end: prop.keyEnd };
	if (node.kind === 'object' || node.kind === 'list') return issue.code === 'missing' ? { start: node.start, end: node.start + 1 } : { start: node.start, end: node.end };
	return { start: node.start, end: Math.max(node.end, node.start + 1) };
}
