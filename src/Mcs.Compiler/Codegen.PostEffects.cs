using System.Text.Json;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using Microsoft.CodeAnalysis.Operations;

namespace Mcs.Compiler;

/// A post effect defined in MC# ([PostEffect] method): its JSON and where it was declared (for diagnostics).
public sealed record PostEffectOut(string Json, string File, int Line, int Col);

/// RenderLib: [PostEffect] methods are run at compile time and become assets/<ns>/post_effect/<id>.json;
/// PostEffects.Add / Remove / Clear compile to /posteffect (26.3+). The resource pack itself (copying, shader
/// checks, pack.mcmeta) is built by ResourcePack.cs.
public sealed partial class Codegen
{
    readonly Dictionary<IMethodSymbol, MethodDeclarationSyntax> postFxMethods = new(SymbolEqualityComparer.Default);

    bool IsPostEffectMethod(IMethodSymbol m) => HasAttr(m, "PostEffectAttribute");

    string PostFxId(IMethodSymbol m)
    {
        var a = m.GetAttributes().First(x => x.AttributeClass?.Name == "PostEffectAttribute");
        string? id = a.ConstructorArguments.FirstOrDefault().Value as string;
        return QualifyId(id ?? Snake(m.Name));
    }

    /// "wave" → "<ns>:wave" ("minecraft:invert" stays)
    string QualifyId(string id) => id.Contains(':') ? id : $"{ns}:{id}";

    static readonly System.Text.RegularExpressions.Regex IdRx = new(@"^[a-z0-9_.-]+:[a-z0-9_./-]+$");

    // ---------------------------------------------------------------- [PostEffect] methods

    void FinishPostEffects()
    {
        foreach (var (sym, md) in postFxMethods)
        {
            try
            {
                string id = PostFxId(sym);
                if (!IdRx.IsMatch(id)) throw new UnsupportedException(md.Identifier.Parent!, $"Invalid post effect id '{id}' (lowercase letters, digits, _ . - /).");
                var span = md.Identifier.GetLocation().GetMappedLineSpan();
                pack.PostEffects[id] = new PostEffectOut(PostEffectJson(sym, md), span.Path, span.StartLinePosition.Line + 1, span.StartLinePosition.Character + 1);
            }
            catch (UnsupportedException e) { Error(e.Node, e.Message); }
        }
        foreach (var (id, at) in mpostStarts)
            if (pack.PostEffects.TryGetValue(id, out var fx) && !fx.Json.Contains(":post/mpost_take\""))
                Error(at, $"The effect {id} receives nothing: start it with fx.MPostData(\"data\").");
    }

    sealed class FxPass
    {
        public string Fragment = "", Vertex = "minecraft:core/screenquad", Output = "minecraft:main";
        public readonly List<Dictionary<string, object>> Inputs = new();
        public readonly List<(string block, List<(string name, string type, object value)> values)> Uniforms = new();
    }

    string PostEffectJson(IMethodSymbol sym, MethodDeclarationSyntax md)
    {
        if (sym.Parameters.Length != 1 || sym.Parameters[0].Type.Name != "PostEffectBuilder" || !sym.ReturnsVoid)
            throw new UnsupportedException(md.Identifier.Parent!, "A [PostEffect] method looks like: static void Name(PostEffectBuilder fx) { fx.Pass(\"post/name\"); }");
        if (md.Body == null) throw new UnsupportedException(md, "A [PostEffect] method needs a { … } body.");
        var model = comp.GetSemanticModel(md.SyntaxTree);
        var param = sym.Parameters[0];
        var targets = new List<(string name, Dictionary<string, object> props)>();
        var passes = new List<FxPass>();
        foreach (var st in md.Body.Statements)
        {
            if (st is not ExpressionStatementSyntax { Expression: InvocationExpressionSyntax last })
                throw new UnsupportedException(st, "A [PostEffect] method may only contain calls on its builder: fx.Target(...); fx.Pass(...).In(...).Out(...);");
            // the chain, root first
            var steps = new List<(string name, Dictionary<string, object?> args, InvocationExpressionSyntax inv)>();
            ExpressionSyntax e = last;
            while (e is InvocationExpressionSyntax inv && inv.Expression is MemberAccessExpressionSyntax ma)
            {
                steps.Insert(0, (ma.Name.Identifier.Text, FxArgs(model, inv), inv));
                e = ma.Expression;
            }
            if (steps.FirstOrDefault(s => s.args.ContainsValue(null)) is { inv: { } withNull })
                throw new UnsupportedException(withNull, "null is not a value here.");
            if (e is not IdentifierNameSyntax root || !SymbolEqualityComparer.Default.Equals(model.GetSymbolInfo(root).Symbol, param))
                throw new UnsupportedException(st, $"Calls must start with the builder parameter '{param.Name}'.");
            var (first, fa, finv) = steps[0];
            if (first == "Target")
            {
                if (steps.Count > 1) throw new UnsupportedException(steps[1].inv, "Target(...) cannot be chained.");
                var props = new Dictionary<string, object>();
                if ((int)fa["width"]! > 0) props["width"] = fa["width"]!;
                if ((int)fa["height"]! > 0) props["height"] = fa["height"]!;
                if ((bool)fa["persistent"]!) props["persistent"] = true;
                if ((int)fa["clearColor"]! != 0) props["clear_color"] = fa["clearColor"]!;
                string name = (string)fa["name"]!;
                if (targets.Any(t => t.name == name)) throw new UnsupportedException(finv, $"The target '{name}' is declared twice.");
                targets.Add((name, props));
                continue;
            }
            if (first == "MPostData")
            {
                if (steps.Count > 1) throw new UnsupportedException(steps[1].inv, "MPostData(...) cannot be chained.");
                if (passes.Count > 0) throw new UnsupportedException(finv, "Write fx.MPostData(...) before the passes: it has to see the picture first.");
                FxMPostData(finv, (string)fa["target"]!, targets, passes);
                continue;
            }
            var p = new FxPass { Fragment = QualifyId((string)fa["fragmentShader"]!), Vertex = QualifyId((string)fa["vertexShader"]!) };
            List<(string, string, object)>? block = null;
            foreach (var (name, a, inv) in steps.Skip(1))
            {
                switch (name)
                {
                    case "In":
                    {
                        var i = new Dictionary<string, object> { ["sampler_name"] = a["sampler"]!, ["target"] = a["target"]! };
                        if ((bool)a["bilinear"]!) i["bilinear"] = true;
                        if ((bool)a["depth"]!) i["use_depth_buffer"] = true;
                        p.Inputs.Add(i);
                        break;
                    }
                    case "Texture":
                    {
                        var i = new Dictionary<string, object> { ["sampler_name"] = a["sampler"]!, ["location"] = QualifyId((string)a["location"]!), ["width"] = a["width"]!, ["height"] = a["height"]! };
                        if ((bool)a["bilinear"]!) i["bilinear"] = true;
                        p.Inputs.Add(i);
                        break;
                    }
                    case "Out": p.Output = (string)a["target"]!; break;
                    case "Uniforms":
                    {
                        string b = (string)a["block"]!;
                        if (p.Uniforms.Any(u => u.block == b)) throw new UnsupportedException(inv, $"The uniform block '{b}' is given twice in this pass.");
                        block = new();
                        p.Uniforms.Add((b, block));
                        break;
                    }
                    default:
                    {
                        if (block == null) throw new UnsupportedException(inv, $"{name}(...) must come after Uniforms(\"<block name>\").");
                        string n = (string)a["name"]!;
                        object v = name switch
                        {
                            "Float" => a["value"]!,
                            "Int" => a["value"]!,
                            "Vec2" => new[] { a["x"]!, a["y"]! },
                            "Vec3" => new[] { a["x"]!, a["y"]! , a["z"]! },
                            "Vec4" => new[] { a["x"]!, a["y"]!, a["z"]!, a["w"]! },
                            "IVec3" => new[] { a["x"]!, a["y"]!, a["z"]! },
                            _ => throw new UnsupportedException(inv, $"Unknown pass method {name}."),
                        };
                        block.Add((n, name.ToLowerInvariant(), v));
                        break;
                    }
                }
            }
            passes.Add(p);
        }
        if (passes.Count == 0) throw new UnsupportedException(md.Identifier.Parent!, "A post effect needs at least one fx.Pass(...).");
        return FxJson(targets, passes);
    }

    static string FxJson(List<(string name, Dictionary<string, object> props)> targets, List<FxPass> passes)
    {
        var o = new MemoryStream();
        using (var w = new Utf8JsonWriter(o, new JsonWriterOptions { Indented = true }))
        {
            void Value(object v)
            {
                switch (v)
                {
                    case object[] arr: w.WriteStartArray(); foreach (var x in arr) Value(x); w.WriteEndArray(); break;
                    case int i: w.WriteNumberValue(i); break;
                    case double d: w.WriteNumberValue(d); break;
                    case bool b: w.WriteBooleanValue(b); break;
                    default: w.WriteStringValue(v.ToString()); break;
                }
            }
            void Obj(Dictionary<string, object> d)
            {
                w.WriteStartObject();
                foreach (var (k, v) in d) { w.WritePropertyName(k); Value(v); }
                w.WriteEndObject();
            }
            w.WriteStartObject();
            w.WriteStartObject("targets");
            foreach (var (name, props) in targets) { w.WritePropertyName(name); Obj(props); }
            w.WriteEndObject();
            w.WriteStartArray("passes");
            foreach (var p in passes)
            {
                w.WriteStartObject();
                w.WriteString("vertex_shader", p.Vertex);
                w.WriteString("fragment_shader", p.Fragment);
                w.WriteStartArray("inputs");
                foreach (var i in p.Inputs) Obj(i);
                w.WriteEndArray();
                w.WriteString("output", p.Output);
                if (p.Uniforms.Count > 0)
                {
                    w.WriteStartObject("uniforms");
                    foreach (var (b, values) in p.Uniforms)
                    {
                        w.WriteStartArray(b);
                        foreach (var (n, t, v) in values)
                        {
                            w.WriteStartObject();
                            w.WriteString("name", n);
                            w.WriteString("type", t);
                            w.WritePropertyName("value");
                            Value(v);
                            w.WriteEndObject();
                        }
                        w.WriteEndArray();
                    }
                    w.WriteEndObject();
                }
                w.WriteEndObject();
            }
            w.WriteEndArray();
            w.WriteEndObject();
        }
        return System.Text.Encoding.UTF8.GetString(o.ToArray()) + "\n";
    }

    /// Argument values of a builder call by parameter name (defaults included); all must be constants.
    Dictionary<string, object?> FxArgs(SemanticModel model, InvocationExpressionSyntax inv)
    {
        if (model.GetOperation(inv) is not IInvocationOperation op)
            throw new UnsupportedException(inv, "Cannot resolve this call.");
        var d = new Dictionary<string, object?>();
        foreach (var a in op.Arguments)
        {
            var cv = a.Value.ConstantValue;
            if (!cv.HasValue) throw new UnsupportedException(a.Syntax, "Post effect values must be compile-time constants.");
            object? v = cv.Value;
            if (v is float f) v = (double)f;
            if (v is double dd && a.Parameter!.Type.SpecialType == SpecialType.System_Int32) v = (int)dd;
            d[a.Parameter!.Name] = v;
        }
        return d;
    }

    // ---------------------------------------------------------------- PostEffects.Add / Remove / Clear

    Operand? EmitPostFx(string name, InvocationExpressionSyntax inv)
    {
        if (!prof.PostEffects)
            throw new UnsupportedException(inv, "PostEffects needs Minecraft 26.3 or newer (/posteffect). Use '#if MC_26_3_OR_GREATER' or raise the minimum target version.");
        var args = inv.ArgumentList.Arguments;
        string sel = GetRef(args[0].Expression).Selector;
        if (name == "postfx.clear") { Emit($"posteffect clear {sel}"); return null; }
        string id = PostFxOf(args[1].Expression);
        Emit($"posteffect {(name == "postfx.add" ? "add" : "remove")} {sel} {id}");
        return null;
    }

    /// The id of an effect argument: a [PostEffect] method or a constant id
    string PostFxOf(ExpressionSyntax arg)
    {
        var e = Unparen(arg);
        string id;
        var info = cur.Model.GetSymbolInfo(e);
        if ((info.Symbol ?? info.CandidateSymbols.FirstOrDefault()) is IMethodSymbol m && e is not LambdaExpressionSyntax)
        {
            if (!IsPostEffectMethod(m.OriginalDefinition)) throw new UnsupportedException(e, $"{m.Name} is not a [PostEffect] method.");
            id = PostFxId(m.OriginalDefinition);
        }
        else
        {
            string s = ConstString(e) ?? throw new UnsupportedException(e, "The post effect must be a [PostEffect] method or a constant id (\"minecraft:invert\").");
            id = QualifyId(s);
            if (!IdRx.IsMatch(id)) throw new UnsupportedException(e, $"Invalid post effect id '{id}'.");
            var span = e.GetLocation().GetMappedLineSpan();
            pack.UsedPostEffects.Add((id, new Diag(span.Path, span.StartLinePosition.Line + 1, span.StartLinePosition.Character + 1, "")));
        }
        return id;
    }
}
