type Child = Node | string | undefined | null | false;
type Attrs = Record<string, unknown>;

/** Tiny hyperscript: `on*` are listeners, everything else is a property or attribute. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: (Child | Child[])[]): HTMLElementTagNameMap[K] {
	const el = document.createElement(tag);
	for (const [k, v] of Object.entries(attrs)) {
		if (v === undefined || v === false || v === null) continue;
		if (k.startsWith('on')) el.addEventListener(k.slice(2), v as EventListener);
		else if (k === 'class') el.className = String(v);
		else if (k in el && k !== 'list' && k !== 'title') (el as any)[k] = v;
		else el.setAttribute(k, String(v));
	}
	for (const c of children.flat()) if (c) el.append(c);
	return el;
}

/** Renders `code` and **bold** of doc comments as text nodes. */
export function rich(text: string): Node[] {
	return text.split(/(`[^`]+`|\*\*[^*]+\*\*)/).map((p) => (p.startsWith('`') && p.length > 2 ? h('code', {}, p.slice(1, -1)) : p.startsWith('**') && p.length > 4 ? h('b', {}, p.slice(2, -2)) : document.createTextNode(p)));
}

export interface Option { value: string; hint?: string }

/** Text input with a filtered suggestion popup. */
export function combo(value: string, options: () => Option[], attrs: Attrs & { onvalue: (v: string, done: boolean) => void }): HTMLElement {
	const { onvalue, ...rest } = attrs;
	const input = h('input', { type: 'text', spellcheck: false, autocomplete: 'off', ...rest, class: `combo-input ${rest.class ?? ''}`, role: 'combobox', 'aria-expanded': 'false' });
	input.value = value;
	const pop = h('div', { class: 'popup', role: 'listbox' });
	pop.hidden = true;
	let all: Option[] | undefined;
	let active = -1;
	const norm = (s: string) => s.toLowerCase().replace(/^(#?)minecraft:/, '$1');
	function show(filter: string) {
		all ??= options();
		const f = norm(filter);
		const words = f.split(/\s+/).filter(Boolean);
		const score = (o: Option) => {
			const n = norm(o.value);
			if (n === f) return 0;
			if (n.startsWith(f)) return 1;
			if (words.every((w) => n.includes(w))) return 2;
			return o.hint && words.every((w) => o.hint!.toLowerCase().includes(w)) ? 3 : 9;
		};
		const list = all.map((o) => [score(o), o] as const).filter(([s]) => s < 9).sort((a, b) => a[0] - b[0]).slice(0, 80).map(([, o]) => o);
		active = -1;
		pop.replaceChildren(...list.map((o) => h('div', {
			class: 'option', role: 'option', 'data-value': o.value,
			onmousedown: (e: Event) => { e.preventDefault(); choose(o.value); },
		}, h('span', {}, o.value), o.hint ? h('small', {}, o.hint) : undefined)));
		pop.hidden = !list.length;
		input.setAttribute('aria-expanded', String(!pop.hidden));
		if (!pop.hidden) {
			const r = input.getBoundingClientRect();
			pop.style.maxHeight = `${Math.max(120, Math.min(260, Math.max(innerHeight - r.bottom, r.top) - 12))}px`;
			pop.classList.toggle('up', innerHeight - r.bottom < 160 && r.top > innerHeight - r.bottom);
		}
	}
	const hide = () => { pop.hidden = true; input.setAttribute('aria-expanded', 'false'); };
	function choose(v: string) {
		input.value = v;
		hide();
		onvalue(v, true);
	}
	function move(d: number) {
		const opts = [...pop.children] as HTMLElement[];
		if (!opts.length) return;
		opts[active]?.classList.remove('active');
		active = (active + d + opts.length) % opts.length;
		opts[active].classList.add('active');
		opts[active].scrollIntoView({ block: 'nearest' });
	}
	input.addEventListener('focus', () => { input.select(); show(''); });
	input.addEventListener('click', () => { if (pop.hidden) show(''); });
	input.addEventListener('input', () => { show(input.value); onvalue(input.value, false); });
	input.addEventListener('blur', () => { hide(); });
	input.addEventListener('change', () => onvalue(input.value, true));
	input.addEventListener('keydown', (e) => {
		if (e.key === 'ArrowDown') { e.preventDefault(); if (pop.hidden) show(''); move(1); }
		else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
		else if (e.key === 'Enter' && !pop.hidden && active >= 0) { e.preventDefault(); choose((pop.children[active] as HTMLElement).dataset.value!); }
		else if (e.key === 'Enter') { hide(); onvalue(input.value, true); }
		else if (e.key === 'Escape') hide();
	});
	return h('div', { class: 'combo' }, input, pop);
}
