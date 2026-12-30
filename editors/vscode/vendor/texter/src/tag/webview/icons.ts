/** Icons of registries whose IDs have no picture, and of buttons, drawn in the text color so that they fit every theme. */
const NS = 'http://www.w3.org/2000/svg';
const PATHS: Record<string, string> = {
  tag: 'M2.5 3.2v4.2L8 13l4.2-4.2L6.7 3.2ZM4.9 5.6h.01M9 3.2l5 5L9.8 12.4',
  item: 'M13.5 2.5L6 10M13.5 2.5l-.4 2.8L7.5 11M13.5 2.5l-2.8.4L5 8.5M4 8l4 4M5.2 10.8L2.5 13.5',
  block: 'M8 1.8l5.5 3v6.4L8 14.2l-5.5-3V4.8ZM2.5 4.8L8 7.8l5.5-3M8 7.8v6.4',
  entity_type: 'M8 7.5a2.6 2.6 0 1 0 0-5.2a2.6 2.6 0 0 0 0 5.2ZM3.2 14v-1.2a3.6 3.6 0 0 1 3.6-3.3h2.4a3.6 3.6 0 0 1 3.6 3.3V14',
  fluid: 'M8 2S3.8 6.6 3.8 9.8a4.2 4.2 0 0 0 8.4 0C12.2 6.6 8 2 8 2Z',
  damage_type: 'M8 13.8S2.2 10.3 2.2 6.2A3 3 0 0 1 8 5a3 3 0 0 1 5.8 1.2C13.8 10.3 8 13.8 8 13.8ZM8.8 5.5L7 8h2l-1.6 2.6',
  enchantment: 'M8 2l1.5 4.5L14 8l-4.5 1.5L8 14l-1.5-4.5L2 8l4.5-1.5Z',
  'worldgen/biome': 'M8 1.8L4.3 6.6h1.9L3 11h10L9.8 6.6h1.9ZM8 11v3.2',
  'worldgen/structure': 'M2.5 13.5h11M3.5 13.5V6.5L8 2.8l4.5 3.7v7M6.5 13.5V9.5h3v4',
  'worldgen/feature': 'M8 14V7M8 9.5C5.5 9.5 4 8 4 5.5C6.5 5.5 8 7 8 9.5ZM8 8c0-2.8 1.6-4.4 4.3-4.4C12.3 6.4 10.7 8 8 8ZM4.5 14h7',
  'worldgen/world_preset': 'M8 14a6 6 0 1 0 0-12a6 6 0 0 0 0 12ZM2 8h12M8 2c2.2 1.7 3 3.7 3 6s-.8 4.3-3 6c-2.2-1.7-3-3.7-3-6s.8-4.3 3-6Z',
  'worldgen/flat_level_generator_preset': 'M8 3l6 2.7L8 8.4L2 5.7ZM2 8.4l6 2.7l6-2.7M2 11.1l6 2.7l6-2.7',
  dimension: 'M8 14a6 6 0 1 0 0-12a6 6 0 0 0 0 12ZM2 8h12M8 2c2.2 1.7 3 3.7 3 6s-.8 4.3-3 6c-2.2-1.7-3-3.7-3-6s.8-4.3 3-6Z',
  game_event: 'M8 9.2a1.2 1.2 0 1 0 0-2.4a1.2 1.2 0 0 0 0 2.4ZM5.2 10.8a4 4 0 0 1 0-5.6M10.8 5.2a4 4 0 0 1 0 5.6M3.2 12.8a6.8 6.8 0 0 1 0-9.6M12.8 3.2a6.8 6.8 0 0 1 0 9.6',
  sound_event: 'M2.5 6v4h2.6L8.5 13V3L5.1 6ZM10.8 5.8a3 3 0 0 1 0 4.4M12.6 4a5.6 5.6 0 0 1 0 8',
  instrument: 'M2.5 6v4h2.6L8.5 13V3L5.1 6ZM10.8 5.8a3 3 0 0 1 0 4.4M12.6 4a5.6 5.6 0 0 1 0 8',
  point_of_interest_type: 'M8 14.2S3.2 9.8 3.2 6.4a4.8 4.8 0 0 1 9.6 0C12.8 9.8 8 14.2 8 14.2ZM8 8.2a1.8 1.8 0 1 0 0-3.6a1.8 1.8 0 0 0 0 3.6Z',
  villager_trade: 'M3 5.5h9.5M10 3l2.5 2.5L10 8M13 10.5H3.5M6 8l-2.5 2.5L6 13',
  timeline: 'M8 14a6 6 0 1 0 0-12a6 6 0 0 0 0 12ZM8 4.5V8l2.4 1.6',
  dialog: 'M3 3h10a.8.8 0 0 1 .8.8v6.4a.8.8 0 0 1-.8.8H7.5L4.5 13.6V11H3a.8.8 0 0 1-.8-.8V3.8A.8.8 0 0 1 3 3Z',
  function: 'M10.8 3c-2-.9-3 .1-3.3 2L6 12c-.3 1.6-1.2 2.2-2.8 1.5M5 7h5',
  banner_pattern: 'M4 2.5h8v10L8 10.2L4 12.5ZM4 5.5h8',
  painting_variant: 'M2.5 3h11v10h-11ZM4.5 11l2.6-3.5l1.8 2.2l1.2-1.3l1.6 2.6',
  cat_variant: 'M3.5 6.5V2.8L6 5h4l2.5-2.2v3.7a4.6 4.6 0 1 1-9 1.8ZM6.2 8.4h.01M9.8 8.4h.01',
  other: 'M3.3 3.3h9.4v9.4H3.3ZM8 6.5a1.5 1.5 0 1 0 0 3a1.5 1.5 0 0 0 0-3Z',
  search: 'M7 11.5a4.5 4.5 0 1 0 0-9a4.5 4.5 0 0 0 0 9ZM10.4 10.4L14 14',
  filter: 'M2.5 3h11L9.5 8v5l-3-1.6V8Z',
  grip: 'M6 4h.01M10 4h.01M6 8h.01M10 8h.01M6 12h.01M10 12h.01',
  compact: 'M3 4h10M3 8h10M3 12h10',
  loop: 'M12.5 8a4.5 4.5 0 1 1-1.4-3.2M12.8 2.5v2.8H10',
};
export function icon(name: string): SVGSVGElement {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('class', 'icon-svg');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', PATHS[name] ?? PATHS.other);
  svg.append(path);
  return svg;
}
