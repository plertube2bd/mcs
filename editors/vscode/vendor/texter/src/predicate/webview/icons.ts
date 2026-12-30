/** Icons of the conditions, drawn in the text color so that they fit every theme. */

const NS = 'http://www.w3.org/2000/svg';
const PERSON = 'M8 7.5a2.6 2.6 0 1 0 0-5.2a2.6 2.6 0 0 0 0 5.2ZM3.2 14v-1.2a3.6 3.6 0 0 1 3.6-3.3h2.4a3.6 3.6 0 0 1 3.6 3.3V14';
const DICE = 'M3 2.5h10a.5.5 0 0 1 .5.5v10a.5.5 0 0 1-.5.5H3a.5.5 0 0 1-.5-.5V3a.5.5 0 0 1 .5-.5ZM5.5 5.5h.01M10.5 5.5h.01M8 8h.01M5.5 10.5h.01M10.5 10.5h.01';
const CUBE = 'M8 1.8l5.5 3v6.4L8 14.2l-5.5-3V4.8ZM2.5 4.8L8 7.8l5.5-3M8 7.8v6.4';
const NUMBER = 'M6.3 2.5L4.8 13.5M11.2 2.5L9.7 13.5M3 6h10.4M2.6 10H13';
const BOOK = 'M8 4C6.8 3 5 2.6 2.5 2.7V12.6C5 12.5 6.8 13 8 14M8 4c1.2-1 3-1.4 5.5-1.3V12.6C11 12.5 9.2 13 8 14M8 4V14';
const TAG = 'M2.500 2.500h5.200l5.800 5.800l-5.200 5.200l-5.800-5.800ZM5.300 5.300h.01';
const HEIGHT = 'M8 2v12M5.500 4.500L8 2l2.500 2.500M5.500 11.500L8 14l2.500-2.500M2.500 2h2M2.500 14h2';
const PATHS: Record<string, string> = {
  entity_properties: PERSON,
  entity_scores: 'M2.5 13.5h11M4.5 13.5V9M8 13.5V3M11.5 13.5V6.5',
  damage_source_properties: 'M8 13.8S2.2 10.3 2.2 6.2A3 3 0 0 1 8 5a3 3 0 0 1 5.8 1.2C13.8 10.3 8 13.8 8 13.8ZM8.8 5.5L7 8h2l-1.6 2.6',
  killed_by_player: 'M4 11.5V9.8A5.2 5.2 0 1 1 12 9.8v1.7H4ZM6 11.5v2M8 11.5v2M10 11.5v2M6 7h.01M10 7h.01',
  location_check: 'M8 14.2S3.2 9.8 3.2 6.4a4.8 4.8 0 0 1 9.6 0C12.8 9.8 8 14.2 8 14.2ZM8 8.2a1.8 1.8 0 1 0 0-3.6a1.8 1.8 0 0 0 0 3.6Z',
  weather_check: 'M4.5 9.5a2.7 2.7 0 0 1-.2-5.4A4 4 0 0 1 12 4.9a2.3 2.3 0 0 1-.3 4.6ZM5.5 11.5l-.7 2M8.3 11.5l-.7 2M11.1 11.5l-.7 2',
  time_check: 'M8 14a6 6 0 1 0 0-12a6 6 0 0 0 0 12ZM8 4.5V8l2.4 1.6',
  environment_attribute_check: 'M8 11a3 3 0 1 0 0-6a3 3 0 0 0 0 6ZM8 1.5v1.3M8 13.2v1.3M1.5 8h1.3M13.2 8h1.3M3.4 3.4l.9.9M11.7 11.7l.9.9M3.4 12.6l.9-.9M11.7 4.3l.9-.9',
  match_block: CUBE,
  block_state_property: CUBE,
  survives_explosion: 'M8 1.8l1.4 3.3L12.7 3.6l-1.3 3.4l3.1 1.5l-3.3 1.2l.8 3.4L8.9 11.3L7 14.2l-.6-3.4l-3.5.7l2-2.9L2 6.7l3.5-.3L5 3l2.3 2.3Z',
  match_tool: 'M13.5 2.5L6 10M13.5 2.5l-.4 2.8L7.5 11M13.5 2.5l-2.8.4L5 8.5M4 8l4 4M5.2 10.8L2.5 13.5',
  table_bonus: BOOK,
  enchantment_active_check: 'M8 2l1.5 4.5L14 8l-4.5 1.5L8 14l-1.5-4.5L2 8l4.5-1.5Z',
  random_chance: DICE,
  random_chance_with_looting: DICE,
  random_chance_with_enchanted_bonus: DICE,
  value_check: NUMBER,
  int_value_check: NUMBER,
  float_value_check: NUMBER,
  ref: 'M6.8 9.2a2.6 2.6 0 0 0 3.8.2l2-2a2.6 2.6 0 0 0-3.7-3.7L7.8 4.8M9.2 6.8a2.6 2.6 0 0 0-3.8-.2l-2 2a2.6 2.6 0 0 0 3.7 3.7l1.1-1.1',
  reference: 'M6.8 9.2a2.6 2.6 0 0 0 3.8.2l2-2a2.6 2.6 0 0 0-3.7-3.7L7.8 4.8M9.2 6.8a2.6 2.6 0 0 0-3.8-.2l-2 2a2.6 2.6 0 0 0 3.7 3.7l1.1-1.1',
  all_of: 'M3 3.5h10M3 8h10M3 12.5h10',
  any_of: 'M4 2.5v3.2C4 8 8 8 8 10.5v3M12 2.5v3.2C12 8 8 8 8 10.5',
  alternative: 'M4 2.5v3.2C4 8 8 8 8 10.5v3M12 2.5v3.2C12 8 8 8 8 10.5',
  inverted: 'M8 14a6 6 0 1 0 0-12a6 6 0 0 0 0 12ZM3.8 3.8l8.4 8.4',
  unknown: 'M8 14a6 6 0 1 0 0-12a6 6 0 0 0 0 12ZM6.2 6.3a1.8 1.8 0 1 1 2.6 1.6c-.6.3-.8.6-.8 1.2M8 11.3h.01',
  // Those of world generation.
  not: 'M8 14a6 6 0 1 0 0-12a6 6 0 0 0 0 12ZM3.8 3.8l8.4 8.4',
  true: 'M3 8.5l3.2 3.2L13 4.8', always_true: 'M3 8.5l3.2 3.2L13 4.8',
  matching_blocks: CUBE, block_match: CUBE, blockstate_match: CUBE, solid: CUBE, random_block_match: DICE, random_blockstate_match: DICE,
  matching_block_tag: TAG, tag_match: TAG,
  matching_fluids: 'M8 2.2S3.8 7 3.8 9.9a4.2 4.2 0 0 0 8.4 0C12.2 7 8 2.2 8 2.2Z',
  would_survive: 'M8 14V7.5M8 9C8 6 5.8 4.2 2.6 4.2C2.6 7.2 4.8 9 8 9ZM8 7.500c0-2.600 1.900-4.300 5.200-4.300c0 2.800-2 4.300-5.200 4.300',
  replaceable: 'M3 6.500A5.300 5.300 0 0 1 12.700 5.500M13 2.500v3.200H9.800M13 9.500a5.300 5.300 0 0 1-9.700 1M3 13.500v-3.200h3.200',
  has_sturdy_face: 'M2.500 5h11M2.500 5v8.500h11V5M8 2.500v-1M5 2.800L4.400 2M11 2.800l.6-.8',
  unobstructed: 'M2.500 5V2.500H5M11 2.500h2.500V5M13.500 11v2.500H11M5 13.500H2.500V11',
  volume_match: 'M2.500 2.500h8v8h-8ZM10.500 5.500h3v8h-8v-3',
  matching_biomes: 'M1.800 13l4-7l2.700 4.500L10.200 8l4 5ZM11.500 5.200a1.300 1.300 0 1 0 0-2.600a1.300 1.300 0 0 0 0 2.600Z',
  height_range: HEIGHT, height_match: HEIGHT,
  below_heightmap: 'M2 5.500c2-2 4-2 6 0s4 2 6 0M8 8.500V14M5.800 11.800L8 14l2.200-2.200',
  inside_world_bounds: 'M8 14a6 6 0 1 0 0-12a6 6 0 0 0 0 12ZM2 8h12M8 2c-4 4-4 8 0 12c4-4 4-8 0-12Z',
  // Those of buttons.
  '+': 'M8 3v10M3 8h10',
  down: 'M3.5 6L8 10.5L12.5 6',
  right: 'M6 3.5L10.5 8L6 12.5',
};

export function icon(name: string): SVGSVGElement {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('class', 'icon-svg');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', PATHS[name] ?? PATHS.unknown);
  svg.append(path);
  return svg;
}
