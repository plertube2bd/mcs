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

export interface Option { value: string; hint?: string; /** Words by which it is found too. */ find?: string }

let returning = false;
/** Gives the focus back to a field that was drawn anew. Nobody went into it, so its suggestions stay closed. */
export function refocus(el: HTMLElement) {
	returning = true;
	try { el.focus(); } finally { returning = false; }
}

/** Text input with a filtered suggestion popup. */
export function combo(value: string, options: () => Option[], attrs: Attrs & { onvalue: (v: string, done: boolean) => void }): HTMLElement {
	const { onvalue, ...rest } = attrs;
	const input = h('input', { type: 'text', spellcheck: false, autocomplete: 'off', ...rest, class: `combo-input ${rest.class ?? ''}`, role: 'combobox', 'aria-expanded': 'false' });
	input.value = value;
	const pop = h('div', { class: 'popup', role: 'listbox' });
	pop.hidden = true;
	let all: Option[] | undefined;
	let active = -1;
	/** Those that match, of which the first are drawn: the others follow where the list is scrolled to its end. */
	let found: Option[] = [];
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
			return words.every((w) => `${n} ${o.hint ?? ''} ${o.find ?? ''}`.toLowerCase().includes(w)) ? 3 : 9;
		};
		found = all.map((o) => [score(o), o] as const).filter(([s]) => s < 9).sort((a, b) => a[0] - b[0]).map(([, o]) => o);
		pop.replaceChildren();
		more();
		// As in the text component editor, the first one is chosen already; but not in place of something that is right as it is.
		active = words.length && found.length && score(found[0]) < 2 && !all.some((o) => o.value === filter) ? 0 : -1;
		pop.children[active]?.classList.add('active');
		pop.scrollTop = 0;
		pop.hidden = !found.length;
		input.setAttribute('aria-expanded', String(!pop.hidden));
		if (!pop.hidden) {
			const r = input.getBoundingClientRect();
			pop.style.maxHeight = `${Math.max(120, Math.min(260, Math.max(innerHeight - r.bottom, r.top) - 12))}px`;
			pop.classList.toggle('up', innerHeight - r.bottom < 160 && r.top > innerHeight - r.bottom);
		}
	}
	function more() {
		pop.append(...found.slice(pop.childElementCount, pop.childElementCount + 80).map((o) => h('div', {
			class: 'option', role: 'option', 'data-value': o.value,
			onmousedown: (e: Event) => { e.preventDefault(); choose(o.value); },
		}, h('span', {}, o.value), o.hint ? h('small', {}, o.hint) : undefined)));
	}
	pop.addEventListener('scroll', () => { if (pop.scrollTop + pop.clientHeight > pop.scrollHeight - 200) more(); });
	// Its scroll bar does not take the focus, which would close it.
	pop.addEventListener('mousedown', (e) => e.preventDefault());
	const hide = () => { pop.hidden = true; input.setAttribute('aria-expanded', 'false'); };
	function choose(v: string) {
		input.value = v;
		hide();
		onvalue(v, true);
	}
	function move(d: number) {
		if (active + d >= pop.childElementCount) more();
		const opts = [...pop.children] as HTMLElement[];
		if (!opts.length) return;
		opts[active]?.classList.remove('active');
		active = active < 0 && d < 0 ? opts.length - 1 : (active + d + opts.length) % opts.length;
		opts[active].classList.add('active');
		opts[active].scrollIntoView({ block: 'nearest' });
	}
	input.addEventListener('focus', () => { if (returning) return; input.select(); /* The files may be others by now. */ all = undefined; show(''); });
	input.addEventListener('click', () => { if (pop.hidden) show(''); });
	input.addEventListener('input', () => { show(input.value); onvalue(input.value, false); });
	input.addEventListener('blur', () => { hide(); });
	input.addEventListener('change', () => onvalue(input.value, true));
	input.addEventListener('keydown', (e) => {
		if (e.isComposing) return;
		if (e.key === 'ArrowDown') { e.preventDefault(); if (pop.hidden) show(''); move(1); }
		else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
		else if ((e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey)) && !pop.hidden && active >= 0) { e.preventDefault(); choose((pop.children[active] as HTMLElement).dataset.value!); }
		else if (e.key === 'Enter') { hide(); onvalue(input.value, true); }
		else if (e.key === 'Escape') hide();
	});
	return h('div', { class: 'combo' }, input, pop);
}
