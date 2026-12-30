using System.Diagnostics;
using System.IO.Compression;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Mcs.Compiler;

/// <summary>
/// The resource pack of a project: the "resourcepack" folder (assets/…, pack.png) copied as is, plus the post
/// effects defined in MC# ([PostEffect] → assets/<ns>/post_effect/<id>.json), plus pack.mcmeta for the target range.
/// Every post_effect JSON (generated or hand-written) is checked: targets, shader and texture files, uniform blocks
/// and samplers against the GLSL, and each shader is compiled with glslangValidator when it is installed.
/// Vanilla shaders (minecraft:post/blit, include files …) are read from an installed client jar (Prism Launcher,
/// the official launcher, or MCS_CLIENT_JAR); without one, references to vanilla files are not checked,
/// and a pass with one vanilla shader is checked against its other shader only.
/// </summary>
public static class ResourcePack
{
    /// Resource pack formats below this use the legacy pack.mcmeta fields (pack_format / supported_formats).
    const int NewMcmetaFormat = 65;

    // targets the game provides
    static readonly HashSet<string> GameTargets = new()
    {
        "minecraft:main", "minecraft:entity_outline", "minecraft:translucent", "minecraft:item_entity",
        "minecraft:particles", "minecraft:weather", "minecraft:clouds",
    };

    static readonly Dictionary<string, string> GlslTypes = new()
    {
        ["float"] = "float", ["int"] = "int", ["vec2"] = "vec2", ["vec3"] = "vec3", ["vec4"] = "vec4", ["ivec3"] = "ivec3", ["matrix4x4"] = "mat4",
    };

    sealed record Effect(string Id, string Json, string File, int Line, bool Generated);

    const string ScreenQuad = "\"minecraft:core/screenquad\"", ScreenTriangle = "\"minecraft:core/screentriangle\"";

    /// 26.4 renamed the vanilla full-screen vertex shader; generated effects name the one the version has.
    static string ForVersion(string json, McVersion v) =>
        v.ResourceFormat >= Versions.ScreenTriangleFormat ? json.Replace(ScreenQuad, ScreenTriangle) : json.Replace(ScreenTriangle, ScreenQuad);

    /// The range has versions on both sides of the rename and an effect uses the shader: the pack needs an overlay
    static bool NeedsOverlay(IEnumerable<Effect> generated, McVersion min, McVersion max) =>
        min.ResourceFormat < Versions.ScreenTriangleFormat && max.ResourceFormat >= Versions.ScreenTriangleFormat
        && generated.Any(e => ForVersion(e.Json, min) != ForVersion(e.Json, max));

    public sealed record Result(List<Diag> Diagnostics, bool Written, int Effects);

    public static Result Build(string? srcDir, string outDir, bool zip, string ns, string description, McVersion min, McVersion max, IReadOnlyList<Layer> layers, bool write = true)
    {
        var diags = new List<Diag>();
        var generated = layers.Select(l => l.Pack.PostEffects).LastOrDefault(p => p.Count > 0) ?? new();
        var files = new Dictionary<string, byte[]>();
        foreach (var l in layers) foreach (var (path, bytes) in l.Pack.ResourceFiles) files[path] = bytes;   // the newest version's file wins
        bool text = layers.Any(l => l.Pack.TextShader);
        var used = layers.SelectMany(l => l.Pack.UsedPostEffects).DistinctBy(u => (u.id, u.at.File, u.at.Line)).ToList();
        CheckSkins(srcDir, layers.SelectMany(l => l.Pack.UsedSkins).DistinctBy(u => (u.id, u.at.File, u.at.Line)), ns, max, diags);
        if (srcDir != null && !Directory.Exists(srcDir)) throw new CompileException($"Resource pack folder not found: {srcDir}");
        if (srcDir == null && generated.Count == 0 && files.Count == 0)
        {
            // only string ids: check them against vanilla
            using var v0 = Vanilla.Open(max);
            CheckUsed(used, new Dictionary<string, Effect>(), ns, v0, diags);
            return new(diags, false, 0);
        }

        using var vanilla = Vanilla.Open(max);
        var effects = new Dictionary<string, Effect>();
        foreach (var (id, e) in generated) effects[id] = new Effect(id, ForVersion(e.Json, max), e.File, e.Line, true);
        if (srcDir != null)
        {
            string assets = Path.Combine(srcDir, "assets");
            if (Directory.Exists(assets))
                foreach (var nsDir in Directory.GetDirectories(assets))
                {
                    string fxDir = Path.Combine(nsDir, "post_effect");
                    if (!Directory.Exists(fxDir)) continue;
                    foreach (var f in Directory.GetFiles(fxDir, "*.json", SearchOption.AllDirectories).Order())
                    {
                        string id = $"{Path.GetFileName(nsDir)}:{Path.GetRelativePath(fxDir, f)[..^5].Replace('\\', '/')}";
                        if (effects.TryGetValue(id, out var g))
                            diags.Add(new Diag(f, 1, 1, $"The post effect {id} is also defined by the [PostEffect] method at {g.File}({g.Line}). Keep one of them."));
                        else effects[id] = new Effect(id, File.ReadAllText(f), f, 1, false);
                    }
                }
        }

        var checker = new ShaderChecker(srcDir, vanilla, diags, files, ns);
        foreach (var e in effects.Values)
            try { CheckEffect(e, checker, vanilla, diags); }
            catch (Exception x) when (x is InvalidOperationException or KeyNotFoundException or FormatException or ArgumentException)
            {
                diags.Add(new Diag(e.File, e.Line, 1, $"post effect {e.Id}: a value in the JSON has the wrong type (see the post effect format)."));
            }
        CheckUsed(used, effects, ns, vanilla, diags);
        if (!checker.GlslangFound && checker.UserShaders > 0)
            diags.Add(new Diag(srcDir ?? "mcs.json", 1, 1, "glslangValidator was not found: shaders are not compile-checked (install glslang).", true));
        if (vanilla == null && (checker.NeedsVanilla || effects.Values.Any(e => e.Json.Contains("\"minecraft:post/"))))
            diags.Add(new Diag(srcDir ?? "mcs.json", 1, 1, $"No Minecraft {max} client jar was found (Prism Launcher, ~/.minecraft or MCS_CLIENT_JAR): references to vanilla shaders and textures are not checked.", true));
        // files from the source folder are copied as they are, so they can only name a shader every target version has
        foreach (var e in effects.Values.Where(e => !e.Generated))
            if (max.ResourceFormat >= Versions.ScreenTriangleFormat && e.Json.Contains(ScreenQuad) || min.ResourceFormat < Versions.ScreenTriangleFormat && e.Json.Contains(ScreenTriangle))
                diags.Add(new Diag(e.File, 1, 1, $"post effect {e.Id}: Minecraft 26.4 renamed the vertex shader minecraft:core/screenquad to minecraft:core/screentriangle, so this file does not work on every target version ({min} – {max}). Use a [PostEffect] method (adapted automatically), a vertex shader of your own, or a pack overlay.", true));
        if (srcDir != null && File.Exists(Path.Combine(srcDir, "pack.mcmeta")) && NeedsOverlay(effects.Values.Where(e => e.Generated), min, max))
            diags.Add(new Diag(Path.Combine(srcDir, "pack.mcmeta"), 1, 1, $"The post effects need an overlay for 26.4+, which this pack.mcmeta must list: {OverlayEntry(EffectOverlay(max), min)}", true));
        if (text && srcDir != null && new[] { "vsh", "fsh" }.Select(x => Path.Combine(srcDir, "assets/minecraft/shaders/core/text." + x)).FirstOrDefault(File.Exists) is { } own)
        {
            text = false;
            diags.Add(new Diag(own, 1, 1, "AnimatedFont needs its own text shader (core/text.vsh and core/text.fsh), but this resource pack has one already: yours is kept, so animated pictures do not play unless it contains the AnimatedFont code.", true));
        }
        if (text && generated.Keys.Any(k => k.EndsWith(":mpost_read")))
            diags.Add(new Diag(srcDir ?? "mcs.json", 1, 1, "AnimatedFont and M-POST both replace the game's text shader (core/text.vsh): only the resource pack that is higher in the list works.", true));
        if (srcDir != null && File.Exists(Path.Combine(srcDir, "pack.mcmeta")) && text && TextOverlays(min, max).ToList() is { Count: > 0 } missing)
            diags.Add(new Diag(Path.Combine(srcDir, "pack.mcmeta"), 1, 1, $"AnimatedFont needs overlays for its text shader, which this pack.mcmeta must list: {string.Join(", ", missing.Select(o => OverlayEntry(o, min)))}", true));
        if (diags.Any(d => !d.Warning) || !write) return new(diags, false, effects.Count);

        Write(srcDir, outDir, ns, description, min, max, effects.Values.Where(e => e.Generated), files, text);
        if (zip)
        {
            string z = outDir.TrimEnd('/', '\\') + ".zip";
            if (File.Exists(z)) File.Delete(z);
            ZipFile.CreateFromDirectory(outDir, z);
        }
        return new(diags, true, effects.Count);
    }

    /// Actor skins from the resource pack: a texture in the project's namespace must be in the source folder,
    /// a minecraft: one in the client jar (when found). Other namespaces may come from other packs.
    static void CheckSkins(string? srcDir, IEnumerable<(string id, Diag at)> skins, string ns, McVersion max, List<Diag> diags)
    {
        Vanilla? vanilla = null;
        try
        {
            foreach (var (id, at) in skins)
            {
                var (n, path) = (id[..id.IndexOf(':')], id[(id.IndexOf(':') + 1)..]);
                string rel = $"assets/{n}/textures/{path}.png";
                if (n == ns && (srcDir == null || !File.Exists(Path.Combine(srcDir, rel))))
                    diags.Add(at with
                    {
                        Message = srcDir == null
                            ? $"The skin {id} is a resource pack texture, but the project has no resource pack: set \"resourcepack\" in mcs.json and add {rel}."
                            : $"The skin {id} was not found: add {rel} to the resource pack folder.",
                        Warning = true,
                    });
                else if (n == ns) { }
                else if (n == "minecraft" && (vanilla ??= Vanilla.Open(max)) is { } v && !v.Exists(rel))
                    diags.Add(at with { Message = $"The skin {id} is not a Minecraft texture ({rel} is not in the client jar).", Warning = true });
            }
        }
        finally { vanilla?.Dispose(); }
    }

    static void CheckUsed(List<(string id, Diag at)> used, Dictionary<string, Effect> effects, string ns, Vanilla? vanilla, List<Diag> diags)
    {
        foreach (var (id, at) in used)
        {
            string fxNs = id[..id.IndexOf(':')];
            if (fxNs == ns && !effects.ContainsKey(id))
                diags.Add(at with { Message = $"There is no post effect {id}: add a [PostEffect] method or assets/{ns}/post_effect/{id[(id.IndexOf(':') + 1)..]}.json to the resource pack." });
            else if (fxNs == "minecraft" && vanilla != null && !vanilla.Exists($"assets/minecraft/post_effect/{id[10..]}.json"))
                diags.Add(at with { Message = $"Minecraft has no post effect {id} ({string.Join(", ", vanilla.List("assets/minecraft/post_effect/").Select(p => "minecraft:" + Path.GetFileNameWithoutExtension(p)))})." });
        }
    }

    static string Norm(string id) => id.Contains(':') ? id : "minecraft:" + id;

    static void CheckEffect(Effect e, ShaderChecker checker, Vanilla? vanilla, List<Diag> diags)
    {
        void Err(string msg) => diags.Add(new Diag(e.File, e.Line, 1, $"post effect {e.Id}: {msg}"));
        JsonElement root;
        try { root = JsonDocument.Parse(e.Json, new JsonDocumentOptions { CommentHandling = JsonCommentHandling.Skip, AllowTrailingCommas = true }).RootElement; }
        catch (JsonException x) { diags.Add(new Diag(e.File, (int)(x.LineNumber ?? 0) + 1, (int)(x.BytePositionInLine ?? 0) + 1, $"post effect {e.Id}: invalid JSON: {Friendly.Json(x)}")); return; }
        var targets = new HashSet<string>(GameTargets);
        if (root.TryGetProperty("targets", out var ts) && ts.ValueKind == JsonValueKind.Object)
            foreach (var t in ts.EnumerateObject()) targets.Add(Norm(t.Name));
        if (!root.TryGetProperty("passes", out var passes) || passes.ValueKind != JsonValueKind.Array || passes.GetArrayLength() == 0)
        {
            Err("needs a \"passes\" array with at least one pass.");
            return;
        }
        int n = 0;
        foreach (var p in passes.EnumerateArray())
        {
            n++;
            string where = $"pass {n}";
            string? Str(string k) => p.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
            string? frag = Str("fragment_shader"), vert = Str("vertex_shader"), output = Str("output");
            if (frag == null || vert == null || output == null) { Err($"{where} needs \"vertex_shader\", \"fragment_shader\" and \"output\"."); continue; }
            if (!targets.Contains(Norm(output))) Err($"{where}: the output target '{output}' is not declared in \"targets\".");
            var inputs = new List<string>();
            if (p.TryGetProperty("inputs", out var ins))
                foreach (var i in ins.EnumerateArray())
                {
                    string? sampler = i.TryGetProperty("sampler_name", out var sn) ? sn.GetString() : null;
                    if (sampler == null) { Err($"{where}: an input has no \"sampler_name\"."); continue; }
                    inputs.Add(sampler);
                    if (i.TryGetProperty("target", out var tg))
                    {
                        if (!targets.Contains(Norm(tg.GetString()!))) Err($"{where}: the input target '{tg.GetString()}' is not declared in \"targets\".");
                    }
                    else if (i.TryGetProperty("location", out var loc))
                    {
                        string l = Norm(loc.GetString()!);
                        string path = $"assets/{l[..l.IndexOf(':')]}/textures/effect/{l[(l.IndexOf(':') + 1)..]}.png";
                        if (!checker.FileExists(path) && !(vanilla == null && l.StartsWith("minecraft:")) && !checker.External(l[..l.IndexOf(':')]))
                            Err($"{where}: the texture {l} does not exist ({path}).");
                        if (!i.TryGetProperty("width", out _) || !i.TryGetProperty("height", out _)) Err($"{where}: the texture input '{sampler}' needs \"width\" and \"height\".");
                    }
                    else Err($"{where}: the input '{sampler}' needs a \"target\" or a \"location\".");
                }
            var blocks = new List<(string name, List<(string name, string type)> members)>();
            if (p.TryGetProperty("uniforms", out var us) && us.ValueKind == JsonValueKind.Object)
                foreach (var b in us.EnumerateObject())
                {
                    var members = new List<(string, string)>();
                    foreach (var m in b.Value.EnumerateArray())
                    {
                        string mn = m.TryGetProperty("name", out var x) ? x.GetString() ?? "" : "", mt = m.TryGetProperty("type", out var y) ? y.GetString() ?? "" : "";
                        if (!GlslTypes.ContainsKey(mt)) Err($"{where}: uniform {b.Name}.{mn} has an unknown type '{mt}' ({string.Join(", ", GlslTypes.Keys)}).");
                        members.Add((mn, mt));
                    }
                    blocks.Add((b.Name, members));
                }
            var fs = checker.Get(Norm(frag), "fsh");
            var vs = checker.Get(Norm(vert), "vsh");
            bool skip(string id, string ext) => checker.Unchecked.Contains(ShaderChecker.PathOf(id, ext)) || vanilla == null && id.StartsWith("minecraft:") || checker.External(id[..id.IndexOf(':')]);
            if (fs == null && !skip(Norm(frag), "fsh")) Err($"{where}: the fragment shader {Norm(frag)} does not exist ({ShaderChecker.PathOf(Norm(frag), "fsh")}).");
            if (vs == null && !skip(Norm(vert), "vsh")) Err($"{where}: the vertex shader {Norm(vert)} does not exist ({ShaderChecker.PathOf(Norm(vert), "vsh")}).");
            // A shader that could not be read (a vanilla one without a client jar, for example) may declare anything: what the
            // other one declares is still checked, but nothing is reported as undeclared.
            var known = new[] { fs, vs }.OfType<Shader>().ToList();
            bool all = known.Count == 2;

            // uniform blocks: each block the shaders declare (except the game's own) is filled by the JSON
            var declared = known.SelectMany(s => s.Blocks).GroupBy(b => b.Name).Select(g => g.First()).ToList();
            foreach (var (bname, members) in blocks)
            {
                var d = declared.FirstOrDefault(x => x.Name == bname);
                if (d == null) { if (all) Err($"{where}: the shaders declare no uniform block '{bname}'."); continue; }
                var want = d.Members;
                var got = members.Select(m => (m.name, GlslTypes.GetValueOrDefault(m.type, m.type))).ToList();
                if (!want.SequenceEqual(got))
                    Err($"{where}: uniform block {bname} does not match the shader ({d.File}): the shader has {{ {string.Join("; ", want.Select(m => $"{m.type} {m.name}"))} }}, the effect gives {{ {string.Join("; ", got.Select(m => $"{m.Item2} {m.name}"))} }} (same members, same order).");
            }
            foreach (var d in declared.Where(d => !d.FromGame && blocks.All(b => b.name != d.Name)))
                Err($"{where}: the shader's uniform block {d.Name} ({d.File}) gets no values: add Uniforms(\"{d.Name}\") with {string.Join(", ", d.Members.Select(m => m.name))}.");
            var samplers = known.SelectMany(s => s.Samplers.Select(name => (name, file: s.File))).DistinctBy(s => s.name).ToList();
            if (all)
                foreach (var s in inputs.Where(s => samplers.All(x => x.name != s + "Sampler")))
                    Err($"{where}: the input '{s}' has no 'uniform sampler2D {s}Sampler;' in {fs!.File}.");
            foreach (var (s, file) in samplers.Where(s => !inputs.Contains(s.name.EndsWith("Sampler") ? s.name[..^7] : s.name)))
                Err($"{where}: the shader samples {s} ({file}), but the pass has no input '{(s.EndsWith("Sampler") ? s[..^7] : s)}'.");
        }
    }

    static void Write(string? srcDir, string outDir, string ns, string description, McVersion min, McVersion max, IEnumerable<Effect> generated, Dictionary<string, byte[]> files, bool text)
    {
        if (Directory.Exists(outDir))
        {
            if (!File.Exists(Path.Combine(outDir, "pack.mcmeta")) && Directory.EnumerateFileSystemEntries(outDir).Any())
                throw new CompileException($"{outDir} exists and is not a resource pack; not overwriting it.");
            Directory.Delete(outDir, true);
        }
        Directory.CreateDirectory(outDir);
        if (srcDir != null)
            foreach (var f in Directory.GetFiles(srcDir, "*", SearchOption.AllDirectories))
            {
                string dst = Path.Combine(outDir, Path.GetRelativePath(srcDir, f));
                Directory.CreateDirectory(Path.GetDirectoryName(dst)!);
                File.Copy(f, dst, true);
            }
        var effects = generated.ToList();
        bool overlay = NeedsOverlay(effects, min, max);
        foreach (var e in effects)
        {
            int c = e.Id.IndexOf(':');
            string file = Path.Combine(outDir, "assets", e.Id[..c], "post_effect", e.Id[(c + 1)..] + ".json");
            Directory.CreateDirectory(Path.GetDirectoryName(file)!);
            File.WriteAllText(file, ForVersion(e.Json, min));
            if (!overlay) continue;
            file = Path.Combine(outDir, OverlayDir, "assets", e.Id[..c], "post_effect", e.Id[(c + 1)..] + ".json");
            Directory.CreateDirectory(Path.GetDirectoryName(file)!);
            File.WriteAllText(file, ForVersion(e.Json, max));
        }
        foreach (var (rel, bytes) in files)
        {
            string file = Path.Combine(outDir, rel);
            Directory.CreateDirectory(Path.GetDirectoryName(file)!);
            File.WriteAllBytes(file, bytes);
        }
        var overlays = new List<Overlay>();
        if (text)
        {
            void Shader(string root, bool v26_4)
            {
                string dir = Path.Combine(root, "assets/minecraft/shaders/core");
                Directory.CreateDirectory(dir);
                foreach (var (name, source) in AnimatedFontBake.Shader(v26_4)) File.WriteAllText(Path.Combine(dir, name), source);
            }
            if (min.ResourceFormat >= TextShaderFormat) Shader(outDir, min.ResourceFormat >= Versions.ScreenTriangleFormat);
            foreach (var o in TextOverlays(min, max))
            {
                Shader(Path.Combine(outDir, o.Dir), o.Dir == OverlayDir);
                overlays.Add(o);
            }
            File.WriteAllText(Path.Combine(outDir, AnimatedFontBake.LicenseFile), AnimatedFontBake.License);
        }
        if (overlay && overlays.All(o => o.Dir != OverlayDir)) overlays.Add(EffectOverlay(max));
        string meta = Path.Combine(outDir, "pack.mcmeta");
        if (!File.Exists(meta)) File.WriteAllText(meta, Mcmeta(description, min, max, overlays));
    }

    const string OverlayDir = "mcs_26_4";

    /// First resource pack format of 26.3, whose text shader AnimatedFont replaces (older versions have another one)
    const int TextShaderFormat = 97;

    sealed record Overlay(string Dir, int Lo, int Hi);

    static Overlay EffectOverlay(McVersion max) => new(OverlayDir, Versions.ScreenTriangleFormat, max.ResourceFormat);

    /// The versions of the range that need another text shader than the base of the pack: 26.4 changed it, and older ones must keep theirs.
    static IEnumerable<Overlay> TextOverlays(McVersion min, McVersion max)
    {
        const int Last26_3 = Versions.ScreenTriangleFormat - 1;
        if (min.ResourceFormat < TextShaderFormat && max.ResourceFormat >= TextShaderFormat) yield return new("mcs_26_3", TextShaderFormat, Math.Min(Last26_3, max.ResourceFormat));
        if (min.ResourceFormat <= Last26_3 && max.ResourceFormat > Last26_3) yield return EffectOverlay(max);
    }

    static string OverlayEntry(Overlay o, McVersion min)
    {
        var (_, lo, hi) = o;
        string formats = min.ResourceFormat < NewMcmetaFormat ? $"\"formats\": {{ \"min_inclusive\": {lo}, \"max_inclusive\": {hi} }}, " : "";
        return $"{{ \"directory\": \"{o.Dir}\", {formats}\"min_format\": {lo}, \"max_format\": {hi} }}";
    }

    static string Mcmeta(string description, McVersion min, McVersion max, List<Overlay> overlays)
    {
        int lo = min.ResourceFormat, hi = max.ResourceFormat;
        var sb = new StringBuilder("{\n  \"pack\": {\n");
        sb.Append($"    \"description\": {Json.Str(description)},\n");
        if (lo < NewMcmetaFormat)
        {
            sb.Append($"    \"pack_format\": {lo},\n");
            if (hi != lo) sb.Append($"    \"supported_formats\": {{ \"min_inclusive\": {lo}, \"max_inclusive\": {hi} }},\n");
        }
        sb.Append($"    \"min_format\": {lo},\n    \"max_format\": {hi}\n  }}");
        if (overlays.Count > 0)
        {
            int before = overlays[0].Lo - 1;
            sb.Append(",\n  \"overlays\": {\n    \"entries\": [\n");
            // like the datapack's: a list with "formats" needs an entry that starts at the legacy formats (no such directory)
            if (lo < NewMcmetaFormat)
                sb.Append($"      {{ \"directory\": \"mcs_base\", \"formats\": {{ \"min_inclusive\": {lo}, \"max_inclusive\": {before} }}, \"min_format\": {lo}, \"max_format\": {before} }},\n");
            sb.Append("      " + string.Join(",\n      ", overlays.Select(o => OverlayEntry(o, min))) + "\n    ]\n  }");
        }
        sb.Append("\n}\n");
        return sb.ToString();
    }

    // ================================================================ shaders

    sealed record Block(string Name, List<(string name, string type)> Members, string File, bool FromGame);
    sealed record Shader(string File, List<Block> Blocks, List<string> Samplers);

    sealed class ShaderChecker(string? srcDir, Vanilla? vanilla, List<Diag> diags, IReadOnlyDictionary<string, byte[]> generated, string ns)
    {
        readonly Dictionary<string, Shader?> cache = new();
        public bool GlslangFound = FindGlslang() != null;
        /// shaders that exist but could not be checked (an include from vanilla without a client jar, or an error)
        public readonly HashSet<string> Unchecked = new();
        public bool NeedsVanilla;
        public int UserShaders;

        public static string PathOf(string id, string ext)
        {
            int c = id.IndexOf(':');
            return $"assets/{id[..c]}/shaders/{id[(c + 1)..]}.{ext}";
        }

        /// A namespace this project has no files for: another resource pack's
        public bool External(string n) =>
            n != ns && n != "minecraft" && (srcDir == null || !Directory.Exists(Path.Combine(srcDir, "assets", n)));

        public bool FileExists(string path) =>
            srcDir != null && File.Exists(Path.Combine(srcDir, path)) || generated.ContainsKey(path) || vanilla?.Exists(path) == true;

        /// (text, display path, is a user file) of a file in the pack or in vanilla
        (string text, string file, bool user)? Read(string path)
        {
            if (srcDir != null)
            {
                string f = Path.Combine(srcDir, path);
                if (File.Exists(f)) return (File.ReadAllText(f), f, true);
            }
            if (generated.TryGetValue(path, out var own)) return (Encoding.UTF8.GetString(own), "(generated) " + path, true);
            var v = vanilla?.Read(path);
            return v == null ? null : (v, "(vanilla) " + path, false);
        }

        public Shader? Get(string id, string ext)
        {
            string path = PathOf(id, ext);
            if (cache.TryGetValue(path, out var s)) return s;
            var src = Read(path);
            if (src == null) return cache[path] = null;
            var files = new List<string> { src.Value.file };
            var blocks = new List<Block>();
            string expanded;
            try { expanded = Expand(src.Value.text, src.Value.file, 0, files, blocks, new HashSet<string>(), id.StartsWith("minecraft:") && !src.Value.user); }
            catch (CompileException e) { diags.Add(new Diag(src.Value.file, 1, 1, e.Message)); Unchecked.Add(path); return cache[path] = null; }
            catch (ExternalNeeded e) { diags.Add(new Diag(src.Value.file, 1, 1, e.Message, true)); Unchecked.Add(path); return cache[path] = null; }
            catch (VanillaNeeded) { Unchecked.Add(path); NeedsVanilla = true; return cache[path] = null; }
            var samplers = Regex.Matches(StripComments(expanded), @"\buniform\s+(?:sampler2D|usampler2D|isampler2D|sampler2DArray)\s+(\w+)\s*;").Select(m => m.Groups[1].Value).Distinct().ToList();
            if (src.Value.user)
            {
                UserShaders++;
                Compile(expanded, ext, files);
            }
            return cache[path] = new Shader(src.Value.file, blocks, samplers);
        }

        /// #include <ns:file.glsl> expanded (assets/<ns>/shaders/include/file.glsl), with #line directives so
        /// compiler messages point at the right file; collects the std140 uniform blocks of every file.
        string Expand(string text, string file, int index, List<string> files, List<Block> blocks, HashSet<string> seen, bool game)
        {
            var sb = new StringBuilder();
            var lines = text.Replace("\r\n", "\n").Split('\n');
            foreach (Match m in Regex.Matches(StripComments(text), @"layout\s*\(\s*std140\s*\)\s*uniform\s+(\w+)\s*\{([^}]*)\}"))
            {
                var members = Regex.Matches(m.Groups[2].Value, @"(\w+)\s+(\w+)\s*;").Select(x => (x.Groups[2].Value, x.Groups[1].Value)).ToList();
                if (blocks.All(b => b.Name != m.Groups[1].Value))
                    blocks.Add(new Block(m.Groups[1].Value, members, file, game || m.Groups[1].Value == "SamplerInfo"));
            }
            for (int i = 0; i < lines.Length; i++)
            {
                var inc = Regex.Match(lines[i], @"^\s*#\s*(?:include|moj_import)\s*[<""]([a-z0-9_.-]+):([^>""]+)[>""]");
                if (!inc.Success) { sb.Append(lines[i]).Append('\n'); continue; }
                string ns = inc.Groups[1].Value, p = inc.Groups[2].Value;
                string path = $"assets/{ns}/shaders/include/{p}";
                if (!seen.Add(path)) { sb.Append('\n'); continue; }
                var found = Read(path);
                if (found == null)
                {
                    if (vanilla == null && ns == "minecraft") throw new VanillaNeeded();
                    if (External(ns)) throw new ExternalNeeded($"{file}({i + 1}): include {ns}:{p} belongs to another resource pack; this shader is not checked.");
                    throw new CompileException($"{file}({i + 1}): include {ns}:{p} not found ({path}).");
                }
                var src = found.Value;
                files.Add(src.file);
                int k = files.Count - 1;
                sb.Append($"#line 1 {k}\n");
                sb.Append(Expand(src.text, src.file, k, files, blocks, seen, ns == "minecraft" && !src.user || game));
                sb.Append($"#line {i + 2} {index}\n");
            }
            return sb.ToString();
        }

        void Compile(string source, string ext, List<string> files)
        {
            string? exe = FindGlslang();
            if (exe == null) return;
            // Minecraft compiles shaders through its own layer: the Vulkan-style vertex index is gl_VertexID in GL
            var lines = source.Split('\n').ToList();
            int v = lines.FindIndex(l => l.TrimStart().StartsWith("#version"));
            if (ext == "vsh" && v >= 0) lines.Insert(v + 1, $"#define gl_VertexIndex gl_VertexID\n#line {v + 2} 0");
            string dir = Path.Combine(Path.GetTempPath(), "mcs-glsl");
            Directory.CreateDirectory(dir);
            string tmp = Path.Combine(dir, $"{Guid.NewGuid():N}.{(ext == "vsh" ? "vert" : "frag")}");
            File.WriteAllText(tmp, string.Join("\n", lines));
            try
            {
                var psi = new ProcessStartInfo(exe) { RedirectStandardOutput = true, RedirectStandardError = true, UseShellExecute = false };
                psi.ArgumentList.Add(tmp);
                using var pr = Process.Start(psi)!;
                string outp = pr.StandardOutput.ReadToEnd() + pr.StandardError.ReadToEnd();
                pr.WaitForExit();
                foreach (Match m in Regex.Matches(outp, @"^ERROR: (\d+):(\d+): (.*)$", RegexOptions.Multiline))
                {
                    if (m.Groups[3].Value.Contains("compilation terminated")) continue;
                    int src = int.Parse(m.Groups[1].Value), line = int.Parse(m.Groups[2].Value);
                    diags.Add(new Diag(src < files.Count ? files[src] : files[0], line, 1, "GLSL: " + m.Groups[3].Value.Trim()));
                }
                if (pr.ExitCode != 0 && !Regex.IsMatch(outp, @"^ERROR: \d+:\d+:", RegexOptions.Multiline))
                    foreach (var l in outp.Split('\n').Where(l => l.StartsWith("ERROR")))
                        diags.Add(new Diag(files[0], 1, 1, "GLSL: " + l.Trim()));
            }
            finally { File.Delete(tmp); }
        }

        static string? glslang;
        static bool searched;
        static string? FindGlslang()
        {
            if (searched) return glslang;
            searched = true;
            foreach (var dir in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(Path.PathSeparator))
                foreach (var name in new[] { "glslangValidator", "glslangValidator.exe" })
                    if (dir.Length > 0 && File.Exists(Path.Combine(dir, name))) return glslang = Path.Combine(dir, name);
            return null;
        }
    }

    sealed class VanillaNeeded : Exception { }
    sealed class ExternalNeeded(string message) : Exception(message) { }

    static string StripComments(string s) => Regex.Replace(s, @"//[^\n]*|/\*.*?\*/", m => new string('\n', m.Value.Count(c => c == '\n')), RegexOptions.Singleline);
}

/// An installed Minecraft client jar, for the vanilla shaders, include files, post effects and textures.
public sealed class Vanilla : IDisposable
{
    readonly ZipArchive zip;
    public string JarPath { get; }

    Vanilla(string path) { JarPath = path; zip = ZipFile.OpenRead(path); }

    public static Vanilla? Open(McVersion v)
    {
        string home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        string? env = Environment.GetEnvironmentVariable("MCS_CLIENT_JAR");
        var candidates = new List<string?>
        {
            env,
            Path.Combine(home, ".local/share/PrismLauncher/libraries/com/mojang/minecraft", v.Id, $"minecraft-{v.Id}-client.jar"),
            Path.Combine(home, ".var/app/org.prismlauncher.PrismLauncher/data/PrismLauncher/libraries/com/mojang/minecraft", v.Id, $"minecraft-{v.Id}-client.jar"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "PrismLauncher/libraries/com/mojang/minecraft", v.Id, $"minecraft-{v.Id}-client.jar"),
            Path.Combine(home, ".minecraft/versions", v.Id, $"{v.Id}.jar"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), ".minecraft/versions", v.Id, $"{v.Id}.jar"),
            Path.Combine(home, ".cache/mcs/client", $"{v.Id}.jar"),
        };
        foreach (var c in candidates)
            if (c != null && File.Exists(c))
                try { return new Vanilla(c); } catch (InvalidDataException) { }
        return null;
    }

    public bool Exists(string path) => zip.GetEntry(path) != null;

    public string? Read(string path)
    {
        var e = zip.GetEntry(path);
        if (e == null) return null;
        using var r = new StreamReader(e.Open());
        return r.ReadToEnd();
    }

    public byte[]? ReadBytes(string path)
    {
        if (zip.GetEntry(path) is not { } e) return null;
        using var s = e.Open();
        var ms = new MemoryStream();
        s.CopyTo(ms);
        return ms.ToArray();
    }

    public IEnumerable<string> List(string prefix) => zip.Entries.Select(e => e.FullName).Where(n => n.StartsWith(prefix) && !n.EndsWith('/')).Order();

    public void Dispose() => zip.Dispose();
}
