/** What stands for a structure on the map: a picture of what one finds there, put together from the textures of the installed game. Nothing of the page here. */
export type SignName = 'village' | 'camp' | 'trial' | 'trail' | 'stronghold' | 'city' | 'outpost' | 'mansion' | 'treasure' | 'portal' | 'desert' | 'jungle' | 'mineshaft' | 'monument' | 'shipwreck' | 'hut' | 'ocean' | 'igloo' | 'fortress' | 'bastion' | 'fossil' | 'endCity';
/** A part of a texture, and where it is in the picture; the faces of chests are upside down in theirs. */
interface Part { of: string; from: readonly [x: number, y: number, w: number, h: number]; to?: readonly [x: number, y: number]; over?: boolean }
export interface Sign { w: number; h: number; parts?: Part[]; /** Drawn here, as the game has nothing for it: a letter for each pixel. */ rows?: string[]; colors?: Record<string, string> }
const whole = (of: string): Sign => ({ w: 16, h: 16, parts: [{ of, from: [0, 0, 16, 16] }] });
const head = (of: string): Sign => ({ w: 8, h: 10, parts: [{ of, from: [8, 8, 8, 10] }, { of, from: [26, 2, 2, 4], to: [3, 7] }] });
export const SIGNS: Record<SignName, Sign> = {
  village: head('entity/villager/villager'), outpost: head('entity/illager/pillager'),
  hut: { w: 10, h: 14, parts: [{ of: 'entity/witch/witch', from: [8, 8, 8, 10], to: [1, 4] }, { of: 'entity/witch/witch', from: [26, 2, 2, 4], to: [4, 10] }, { of: 'entity/witch/witch', from: [10, 74, 10, 2], to: [0, 5] }, { of: 'entity/witch/witch', from: [7, 83, 7, 4], to: [1, 2] }, { of: 'entity/witch/witch', from: [4, 91, 4, 2], to: [3, 0] }] },
  treasure: { w: 14, h: 14, parts: [{ of: 'entity/chest/normal', from: [42, 14, 14, 5], over: true }, { of: 'entity/chest/normal', from: [42, 33, 14, 10], to: [0, 4], over: true }, { of: 'entity/chest/normal', from: [1, 1, 2, 4], to: [6, 3], over: true }] },
  ocean: { w: 8, h: 8, parts: [{ of: 'entity/zombie/drowned', from: [8, 8, 8, 8] }, { of: 'entity/zombie/drowned_outer_layer', from: [8, 8, 8, 8] }] },
  fortress: { w: 8, h: 8, parts: [{ of: 'entity/blaze/blaze', from: [8, 8, 8, 8] }] },
  bastion: { w: 10, h: 8, parts: [{ of: 'entity/piglin/piglin', from: [8, 8, 10, 8] }, { of: 'entity/piglin/piglin', from: [32, 2, 4, 4], to: [3, 4] }] },
  camp: whole('item/campfire'), trial: whole('block/trial_spawner_side_active'), trail: whole('item/brush'), stronghold: whole('item/ender_eye'), city: whole('item/soul_lantern'), portal: whole('block/nether_portal'), desert: whole('block/chiseled_sandstone'), jungle: whole('block/mossy_cobblestone'), mineshaft: whole('block/rail'), igloo: whole('item/snowball'), fossil: whole('item/bone'), endCity: whole('block/purpur_block'),
  shipwreck: { w: 13, h: 14, colors: { a: '#e8ecef', b: '#9fa9b1' }, rows: ['.....aaa.....', '.....a.a.....', '.....aab.....', '...aaaaaab...', '......a......', '......ab.....', '......ab.....', 'a.....ab....a', 'aa....ab...aa', 'aab...ab...ab', '.aa...ab..aab', '.aaaa.ab.aab.', '...aaaaaaab..', '.....aab.....'] },
  mansion: { w: 15, h: 14, colors: { r: '#4a3320', d: '#2f2014', w: '#d9d2bd', l: '#5b4128', g: '#f3c95b', o: '#3b2716' }, rows: ['.......r.......', '......rrr......', '.....rrrrr.....', '...rrrrrrrrr...', '.rrrrrrrrrrrrr.', 'ddddddddddddddd', '.lwwwwlwlwwwwl.', '.lwggwlwlwggwl.', '.lwggwlwlwggwl.', '.lwwwwlllwwwwl.', '.lllllloolllll.', '.lwggwlolowggl.', '.lwwwwloolwwwl.', '.lllllloolllll.'] },
  monument: { w: 16, h: 13, colors: { a: '#8fd0bd', b: '#5e9d8e', d: '#37645b', s: '#e4f3ea' }, rows: ['.....aaaaaa.....', '.....bssssb.....', '.....bddddb.....', '...aaaaaaaaaa...', '...bbdbbbbdbb...', '...bbdbbbbdbb...', 'aaaaaaaaaaaaaaaa', 'bsbbbbbddbbbbbsb', 'bbbddbddddbddbbb', 'bbbddbddddbddbbb', 'b.bddbddddbddb.b', 'b.b..b....b..b.b', 'd.d..d....d..d.d'] },
};
export const SIGN_TEXTURES = [...new Set(Object.values(SIGNS).flatMap((s) => (s.parts ?? []).map((p) => p.of)))];
const NAMES: readonly (readonly [RegExp, SignName])[] = [[/village/, 'village'], [/outpost/, 'outpost'], [/abandoned_camp|(^|[/_])camp/, 'camp'], [/trial_chamber/, 'trial'], [/trail_ruin/, 'trail'], [/stronghold/, 'stronghold'], [/ancient_cit/, 'city'], [/mansion/, 'mansion'], [/treasure/, 'treasure'], [/ruined_portal/, 'portal'], [/desert_(pyramid|temple)/, 'desert'], [/jungle_(pyramid|temple)/, 'jungle'], [/mineshaft/, 'mineshaft'], [/monument/, 'monument'], [/shipwreck/, 'shipwreck'], [/swamp_hut|witch_hut/, 'hut'], [/ocean_ruin/, 'ocean'], [/igloo/, 'igloo'], [/fortress/, 'fortress'], [/bastion/, 'bastion'], [/fossil/, 'fossil'], [/end_cit/, 'endCity']];
/** By the name of a structure; one of a data pack also by its type, as `minecraft:shipwreck`. */
export function signOf(id: string, type?: unknown): SignName | undefined {
  for (const text of [id, typeof type === 'string' ? type : '']) { const name = text.slice(text.indexOf(':') + 1), is = NAMES.find(([like]) => like.test(name)); if (is) return is[1]; }
  return undefined;
}
