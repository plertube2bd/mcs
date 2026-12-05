/** Icons are drawn in the text color, so they fit every theme. */

const NS = 'http://www.w3.org/2000/svg';

function svg(viewBox: string, ...paths: Record<string, string>[]): SVGSVGElement {
  const root = document.createElementNS(NS, 'svg');
  root.setAttribute('viewBox', viewBox);
  root.setAttribute('aria-hidden', 'true');
  for (const attributes of paths) {
    const path = document.createElementNS(NS, 'path');
    for (const [name, value] of Object.entries(attributes)) path.setAttribute(name, value);
    root.append(path);
  }
  return root;
}

const line = { fill: 'none', stroke: 'currentColor' };

export const clipboardIcon = () => svg('160 160 704 704',
  // The board, open at the top for the clip.
  { ...line, 'stroke-width': '47', d: 'M372 260H300a26 26 0 0 0-26 26V804a26 26 0 0 0 26 26H724a26 26 0 0 0 26-26V286a26 26 0 0 0-26-26H652' },
  // The clip with its hole.
  { fill: 'currentColor', 'fill-rule': 'evenodd', d: 'M409 217H465a47 47 0 0 1 94 0H616a14 14 0 0 1 14 14V296a14 14 0 0 1-14 14H409a14 14 0 0 1-14-14V231a14 14 0 0 1 14-14ZM512 197a20 20 0 1 0 0 40a20 20 0 1 0 0-40Z' },
  // The writing.
  { ...line, 'stroke-width': '24', 'stroke-linecap': 'round', d: 'M446 416H662M362 490H662M362 565H662M362 641H662M362 716H540' });

const thin = { ...line, 'stroke-width': '1.1', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };
export const arrowIcon = (to: 'up' | 'down') => svg('0 0 16 16', { ...thin, d: to === 'up' ? 'M8 13.5V2.5M3.5 7L8 2.5L12.5 7' : 'M8 2.5V13.5M3.5 9L8 13.5L12.5 9' });
export const chevronIcon = () => svg('0 0 16 16', { ...thin, d: 'M6 3.5L10.5 8L6 12.5' });
export const closeIcon = () => svg('0 0 16 16', { ...thin, d: 'M3.5 3.5L12.5 12.5M12.5 3.5L3.5 12.5' });
export const selectionIcon = () => svg('0 0 16 16', { ...thin, d: 'M2.5 4H13.5M2.5 8H9.5M2.5 12H11.5' });
/** One, or two, boxes that become another. */
export const replaceIcon = () => svg('0 0 16 16', { ...thin, d: 'M8.5 2.5H13.5V6.5H8.5ZM2.5 9.5H8.5V13.5H2.5ZM6 4.5H3.5V7M2 5.7L3.5 7.2L5 5.7' });
export const replaceAllIcon = () => svg('0 0 16 16', { ...thin, d: 'M10 1.5H14.5V5H10ZM7.5 3.5H12V7H7.5M2.5 9.5H7.5V13.5H2.5ZM9.5 9.5H14.5V13.5H9.5ZM5.5 3.5H3.5V6.5M2 5.2L3.5 6.7L5 5.2' });

export const checkIcon = () => svg('160 160 704 704',
  { ...line, 'stroke-width': '70', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', d: 'M270 530L440 700L760 340' });
