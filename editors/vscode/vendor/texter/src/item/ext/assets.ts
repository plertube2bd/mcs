// The files of the game and of the resource packs of the workspace, for drawing items.
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { Jar } from '../../text/jar.ts';
import { gameFolder } from '../../text/sprites.ts';
import { ENGLISH, language } from '../../lang.ts';
import type { Assets } from '../core/look.ts';

/** What the page needs to draw a texture. */
export type { TextureData } from '../webview/protocol.ts';
import type { TextureData } from '../webview/protocol.ts';

const MOST = 4_000_000;
/** The pixels of Unifont are 8 MB of text. */
const HEX_MOST = 32_000_000;
/** Only files under `assets/`, and `data/` for the item tags of the recipe editor, with names the game allows. */
const SAFE = /^(?:assets|data)\/[a-z0-9_.-]+\/[a-z0-9_./-]+$/;
const safe = (p: string) => SAFE.test(p) && !p.split('/').includes('..');

export class GameAssets implements Assets {
	private files = new Map<string, Promise<Buffer | undefined>>();
	private textures = new Map<string, Promise<TextureData | undefined>>();
	private langs?: Promise<Record<string, string>>;

	/** installedAs: the folder of the game the jar is from, such as 26.4-rc-1 when 26.4 itself is not installed. */
	private constructor(readonly version: string, private readonly jar: Jar | undefined, private readonly roots: string[], private readonly installedAs?: string) {}

	/** For a version of the game; `installed` is false when that version is not installed. */
	static async open(version: string): Promise<GameAssets> {
		const [found, roots] = await Promise.all([openJar(version), packRoots()]);
		return new GameAssets(version, found?.jar, roots, found?.name);
	}
	get installed() { return !!this.jar; }

	/** The files of the game whose names start so, such as the item tags under data/minecraft/tags/item/. */
	names(prefix: string): string[] { return this.jar?.names(prefix) ?? []; }

	close() { void this.jar?.close(); }

	private read(p: string): Promise<Buffer | undefined> {
		if (!safe(p)) return Promise.resolve(undefined);
		let f = this.files.get(p);
		if (!f) { f = this.load(p); this.files.set(p, f); }
		return f;
	}
	private async load(p: string): Promise<Buffer | undefined> {
		// The resource packs of the workspace come first, as they would in the game. Data is the game's own.
		if (p.startsWith('assets/')) for (const root of this.roots) {
			try {
				const file = path.join(root, ...p.split('/'));
				const stat = await fs.stat(file);
				if (stat.isFile() && stat.size <= MOST) return await fs.readFile(file);
			} catch { /* not in this pack */ }
		}
		// The jar has only an empty Unifont, and the launcher the real one.
		if (p.startsWith('assets/minecraft/font/include/unifont')) {
			const file = await launcherFile(this.installedAs ?? this.version, p.slice('assets/'.length));
			if (file) try { return await fs.readFile(file); } catch { /* that of the jar */ }
		}
		try { return await this.jar?.read(p); } catch { return undefined; }
	}

	/** A file as it is, such as a structure under data/minecraft/structure/. */
	bytes(p: string): Promise<Buffer | undefined> { return this.read(p); }

	async json(p: string): Promise<any> {
		const b = await this.read(p);
		if (!b) return undefined;
		try { return JSON.parse(b.toString('utf8').replace(/^﻿/, '')); } catch { return undefined; }
	}

	texture(p: string): Promise<TextureData | undefined> {
		let t = this.textures.get(p);
		if (!t) { t = this.loadTexture(p); this.textures.set(p, t); }
		return t;
	}
	private async loadTexture(p: string): Promise<TextureData | undefined> {
		const png = await this.read(p);
		// A PNG starts with its signature and the size in its first chunk.
		if (!png || png.length < 24 || png.readUInt32BE(0) !== 0x89504e47 || png.toString('ascii', 12, 16) !== 'IHDR') return undefined;
		const w = png.readUInt32BE(16), h = png.readUInt32BE(20);
		if (!w || !h || w > 4096 || h > 8192) return undefined;
		const meta = await this.json(p + '.mcmeta');
		const scaling = meta?.gui?.scaling && typeof meta.gui.scaling === 'object' ? meta.gui.scaling : undefined;
		return { uri: 'data:image/png;base64,' + png.toString('base64'), w, h, animated: !!meta?.animation, ...(scaling ? { scaling } : {}) };
	}

	private hexFiles = new Map<string, Promise<string>>();
	async hex(zip: string, chars: string[]): Promise<Record<string, string>> {
		const [ns, p] = zip.split(':');
		let text = this.hexFiles.get(zip);
		if (!text) { text = this.loadHex(`${ns}/${p}`); this.hexFiles.set(zip, text); }
		const all = await text, out: Record<string, string> = {};
		// A line is a code point and the pixels: AC00:0000…
		for (const ch of all ? chars : []) {
			const key = '\n' + ch.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0') + ':';
			const at = all.indexOf(key);
			const rows = at < 0 ? '' : /^[0-9A-F]*/.exec(all.slice(at + key.length, at + key.length + 200))![0];
			if (rows.length === 32 || rows.length === 64 || rows.length === 128) out[ch] = rows;
		}
		return out;
	}
	private async loadHex(name: string): Promise<string> {
		try {
			const file = await launcherFile(this.installedAs ?? this.version, name);
			if (!file) return '';
			const jar = await Jar.open(file);
			try {
				const entry = jar.names('').find((n) => n.endsWith('.hex'));
				return '\n' + ((entry && (await jar.read(entry, HEX_MOST))?.toString('latin1')) ?? '');
			} finally { void jar.close(); }
		} catch { return ''; }
	}

	lang(): Promise<Record<string, string>> {
		this.langs ??= this.loadLang();
		return this.langs;
	}
	private async loadLang(): Promise<Record<string, string>> {
		const out: Record<string, string> = { ...(await this.json('assets/minecraft/lang/en_us.json') ?? {}) };
		// Other languages are not in the jar but among the assets the launcher downloads; a resource pack comes last.
		const code = language();
		if (code !== ENGLISH && /^[a-z]{2,3}_[a-z0-9]{2,4}$/.test(code)) Object.assign(out, await gameLanguage(this.installedAs ?? this.version, code) ?? {}, await this.json(`assets/minecraft/lang/${code}.json`) ?? {});
		return out;
	}
}

/** The jar of a version, or of its latest pre-release or snapshot when only those are installed. */
async function openJar(version: string): Promise<{ jar: Jar; name: string } | undefined> {
	const folder = path.join(gameFolder(), 'versions');
	const names = [version];
	try {
		const others = (await fs.readdir(folder)).filter((n) => n.startsWith(version + '-') && /-(pre|rc|snapshot)/.test(n)).sort().reverse();
		names.push(...others);
	} catch { /* no game */ }
	for (const n of names) {
		try { return { jar: await Jar.open(path.join(folder, n, n + '.jar')), name: n }; } catch { /* not this one */ }
	}
	return undefined;
}

/** Folders of the workspace with a pack.mcmeta and an assets folder: resource packs. */
async function packRoots(): Promise<string[]> {
	const out: string[] = [];
	for (const uri of await vscode.workspace.findFiles('**/pack.mcmeta', '**/node_modules/**', 200)) {
		if (uri.scheme !== 'file') continue;
		const root = path.dirname(uri.fsPath);
		try { if ((await fs.stat(path.join(root, 'assets'))).isDirectory()) out.push(root); } catch { /* a datapack only */ }
	}
	return out;
}

/** A language file of the game, such as ja_jp.json, among the assets the launcher downloads, by the index of the version. */
async function gameLanguage(version: string, code: string): Promise<Record<string, string> | undefined> {
	try {
		const file = await launcherFile(version, `minecraft/lang/${code}.json`);
		return file ? JSON.parse(await fs.readFile(file, 'utf8')) : undefined;
	} catch {
		return undefined;
	}
}

/** Where the launcher keeps a file of the game that is not in its jar, such as minecraft/lang/ja_jp.json. */
async function launcherFile(version: string, name: string): Promise<string | undefined> {
	try {
		const game = gameFolder();
		const meta = JSON.parse(await fs.readFile(path.join(game, 'versions', version, version + '.json'), 'utf8'));
		const index = JSON.parse(await fs.readFile(path.join(game, 'assets', 'indexes', String(meta.assetIndex?.id ?? '') + '.json'), 'utf8'));
		const hash = index.objects?.[name]?.hash;
		if (typeof hash !== 'string' || !/^[0-9a-f]{40}$/.test(hash)) return undefined;
		return path.join(game, 'assets', 'objects', hash.slice(0, 2), hash);
	} catch {
		return undefined;
	}
}
