// Finds things of the MC# libraries by name, Minecraft command or description. No vscode in here: the web view and the tests use it.

/** One entry of `mcs/api` (src/Mcs.Compiler/Lsp/ApiIndex.cs). */
export interface ApiEntry {
	name: string; owner: string; library: string; kind: string;
	signatures: string[]; since: string | null;
	doc: string; en: string; ko: string;
	commands: string; insert: string;
}

const KIND: Record<string, number> = { method: 3, attribute: 3, class: 3, property: 2, enum: 1, field: 1, value: 0 };

function score(e: ApiEntry, word: string): number {
	const name = e.name.toLowerCase(), full = (e.owner ? e.owner + '.' : '').toLowerCase() + name;
	if (name === word || full === word) return 100;
	if (e.commands.split(' ').includes(word)) return 80;
	if (name.startsWith(word) || full.startsWith(word)) return 60;
	if (full.includes(word)) return 40;
	if (e.library.toLowerCase().includes(word)) return 25;
	if (e.kind !== 'value' && `${e.ko}\n${e.en}\n${e.doc}\n${e.commands}`.toLowerCase().includes(word)) return 15;
	if (e.kind !== 'value' && e.signatures.some((s) => s.toLowerCase().includes(word))) return 5;
	return 0;
}

/** The entries that match every word, the best first. A leading "/" is ignored: /setblock. */
export function search(entries: ApiEntry[], query: string): ApiEntry[] {
	const words = query.toLowerCase().split(/\s+/).map((w) => w.replace(/^\/|^@|[()[\];]/g, '')).filter(Boolean);
	if (!words.length) return [];
	const hits: { e: ApiEntry; points: number }[] = [];
	for (const e of entries) {
		let points = KIND[e.kind] ?? 0;
		for (const w of words) {
			const s = score(e, w);
			if (!s) { points = -1; break; }
			points += s;
		}
		if (points >= 0) hits.push({ e, points });
	}
	return hits.sort((a, b) => b.points - a.points || a.e.name.length - b.e.name.length || a.e.owner.localeCompare(b.e.owner)).map((h) => h.e);
}

/** Where a `use Library;` line has to go in the text, or -1 when it is there already (or not needed). */
export function useAt(text: string, library: string): number {
	if (!library || new RegExp(`^[ \\t]*(use|using)[ \\t]+${library}[ \\t]*;`, 'm').test(text)) return -1;
	let end = 0;
	for (const m of text.matchAll(/^[ \t]*(?:use|using)[ \t]+[\w.]+[ \t]*;[^\n]*(?:\n|$)/gm)) end = m.index + m[0].length;
	return end;
}
