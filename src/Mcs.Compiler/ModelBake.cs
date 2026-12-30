using System.IO.Compression;
using System.Numerics;
using System.Text.Json;

namespace Mcs.Compiler;

/// Reads a skinned glTF 2.0 model (.gltf / .glb) and turns it into what ModelLib needs: every triangle becomes two
/// flat right-triangle plates (a resource-pack model element with a triangle-shaped alpha mask), grouped by the bone
/// that moves most of its corners, plus the pose of every bone at every game tick of every animation.
/// 1 glTF unit is 1 block (times the scale given to Model.Spawn).
public static class ModelBake
{
    public sealed class Error(string message) : Exception(message);

    /// One flat triangle in the bone's model space: a rectangle W×H (mesh units) whose corner is at Corner, with the
    /// element rotated by Euler angles (degrees, Z·Y·X order like the game's EulerXYZ rotation).
    public sealed record Plate(Vector3 Corner, float W, float H, Vector3 Euler, int Color);

    public sealed class Bone
    {
        public int Index;
        public string Name = "";
        public Vector3 Center;          // mesh-space centre of the bone's geometry (the model is built around it)
        public float Unit;              // model blocks per mesh unit (so the geometry fits in the model's limits)
        public List<Plate> Plates = new();
        internal int Node = -1;
        internal Matrix4x4 InverseBind = Matrix4x4.Identity;
    }

    public readonly record struct Pose(Vector3 T, Quaternion Q, Vector3 S);

    public sealed class Animation
    {
        public string Name = "";
        public int Ticks;               // duration
        public Pose[][] Frames = [];    // [tick][bone]
    }

    public sealed class Result
    {
        public List<Bone> Bones = new();
        public List<Animation> Animations = new();
        public List<(byte R, byte G, byte B)> Palette = new();
        public Pose[] Rest = [];
        public int Plates;
        public List<string> Warnings = new();
    }

    public const int MaxPalette = 64, WarnPlates = 8000, MaxPlates = 40000;

    public static Result Load(string file, float scale)
    {
        try { return Bake(file, scale); }
        catch (Error) { throw; }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { throw new Error(e.Message); }
        catch (Exception e) when (e is JsonException or KeyNotFoundException or IndexOutOfRangeException or ArgumentException
                                      or InvalidOperationException or FormatException or OverflowException or InvalidDataException)
        {
            throw new Error($"not a valid glTF 2.0 file ({e.Message})");
        }
    }

    sealed class Doc
    {
        public JsonElement Root;
        public List<byte[]> Buffers = new();
        public List<JsonElement> Views = new(), Accessors = new();
        public string Dir = "";

        public float[] Floats(int index, out int width)
        {
            var a = Accessors[index];
            if (a.TryGetProperty("sparse", out _)) throw new Error("sparse accessors are not supported");
            width = a.GetProperty("type").GetString() switch { "SCALAR" => 1, "VEC2" => 2, "VEC3" => 3, "VEC4" => 4, "MAT4" => 16, var t => throw new Error($"unexpected accessor type {t}") };
            int component = a.GetProperty("componentType").GetInt32();
            int size = component switch { 5126 or 5125 => 4, 5122 or 5123 => 2, 5120 or 5121 => 1, _ => throw new Error($"unexpected component type {component}") };
            int count = a.GetProperty("count").GetInt32();
            if (count < 0 || count > 4_000_000) throw new Error($"an accessor has {count} elements");
            bool norm = a.TryGetProperty("normalized", out var nv) && nv.GetBoolean();
            var values = new float[count * width];
            if (!a.TryGetProperty("bufferView", out var bvIndex)) return values;
            var view = Views[bvIndex.GetInt32()];
            var buffer = Buffers[view.GetProperty("buffer").GetInt32()];
            int offset = Int(view, "byteOffset", 0) + Int(a, "byteOffset", 0);
            int stride = Int(view, "byteStride", size * width);
            for (int i = 0; i < count; i++)
                for (int c = 0; c < width; c++)
                {
                    int p = checked(offset + i * stride + c * size);
                    float v = component switch
                    {
                        5126 => BitConverter.ToSingle(buffer, p),
                        5120 => norm ? Math.Max((sbyte)buffer[p] / 127f, -1) : (sbyte)buffer[p],
                        5121 => norm ? buffer[p] / 255f : buffer[p],
                        5122 => norm ? Math.Max(BitConverter.ToInt16(buffer, p) / 32767f, -1) : BitConverter.ToInt16(buffer, p),
                        5123 => norm ? BitConverter.ToUInt16(buffer, p) / 65535f : BitConverter.ToUInt16(buffer, p),
                        _ => BitConverter.ToUInt32(buffer, p),
                    };
                    values[i * width + c] = float.IsFinite(v) ? v : 0;
                }
            return values;
        }

        public int[] Ints(int index) => Floats(index, out _).Select(f => (int)f).ToArray();
    }

    static int Int(JsonElement e, string k, int d) => e.TryGetProperty(k, out var v) ? v.GetInt32() : d;
    static IEnumerable<JsonElement> Items(JsonElement e, string k) => e.TryGetProperty(k, out var a) ? a.EnumerateArray() : Enumerable.Empty<JsonElement>();
    static float[]? Fl(JsonElement e, string k) => e.TryGetProperty(k, out var a) ? a.EnumerateArray().Select(x => x.GetSingle()).ToArray() : null;

    sealed class Channel { public float[] Times = []; public float[] Values = []; public int Width; public bool Step, Cubic; }
    sealed class Node
    {
        public int Parent = -1; public string Name = "";
        public Vector3 T = Vector3.Zero, S = Vector3.One; public Quaternion R = Quaternion.Identity; public Matrix4x4? Matrix;
        public Channel? TA, RA, SA;
    }

    static Doc Open(string file)
    {
        byte[] data = File.ReadAllBytes(file);
        byte[]? binary = null;
        ReadOnlyMemory<byte> json = data;
        if (data.Length >= 20 && BitConverter.ToUInt32(data, 0) == 0x46546C67)
            for (int at = 12; at + 8 <= data.Length;)
            {
                int size = checked((int)BitConverter.ToUInt32(data, at));
                uint type = BitConverter.ToUInt32(data, at + 4);
                if (type == 0x4E4F534A) json = data.AsMemory(at + 8, size);
                else if (type == 0x004E4942) binary = data.AsSpan(at + 8, size).ToArray();
                at = checked(at + 8 + size);
            }
        var doc = new Doc { Root = JsonDocument.Parse(json).RootElement.Clone(), Dir = Path.GetDirectoryName(Path.GetFullPath(file))! };
        foreach (var b in Items(doc.Root, "buffers"))
        {
            if (!b.TryGetProperty("uri", out var uri)) doc.Buffers.Add(binary ?? throw new Error("the file has no binary chunk"));
            else doc.Buffers.Add(Uri(doc, uri.GetString()!));
        }
        doc.Views = Items(doc.Root, "bufferViews").ToList();
        doc.Accessors = Items(doc.Root, "accessors").ToList();
        return doc;
    }

    static byte[] Uri(Doc doc, string u)
    {
        if (u.StartsWith("data:")) return Convert.FromBase64String(u[(u.IndexOf(',') + 1)..]);
        string rel = System.Uri.UnescapeDataString(u);
        if (Path.IsPathRooted(rel) || rel.Split('/', '\\').Contains("..")) throw new Error($"'{rel}' must be next to the model file");
        return File.ReadAllBytes(Path.Combine(doc.Dir, rel));
    }

    // ---------------------------------------------------------------- PNG
    internal sealed record Image(int W, int H, byte[] Rgba);

    internal static Image? DecodePng(byte[] d)
    {
        if (d.Length < 33 || d[0] != 0x89 || d[1] != 'P') return null;
        int w = 0, h = 0, depth = 0, type = 0, interlace = 0;
        var idat = new MemoryStream(); byte[]? plte = null, trns = null;
        for (int at = 8; at + 8 <= d.Length;)
        {
            int len = (d[at] << 24) | (d[at + 1] << 16) | (d[at + 2] << 8) | d[at + 3];
            string name = System.Text.Encoding.ASCII.GetString(d, at + 4, 4);
            int body = at + 8;
            if (name == "IHDR") { w = (d[body] << 24) | (d[body + 1] << 16) | (d[body + 2] << 8) | d[body + 3]; h = (d[body + 4] << 24) | (d[body + 5] << 16) | (d[body + 6] << 8) | d[body + 7]; depth = d[body + 8]; type = d[body + 9]; interlace = d[body + 12]; }
            else if (name == "PLTE") plte = d.AsSpan(body, len).ToArray();
            else if (name == "tRNS") trns = d.AsSpan(body, len).ToArray();
            else if (name == "IDAT") idat.Write(d, body, len);
            else if (name == "IEND") break;
            at = body + len + 4;
        }
        bool packed = depth is 1 or 2 or 4 && type is 0 or 3;   // several pixels in a byte
        if (depth != 8 && !packed || interlace != 0 || w <= 0 || h <= 0 || w > 8192 || h > 8192) return null;
        int chans = type switch { 0 => 1, 2 => 3, 3 => 1, 4 => 2, 6 => 4, _ => 0 };
        if (chans == 0) return null;
        idat.Position = 0;
        int stride = packed ? (w * depth + 7) / 8 : w * chans;
        var raw = new byte[h * (1 + stride)];
        using (var z = new ZLibStream(idat, CompressionMode.Decompress)) z.ReadExactly(raw);
        var px = new byte[h * stride];
        for (int y = 0; y < h; y++)
        {
            int f = raw[y * (stride + 1)], src = y * (stride + 1) + 1, dst = y * stride;
            for (int x = 0; x < stride; x++)
            {
                int a = x >= chans ? px[dst + x - chans] : 0, b = y > 0 ? px[dst - stride + x] : 0, c = x >= chans && y > 0 ? px[dst - stride + x - chans] : 0;
                int v = raw[src + x];
                v += f switch
                {
                    1 => a, 2 => b, 3 => (a + b) / 2,
                    4 => Paeth(a, b, c),
                    _ => 0,
                };
                px[dst + x] = (byte)v;
            }
        }
        if (packed)
        {
            var one = new byte[w * h];
            int most = (1 << depth) - 1;
            for (int y = 0; y < h; y++)
                for (int x = 0; x < w; x++)
                {
                    int v = px[y * stride + x * depth / 8] >> (8 - depth - x * depth % 8) & most;
                    one[y * w + x] = (byte)(type == 0 ? v * 255 / most : v);
                }
            px = one;
        }
        var rgba = new byte[w * h * 4];
        for (int i = 0; i < w * h; i++)
        {
            byte r, g, b, al = 255;
            switch (type)
            {
                case 0: r = g = b = px[i]; break;
                case 2: r = px[i * 3]; g = px[i * 3 + 1]; b = px[i * 3 + 2]; break;
                case 3: { int k = px[i] * 3; if (plte == null || k + 2 >= plte.Length) return null; r = plte[k]; g = plte[k + 1]; b = plte[k + 2]; if (trns != null && px[i] < trns.Length) al = trns[px[i]]; break; }
                case 4: r = g = b = px[i * 2]; al = px[i * 2 + 1]; break;
                default: r = px[i * 4]; g = px[i * 4 + 1]; b = px[i * 4 + 2]; al = px[i * 4 + 3]; break;
            }
            rgba[i * 4] = r; rgba[i * 4 + 1] = g; rgba[i * 4 + 2] = b; rgba[i * 4 + 3] = al;
        }
        return new Image(w, h, rgba);
    }

    static int Paeth(int a, int b, int c)
    {
        int p = a + b - c, pa = Math.Abs(p - a), pb = Math.Abs(p - b), pc = Math.Abs(p - c);
        return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
    }

    static float ToLinear(float s) => s <= 0.04045f ? s / 12.92f : MathF.Pow((s + 0.055f) / 1.055f, 2.4f);
    static float ToSrgb(float l) { l = Math.Clamp(l, 0, 1); return l <= 0.0031308f ? l * 12.92f : 1.055f * MathF.Pow(l, 1 / 2.4f) - 0.055f; }

    // ---------------------------------------------------------------- the model
    static Result Bake(string file, float scale)
    {
        var doc = Open(file);
        var result = new Result();
        var raw = Items(doc.Root, "nodes").ToList();
        var nodes = raw.Select(n =>
        {
            var node = new Node { Name = n.TryGetProperty("name", out var nm) ? nm.GetString() ?? "" : "" };
            if (Fl(n, "matrix") is { Length: 16 } m) node.Matrix = new Matrix4x4(m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7], m[8], m[9], m[10], m[11], m[12], m[13], m[14], m[15]);
            if (Fl(n, "translation") is { } t) node.T = new Vector3(t[0], t[1], t[2]);
            if (Fl(n, "rotation") is { } r) node.R = Quaternion.Normalize(new Quaternion(r[0], r[1], r[2], r[3]));
            if (Fl(n, "scale") is { } s) node.S = new Vector3(s[0], s[1], s[2]);
            return node;
        }).ToList();
        for (int i = 0; i < raw.Count; i++)
            if (raw[i].TryGetProperty("children", out var ch)) foreach (var c in ch.EnumerateArray()) nodes[c.GetInt32()].Parent = i;

        Matrix4x4 Local(Node n, float time, bool animated)
        {
            if (n.Matrix is { } m && !(animated && (n.TA != null || n.RA != null || n.SA != null))) return m;
            var t = n.T; var r = n.R; var s = n.S;
            if (animated)
            {
                if (n.TA != null) t = Sample3(n.TA, time);
                if (n.RA != null) r = SampleQ(n.RA, time);
                if (n.SA != null) s = Sample3(n.SA, time);
            }
            return Matrix4x4.CreateScale(s) * Matrix4x4.CreateFromQuaternion(r) * Matrix4x4.CreateTranslation(t);
        }
        Matrix4x4 World(int i, float time, bool animated, Dictionary<int, Matrix4x4> memo)
        {
            if (memo.TryGetValue(i, out var w)) return w;
            var m = Local(nodes[i], time, animated);
            if (nodes[i].Parent >= 0) m *= World(nodes[i].Parent, time, animated, memo);
            return memo[i] = m;
        }

        // bones: the joints of the first skin, then one rigid bone for every other node that carries a mesh
        var bones = result.Bones;
        var jointBone = new Dictionary<int, int>();
        var skins = Items(doc.Root, "skins").ToList();
        if (skins.Count > 0)
        {
            var joints = skins[0].GetProperty("joints").EnumerateArray().Select(j => j.GetInt32()).ToList();
            float[]? ibm = skins[0].TryGetProperty("inverseBindMatrices", out var ib) ? doc.Floats(ib.GetInt32(), out _) : null;
            for (int j = 0; j < joints.Count; j++)
            {
                var b = new Bone { Index = j, Node = joints[j], Name = nodes[joints[j]].Name };
                if (ibm != null) { var m = ibm.AsSpan(j * 16, 16); b.InverseBind = new Matrix4x4(m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7], m[8], m[9], m[10], m[11], m[12], m[13], m[14], m[15]); }
                bones.Add(b); jointBone[joints[j]] = j;
            }
        }
        var rigid = new Dictionary<int, int>();
        var materials = Items(doc.Root, "materials").ToList();
        var meshes = Items(doc.Root, "meshes").ToList();
        var imageCache = new Dictionary<int, Image?>();
        Image? ImageOf(int texture)
        {
            var tex = doc.Root.GetProperty("textures")[texture];
            int src = tex.GetProperty("source").GetInt32();
            if (imageCache.TryGetValue(src, out var im)) return im;
            var img = doc.Root.GetProperty("images")[src];
            byte[] bytes = img.TryGetProperty("bufferView", out var bv)
                ? doc.Buffers[doc.Views[bv.GetInt32()].GetProperty("buffer").GetInt32()].AsSpan(Int(doc.Views[bv.GetInt32()], "byteOffset", 0), doc.Views[bv.GetInt32()].GetProperty("byteLength").GetInt32()).ToArray()
                : Uri(doc, img.GetProperty("uri").GetString()!);
            im = DecodePng(bytes);
            if (im == null) result.Warnings.Add($"texture {src} is not an 8-bit PNG (JPEG and 16-bit images are not supported): its triangles use the material's base color. Export the texture as PNG.");
            return imageCache[src] = im;
        }

        var tris = new List<(int Bone, Vector3 A, Vector3 B, Vector3 C, Vector3 N, float R, float G, float Bl)>();
        var nodeOf = nodes.Select((_, i) => i).Where(i => raw[i].TryGetProperty("mesh", out _)).ToList();
        foreach (int ni in nodeOf)
        {
            bool skinned = raw[ni].TryGetProperty("skin", out _);
            var mesh = meshes[raw[ni].GetProperty("mesh").GetInt32()];
            foreach (var prim in Items(mesh, "primitives"))
            {
                int mode = Int(prim, "mode", 4);
                if (mode != 4) throw new Error("only triangle meshes are supported (apply Triangulate in Blender)");
                var at = prim.GetProperty("attributes");
                var pos = doc.Floats(at.GetProperty("POSITION").GetInt32(), out _);
                int vcount = pos.Length / 3;
                int[] idx = prim.TryGetProperty("indices", out var ii) ? doc.Ints(ii.GetInt32()) : Enumerable.Range(0, vcount).ToArray();
                float[]? uv = at.TryGetProperty("TEXCOORD_0", out var tc) ? doc.Floats(tc.GetInt32(), out _) : null;
                float[]? col = null; int colw = 0;
                if (at.TryGetProperty("COLOR_0", out var cc)) col = doc.Floats(cc.GetInt32(), out colw);
                float[]? jw = null, wt = null;
                if (skinned && at.TryGetProperty("JOINTS_0", out var jj) && at.TryGetProperty("WEIGHTS_0", out var ww)) { jw = doc.Floats(jj.GetInt32(), out _); wt = doc.Floats(ww.GetInt32(), out _); }
                var skinJoints = skinned && skins.Count > 0 ? skins[Math.Min(raw[ni].GetProperty("skin").GetInt32(), skins.Count - 1)].GetProperty("joints").EnumerateArray().Select(j => j.GetInt32()).ToList() : null;
                // material colour
                float[] baseColor = [1, 1, 1, 1]; int baseTex = -1;
                if (prim.TryGetProperty("material", out var mi) && materials[mi.GetInt32()].TryGetProperty("pbrMetallicRoughness", out var pbr))
                {
                    if (Fl(pbr, "baseColorFactor") is { Length: 4 } f) baseColor = f;
                    if (pbr.TryGetProperty("baseColorTexture", out var bt)) baseTex = bt.GetProperty("index").GetInt32();
                }
                Image? image = baseTex >= 0 ? ImageOf(baseTex) : null;
                int RigidBone()
                {
                    if (rigid.TryGetValue(ni, out int rb)) return rb;
                    bones.Add(new Bone { Index = bones.Count, Node = ni, Name = nodes[ni].Name });
                    return rigid[ni] = bones.Count - 1;
                }
                int fallback = skinned ? 0 : RigidBone();
                if (skinned && bones.Count == 0) throw new Error("the mesh has a skin without joints");
                for (int k = 0; k + 2 < idx.Length; k += 3)
                {
                    int i0 = idx[k], i1 = idx[k + 1], i2 = idx[k + 2];
                    Vector3 P(int i) => new(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
                    var A = P(i0); var B = P(i1); var C = P(i2);
                    var N = Vector3.Cross(B - A, C - A);
                    if (N.LengthSquared() < 1e-14f) continue;
                    int bone = fallback;
                    if (jw != null && wt != null && skinJoints != null)
                    {
                        var sum = new Dictionary<int, float>();
                        foreach (int i in new[] { i0, i1, i2 })
                            for (int c = 0; c < 4; c++)
                            {
                                if (wt[i * 4 + c] <= 0) continue;
                                int jn = skinJoints[(int)jw[i * 4 + c]];
                                int jb = jointBone.TryGetValue(jn, out int x) ? x : 0;
                                sum[jb] = sum.GetValueOrDefault(jb) + wt[i * 4 + c];
                            }
                        if (sum.Count > 0) bone = sum.MaxBy(kv => kv.Value).Key;
                    }
                    // colour at the triangle's centre, in linear space, then sRGB
                    float r = baseColor[0], g = baseColor[1], b = baseColor[2];
                    if (col != null)
                    {
                        float cr = 0, cg = 0, cb = 0;
                        foreach (int i in new[] { i0, i1, i2 }) { cr += col[i * colw]; cg += col[i * colw + 1]; cb += col[i * colw + 2]; }
                        r *= cr / 3; g *= cg / 3; b *= cb / 3;
                    }
                    if (image != null && uv != null)
                    {
                        float u = (uv[i0 * 2] + uv[i1 * 2] + uv[i2 * 2]) / 3, v = (uv[i0 * 2 + 1] + uv[i1 * 2 + 1] + uv[i2 * 2 + 1]) / 3;
                        u -= MathF.Floor(u); v -= MathF.Floor(v);
                        int px = Math.Min(image.W - 1, (int)(u * image.W)), py = Math.Min(image.H - 1, (int)(v * image.H));
                        int o = (py * image.W + px) * 4;
                        r *= ToLinear(image.Rgba[o] / 255f); g *= ToLinear(image.Rgba[o + 1] / 255f); b *= ToLinear(image.Rgba[o + 2] / 255f);
                    }
                    tris.Add((bone, A, B, C, N, ToSrgb(r), ToSrgb(g), ToSrgb(b)));
                }
            }
        }
        if (bones.Count == 0 || tris.Count == 0) throw new Error("the file has no mesh");
        if (tris.Count * 2 > MaxPlates) throw new Error($"the model has {tris.Count} triangles ({tris.Count * 2} plates): too many (at most {MaxPlates / 2}). Reduce it in Blender with the Decimate modifier.");

        // palette: 4 bits per channel buckets, the most used ones win, the rest map to the nearest
        var buckets = tris.GroupBy(t => (Q(t.R), Q(t.G), Q(t.Bl))).OrderByDescending(g => g.Count()).ToList();
        static int Q(float v) => Math.Clamp((int)MathF.Round(v * 255) >> 4, 0, 15);
        foreach (var g in buckets.Take(MaxPalette))
        {
            var members = g.ToList();
            result.Palette.Add(((byte)Math.Round(members.Average(t => t.R) * 255), (byte)Math.Round(members.Average(t => t.G) * 255), (byte)Math.Round(members.Average(t => t.Bl) * 255)));
        }
        int Nearest(float r, float g, float b)
        {
            int best = 0; double bd = double.MaxValue;
            for (int i = 0; i < result.Palette.Count; i++)
            {
                var p = result.Palette[i];
                double d = Math.Pow(p.R / 255.0 - r, 2) + Math.Pow(p.G / 255.0 - g, 2) + Math.Pow(p.B / 255.0 - b, 2);
                if (d < bd) { bd = d; best = i; }
            }
            return best;
        }

        // plates (mesh space), then each bone's centre and unit
        var raws = bones.Select(_ => new List<(Vector3 Corner, float W, float H, Vector3 Euler, int Color)>()).ToList();
        foreach (var t in tris)
        {
            int color = Nearest(t.R, t.G, t.Bl);
            var pts = new[] { t.A, t.B, t.C };
            // longest edge = base; the altitude from the opposite corner splits the triangle into two right triangles
            int bi = 0; float bl = 0;
            for (int e = 0; e < 3; e++) { float l = (pts[(e + 1) % 3] - pts[e]).LengthSquared(); if (l > bl) { bl = l; bi = e; } }
            var P0 = pts[bi]; var P1 = pts[(bi + 1) % 3]; var Cx = pts[(bi + 2) % 3];
            var dir = Vector3.Normalize(P1 - P0);
            var F = P0 + dir * Vector3.Dot(Cx - P0, dir);
            foreach (var A in new[] { P0, P1 })
            {
                var e1 = A - F; var e2 = Cx - F;
                float a = e1.Length(), h = e2.Length();
                if (a < 1e-6f || h < 1e-6f) continue;
                var ux = e1 / a; var uz = e2 / h;
                var n = Vector3.Cross(uz, ux);
                if (Vector3.Dot(n, t.N) < 0) { (ux, uz) = (uz, ux); (a, h) = (h, a); n = Vector3.Cross(uz, ux); }
                // a little bigger, from a corner pushed outwards, so neighbouring plates overlap instead of leaving cracks
                const float Pad = 0.02f;
                raws[t.Bone].Add((F - Pad * (a * ux + h * uz), a * (1 + 2 * Pad), h * (1 + 2 * Pad), Euler(ux, n, uz), color));
            }
        }
        foreach (var b in bones)
        {
            var list = raws[b.Index];
            if (list.Count == 0) continue;
            var pts = list.SelectMany(p => new[] { p.Corner, p.Corner + RotateXZ(p.Euler, p.W, 0), p.Corner + RotateXZ(p.Euler, 0, p.H), p.Corner + RotateXZ(p.Euler, p.W, p.H) }).ToList();
            var lo = pts.Aggregate(Vector3.Min); var hi = pts.Aggregate(Vector3.Max);
            b.Center = (lo + hi) / 2;
            float extent = Math.Max(Math.Max(hi.X - lo.X, hi.Y - lo.Y), hi.Z - lo.Z) / 2;
            float edge = list.Max(p => Math.Max(p.W, p.H));
            b.Unit = 0.6f / Math.Max(Math.Max(extent, edge), 1e-6f);
            foreach (var p in list) b.Plates.Add(new Plate(p.Corner - b.Center, p.W, p.H, p.Euler, p.Color));
        }
        result.Plates = bones.Sum(b => b.Plates.Count);
        if (result.Plates > WarnPlates) result.Warnings.Add($"the model has {result.Plates} plates: it may be slow to load and draw. Reduce the triangles in Blender (Decimate modifier).");

        // animations: the pose of every bone at every tick
        foreach (var anim in Items(doc.Root, "animations"))
        {
            foreach (var n in nodes) { n.TA = n.RA = n.SA = null; }
            float duration = 0;
            foreach (var c in Items(anim, "channels"))
            {
                var s = anim.GetProperty("samplers")[c.GetProperty("sampler").GetInt32()];
                var target = c.GetProperty("target");
                if (!target.TryGetProperty("node", out var nd)) continue;
                string path = target.GetProperty("path").GetString()!;
                if (path is not ("translation" or "rotation" or "scale")) continue;
                string interp = s.TryGetProperty("interpolation", out var ip) ? ip.GetString()! : "LINEAR";
                var ch = new Channel { Times = doc.Floats(s.GetProperty("input").GetInt32(), out _), Step = interp == "STEP", Cubic = interp == "CUBICSPLINE" };
                ch.Values = doc.Floats(s.GetProperty("output").GetInt32(), out ch.Width);
                if (ch.Times.Length == 0) continue;
                duration = Math.Max(duration, ch.Times[^1]);
                var node = nodes[nd.GetInt32()];
                if (path == "translation") node.TA = ch; else if (path == "rotation") node.RA = ch; else node.SA = ch;
            }
            int ticks = Math.Max(1, (int)MathF.Ceiling(duration * 20 - 1e-4f));
            var frames = new Pose[ticks + 1][];
            for (int k = 0; k <= ticks; k++) frames[k] = PosesAt(Math.Min(k / 20f, duration), true);
            result.Animations.Add(new Animation { Name = anim.TryGetProperty("name", out var an) && an.GetString() is { Length: > 0 } nm ? nm : $"anim{result.Animations.Count}", Ticks = ticks, Frames = frames });
        }
        foreach (var n in nodes) { n.TA = n.RA = n.SA = null; }
        result.Rest = PosesAt(0, false);
        if (scale != 1)
        {
            foreach (var a in result.Animations) foreach (var f in a.Frames) for (int i = 0; i < f.Length; i++) f[i] = f[i] with { T = f[i].T * scale, S = f[i].S * scale };
            for (int i = 0; i < result.Rest.Length; i++) result.Rest[i] = result.Rest[i] with { T = result.Rest[i].T * scale, S = result.Rest[i].S * scale };
        }
        return result;

        Pose[] PosesAt(float time, bool animated)
        {
            var memo = new Dictionary<int, Matrix4x4>();
            var poses = new Pose[bones.Count];
            foreach (var b in bones)
            {
                var m = b.InverseBind * World(b.Node, time, animated, memo);
                if (!Matrix4x4.Decompose(m, out var s, out var q, out var t)) { s = Vector3.One; q = Quaternion.Identity; t = m.Translation; }
                poses[b.Index] = new Pose(t, q, s);
            }
            return poses;
        }
    }

    static Vector3 Sample3(Channel c, float time) { var v = Sample(c, time, 3); return new Vector3(v[0], v[1], v[2]); }
    static Quaternion SampleQ(Channel c, float time)
    {
        var v = Sample(c, time, 4);
        var q = new Quaternion(v[0], v[1], v[2], v[3]);
        return q.LengthSquared() < 1e-12f ? Quaternion.Identity : Quaternion.Normalize(q);
    }
    static float[] Sample(Channel c, float time, int w)
    {
        int n = c.Times.Length, stride = c.Cubic ? w * 3 : w, lead = c.Cubic ? w : 0;
        float[] At(int i) { var a = new float[w]; Array.Copy(c.Values, i * stride + lead, a, 0, w); return a; }
        if (time <= c.Times[0]) return At(0);
        if (time >= c.Times[^1]) return At(n - 1);
        int k = Array.FindLastIndex(c.Times, t => t <= time);
        var p = At(k); var q = At(k + 1);
        if (c.Step) return p;
        float u = (time - c.Times[k]) / (c.Times[k + 1] - c.Times[k]);
        if (w == 4)
        {
            var a = new Quaternion(p[0], p[1], p[2], p[3]); var b = new Quaternion(q[0], q[1], q[2], q[3]);
            var r = Quaternion.Slerp(a, b, u);
            return [r.X, r.Y, r.Z, r.W];
        }
        return p.Zip(q, (x, y) => x + (y - x) * u).ToArray();
    }

    /// Euler angles (degrees) so that Rz·Ry·Rx maps the element's x, y, z axes to ux, n, uz.
    static Vector3 Euler(Vector3 ux, Vector3 n, Vector3 uz)
    {
        float r20 = ux.Z, r21 = n.Z, r22 = uz.Z, r10 = ux.Y, r00 = ux.X, r11 = n.Y, r12 = uz.Y;
        float y = MathF.Asin(Math.Clamp(-r20, -1, 1)), x, z;
        if (MathF.Abs(r20) < 0.999999f) { x = MathF.Atan2(r21, r22); z = MathF.Atan2(r10, r00); }
        else { x = MathF.Atan2(-r12, r11); z = 0; }
        const float D = 180 / MathF.PI;
        return new Vector3(x * D, y * D, z * D);
    }

    static Vector3 RotateXZ(Vector3 euler, float w, float h)
    {
        const float R = MathF.PI / 180;
        var m = Matrix4x4.CreateRotationX(euler.X * R) * Matrix4x4.CreateRotationY(euler.Y * R) * Matrix4x4.CreateRotationZ(euler.Z * R);   // row vectors: X first, then Y, then Z
        return Vector3.Transform(new Vector3(w, 0, h), m);
    }

    // ---------------------------------------------------------------- resource pack output
    static string F(double v) => Math.Round(v, 4).ToString("0.####", System.Globalization.CultureInfo.InvariantCulture);

    /// assets/&lt;ns&gt;/items, models and textures of the model under mdl/&lt;name&gt;/.
    public static Dictionary<string, byte[]> Assets(Result r, string ns, string name)
    {
        var files = new Dictionary<string, byte[]>();
        for (int c = 0; c < r.Palette.Count; c++)
            files[$"assets/{ns}/textures/item/mdl/{name}/c{c}.png"] = MaskPng(r.Palette[c]);
        foreach (var b in r.Bones)
        {
            if (b.Plates.Count == 0) continue;
            var textures = new SortedDictionary<int, bool>();
            var els = new List<string>();
            foreach (var p in b.Plates)
            {
                textures[p.Color] = true;
                double m = b.Unit * 16;
                double x = 8 + p.Corner.X * m, y = 8 + p.Corner.Y * m, z = 8 + p.Corner.Z * m;
                string face(string dir, string uv) => $"\"{dir}\":{{\"uv\":{uv},\"texture\":\"#c{p.Color}\"}}";
                els.Add($"{{\"from\":[{F(x)},{F(y)},{F(z)}],\"to\":[{F(x + p.W * m)},{F(y)},{F(z + p.H * m)}],\"rotation\":{{\"origin\":[{F(x)},{F(y)},{F(z)}],\"x\":{F(p.Euler.X)},\"y\":{F(p.Euler.Y)},\"z\":{F(p.Euler.Z)}}},\"faces\":{{{face("up", "[0,0,16,16]")},{face("down", "[0,16,16,0]")}}}}}");
            }
            string tex = string.Join(",", textures.Keys.Select(c => $"\"c{c}\":\"{ns}:item/mdl/{name}/c{c}\"").Append($"\"particle\":\"{ns}:item/mdl/{name}/c{textures.Keys.First()}\""));
            files[$"assets/{ns}/models/item/mdl/{name}/b{b.Index}.json"] = System.Text.Encoding.UTF8.GetBytes($"{{\"textures\":{{{tex}}},\"elements\":[{string.Join(",", els)}]}}");
            files[$"assets/{ns}/items/mdl/{name}/b{b.Index}.json"] = System.Text.Encoding.UTF8.GetBytes($"{{\"model\":{{\"type\":\"minecraft:model\",\"model\":\"{ns}:item/mdl/{name}/b{b.Index}\"}}}}");
        }
        return files;
    }

    /// A 64×64 texture: the colour inside the right triangle with its right angle at the top-left corner, transparent elsewhere.
    static byte[] MaskPng((byte R, byte G, byte B) c)
    {
        const int S = 64;
        var raw = new byte[S * (S * 4 + 1)];
        for (int y = 0; y < S; y++)
            for (int x = 0; x < S; x++)
            {
                int o = y * (S * 4 + 1) + 1 + x * 4;
                bool inside = x + y <= S;   // every pixel the triangle touches, so the edge has no gaps
                raw[o] = c.R; raw[o + 1] = c.G; raw[o + 2] = c.B; raw[o + 3] = (byte)(inside ? 255 : 0);
            }
        return PngFile(S, S, raw);
    }

    /// An RGBA picture (4 bytes per pixel, rows from the top) as a PNG file.
    internal static byte[] EncodePng(int w, int h, byte[] rgba)
    {
        var raw = new byte[h * (w * 4 + 1)];
        for (int y = 0; y < h; y++) Array.Copy(rgba, y * w * 4, raw, y * (w * 4 + 1) + 1, w * 4);
        return PngFile(w, h, raw);
    }

    /// raw: every row starts with its filter byte
    static byte[] PngFile(int w, int h, byte[] raw)
    {
        var ms = new MemoryStream();
        using (var z = new ZLibStream(ms, CompressionLevel.Optimal, true)) z.Write(raw);
        var o2 = new MemoryStream();
        o2.Write([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
        void Chunk(string type, byte[] body)
        {
            var len = BitConverter.GetBytes(body.Length); Array.Reverse(len); o2.Write(len);
            var tb = System.Text.Encoding.ASCII.GetBytes(type); o2.Write(tb); o2.Write(body);
            uint crc = 0xFFFFFFFF;
            foreach (var by in tb.Concat(body)) { crc ^= by; for (int k = 0; k < 8; k++) crc = (crc & 1) != 0 ? (crc >> 1) ^ 0xEDB88320 : crc >> 1; }
            var cb = BitConverter.GetBytes(~crc); Array.Reverse(cb); o2.Write(cb);
        }
        var ihdr = new byte[13]; ihdr[2] = (byte)(w >> 8); ihdr[3] = (byte)w; ihdr[6] = (byte)(h >> 8); ihdr[7] = (byte)h; ihdr[8] = 8; ihdr[9] = 6;
        Chunk("IHDR", ihdr); Chunk("IDAT", ms.ToArray()); Chunk("IEND", []);
        return o2.ToArray();
    }
}
