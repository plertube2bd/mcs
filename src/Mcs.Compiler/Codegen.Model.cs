using System.Globalization;
using System.Text.RegularExpressions;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using Microsoft.CodeAnalysis.Operations;

namespace Mcs.Compiler;

/// ModelLib: a glTF model (Blender …) shown as flat coloured plates (resource-pack item models) on item displays.
///
/// A model instance is an invisible item display (the root, tag mcs.model) with one passenger item display per bone.
/// ModelBake turns the file into one item model per bone (every triangle = two plates) and the pose of every bone at
/// every tick. A playing instance has the scores t (its tick), p (which animation) and l (loop); a tick function
/// moves t on and, at every keyframe (every "step" ticks), sends the bones their new pose with one data merge each
/// (the client interpolates in between).
public sealed partial class Codegen
{
    sealed class ModelInfo(int id, string name, ModelBake.Result data) { public int Id = id; public string Name = name; public ModelBake.Result Data = data; }
    readonly Dictionary<(string, float), ModelInfo> modelFiles = new();
    readonly List<ModelInfo> modelList = new();
    /// (model id, animation, step, play id)
    readonly Dictionary<(int Model, int Anim, int Step), int> modelPlays = new();
    bool usesModels;
    readonly List<(string Anim, int Step, InvocationExpressionSyntax At)> modelPlayReqs = new();

    string MdlObj(string f) => $"mcs.{ns}.mdl.{f}";
    string MdlFn(string n) => $"{ns}:__mdl/{n}";
    string MdlBoneTag(int i) => $"mcs.{ns}.mb{i}";

    string ModelOne(string sel) => (sel.StartsWith("@e") || sel.StartsWith("@a")) && !sel.Contains("limit=") ? SelWith(sel, "limit=1") : sel;

    void RequireModel(SyntaxNode at)
    {
        if (prof.Format < 94)
            throw new UnsupportedException(at, "ModelLib needs Minecraft 1.21.11+ (resource-pack model elements that rotate on several axes). Use '#if MC_1_21_11_OR_GREATER' or raise the minimum target version.");
        usesModels = true;
    }

    ModelInfo LoadModel(InvocationExpressionSyntax inv, IInvocationOperation op, bool register = true)
    {
        var fileArg = ArgFor(op, "file")!;
        string file = TryConstString(Unparen(fileArg)) ?? throw new UnsupportedException(fileArg, "The model file must be constant text.");
        float scale = 1;
        if (ArgFor(op, "scale") is { } sa)
        {
            var cv = cur.Model.GetConstantValue(sa);
            if (!cv.HasValue) throw new UnsupportedException(sa, "scale must be a constant.");
            scale = System.Convert.ToSingle(cv.Value, CultureInfo.InvariantCulture);
            if (!(scale > 0 && scale <= 1000)) throw new UnsupportedException(sa, "scale must be between 0 and 1000.");
        }
        string source = inv.SyntaxTree.GetLineSpan(inv.Span).Path;
        string mapped = inv.GetLocation().GetMappedLineSpan().Path;
        if (mapped.Length > 0) source = mapped;
        string full = Path.GetFullPath(Path.Combine(Path.GetDirectoryName(Path.GetFullPath(source))!, file));
        if (modelFiles.TryGetValue((full, scale), out var known)) return known;
        if (!register && modelFiles.FirstOrDefault(kv => kv.Key.Item1 == full).Value is { } any) return any;
        if (!File.Exists(full)) throw new UnsupportedException(fileArg, $"Model file not found: {full}");
        ModelBake.Result data;
        try { data = ModelBake.Load(full, scale); }
        catch (ModelBake.Error e) { throw new UnsupportedException(fileArg, $"{file}: {e.Message}"); }
        var at = inv.GetLocation().GetMappedLineSpan();
        foreach (var w in data.Warnings)
            Warnings.Add(new Diag(at.Path, at.StartLinePosition.Line + 1, at.StartLinePosition.Character + 1, $"{file}: {w}", true));
        string stem = Regex.Replace(Path.GetFileNameWithoutExtension(full).ToLowerInvariant(), "[^a-z0-9_]", "_");
        string name = stem;
        for (int n = 2; modelList.Any(m => m.Name == name); n++) name = $"{stem}_{n}";
        var info = new ModelInfo(modelList.Count, name, data);
        if (!register) return info;
        modelList.Add(info);
        modelFiles[(full, scale)] = info;
        foreach (var (path, bytes) in ModelBake.Assets(data, ns, name)) pack.ResourceFiles[path] = bytes;
        return info;
    }

    static string Q(float v) => Math.Round(v, 5).ToString("0.#####", CultureInfo.InvariantCulture) + "f";

    static string Transformation(ModelBake.Bone b, ModelBake.Pose p)
    {
        var offset = System.Numerics.Vector3.Transform(b.Center * p.S, p.Q);
        var t = p.T + offset;
        var s = p.S / b.Unit;
        return $"transformation:{{translation:[{Q(t.X)},{Q(t.Y)},{Q(t.Z)}],left_rotation:[{Q(p.Q.X)},{Q(p.Q.Y)},{Q(p.Q.Z)},{Q(p.Q.W)}],scale:[{Q(s.X)},{Q(s.Y)},{Q(s.Z)}],right_rotation:[0f,0f,0f,1f]}}";
    }

    /// Model.Spawn(file, pos, scale) → an entity reference to the root.
    RefVar EmitModelSpawn(InvocationExpressionSyntax inv, IMethodSymbol m)
    {
        RequireModel(inv);
        var op = (IInvocationOperation)cur.Model.GetOperation(inv)!;
        var model = LoadModel(inv, op);
        var t = m.ReturnType;
        var pos = EvalPos(ArgFor(op, "pos")!);
        string c = NewRefTag();
        var tags = SpawnTags(t).Append(c).Append(OwnedTag).Select(x => $"\"{x}\"");
        var passengers = new List<string>();
        foreach (var b in model.Data.Bones)
        {
            if (b.Plates.Count == 0) continue;
            passengers.Add($"{{id:\"minecraft:item_display\",Tags:[\"{MdlBoneTag(b.Index)}\"],item:{{id:\"minecraft:paper\",count:1,components:{{\"minecraft:item_model\":\"{ns}:mdl/{model.Name}/b{b.Index}\"}}}},{Transformation(b, model.Data.Rest[b.Index])}}}");
        }
        Emit($"tag @e[tag={c}] remove {c}");
        EmitCmd(At(pos, co => $"summon minecraft:item_display {co} {{Tags:[{string.Join(",", tags)}],Passengers:[{string.Join(",", passengers)}]}}"), inv, pos);
        Emit($"scoreboard players set @e[tag={c},limit=1] {MdlObj("m")} {model.Id}");
        return new RefVar($"@e[tag={c},limit=1]") { Tag = c, Type = t };
    }

    ModelBake.Animation FindAnimation(ModelInfo model, ExpressionSyntax? arg, SyntaxNode at, out int index)
    {
        string name = arg == null ? "" : TryConstString(Unparen(arg)) ?? throw new UnsupportedException(arg, "The animation name must be constant text.");
        var anims = model.Data.Animations;
        if (anims.Count == 0) throw new UnsupportedException(at, "The model file has no animation.");
        index = name.Length == 0 ? 0 : anims.FindIndex(a => a.Name == name);
        if (index < 0) throw new UnsupportedException(arg!, $"The model has no animation '{name}' ({string.Join(", ", anims.Select(a => a.Name))}).");
        return anims[index];
    }

    int ModelStep(IInvocationOperation op)
    {
        var sa = ArgFor(op, "step");
        if (sa == null) return 2;
        int step = ConstSlot(sa);
        if (step < 1 || step > 59) throw new UnsupportedException(sa, "step must be 1–59 ticks.");
        return step;
    }

    Operand? EmitModel(string name, InvocationExpressionSyntax inv)
    {
        RequireModel(inv);
        var op = (IInvocationOperation)cur.Model.GetOperation(inv)!;
        if (name == "model.spawn") { EmitModelSpawn(inv, (IMethodSymbol)op.TargetMethod); return null; }
        if (name == "model.duration")
        {
            var model = LoadModel(inv, op, false);
            var anim = FindAnimation(model, ArgFor(op, "animation"), inv, out _);
            int step = ModelStep(op);
            // + 2: the first keyframe is two ticks after Play (t starts at -1 and the tick functions run after the call), so Wait(Duration) ends after the last one
            return new ConstOp((anim.Ticks + step - 1) / step * step + 2);
        }
        string sel = RecvSel(inv);
        switch (name)
        {
            case "model.play":
            {
                var animArg = ArgFor(op, "animation");
                string an = animArg == null ? "" : TryConstString(Unparen(animArg)) ?? throw new UnsupportedException(animArg, "The animation name must be constant text.");
                var loopArg = ArgFor(op, "loop");
                bool loop = false;
                if (loopArg != null)
                {
                    var cv = cur.Model.GetConstantValue(loopArg);
                    if (!cv.HasValue) throw new UnsupportedException(loopArg, "loop must be a constant.");
                    loop = cv.Value is true;
                }
                int step = ModelStep(op);
                int ri = modelPlayReqs.IndexOf((an, step, inv));
                if (ri < 0) { modelPlayReqs.Add((an, step, inv)); ri = modelPlayReqs.Count - 1; }
                // which animation that is depends on the instance's model: __mdl/play<n> (made when the project is finished) sets score p
                Emit($"execute as {sel} run function {MdlFn($"play{ri}")}");
                Emit($"scoreboard players set {sel} {MdlObj("l")} {(loop ? 1 : 0)}");
                Emit($"scoreboard players set {sel} {MdlObj("t")} -1");
                return null;
            }
            case "model.stop":
                Emit($"scoreboard players reset {sel} {MdlObj("t")}");
                return null;
            case "model.kill":
                Emit($"execute as {sel} on passengers run kill @s");
                Emit($"kill {sel}");
                return null;
        }
        throw new UnsupportedException(inv, $"Unknown model intrinsic {name}.");
    }

    void FinishModels(List<string> load)
    {
        if (!usesModels) return;
        var F0 = pack.Functions;
        for (int ri = 0; ri < modelPlayReqs.Count; ri++)
        {
            var (an, every, at) = modelPlayReqs[ri];
            var lines = new List<string>();
            foreach (var mi in modelList)
            {
                int ai = an.Length == 0 ? (mi.Data.Animations.Count > 0 ? 0 : -1) : mi.Data.Animations.FindIndex(a => a.Name == an);
                if (ai < 0) continue;
                if (!modelPlays.TryGetValue((mi.Id, ai, every), out int p)) modelPlays[(mi.Id, ai, every)] = p = modelPlays.Count;
                lines.Add($"execute if score @s {MdlObj("m")} matches {mi.Id} run scoreboard players set @s {MdlObj("p")} {p}");
            }
            if (lines.Count == 0)
            {
                var span = at.GetLocation().GetMappedLineSpan();
                throw new UnsupportedException(at, an.Length == 0 ? "No model of this project has an animation." : $"No model of this project has an animation '{an}' ({string.Join(", ", modelList.SelectMany(m => m.Data.Animations.Select(a => a.Name)).Distinct())}).");
            }
            F0[MdlFn($"play{ri}")] = lines;
        }
        foreach (var f in new[] { "t", "p", "l", "m" }) load.Add($"scoreboard objectives add {MdlObj(f)} dummy");
        var F = pack.Functions;
        F[MdlFn("tick")] = new() { $"execute as @e[type=minecraft:item_display,tag=mcs.model,scores={{{MdlObj("t")}=-1..}}] at @s run function {MdlFn("step")}" };
        var step = new List<string> { $"scoreboard players add @s {MdlObj("t")} 1" };
        foreach (var ((model, anim, every), id) in modelPlays.OrderBy(kv => kv.Value))
            step.Add($"execute if score @s {MdlObj("p")} matches {id} run function {MdlFn($"p{id}")}");
        F[MdlFn("step")] = step;
        pack.TickTag.Add(MdlFn("tick"));
        foreach (var ((modelId, animIndex, every), id) in modelPlays)
        {
            var model = modelList[modelId];
            var anim = model.Data.Animations[animIndex];
            int keys = (anim.Ticks + every - 1) / every;
            var moves = new List<(int Tick, string Command)>();
            for (int k = 0; k <= keys; k++)
            {
                int tick = Math.Min(k * every, anim.Ticks);
                var lines = new List<string>();
                foreach (var b in model.Data.Bones)
                {
                    if (b.Plates.Count == 0) continue;
                    var pose = anim.Frames[tick][b.Index];
                    lines.Add($"execute on passengers if entity @s[tag={MdlBoneTag(b.Index)}] run data merge entity @s {{start_interpolation:0,interpolation_duration:{every},{Transformation(b, pose)}}}");
                }
                if (k == keys)
                {
                    lines.Add($"execute if score @s {MdlObj("l")} matches 1 run scoreboard players set @s {MdlObj("t")} 0");
                    lines.Add($"execute unless score @s {MdlObj("l")} matches 1 run scoreboard players reset @s {MdlObj("t")}");
                }
                string fn = MdlFn($"p{id}/f{k}");
                F[fn] = lines;
                moves.Add((k * every, $"function {fn}"));
            }
            CameraTree(MdlFn($"p{id}"), MdlObj("t"), moves, 0, moves.Count);
        }
    }
}
