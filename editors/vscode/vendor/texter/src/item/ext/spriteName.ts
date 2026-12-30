/** The name of a texture in the atlases of the game, which are made of these folders. */
export function spriteName(texture: string): string | undefined {
	if (/^(?:item|block)\//.test(texture)) return texture;
	return /^(?:gui\/sprites|painting|particle|map\/decorations)\/(.+)$/.exec(texture)?.[1];
}
