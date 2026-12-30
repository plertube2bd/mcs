// Some of the resources of SpyglassMC/vanilla-mcdoc with everything they refer to, in the form of data/item/schema.json.
import fs from 'node:fs';
import path from 'node:path';
import { parseMcdoc } from './mcdoc.mjs';
import { nameSprites } from './sprites.mjs';

/** `resources`: such as enchantment, of minecraft:resource[…]. */
export function collect(mcdocDir, resources) {
	const defs = new Map();
	const disp = {};
	(function walk(dir, mod) {
		// In the same order on every system, so that the file made is the same too.
		for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
			const p = path.join(dir, e.name);
			if (e.isDirectory()) walk(p, `${mod}::${e.name}`);
			else if (e.name.endsWith('.mcdoc')) {
				const base = e.name.slice(0, -6);
				const r = parseMcdoc(fs.readFileSync(p, 'utf8'), base === 'mod' ? mod : `${mod}::${base}`);
				for (const [k, v] of r.defs) defs.set(k, v);
				for (const d of r.dispatches)
					for (const key of d.ix) {
						const { r: reg, ix, ...rest } = d;
						((disp[reg] ??= {})[key] ??= []).push(rest);
					}
			}
		}
	})(path.join(mcdocDir, 'java'), '::java');
	nameSprites(defs);

	// Everything the resources refer to.
	const keepDefs = {};
	const keepDisp = {};
	const missing = new Set();
	function visit(n) {
		if (!n || typeof n !== 'object') return;
		if (Array.isArray(n)) return n.forEach(visit);
		if (n.k === 'ref') {
			if (!defs.has(n.p)) missing.add(n.p);
			else if (!keepDefs[n.p]) { keepDefs[n.p] = defs.get(n.p); visit(keepDefs[n.p]); }
		}
		if (n.k === 'disp') {
			if (!disp[n.r]) missing.add(n.r);
			else if (n.ix.every((x) => x.st !== undefined && !x.st.startsWith('%'))) for (const x of n.ix) keepOne(n.r, x.st);
			else for (const key of Object.keys(disp[n.r])) keepOne(n.r, key);
		}
		if (n.at) visit(n.at.nbt);
		for (const [k, v] of Object.entries(n)) if (k !== 'at') visit(v);
	}
	function keepOne(r, key) {
		const e = disp[r][key];
		if (!e || keepDisp[r]?.[key]) return;
		(keepDisp[r] ??= {})[key] = e;
		visit(e);
	}
	for (const r of resources) keepOne('minecraft:resource', r);

	// Enchantments are data from 1.21; nothing from before the first version of the item data is kept.
	const cmp = (a, b) => {
		const x = a.split('.').map(Number), y = b.split('.').map(Number);
		for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
		return 0;
	};
	const first = '1.20.5';
	(function prune(n) {
		if (!n || typeof n !== 'object') return;
		for (const k of Object.keys(n)) {
			if (Array.isArray(n[k])) n[k] = n[k].filter((x) => !(typeof x?.u === 'string' && cmp(x.u, first) <= 0));
			prune(n[k]);
		}
		if (typeof n.s === 'string' && cmp(n.s, first) <= 0) delete n.s;
	})([keepDefs, keepDisp]);
	return { defs: keepDefs, disp: keepDisp, missing: [...missing] };
}
