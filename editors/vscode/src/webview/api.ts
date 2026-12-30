// The page of the API search.
import { search, type ApiEntry } from '../apiSearch.ts';

declare function acquireVsCodeApi(): { postMessage(m: unknown): void };
const vscode = acquireVsCodeApi();
const text = JSON.parse(document.body.dataset.text!) as Record<string, string> & { korean: boolean };
const SHOWN = 80;

let entries: ApiEntry[] | undefined;
let opened: ApiEntry | undefined;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', content = ''): HTMLElementTagNameMap[K] {
	const e = document.createElement(tag);
	if (className) e.className = className;
	if (content) e.textContent = content;
	return e;
}

const input = el('input');
input.type = 'search';
input.placeholder = input.ariaLabel = text.search;
input.spellcheck = false;
const status = el('p', 'status', text.loading);
status.setAttribute('role', 'status');
const list = el('ul');
document.body.append(input, status, list);

/** The descriptions are Markdown with `code`, **bold** and [links](…). */
function rich(source: string): HTMLElement {
	const p = el('p', 'doc');
	for (const part of source.split(/(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]*\))/)) {
		if (/^`.+`$/.test(part)) p.append(el('code', '', part.slice(1, -1)));
		else if (/^\*\*.+\*\*$/.test(part)) p.append(el('strong', '', part.slice(2, -2)));
		else p.append(part.replace(/^\[([^\]]+)\]\([^)]*\)$/, '$1'));
	}
	return p;
}

function details(e: ApiEntry): HTMLElement {
	const box = el('div', 'details');
	for (const s of e.signatures) box.append(el('pre', '', s));
	const own = text.korean ? e.ko : e.en;
	for (const d of [own, e.doc]) for (const line of d.split('\n').filter(Boolean)) box.append(rich(line));
	const facts = [e.library && `use ${e.library};`, e.since && `Minecraft ${e.since}+`, e.commands && e.commands.split(' ').map((c) => '/' + c).join(' ')].filter(Boolean);
	if (facts.length) box.append(el('p', 'facts', facts.join(' · ')));
	const insert = el('button', 'action', text.insert), copy = el('button', 'action plain', text.copy);
	insert.onclick = () => vscode.postMessage({ type: 'insert', text: e.insert, library: e.library });
	copy.onclick = () => vscode.postMessage({ type: 'copy', text: e.insert.replace(/\($/, '()') });
	const row = el('div', 'actions');
	row.append(insert, copy);
	box.append(row);
	return box;
}

function show() {
	list.replaceChildren();
	if (!entries) return;
	const found = search(entries, input.value);
	status.textContent = !input.value.trim() ? text.hint : !found.length ? text.none : found.length > SHOWN ? text.more : '';
	for (const e of found.slice(0, SHOWN)) {
		const item = el('li'), head = el('button', 'entry');
		head.setAttribute('aria-expanded', String(e === opened));
		const name = el('span', 'name');
		if (e.owner) name.append(el('span', 'owner', e.owner + '.'));
		name.append(e.kind === 'attribute' ? `[${e.name}]` : e.name + (e.kind === 'method' ? '()' : ''));
		head.append(name, el('span', 'library', e.library));
		head.onclick = () => { opened = e === opened ? undefined : e; const top = document.documentElement.scrollTop; show(); document.documentElement.scrollTop = top; (list.querySelector('[aria-expanded=true]') as HTMLElement | null)?.focus(); };
		item.append(head);
		if (e === opened) item.append(details(e));
		list.append(item);
	}
}

let waiting = 0;
input.oninput = () => { clearTimeout(waiting); waiting = window.setTimeout(() => { opened = undefined; show(); }, 60); };
input.onkeydown = (e) => { if (e.key === 'ArrowDown') { e.preventDefault(); list.querySelector('button')?.focus(); } };
list.onkeydown = (e) => {
	if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
	e.preventDefault();
	const all = [...list.querySelectorAll<HTMLElement>('.entry')], i = all.indexOf(document.activeElement?.closest('li')?.querySelector('.entry') as HTMLElement);
	(e.key === 'ArrowUp' && i <= 0 ? input : all[i + (e.key === 'ArrowDown' ? 1 : -1)])?.focus();
};

window.onmessage = ({ data }) => {
	if (data.type === 'api') { entries = data.entries; show(); }
	else if (data.type === 'failed') {
		const again = el('button', 'action', text.retry);
		again.onclick = () => { status.textContent = text.loading; vscode.postMessage({ type: 'load' }); };
		status.replaceChildren(text.failed, el('br'), again);
	} else if (data.type === 'search') {
		if (data.query) { input.value = data.query; opened = undefined; show(); }
		input.focus();
		input.select();
	}
};
vscode.postMessage({ type: 'load' });
