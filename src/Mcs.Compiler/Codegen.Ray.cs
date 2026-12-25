using System.Text.RegularExpressions;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Mcs.Compiler;

/// The result of Ray.Cast / Ray.Block: its state is a score (0 nothing, 1 block, 2 entity), its places are markers.
sealed class RayVar(int id) : Var { public int Id = id; }

/// RayLib: what a line of sight hits.
///
/// The ray starts at the eyes and is sampled every 0.1 blocks, one function call per block of distance:
///   10 "unless block" commands, or (only where a candidate entity is within a block of the ray) 20 commands that also
///   test the hitboxes. A block hit is then narrowed down to 0.0125 blocks by halving the step.
/// The places are kept as two markers. They live for one tick: a marker in a chunk that is unloaded cannot be killed,
/// and would come back with it.
public sealed partial class Codegen
{
    int rayCount;
    static readonly Regex PositiveType = new(@"(^|,)\s*type\s*=\s*[^!\s]", RegexOptions.Compiled);

    /// What a ray goes through besides air: everything without a collision box, as far as each version knows it.
    static readonly string[] RayThrough =
    [
        "#replaceable", "#small_flowers", "#saplings", "#crops", "#rails", "#all_signs", "#banners", "#pressure_plates", "#buttons",
        "sunflower", "lilac", "rose_bush", "peony", "pitcher_plant", "pink_petals", "wildflowers", "leaf_litter", "spore_blossom",
        "torch", "wall_torch", "soul_torch", "soul_wall_torch", "redstone_torch", "redstone_wall_torch", "copper_torch", "copper_wall_torch",
        "redstone_wire", "tripwire", "tripwire_hook", "lever", "cobweb", "sugar_cane", "sweet_berry_bush", "nether_wart", "brown_mushroom", "red_mushroom",
        "crimson_fungus", "warped_fungus", "kelp", "kelp_plant", "cave_vines", "cave_vines_plant", "weeping_vines", "weeping_vines_plant",
        "twisting_vines", "twisting_vines_plant", "small_dripleaf", "big_dripleaf_stem", "frogspawn", "nether_portal", "end_portal",
    ];

    string RayFn(string name) => $"{ns}:__ray/{name}";
    string RayTag(int id, string part = "") => $"mcs.{ns}.ray{id}{part}";
    string RayAll => $"mcs.{ns}.ray";
    string RayState(int id) => H($"#ray.{id}");
    string RayThroughTag => $"{ns}:mcs/ray_through";

    /// Ray.Cast(from, range, filter, through) / Ray.Block(from, range, through)
    RayVar CastRay(InvocationExpressionSyntax inv)
    {
        bool entities = Intrinsic(cur.Model.GetSymbolInfo(inv).Symbol) == "ray.cast";
        var a = IaArgs(inv);
        int range = ConstSlot(a["range"]);
        if (range is < 1 or > 256) throw new UnsupportedException(a["range"], "The range must be 1 to 256 blocks.");
        string filter = a.TryGetValue("filter", out var fe) ? ConstStr(fe) : "";
        string free = $"unless block ~ ~ ~ #{RayThroughTag}";
        if (a.TryGetValue("through", out var te) && ConstStr(te) is { Length: > 0 } th)
            free += $" unless block ~ ~ ~ {(th.StartsWith('#') ? th : ParseBlockString(th, te).ToString())}";
        string from = SingleSel(a["from"]);

        int id = ++rayCount;
        string state = RayState(id), left = H("#ray.left"), cand = RayTag(id, "c"), fn = RayFn($"{id}");
        // 1.20.2+: "return run" leaves the function at the first hit; before that, every line looks whether there was one
        string g = prof.Macros ? "" : $"if score {state} matches 0 ", go = prof.Macros ? "return run function " : "function ";
        string At(int k) => "0." + k is "0.10" ? "1" : "0." + k;

        var start = new List<string> { $"scoreboard players set {left} {range}" };
        if (entities)
        {
            string types = PositiveType.IsMatch(filter) ? "" : string.Concat(new[] { "marker", "item", "experience_orb", "area_effect_cloud", "block_display", "item_display", "text_display" }.Select(t => $",type=!minecraft:{t}"));
            start.Add($"tag @e[distance=..{range + 8}{types}{(filter.Length > 0 ? "," + filter : "")}] add {cand}");   // + 8: big entities are measured at their feet
            start.Add($"tag @a[gamemode=spectator] remove {cand}");
            start.Add($"tag @s remove {cand}");
            start.Add($"execute on vehicle run tag @s remove {cand}");
        }
        start.Add($"function {fn}_step");
        if (entities) start.Add($"tag @e[tag={cand}] remove {cand}");
        start.Add($"execute unless score {H("#ray.clean")} matches 1 run schedule function {RayFn("clean")} 1t append");
        start.Add($"scoreboard players set {H("#ray.clean")} 1");
        pack.Functions[fn] = start;

        List<string> tail = [$"{(prof.Macros ? "" : $"execute if score {state} matches 0 run ")}scoreboard players remove {left} 1",
            $"execute {g}if score {left} matches 1.. positioned ^ ^ ^1 run function {fn}_step"];
        string Block(int k) => $"execute {g}positioned ^ ^ ^{At(k)} {free} run {go}{fn}_block";
        var step = new List<string>();
        if (entities)
        {
            // is a candidate within the 2×2×2 blocks around this piece of the ray?
            string near = $"execute {g}positioned ^ ^ ^0.5 positioned ~-1 ~-1 ~-1 if entity @e[tag={cand},dx=1,dy=1,dz=1] positioned ~1 ~1 ~1 positioned ^ ^ ^-0.5 run ";
            step.Add($"{near}{go}{fn}_near");
            var body = new List<string>();
            for (int k = 1; k <= 10; k++)
            {
                // a hitbox that touches [p, p+1] and [p-0.99, p+0.01] on every axis contains the point p
                body.Add($"execute {g}positioned ^ ^ ^{At(k)} as @e[tag={cand},dx=0] positioned ~-0.99 ~-0.99 ~-0.99 if entity @s[dx=0] positioned ~0.99 ~0.99 ~0.99 run {go}{fn}_entity");
                body.Add(Block(k));
            }
            body.AddRange(tail);
            pack.Functions[$"{fn}_near"] = body;
        }
        for (int k = 1; k <= 10; k++) step.Add(Block(k));
        step.AddRange(tail);
        // before 1.20.2 the near function comes back here: it has walked the rest of the ray, with or without a hit
        if (entities && !prof.Macros)
        {
            step[0] = step[0].Replace($"function {fn}_near", $"function {fn}_walk");
            pack.Functions[$"{fn}_walk"] = [$"function {fn}_near", $"execute if score {state} matches 0 run scoreboard players set {state} -1"];
        }
        pack.Functions[$"{fn}_step"] = step;

        string Marker(string part, string pos) => $"summon minecraft:marker {pos} {{Tags:[\"{RayAll}\",\"{RayTag(id)}\",\"{RayTag(id, part)}\",\"{OwnedTag}\"]}}";
        string[] halves = ["0.05", "0.025", "0.0125"];
        for (int i = 0; i < halves.Length; i++)
        {
            string next = i == halves.Length - 1 ? $"{fn}_hit" : $"{fn}_b{i + 1}";
            pack.Functions[i == 0 ? $"{fn}_block" : $"{fn}_b{i}"] =
            [
                $"execute if score {state} matches 0 positioned ^ ^ ^-{halves[i]} {free} run {(prof.Macros ? "return run " : "")}function {next}",
                $"execute if score {state} matches 0 run function {next}",
            ];
        }
        pack.Functions[$"{fn}_hit"] = [$"scoreboard players set {state} 1", Marker("p", "~ ~ ~"), Marker("f", "^ ^ ^-0.0125")];
        if (entities)
            pack.Functions[$"{fn}_entity"] =
            [
                $"execute unless score {state} matches 0 run return 0",
                $"scoreboard players set {state} 2", $"tag @s add {RayTag(id, "e")}", Marker("p", "~ ~ ~"), Marker("f", "~ ~ ~"),
            ];

        pack.DataFiles[$"{ns}/tags/{(prof.Format >= 45 ? "block" : "blocks")}/mcs/ray_through.json"] =
            "{\n  \"values\": [\n" + string.Join(",\n", RayThrough.Select(b => $"    {{ \"id\": \"{(b[0] == '#' ? "#minecraft:" + b[1..] : "minecraft:" + b)}\", \"required\": false }}")) + "\n  ]\n}\n";

        Emit($"scoreboard players set {state} 0");
        Emit($"kill @e[type=minecraft:marker,tag={RayTag(id)}]");
        if (entities) Emit($"tag @e[tag={RayTag(id, "e")}] remove {RayTag(id, "e")}");
        Emit($"execute as {from} at @s anchored eyes positioned ^ ^ ^ run function {fn}");
        return new RayVar(id);
    }

    static bool IsRayType(ITypeSymbol? t) => t is { Name: "RayHit" } && t.ContainingNamespace?.ToDisplayString() == "RayLib";

    RayVar RayOf(ExpressionSyntax e)
    {
        e = Unparen(e);
        var sym = cur.Model.GetSymbolInfo(e).Symbol;
        if (e is InvocationExpressionSyntax inv && Intrinsic(sym) is "ray.cast" or "ray.block") return CastRay((InvocationExpressionSyntax)e);
        if (sym == null || !cur.Locals.TryGetValue(sym, out var v) || v is not RayVar r)
            throw new UnsupportedException(e, "Expected a RayHit: Ray.Cast(…), Ray.Block(…) or a local variable set to one where it is declared.");
        if (sym.DeclaringSyntaxReferences.FirstOrDefault()?.GetSyntax() is not { } decl || decl.SyntaxTree != e.SyntaxTree) return r;
        foreach (var lam in e.Ancestors().OfType<LambdaExpressionSyntax>().Where(l => !l.Span.Contains(decl.Span)))
            if (lam.Parent is not ArgumentSyntax { Parent.Parent: InvocationExpressionSyntax call }
                || Intrinsic(cur.Model.GetSymbolInfo(call).Symbol) is not (null or "ent.run" or "player.run" or "exec.run" or "exec.at" or "xc.run" or "world.run"))
                throw new UnsupportedException(e, $"'{sym.Name}' cannot be used in a lambda that runs later: a RayHit is valid only in the tick of the cast. Cast again there.");
        if (decl.Ancestors().FirstOrDefault(n => n is BaseMethodDeclarationSyntax or LocalFunctionStatementSyntax or LambdaExpressionSyntax) is not { } scope) return r;
        // between the cast and here (or anywhere in a loop that goes round between them)
        bool Between(SyntaxNode n) => n.SpanStart > decl.Span.End && (n.Span.End <= e.SpanStart
            || n.Ancestors().Any(l => l is ForStatementSyntax or WhileStatementSyntax or DoStatementSyntax or ForEachStatementSyntax && l.Span.Contains(e.Span) && !l.Span.Contains(decl.Span)));
        if (DirectWaits(scope).Any(Between))
            throw new UnsupportedException(e, $"'{sym.Name}' cannot be used after a Wait(): a RayHit is valid only in the tick of the cast. Cast again.");
        if (decl.Ancestors().OfType<BaseMethodDeclarationSyntax>().FirstOrDefault() is { } method && scope.DescendantNodes().OfType<InvocationExpressionSyntax>().Any(i => Between(i) && CallReaches(i, method, new())))
            throw new UnsupportedException(e, $"'{sym.Name}' cannot be used after a recursive call: the cast in that call replaces it. Read what you need into variables before the call.");
        return r;
    }

    /// Can this call run the method (directly or through other methods)?
    bool CallReaches(InvocationExpressionSyntax call, BaseMethodDeclarationSyntax target, HashSet<SyntaxNode> seen) =>
        comp.GetSemanticModel(call.SyntaxTree).GetSymbolInfo(call).Symbol is IMethodSymbol m && Intrinsic(m) == null
        && m.OriginalDefinition.DeclaringSyntaxReferences.FirstOrDefault()?.GetSyntax() is { } d
        && (d == target || seen.Add(d) && d.DescendantNodes().OfType<InvocationExpressionSyntax>().Any(i => CallReaches(i, target, seen)));

    Pos RayPos(string name, ExpressionSyntax recv)
    {
        int id = RayOf(recv).Id;
        string at = $"at @e[type=minecraft:marker,tag={RayTag(id, name == "ray.front" ? "f" : "p")},limit=1]";
        return new Pos(name == "ray.pos" ? at : at + " align xyz positioned ~0.5 ~ ~0.5", "~", "~", "~") { Fixed = true };
    }

    Operand? RayProp(string name, ExpressionSyntax recv)
    {
        string s = RayState(RayOf(recv).Id);
        return name switch
        {
            "ray.any" => StoreT("success", $"if score {s} matches 1.."),
            "ray.isblock" => StoreT("success", $"if score {s} matches 1"),
            "ray.isentity" => StoreT("success", $"if score {s} matches 2"),
            _ => null,
        };
    }

    void FinishRays(List<string> load)
    {
        if (rayCount == 0) return;
        string kill = $"kill @e[type=minecraft:marker,tag={RayAll}]", clean = $"scoreboard players set {H("#ray.clean")} 0";
        pack.Functions[RayFn("clean")] = [clean, kill];
        load.Add(clean);
        load.Add(kill);
    }
}
