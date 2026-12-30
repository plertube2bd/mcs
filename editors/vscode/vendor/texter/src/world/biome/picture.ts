/** What falls from the sky, before the picture of a biome. */
export type Time = 'day' | 'sunset' | 'night';
const box = (x: number, y: number, w: number, t: number, fill: string, more = '') => `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${t.toFixed(1)}" fill="${fill}" ${more}/>`;

const falls = (fall: 'rain' | 'snow') => `<g class="fall ${fall}">${Array.from({ length: 90 }, (_, i) => { const at = (n: number) => { const v = Math.sin(i * 12.9898 + n) * 43758.5453; return v - Math.floor(v); }, x = at(1) * 920, y = at(5) * 1000 - 500; return fall === 'snow' ? box(x, y, 6, 6, '#ffffff', 'opacity="0.9"') : box(x, y, 2.4, 22, '#a9c3f0', 'opacity="0.55"'); }).join('')}</g>`;
export const fallsAlone = (fall: 'rain' | 'snow') => `<svg class="biome-falls" viewBox="0 0 918 500" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${falls(fall)}</svg>`;
