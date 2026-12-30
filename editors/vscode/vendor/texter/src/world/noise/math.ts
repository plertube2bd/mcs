/** The noise of the game: its random numbers (Xoroshiro128++, seeded by the names of the octaves) and its Perlin noise. Nothing of the page here. */

const M64 = 0xffffffffffffffffn, M32 = 0xffffffffn;

/** The MD5 of a text, as two numbers of 64 bits. */
const hashes = new Map<string, [bigint, bigint]>();
/** That of a name, which is computed once. */
export function md5(text: string): [bigint, bigint] { let h = hashes.get(text); if (!h) { if (hashes.size > 5000) hashes.clear(); hashes.set(text, (h = hashOf(text))); } return h; }
function hashOf(text: string): [bigint, bigint] {
  const s = new TextEncoder().encode(text), words = new Uint32Array((((s.length + 8) >> 6) + 1) * 16);
  s.forEach((b, i) => { words[i >> 2] |= b << ((i % 4) * 8); });
  words[s.length >> 2] |= 0x80 << ((s.length % 4) * 8);
  words[words.length - 2] = s.length * 8;
  const R = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  const h = new Uint32Array([0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476]);
  for (let at = 0; at < words.length; at += 16) {
    let [a, b, c, d] = h;
    for (let i = 0; i < 64; i++) {
      const q = i >> 4;
      const [f, g] = q === 0 ? [(b & c) | (~b & d), i] : q === 1 ? [(d & b) | (~d & c), (5 * i + 1) % 16] : q === 2 ? [b ^ c ^ d, (3 * i + 5) % 16] : [c ^ (b | ~d), (7 * i) % 16];
      const x = (a + f + Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) + words[at + g]) | 0, r = R[q * 4 + (i % 4)];
      [a, d, c, b] = [d, c, b, (b + ((x << r) | (x >>> (32 - r)))) | 0];
    }
    h[0] += a; h[1] += b; h[2] += c; h[3] += d;
  }
  const bytes = new DataView(new ArrayBuffer(16));
  h.forEach((v, i) => bytes.setUint32(i * 4, v, true));
  return [bytes.getBigUint64(0), bytes.getBigUint64(8)];
}

/** Whole numbers of 64 bits in halves of 32, as those are many times as fast as large ones. */
export class Random {
  private a = 0; private b = 0; private c = 0; private d = 0;
  constructor(lo: bigint, hi: bigint) { this.a = Number((lo >> 32n) & M32) | 0; this.b = Number(lo & M32) | 0; this.c = Number((hi >> 32n) & M32) | 0; this.d = Number(hi & M32) | 0; }
  static of(seed: bigint): Random {
    const mix = (v: bigint) => {
      v = ((v ^ (v >> 30n)) * 0xbf58476d1ce4e5b9n) & M64;
      v = ((v ^ (v >> 27n)) * 0x94d049bb133111ebn) & M64;
      return v ^ (v >> 31n);
    };
    const lo = (seed & M64) ^ 0x6a09e667f3bcc909n;
    return new Random(mix(lo), mix((lo + 0x9e3779b97f4a7c15n) & M64));
  }
  /** The halves of the last number. */
  private high = 0;
  private low = 0;
  private step() {
    const { a, b, c, d } = this;
    // rotl(lo + hi, 17) + lo
    let l = (b >>> 0) + (d >>> 0), h = (a + c + (l > 4294967295 ? 1 : 0)) | 0;
    l |= 0;
    const rh = (h << 17) | (l >>> 15), rl = (l << 17) | (h >>> 15), sum = (rl >>> 0) + (b >>> 0);
    this.low = sum | 0;
    this.high = (rh + a + (sum > 4294967295 ? 1 : 0)) | 0;
    const x = c ^ a, y = d ^ b;
    // rotl(lo, 49) ^ hi ^ (hi << 21); rotl(hi, 28)
    this.a = ((b << 17) | (a >>> 15)) ^ x ^ ((x << 21) | (y >>> 11));
    this.b = ((a << 17) | (b >>> 15)) ^ y ^ (y << 21);
    this.c = (x << 28) | (y >>> 4);
    this.d = (y << 28) | (x >>> 4);
  }
  /** The uppermost bits of the next number, up to 32. */
  bits(n: number): number { this.step(); return this.high >>> (32 - n); }
  next(): bigint { this.step(); return (BigInt(this.high >>> 0) << 32n) | BigInt(this.low >>> 0); }
  double(): number { this.step(); return ((this.high >>> 0) * 2097152 + (this.low >>> 11)) * 2 ** -53; }
  int(max: number): number {
    this.step();
    if (max > 2097152) {
      const m = BigInt(max);
      let product = BigInt(this.low >>> 0) * m;
      if ((product & M32) < m) { const least = (2n ** 32n - m) % m; while ((product & M32) < least) product = (this.next() & M32) * m; }
      return Number(product >> 32n);
    }
    let product = (this.low >>> 0) * max, rest = product % 4294967296;
    if (rest < max) { const least = (4294967296 - max) % max; while (rest < least) { this.step(); product = (this.low >>> 0) * max; rest = product % 4294967296; } }
    return Math.floor(product / 4294967296);
  }
  float(): number { this.step(); return (this.high >>> 8) * 2 ** -24; }
  bool(): boolean { this.step(); return (this.low & 1) === 1; }
  /** Makes random numbers from places, the same whatever was asked before. */
  places(): (x: number, y: number, z: number) => Random {
    const lo = this.next(), hi = this.next(), M = (v: bigint) => BigInt.asIntN(64, v);
    return (x, y, z) => { const a = M(BigInt(Math.imul(x, 3129871)) ^ (BigInt(z) * 116129781n) ^ BigInt(y)), b = M(a * a * 42317861n + a * 11n) >> 16n; return new Random((b & M64) ^ lo, hi); };
  }
  /** Makes random numbers from names, the same whatever was asked before. */
  named(): (name: string) => Random {
    const lo = this.next(), hi = this.next();
    return (name) => { const [a, b] = md5(name); return new Random(a ^ lo, b ^ hi); };
  }
}

const GRADIENT = [1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1, 0, 1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, -1, 0, 1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1, 1, 1, 0, 0, -1, 1, -1, 1, 0, 0, -1, -1];
export class Perlin {
  private readonly p = new Uint8Array(256);
  private readonly x0: number;
  private readonly y0: number;
  private readonly z0: number;
  constructor(random: Pick<Random, 'double' | 'int'>) {
    this.x0 = random.double() * 256;
    this.y0 = random.double() * 256;
    this.z0 = random.double() * 256;
    const { p } = this;
    for (let i = 0; i < 256; i++) p[i] = i;
    for (let i = 0; i < 256; i++) { const j = i + random.int(256 - i), was = p[i]; p[i] = p[j]; p[j] = was; }
  }
  /** `smear`: heights within steps of this size are the same, as the oldest noise of the game has it. */
  at(x: number, y: number, z: number, smear = 0): number {
    const from = y;
    const wrap = (v: number) => v - Math.floor(v / 33554432 + 0.5) * 33554432, { p } = this;
    x = wrap(x) + this.x0; y = wrap(y) + this.y0; z = wrap(z) + this.z0;
    const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z);
    x -= X; y -= Y; z -= Z;
    const smoothY = y;
    if (smear) y -= Math.floor((from >= 0 && from < y ? from : y) / smear + 1e-7) * smear;
    const dot = (i: number, a: number, b: number, c: number) => { const g = (p[i & 255] & 15) * 3; return GRADIENT[g] * a + GRADIENT[g + 1] * b + GRADIENT[g + 2] * c; };
    const smooth = (t: number) => t * t * t * (t * (t * 6 - 15) + 10), u = smooth(x), v = smooth(smoothY), w = smooth(z);
    const a = p[X & 255], b = p[(X + 1) & 255], aa = p[(a + Y) & 255], ab = p[(a + Y + 1) & 255], ba = p[(b + Y) & 255], bb = p[(b + Y + 1) & 255];
    const mix = (t: number, m: number, n: number) => m + t * (n - m);
    return mix(w, mix(v, mix(u, dot(aa + Z, x, y, z), dot(ba + Z, x - 1, y, z)), mix(u, dot(ab + Z, x, y - 1, z), dot(bb + Z, x - 1, y - 1, z))),
      mix(v, mix(u, dot(aa + Z + 1, x, y, z - 1), dot(ba + Z + 1, x - 1, y, z - 1)), mix(u, dot(ab + Z + 1, x, y - 1, z - 1), dot(bb + Z + 1, x - 1, y - 1, z - 1))));
  }
}
/** The random numbers of Java, which the islands of the End and the noises that choose blocks are still made with. */
export class LegacyRandom {
  private high: number;
  private low: number;
  constructor(seed: bigint) { const s = (seed ^ 0x5deece66dn) & 0xffffffffffffn; this.high = Number(s >> 24n); this.low = Number(s & 0xffffffn); }
  /** In halves of 24 bits. */
  bits(n: number): number { const low = this.low * 0xece66d + 11; this.high = (this.high * 0xece66d + this.low * 0x5de + Math.floor(low / 0x1000000)) % 0x1000000; this.low = low % 0x1000000; return Math.floor((this.high * 0x1000000 + this.low) / 2 ** (48 - n)); }
  /** Makes random numbers from names, the same whatever was asked before. */
  named(): (name: string) => LegacyRandom {
    const high = BigInt.asIntN(32, BigInt(this.bits(32))), low = BigInt.asIntN(32, BigInt(this.bits(32))), seed = BigInt.asIntN(64, (high << 32n) + low);
    return (name) => { let hash = 0; for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) | 0; return new LegacyRandom(BigInt.asUintN(64, BigInt(hash) ^ seed)); };
  }
  double(): number { return (this.bits(26) * 2 ** 27 + this.bits(27)) * 2 ** -53; }
  int(max: number): number {
    if ((max & (max - 1)) === 0) return Math.floor((max * this.bits(31)) / 2 ** 31);
    for (;;) { const a = this.bits(31), b = a % max; if (a - b + (max - 1) < 2 ** 31) return b; }
  }
}
/** The noise that says where the outer islands of the End are. */
export function endNoise(seed: bigint): (x: number, z: number) => number {
  const random = new LegacyRandom(seed);
  for (let i = 0; i < 17292; i++) random.bits(32);
  const x0 = random.double() * 256, y0 = random.double() * 256, p = Array.from({ length: 256 }, (_, i) => i);
  random.double();
  for (let i = 0; i < 256; i++) { const j = i + random.int(256 - i); [p[i], p[j]] = [p[j], p[i]]; }
  const G = (3 - Math.sqrt(3)) / 6, corner = (g: number, x: number, y: number) => { const t = 0.5 - x * x - y * y; return t < 0 ? 0 : t ** 4 * (GRADIENT[g * 3] * x + GRADIENT[g * 3 + 1] * y); };
  return (x, z) => {
    x += x0; z += y0;
    const s = (x + z) * 0.5 * (Math.sqrt(3) - 1), i = Math.floor(x + s), j = Math.floor(z + s), t = (i + j) * G, a = x - (i - t), b = z - (j - t), k = a > b ? 1 : 0, l = 1 - k;
    return 70 * (corner(p[(i + p[j & 255]) & 255] % 12, a, b) + corner(p[(i + k + p[(j + l) & 255]) & 255] % 12, a - k + G, b - l + G) + corner(p[(i + 1 + p[(j + 1) & 255]) & 255] % 12, a - 1 + 2 * G, b - 1 + 2 * G));
  };
}
/** The seed a text means in the game: a whole number, or the hash of the text. */
export function seedOf(text: string): bigint {
  const s = text.trim();
  if (/^[+-]?\d{1,19}$/.test(s)) { const n = BigInt(s.replace(/^\+/, '')); if (BigInt.asIntN(64, n) === n) return n; }
  let hash = 0;
  for (let i = 0; i < s.length; i++) hash = (hash * 31 + s.charCodeAt(i)) | 0;
  return BigInt(hash);
}
