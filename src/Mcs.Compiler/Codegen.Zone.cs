using System.Globalization;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Mcs.Compiler;

/// ZoneLib: Zone.Box / Remove / Contains / Count / Players.
/// Per tick, only while a zone is active (the tick function reschedules itself): 3 commands per active zone,
/// however many players there are.
public sealed partial class Codegen
{
    sealed class ZoneDef
    {
        public required string Name, Dim, Volume;
        public string? Enter, Leave;
    }

    readonly Dictionary<string, ZoneDef> zones = new();
    readonly List<(string name, SyntaxNode at)> zoneUses = new();

    string ZoneTag(string name) => $"mcs.{ns}.zone.{name}";
    string ZoneAct(string name) => H($"#zone.{name}");
    string ZoneCount => H("#zone.n");
    string ZoneFn(string name) => $"{ns}:__zone/{name}";

    string ZoneName(ExpressionSyntax e)
    {
        string n = ConstStr(e);
        if (!System.Text.RegularExpressions.Regex.IsMatch(n, "^[a-z0-9_]+$"))
            throw new UnsupportedException(e, "A zone name uses only a-z, 0-9 and _.");
        zoneUses.Add((n, e));
        return n;
    }

    (double x, double y, double z) AbsPos(ExpressionSyntax e, string what)
    {
        var p = EvalPos(e);
        if (p.Args.Length > 0 || p.Prefix.Length > 0 || !p.IsAbsolute)
            throw new UnsupportedException(e, $"{what} must be an absolute position with constant coordinates, e.g. new Position(10, 64, 20).");
        double D(string s) => double.Parse(s, CultureInfo.InvariantCulture);
        return (D(p.X), D(p.Y), D(p.Z));
    }

    Operand? EmitZone(string name, InvocationExpressionSyntax inv)
    {
        var args = inv.ArgumentList.Arguments;
        string sel1(ExpressionSyntax e) => AnySel(e);
        switch (name)
        {
            case "zone.box":
            {
                var a = IaArgs(inv);
                string zn = ZoneName(args[0].Expression);
                if (zones.ContainsKey(zn)) throw new UnsupportedException(inv, $"The zone '{zn}' is already declared.");
                var (x1, y1, z1) = AbsPos(a["a"], "The first corner");
                var (x2, y2, z2) = AbsPos(a["b"], "The second corner");
                string dim = a.TryGetValue("dimension", out var de) ? DimOf(de) : "minecraft:overworld";
                string vol = $"x={Fmt(Math.Min(x1, x2))},y={Fmt(Math.Min(y1, y2))},z={Fmt(Math.Min(z1, z2))},dx={Fmt(Math.Abs(x1 - x2))},dy={Fmt(Math.Abs(y1 - y2))},dz={Fmt(Math.Abs(z1 - z2))}";
                var zone = zones[zn] = new ZoneDef { Name = zn, Dim = dim, Volume = vol };   // declared, even if a handler has an error
                zone.Enter = IaHandler(a, "onEnter");
                zone.Leave = IaHandler(a, "onLeave");
                string act = ZoneAct(zn);
                Emit($"execute unless score {act} matches 1 run scoreboard players add {ZoneCount} 1");
                Emit($"scoreboard players set {act} 1");
                Emit($"schedule function {ZoneFn("tick")} 1t");
                return null;
            }
            case "zone.remove":
            {
                string zn = ZoneName(args[0].Expression), act = ZoneAct(zn);
                Emit($"execute if score {act} matches 1 run scoreboard players remove {ZoneCount} 1");
                Emit($"scoreboard players set {act} 0");
                Emit($"tag @a remove {ZoneTag(zn)}");
                return null;
            }
            case "zone.contains":
            {
                string zn = ZoneName(args[0].Expression);
                return StoreT("success", $"if entity {SelWith(sel1(args[1].Expression), "tag=" + ZoneTag(zn))}");
            }
            case "zone.count":
                return StoreT("result", $"if entity @a[tag={ZoneTag(ZoneName(args[0].Expression))}]");
        }
        throw new UnsupportedException(inv, $"Cannot use '{name}' here.");
    }

    void FinishZones(List<string> load)
    {
        foreach (var (n, at) in zoneUses)
            if (!zones.ContainsKey(n)) Error(at, $"There is no zone '{n}': declare it with Zone.Box(\"{n}\", …).");
        if (zones.Count == 0) return;
        var step = new List<string>();
        foreach (var z in zones.Values)
        {
            string tag = ZoneTag(z.Name), act = ZoneAct(z.Name);
            string box = $"@s[gamemode=!spectator,{z.Volume}]";
            pack.Functions[ZoneFn("enter_" + z.Name)] = new List<string> { $"tag @s add {tag}" }.Concat(z.Enter != null ? [z.Enter] : []).ToList();
            pack.Functions[ZoneFn("leave_" + z.Name)] = new List<string> { $"tag @s remove {tag}" }.Concat(z.Leave != null ? [z.Leave] : []).ToList();
            step.Add($"execute if score {act} matches 1 in {z.Dim} as @a[gamemode=!spectator,tag=!{tag},{z.Volume}] at @s run function {ZoneFn("enter_" + z.Name)}");
            step.Add($"execute if score {act} matches 1 as @a[tag={tag}] at @s unless dimension {z.Dim} run function {ZoneFn("leave_" + z.Name)}");
            step.Add($"execute if score {act} matches 1 as @a[tag={tag}] at @s unless entity {box} run function {ZoneFn("leave_" + z.Name)}");
        }
        step.Add($"execute if score {ZoneCount} matches 1.. run schedule function {ZoneFn("tick")} 1t");
        pack.Functions[ZoneFn("tick")] = new() { $"execute if score {ZoneCount} matches 1.. run function {ZoneFn("step")}" };
        pack.Functions[ZoneFn("step")] = step;
        load.Add($"execute if score {ZoneCount} matches 1.. run schedule function {ZoneFn("tick")} 1t");
    }
}
