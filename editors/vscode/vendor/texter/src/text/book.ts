import type { Found } from './detect.ts';

/** The pages of a written book, edited together in one tab. Nothing here is in the file until it is saved. */

/** The list of pages of a book in a file. */
export interface BookAt {
  /** Without the index of a page, e.g. "give written_book_content.pages". */
  label: string;
  start: number;
  end: number;
  lineStart: number;
  lineEnd: number;
  /** The range of each page. */
  items: [number, number][];
  /** The component of each page; undefined where there is none to read. */
  founds: (Found | undefined)[];
}

export interface Page {
  /** The element of the list as in the file: the component, and what is around it when it also has a filtered text. */
  before: string;
  text: string;
  after: string;
  /** Undefined for a page that is not in the file yet, or cannot be read. */
  found?: Found;
  /** Its place in the file; undefined when it is not there, or no longer the same. */
  origin?: number;
  /** Indentation of the line it starts on. */
  base: string;
  /** Unsaved content, on one line. */
  draft?: string;
  /** Not in the file yet. */
  fresh?: boolean;
}

export const EMPTY_PAGE = '""';

/** The books that what was found in a file is in. */
export function booksOf(found: Found[]): BookAt[] {
  const books = new Map<number, BookAt>();
  for (const f of found) {
    if (!f.page) continue;
    const { start, end, items, index } = f.page;
    let book = books.get(start);
    if (!book) books.set(start, book = { label: bookLabel(f.label), start, end, lineStart: f.lineStart, lineEnd: f.lineEnd, items, founds: items.map(() => undefined) });
    book.founds[index] = f;
  }
  return [...books.values()];
}

const bookLabel = (label: string) => label.replace(/\[\d+\](\.raw)?$/, '');

export class Book {
  pages: Page[] = [];
  index: number;
  /** Pages were added or deleted, or the file was changed meanwhile: the whole list has to be written. */
  changed = false;
  /** What is before the first page, between the pages and after the last one in the file. */
  private lead = '[';
  private gaps: string[] = [];
  private tail = ']';

  constructor(text: string, at: BookAt, index: number) {
    this.pages = at.items.map((_, i) => ({ ...pageAt(text, at, i), origin: i }));
    this.index = Math.max(0, Math.min(index, this.pages.length - 1));
    this.keepSpaces(text, at);
  }

  get current(): Page { return this.pages[this.index]; }
  get unsavedElsewhere(): boolean { return this.changed || this.pages.some((p, i) => i !== this.index && p.draft !== undefined); }
  get unsaved(): boolean { return this.unsavedElsewhere || this.current?.draft !== undefined; }

  /** The same list, read again: it moved, or is read for another version. */
  attach(text: string, at: BookAt) {
    for (const page of this.pages) {
      if (page.origin !== undefined && page.origin < at.items.length) Object.assign(page, pageAt(text, at, page.origin));
    }
    this.keepSpaces(text, at);
  }

  /** The list was changed in the file while there are unsaved changes here: saving replaces it. */
  detach(text: string, at: BookAt) {
    for (const page of this.pages) page.origin = undefined;
    this.changed = true;
    this.keepSpaces(text, at);
  }

  /** Turns the page, and adds one past either end. */
  turn(by: 1 | -1) {
    const to = this.index + by;
    if (to < 0 || to >= this.pages.length) {
      this.pages.splice(Math.max(0, to), 0, { before: '', text: EMPTY_PAGE, after: '', base: this.current.base, draft: EMPTY_PAGE, fresh: true });
      this.changed = true;
    }
    this.index = Math.max(0, to);
  }

  /** The next page takes its place, or the one before when it was the last. */
  remove() {
    this.pages.splice(this.index, 1);
    this.changed = true;
    this.index = Math.max(0, Math.min(this.index, this.pages.length - 1));
  }

  /** The list to put into the file, spaced as it is there. */
  write(lay: (page: Page) => string): string {
    if (!this.pages.length) return '[]';
    const same = this.pages.length === this.gaps.length + 1 && this.pages.every((p, i) => p.origin === i);
    const gap = this.gaps[0] ?? ',' + this.lead.slice(1);
    return this.lead + this.pages.map((p, i) =>
      (i ? (same ? this.gaps[i - 1] : gap) : '') + p.before + (p.draft === undefined ? p.text : lay(p)) + p.after).join('') + this.tail;
  }

  private keepSpaces(text: string, { start, end, items }: BookAt) {
    if (!items.length) return;
    this.lead = text.slice(start, items[0][0]);
    this.gaps = items.slice(1).map((item, i) => text.slice(items[i][1], item[0]));
    this.tail = text.slice(items[items.length - 1][1], end);
  }
}

function pageAt(text: string, at: BookAt, i: number): Page {
  const [start, end] = at.items[i];
  const found = at.founds[i];
  const base = /^\s*/.exec(text.slice(text.lastIndexOf('\n', start - 1) + 1))![0].replace(/[\r\n][^]*/, '');
  return {
    before: found ? text.slice(start, found.start) : '', text: found ? text.slice(found.start, found.end) : text.slice(start, end), after: found ? text.slice(found.end, end) : '',
    found, base,
  };
}
