// vanilla-mcdoc says that the sprite of a text component is the ID of a texture. It is the name in an atlas, which
// has not the folder of the texture: textures/gui/sprites/container/… is container/…. So it gets a registry of its own.
import fs from 'node:fs';
import path from 'node:path';

/** Points the sprites of text components to the registry `sprite`. `defs`: those of mcdoc, as a Map or an object. */
export function nameSprites(defs) {
	let found = 0;
	(function visit(n) {
		if (!n || typeof n !== 'object') return;
		if (n.key === 'sprite' && n.t?.at?.id?.registry === 'texture') { n.t.at.id.registry = 'sprite'; found++; }
		for (const v of Object.values(n)) visit(v);
	})(defs instanceof Map ? Object.fromEntries(defs) : defs);
	if (!found) throw new Error('no sprite of a text component in mcdoc: has it changed?');
}

/** All sprites of a version, from definitions/sprites (tools/update-definitions.mjs); none before 1.21.9. */
export function spritesOf(root, version) {
	const file = path.join(root, 'definitions', 'sprites', `${version}.json`);
	if (!fs.existsSync(file)) return undefined;
	const names = Object.values(JSON.parse(fs.readFileSync(file, 'utf8'))).flatMap((groups) => groups.flatMap(([, start, list]) => list.map((n) => start + n)));
	return [...new Set(names)];
}
