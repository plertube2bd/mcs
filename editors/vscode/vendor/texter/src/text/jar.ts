import { open, type FileHandle } from 'node:fs/promises';
import { promisify } from 'node:util';
import { inflateRaw } from 'node:zlib';

const inflate = promisify(inflateRaw);
const MAX_ENTRY = 4_000_000;
/** The directory of a Minecraft jar is a few MB; a damaged or foreign file may claim gigabytes. */
const MAX_DIRECTORY = 64 * 2 ** 20;
const END_RECORD = 22;
const MAX_COMMENT = 65_535;

interface Entry { offset: number; size: number; method: number }

/** Reads single files out of a jar (zip) without unpacking the rest. */
export class Jar {
  private constructor(private readonly file: FileHandle, private readonly size: number, private readonly entries: Map<string, Entry>) {}

  static async open(path: string): Promise<Jar> {
    const file = await open(path, 'r');
    try {
      const { size } = await file.stat();
      // The directory is found through a record at the end, which a comment of up to 64 KB may follow.
      const tailLength = Math.min(size, END_RECORD + MAX_COMMENT);
      const tail = await read(file, size, size - tailLength, tailLength);
      const end = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
      if (end < 0 || end + END_RECORD > tail.length) throw new Error('Not a zip file');
      const directory = await read(file, size, tail.readUInt32LE(end + 16), tail.readUInt32LE(end + 12), MAX_DIRECTORY);
      const entries = new Map<string, Entry>();
      for (let i = 0; i + 46 <= directory.length && directory.readUInt32LE(i) === 0x02014b50;) {
        const nameLength = directory.readUInt16LE(i + 28);
        entries.set(directory.toString('utf8', i + 46, i + 46 + nameLength), {
          method: directory.readUInt16LE(i + 10),
          size: directory.readUInt32LE(i + 20),
          offset: directory.readUInt32LE(i + 42),
        });
        i += 46 + nameLength + directory.readUInt16LE(i + 30) + directory.readUInt16LE(i + 32);
      }
      return new Jar(file, size, entries);
    } catch (e) {
      await file.close();
      throw e;
    }
  }

  has(name: string): boolean {
    return this.entries.has(name);
  }

  /** The names of the files whose names start so. */
  names(prefix: string): string[] {
    return [...this.entries.keys()].filter(n => n.startsWith(prefix));
  }

  /** `most`: files larger than that are left alone. */
  async read(name: string, most = MAX_ENTRY): Promise<Buffer | undefined> {
    const entry = this.entries.get(name);
    if (!entry || entry.size > most) return undefined;
    const header = await read(this.file, this.size, entry.offset, 30);
    const start = entry.offset + 30 + header.readUInt16LE(26) + header.readUInt16LE(28);
    const data = await read(this.file, this.size, start, entry.size, most);
    if (entry.method === 0) return data;
    return entry.method === 8 ? inflate(data, { maxOutputLength: most }) : undefined;
  }

  close(): Promise<void> {
    return this.file.close();
  }
}

/** A part of the file, which must lie within it: the numbers come from the file itself. */
async function read(file: FileHandle, size: number, position: number, length: number, most = MAX_DIRECTORY): Promise<Buffer> {
  if (!Number.isSafeInteger(position) || !Number.isSafeInteger(length) || position < 0 || length < 0
    || length > most || position + length > size) {
    throw new Error('Damaged zip file');
  }
  const buffer = Buffer.alloc(length);
  const { bytesRead } = await file.read(buffer, 0, length, position);
  if (bytesRead !== length) throw new Error('Unexpected end of file');
  return buffer;
}
