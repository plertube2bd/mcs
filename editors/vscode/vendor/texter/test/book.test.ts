import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Book, booksOf } from '../src/text/book.ts';
import { detect, fileKind } from '../src/text/detect.ts';
import { Schema } from '../src/text/schema.ts';

const schema = new Schema(JSON.parse(fs.readFileSync('definitions/26.4.json', 'utf8')));
const command = (s: string) => booksOf(detect(s, 'function', schema));
const open = (s: string, index = 0) => new Book(s, command(s)[0], index);
const give = (pages: string) => `give @s written_book[written_book_content={title:"t",author:"a",pages:${pages}}] 1`;
/** The command after saving. */
const saved = (s: string, book: Book) => { const at = command(s)[0]; return s.slice(0, at.start) + book.write(p => p.draft!) + s.slice(at.end); };

test('the pages of a book are found together', () => {
  const s = give('["a", {raw:"b",filtered:"c"} ,{text:"d"}]');
  const [at, ...more] = command(s);
  assert.equal(more.length, 0);
  assert.equal(at.label, 'give written_book_content.pages');
  assert.equal(s.slice(at.start, at.end), '["a", {raw:"b",filtered:"c"} ,{text:"d"}]');
  assert.deepEqual(at.items.map(i => s.slice(...i)), ['"a"', '{raw:"b",filtered:"c"}', '{text:"d"}']);
  assert.deepEqual(at.founds.map(f => s.slice(f!.start, f!.end)), ['"a"', '"b"', '{text:"d"}']);
  assert.equal(command('give @s stick[lore=["a","b"]]\ntellraw @a ["a","b"]').length, 0);
  assert.equal(command('data modify storage a:b x set value {id:"written_book",components:{"minecraft:written_book_content":{pages:["a"]}}}').length, 1);
  assert.equal(command(`${give('["a"]')}\n${give('["b"]')}`).length, 2);
  const joined = 'give @s written_book[written_book_content={pages:["a", \\\n  "b"]}]';
  assert.deepEqual(command(joined)[0].items.map(i => joined.slice(...i)), ['"a"', '"b"']);
});

test('turning past either end adds a page there', () => {
  const s = give('["a", "b"]');
  const book = open(s);
  book.turn(1);
  assert.deepEqual([book.index, book.pages.length, book.unsaved], [1, 2, false]);
  book.turn(1);
  assert.deepEqual([book.index, book.pages.length, book.unsaved], [2, 3, true]);
  assert.equal(saved(s, book), give('["a", "b", ""]'));
  book.turn(-1); book.turn(-1);
  assert.equal(book.index, 0);
  book.turn(-1);
  assert.deepEqual([book.index, book.pages.length], [0, 4]);
  book.current.draft = '{"text":"first"}';
  assert.equal(saved(s, book), give('[{"text":"first"}, "a", "b", ""]'));
});

test('deleting pages, and the page shown after it', () => {
  const s = give('["a","b","c"]');
  const book = open(s, 1);
  book.remove();
  assert.deepEqual([book.index, book.current.text], [1, '"c"']);
  book.remove();
  assert.deepEqual([book.index, book.current.text], [0, '"a"']);
  assert.equal(saved(s, book), give('["a"]'));
  book.remove();
  assert.equal(saved(s, book), give('[]'));
});

test('pages that were not edited stay as written', () => {
  const s = give("[ 'a' ,  {raw:'b', filtered:\"x\"}, $(c) ]");
  const macro = '$' + s;
  const at = booksOf(detect(macro, 'function', schema))[0];
  assert.deepEqual(at.founds.map(f => !!f), [true, true, false]);
  const book = new Book(macro, at, 1);
  book.current.draft = '"new"';
  assert.equal(book.write(p => p.draft!), "[ 'a' ,  {raw:\"new\", filtered:\"x\"}, $(c) ]");
});

test('a changed file: the pages here replace those there', () => {
  const s = give('["a","b"]');
  const book = open(s);
  book.current.draft = '"mine"';
  const now = give('["x","y","z"]');
  book.detach(now, command(now)[0]);
  assert.ok(book.unsaved);
  assert.equal(saved(now, book), give('["mine","b"]'));
});

test('books in JSON files keep one page per line', () => {
  const source = JSON.stringify({ type: 'minecraft:crafting_shapeless', ingredients: ['stone'], result: { id: 'written_book', components: { 'minecraft:written_book_content': { title: 't', author: 'a', pages: ['a', 'b'] } } } }, null, 2);
  const at = booksOf(detect(source, fileKind('/w/data/n/recipe/a.json', schema)!, schema))[0];
  const book = new Book(source, at, 1);
  book.turn(1);
  book.current.draft = '"c"';
  const out = JSON.parse(source.slice(0, at.start) + book.write(p => p.draft!) + source.slice(at.end));
  assert.deepEqual(out.result.components['minecraft:written_book_content'].pages, ['a', 'b', 'c']);
  assert.match(book.write(p => p.draft!), /^\[\n +"a",\n +"b",\n +"c"\n +\]$/);
  assert.equal(new Set(book.write(p => p.draft!).match(/\n +(?=")/g)).size, 1);
});
