using System.Security.Cryptography;
using System.Text;

namespace Mcs.Compiler;

/// Turns a GIF into the textures of an animated font (FontLib). The picture is cut into square tiles, every tile gets one
/// sheet with all its frames, and nearly transparent pixels on the sheet's border tell the text shader the frame size,
/// the number of frames and the duration.
///
/// The sheet format, the tile layout and the shaders come from "animated fonts" by JNNGL
/// (https://github.com/JNNGL/vanilla-shaders) and mapdeveloper, MIT License: see Data/animated_font/LICENSE.
/// This is a C# version of its generator.py with its own GIF reader.
public static class AnimatedFontBake
{
    public sealed class Error(string message) : Exception(message);

    /// Where the text is shown: chat has 9 pixels per line, displays and item lore 10; Line is one line (title, action bar, boss bar).
    public enum Place { Chat, Line, Display, Lore }

    public sealed record Clip(int W, int H, List<byte[]> Frames, double Seconds, string? Warning);

    /// One picture of the font. Frames.Length = 1: it never changes.
    internal sealed record Tile(byte[][] Frames);

    public sealed class Font
    {
        public string Name = "";
        public int Cols, Rows;
        public int TileSide;      // texture pixels per tile side
        public int Size;          // shown height and width of a tile (GUI pixels)
        public double Seconds;
        internal List<Tile> Tiles = new();
        internal int[] Grid = [];        // [row * Cols + col] → index in Tiles, -1: empty
        public string? Warning;
        public int Width => Cols * Size;
        public int Height => Rows * Size;
        public bool Animated => Tiles.Any(t => t.Frames.Length > 1);
    }

    /// The text of a font at one place. Lines: one string per text line; Files: resource pack files; Shader: needs the text shader.
    public sealed record Layout(string FontId, List<string> Lines, Dictionary<string, byte[]> Files, bool Shader);

    const int MaxSheet = 255;        // the metadata has one byte per number, and the game's font atlas is 256 pixels wide
    const int MaxFrames = 255, MaxTiles = 1024;
    const long MaxPixels = 100_000_000;

    static readonly Dictionary<string, Font> cache = new();

    public static Font Load(string file, int height, double seconds, int detail)
    {
        byte[] data;
        try { data = File.ReadAllBytes(file); }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { throw new Error(e.Message); }
        string options = FormattableString.Invariant($"|{height}|{seconds}|{detail}");
        string key = Convert.ToHexString(SHA256.HashData(data.Concat(Encoding.ASCII.GetBytes(options)).ToArray())).ToLowerInvariant();
        // the name depends on the content only, so every target version gets the same one
        string stem = System.Text.RegularExpressions.Regex.Replace(Path.GetFileNameWithoutExtension(file).ToLowerInvariant(), "[^a-z0-9_]", "_");
        string name = $"{stem}_{key[..6]}";
        lock (cache)
        {
            if (cache.TryGetValue(name + key, out var known)) return known;
            Clip clip;
            try { clip = DecodeGif(data); }
            catch (Exception e) when (e is IndexOutOfRangeException or ArgumentException or OverflowException) { throw new Error("not a valid GIF file (it ends too early or is damaged)"); }
            var font = Bake(clip, height, seconds, detail);
            font.Name = name;
            return cache[name + key] = font;
        }
    }

    // ================================================================ tiles

    static Font Bake(Clip clip, int height, double seconds, int detail)
    {
        int n = clip.Frames.Count;
        if (height == 0) height = Math.Min(clip.H, 64);
        int perLine = (int)Math.Ceiling(Math.Sqrt(n));
        int maxTile = (MaxSheet - 2) / perLine;
        int px, tile, size, rows;                       // picture height, tile side in the texture, tile side shown
        if (height % clip.H == 0)                       // every pixel becomes k x k: stays sharp
        {
            int k = height / clip.H;
            px = clip.H;
            rows = (px + maxTile - 1) / maxTile;
            tile = (px + rows - 1) / rows;
            size = tile * k;
        }
        else
        {
            int q = Math.Clamp(Math.Min(detail, clip.H / height), 1, maxTile);
            px = height * q;
            int maxSize = maxTile / q;
            rows = (height + maxSize - 1) / maxSize;
            size = (height + rows - 1) / rows;
            tile = size * q;
        }
        int pw = Math.Max(1, (int)Math.Round((double)clip.W * px / clip.H));
        int cols = (pw + tile - 1) / tile;
        if ((long)cols * rows > MaxTiles) throw new Error($"the picture needs {(long)cols * rows} tiles (at most {MaxTiles}). Use a smaller height, a smaller detail or fewer frames.");
        var font = new Font { Cols = cols, Rows = rows, TileSide = tile, Size = size, Seconds = seconds > 0 ? seconds : clip.Seconds, Warning = clip.Warning, Grid = new int[cols * rows] };
        if (font.Seconds >= 256) throw new Error("the animation is longer than 255 seconds.");

        int left = (cols * tile - pw) / 2, top = (rows * tile - px) / 2;
        var wx = Weights(clip.W, pw);
        var wy = Weights(clip.H, px);
        var frames = clip.Frames.Select(f => Resize(f, clip.W, wx, wy)).ToList();
        var seen = new Dictionary<string, int>();
        for (int r = 0; r < rows; r++)
            for (int c = 0; c < cols; c++)
            {
                var cut = new byte[n][];
                for (int f = 0; f < n; f++)
                {
                    cut[f] = new byte[tile * tile * 4];
                    for (int y = 0; y < tile; y++)
                    {
                        int sy = r * tile + y - top;
                        if (sy < 0 || sy >= px) continue;
                        int x0 = Math.Max(0, left - c * tile), x1 = Math.Min(tile, left + pw - c * tile);
                        if (x1 > x0) Array.Copy(frames[f], (sy * pw + c * tile + x0 - left) * 4, cut[f], (y * tile + x0) * 4, (x1 - x0) * 4);
                    }
                }
                if (cut.All(f => f.AsSpan().SequenceEqual(cut[0]))) cut = [cut[0]];
                if (cut.Length == 1 && cut[0].All(b => b == 0)) { font.Grid[r * cols + c] = -1; continue; }
                using var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
                foreach (var f in cut) hash.AppendData(f);
                string key = Convert.ToHexString(hash.GetHashAndReset());
                if (!seen.TryGetValue(key, out int at))
                {
                    seen[key] = at = font.Tiles.Count;
                    font.Tiles.Add(new Tile(cut));
                }
                font.Grid[r * cols + c] = at;
            }
        return font;
    }

    /// For every target pixel the source pixels it covers: the nearest one when enlarging, an area average when shrinking.
    static (int At, float Weight)[][] Weights(int from, int to)
    {
        var res = new (int, float)[to][];
        for (int i = 0; i < to; i++)
        {
            if (to >= from) { res[i] = [(Math.Min(from - 1, (int)((i + 0.5) * from / to)), 1f)]; continue; }
            double a = (double)i * from / to, b = (double)(i + 1) * from / to;
            var list = new List<(int, float)>();
            for (int s = (int)a; s < from && s < b; s++)
            {
                double part = Math.Min(b, s + 1) - Math.Max(a, s);
                if (part > 1e-9) list.Add((s, (float)(part / (b - a))));
            }
            res[i] = list.ToArray();
        }
        return res;
    }

    static byte[] Resize(byte[] src, int w, (int At, float Weight)[][] wx, (int At, float Weight)[][] wy)
    {
        int tw = wx.Length, th = wy.Length;
        var res = new byte[tw * th * 4];
        for (int y = 0; y < th; y++)
            for (int x = 0; x < tw; x++)
            {
                float r = 0, g = 0, b = 0, a = 0;      // colours weighted by alpha, so transparent pixels leave no dark edge
                foreach (var (sy, py) in wy[y])
                    foreach (var (sx, p) in wx[x])
                    {
                        int o = (sy * w + sx) * 4;
                        float k = p * py * src[o + 3];
                        r += k * src[o]; g += k * src[o + 1]; b += k * src[o + 2]; a += k;
                    }
                // the shader drops alpha below 0.1; clearing those also keeps pictures from looking like metadata (alpha 1)
                if (a < 26) continue;
                int d = (y * tw + x) * 4;
                res[d] = (byte)Math.Min(255, r / a + 0.5f); res[d + 1] = (byte)Math.Min(255, g / a + 0.5f);
                res[d + 2] = (byte)Math.Min(255, b / a + 0.5f); res[d + 3] = (byte)Math.Min(255, a + 0.5f);
            }
        return res;
    }

    /// The PNG of a tile. lift: GUI pixels the shader moves it up (a character cannot start higher than its own height).
    static byte[] Sheet(Font font, Tile t, int lift)
    {
        int s = font.TileSide, n = t.Frames.Length;
        if (n == 1 && lift == 0)
        {
            // a plain picture. The last column needs a pixel, or the game would make the character narrower.
            var px = (byte[])t.Frames[0].Clone();
            if (Enumerable.Range(0, s).All(y => px[(y * s + s - 1) * 4 + 3] == 0)) px[(s - 1) * 4 + 3] = 1;
            return ModelBake.EncodePng(s, s, px);
        }
        // at least 6 pixels wide: five of metadata and the corner
        int per = Math.Max((int)Math.Ceiling(Math.Sqrt(n)), (4 + s - 1) / s), side = per * s + 2;
        var img = new byte[side * side * 4];
        for (int i = 0; i < n; i++)
            for (int y = 0; y < s; y++)
                Array.Copy(t.Frames[i], y * s * 4, img, ((i / per * s + 1 + y) * side + i % per * s + 1) * 4, s * 4);
        void Meta(int x, int y, int a, int b, int c = 75)
        {
            int o = (y * side + x) * 4;
            img[o] = (byte)a; img[o + 1] = (byte)b; img[o + 2] = (byte)c; img[o + 3] = 1;
        }
        int whole = (int)font.Seconds, part = Math.Clamp((int)((font.Seconds - whole) * 255), whole == 0 ? 1 : 0, 255);
        Meta(0, 0, 149, 213);
        Meta(1, 0, side, side);
        Meta(2, 0, s, n);
        Meta(3, 0, whole, part);
        if (lift > 0) Meta(4, 0, lift & 255, lift >> 8);
        Meta(side - 1, 0, side - 1, 0);
        Meta(0, side - 1, 0, side - 1);
        Meta(side - 1, side - 1, side - 1, side - 1);
        return ModelBake.EncodePng(side, side, img);
    }

    // ================================================================ font and text

    // the private use area: three spaces, then one character per tile and height
    // not 0xE000 and 0xE001: Codegen.Dialog marks inputs with them
    const int Back = 0xE100, Empty = 0xE101, Return = 0xE102, First = 0xE103;

    static string Escape(int c) => "\\" + "u" + c.ToString("X4");

    public static Layout Arrange(Font font, Place place, string ns)
    {
        int size = font.Size, step = place switch { Place.Chat => 9, Place.Line => 0, _ => 10 };
        int lift = 0;
        var line = new int[font.Rows];
        var ascent = new int[font.Rows];
        int lines = 1;
        if (step == 0)
        {
            // centred on the text (its middle is 3 pixels above the baseline)
            int first = 3 + font.Height / 2;
            lift = Math.Max(0, first - (size - 1));
            for (int r = 0; r < font.Rows; r++) ascent[r] = first - lift - r * size;
        }
        else
        {
            int first = Math.Min(size - 1, 7);
            for (int r = 0; r < font.Rows; r++)
            {
                line[r] = r * size / step;
                ascent[r] = first - (r * size - line[r] * step);
            }
            lines = Math.Max(line[^1] + 1, (7 - first + font.Height + step - 1) / step);   // room for the whole picture
        }
        string suffix = place switch { Place.Chat => "chat", Place.Line => "line", _ => "text" };
        string textures = $"font/anim/{font.Name}" + (lift > 0 ? $"_up{lift}" : "");
        var files = new Dictionary<string, byte[]>();
        for (int i = 0; i < font.Tiles.Count; i++) files[$"assets/{ns}/textures/{textures}/{i}.png"] = Sheet(font, font.Tiles[i], lift);

        int next = First;
        var chars = new Dictionary<(int Tile, int Ascent), char>();
        var providers = new List<string>
        {
            $"{{\"type\":\"space\",\"advances\":{{\"{Escape(Back)}\":-1,\"{Escape(Empty)}\":{size + 1},\"{Escape(Return)}\":{-(font.Width + 1)}}}}}",
        };
        var text = Enumerable.Range(0, lines).Select(_ => new StringBuilder()).ToList();
        for (int r = 0; r < font.Rows; r++)
        {
            var sb = text[line[r]];
            if (sb.Length > 0) sb.Append((char)Return);
            for (int c = 0; c < font.Cols; c++)
            {
                if (c > 0) sb.Append((char)Back);       // a character is one pixel wider than its picture
                int t = font.Grid[r * font.Cols + c];
                if (t < 0) { sb.Append((char)Empty); continue; }
                if (!chars.TryGetValue((t, ascent[r]), out char ch))
                {
                    chars[(t, ascent[r])] = ch = (char)next++;
                    providers.Add($"{{\"type\":\"bitmap\",\"file\":\"{ns}:{textures}/{t}.png\",\"ascent\":{ascent[r]},\"height\":{size},\"chars\":[\"{Escape(ch)}\"]}}");
                }
                sb.Append(ch);
            }
        }
        string id = $"anim/{font.Name}_{suffix}";
        files[$"assets/{ns}/font/{id}.json"] = Encoding.UTF8.GetBytes("{\"providers\":[\n" + string.Join(",\n", providers) + "\n]}\n");
        return new Layout($"{ns}:{id}", text.Select(x => x.ToString()).ToList(), files, font.Animated || lift > 0 && font.Tiles.Count > 0);
    }

    // ================================================================ shader

    static string Resource(string name)
    {
        using var s = typeof(AnimatedFontBake).Assembly.GetManifestResourceStream("animated_font/" + name)!;
        using var r = new StreamReader(s, Encoding.UTF8);
        return r.ReadToEnd().Replace("\r\n", "\n");
    }

    public const string LicenseFile = "LICENSE-animated-font.txt";
    public static string License => Resource("LICENSE");

    /// core/text of Minecraft 26.3 or 26.4+ with animated characters: (file name, text)
    public static IEnumerable<(string File, string Text)> Shader(bool v26_4)
    {
        // text in the world (fog, light): 26.4 has one macro for it
        string world = (v26_4 ? "#ifdef AFFECTED_BY_FOG_AND_LIGHT" : "#if !defined(IS_GUI) && !defined(IS_SEE_THROUGH)") + "\n#define WORLD_TEXT\n#endif";
        yield return ("text.vsh", Resource("text.vsh").Replace("//@WORLD_TEXT", world));
        yield return ("text.fsh", Resource(v26_4 ? "text_26_4.fsh" : "text_26_3.fsh").Replace("//@WORLD_TEXT", world));
    }

    // ================================================================ GIF

    public static Clip DecodeGif(byte[] d)
    {
        if (d.Length < 14 || d[0] != 'G' || d[1] != 'I' || d[2] != 'F') throw new Error("not a GIF file");
        int U16(int o) => d[o] | d[o + 1] << 8;
        int w = U16(6), h = U16(8), at = 13;
        if (w == 0 || h == 0) throw new Error("the GIF has no size");
        byte[]? global = null;
        if ((d[10] & 0x80) != 0) { int len = 3 * (2 << (d[10] & 7)); global = d.AsSpan(at, len).ToArray(); at += len; }
        if ((long)w * h > MaxPixels) throw new Error(TooLarge);
        var canvas = new byte[w * h * 4];
        var frames = new List<byte[]>();
        var delays = new List<int>();               // 1/100 s
        int delay = 0, clear = -1, disposal = 0;
        while (at < d.Length && d[at] != 0x3B)
        {
            int kind = d[at++];
            if (kind == 0x21)
            {
                int label = d[at++];
                if (label == 0xF9 && d[at] >= 4)
                {
                    int flags = d[at + 1];
                    disposal = flags >> 2 & 7;
                    delay = U16(at + 2);
                    clear = (flags & 1) != 0 ? d[at + 4] : -1;
                }
                while (d[at] != 0) at += d[at] + 1;
                at++;
                continue;
            }
            if (kind == 0) continue;                // padding
            if (kind != 0x2C) throw new ArgumentException("block");
            int fx = U16(at), fy = U16(at + 2), fw = U16(at + 4), fh = U16(at + 6), f = d[at + 8];
            at += 9;
            var palette = global;
            if ((f & 0x80) != 0) { int len = 3 * (2 << (f & 7)); palette = d.AsSpan(at, len).ToArray(); at += len; }
            if (palette == null) throw new Error("the GIF has no colour table");
            int min = d[at++];
            var body = new MemoryStream();
            while (d[at] != 0) { body.Write(d, at + 1, d[at]); at += d[at] + 1; }
            at++;
            if ((long)w * h * (frames.Count + 1) > MaxPixels || (long)fw * fh > MaxPixels) throw new Error(TooLarge);
            var index = Lzw(body.ToArray(), min, fw * fh);
            var before = disposal == 3 ? (byte[])canvas.Clone() : null;
            int row = 0;
            foreach (int y in RowOrder(fh, (f & 0x40) != 0))
            {
                for (int x = 0; x < fw; x++)
                {
                    int c = index[row * fw + x];
                    if (c == clear || c < 0 || c * 3 + 2 >= palette.Length || fx + x >= w || fy + y >= h) continue;
                    int o = ((fy + y) * w + fx + x) * 4;
                    canvas[o] = palette[c * 3]; canvas[o + 1] = palette[c * 3 + 1]; canvas[o + 2] = palette[c * 3 + 2]; canvas[o + 3] = 255;
                }
                row++;
            }
            frames.Add((byte[])canvas.Clone());
            delays.Add(delay < 2 ? 10 : delay);     // like browsers: 0 and 1 mean "not given"
            if (disposal == 2)
                for (int y = fy; y < Math.Min(h, fy + fh); y++)
                    if (fx < w) Array.Clear(canvas, (y * w + fx) * 4, Math.Min(fw, w - fx) * 4);
            if (before != null) canvas = before;
            delay = 0; clear = -1; disposal = 0;
        }
        if (frames.Count == 0) throw new Error("the GIF has no picture");
        return Even(w, h, frames, delays);
    }

    const string TooLarge = "the GIF is too large (more than 100 million pixels in all frames): make it smaller or shorter.";

    static IEnumerable<int> RowOrder(int h, bool interlaced)
    {
        if (!interlaced) return Enumerable.Range(0, h);
        return new[] { (0, 8), (4, 8), (2, 4), (1, 2) }.SelectMany(p => Enumerable.Range(0, h).Where(y => y >= p.Item1 && (y - p.Item1) % p.Item2 == 0));
    }

    /// The shader shows every frame for the same time: a GIF with uneven frames, or with too many, is sampled again.
    static Clip Even(int w, int h, List<byte[]> frames, List<int> delays)
    {
        int total = delays.Sum(), n = frames.Count;
        // 30 frames per second are 3 and 4 hundredths in turn: that counts as even
        int want = delays.Max() - delays.Min() <= 1 ? n : (int)Math.Min(100_000, Math.Round((double)total / delays.Min()));
        string? warning = n > MaxFrames ? $"the GIF has {n} frames, {MaxFrames} of them are shown." : null;
        want = Math.Clamp(want, 1, MaxFrames);
        if (want == n) return new(w, h, frames, total / 100.0, null);
        var ends = new int[n];
        for (int i = 0, t = 0; i < n; i++) ends[i] = t += delays[i];
        var picked = Enumerable.Range(0, want).Select(i => frames[Math.Max(0, Array.FindIndex(ends, e => e > (i + 0.5) * total / want))]).ToList();
        return new(w, h, picked, total / 100.0, warning);
    }

    static int[] Lzw(byte[] data, int min, int count)
    {
        if (min is < 1 or > 11) throw new ArgumentException("LZW");
        var res = new int[count];
        Array.Fill(res, -1);
        int clear = 1 << min, end = clear + 1, size = min + 1, next = end + 1, prev = -1, first = 0, n = 0;
        var prefix = new int[4096];
        var suffix = new int[4096];
        var stack = new int[4097];
        for (int i = 0; i < clear; i++) suffix[i] = i;
        int bits = 0, have = 0, at = 0;
        while (n < count)
        {
            while (have < size)
            {
                if (at >= data.Length) return res;  // cut off: the rest stays as it was
                bits |= data[at++] << have;
                have += 8;
            }
            int code = bits & (1 << size) - 1;
            bits >>= size;
            have -= size;
            if (code == clear) { size = min + 1; next = end + 1; prev = -1; continue; }
            if (code == end) break;
            if (prev < 0)
            {
                if (code >= clear) throw new ArgumentException("LZW");
                res[n++] = first = prev = code;
                continue;
            }
            if (code > next) throw new ArgumentException("LZW");
            int top = 0, c = code;
            if (code == next) { stack[top++] = first; c = prev; }
            while (c >= clear) { stack[top++] = suffix[c]; c = prefix[c]; }
            stack[top++] = first = c;
            while (top > 0 && n < count) res[n++] = stack[--top];
            if (next < 4096)
            {
                prefix[next] = prev;
                suffix[next] = first;
                if (++next == 1 << size && size < 12) size++;
            }
            prev = code;
        }
        return res;
    }
}
