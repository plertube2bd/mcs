using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using Microsoft.CodeAnalysis.Operations;

namespace Mcs.Compiler;

/// InteractLib: Interactable.Spawn / Attach / Press and Player.Id / ById.
///
/// Per tick (only while an interactable exists; the tick function reschedules itself):
///   1 command to clear the "near" counters, then per player one ray function: a prefilter (is anything near?) and
///   one "positioned ^ ^ ^k as @e[...,sort=nearest,limit=1]" step per sample point. The ray ends at the first hit
///   and stores the object's number on the player (tgt). Hover changes need 2 commands per object, and handlers run
///   only for the objects whose state changed.
public sealed partial class Codegen
{
    sealed class IaSite
    {
        public int Index, Cfg;
        public string? Hover, Unhover, Press;   // commands (run as the object / as the player)
    }

    readonly List<IaSite> iaSites = new();
    readonly List<(double reach, double radius)> iaCfgs = new();
    bool iaUsed, iaPid, iaStick;
    static string iaNs = "";   // for ClassOf (static): the tag of Interactable depends on the namespace

    string IaTag => $"mcs.{ns}.ia";
    string IaObj(string name) => $"{ns}.ia.{name}";
    string IaPidObj => $"{ns}.ia.pid";   // not {ns}.pid: packs often have their own
    string IaFn(string name) => $"{ns}:__ia/{name}";

    string IaObjective(string name)
    {
        string o = IaObj(name);
        if (!objectives.ContainsKey(o)) objectives[o] = ("dummy", null, null);
        return o;
    }

    Dictionary<string, ExpressionSyntax> IaArgs(InvocationExpressionSyntax inv)
    {
        var d = new Dictionary<string, ExpressionSyntax>();
        var op = (IInvocationOperation)cur.Model.GetOperation(inv)!;
        foreach (var a in op.Arguments)
        {
            if (a.ArgumentKind == ArgumentKind.DefaultValue) continue;
            var x = (ExpressionSyntax)a.Value.Syntax;
            if (x.IsKind(Microsoft.CodeAnalysis.CSharp.SyntaxKind.NullLiteralExpression)) continue;
            d[a.Parameter!.Name] = x;
        }
        return d;
    }

    void IaNeedPid()
    {
        iaPid = true;
        if (!objectives.ContainsKey(IaPidObj)) objectives[IaPidObj] = ("dummy", null, null);
    }

    Operand? EmitIa(string name, InvocationExpressionSyntax inv)
    {
        switch (name)
        {
            case "ia.spawn" or "ia.attach" or "ia.byid":
                IaRef(name, inv, cur.Model.GetTypeInfo(inv).Type!);
                return null;
            case "ia.looking":
                IaUse();
                return StoreT("success", $"if score {SingleSel(inv.ArgumentList.Arguments[0].Expression)} {IaObj("tgt")} matches 1.. if entity @e[tag={IaTag},limit=1]");
            case "ia.press":
            {
                IaUse();
                Emit($"execute as {SingleSel(inv.ArgumentList.Arguments[0].Expression)} at @s run function {IaFn("press")}");
                return null;
            }
        }
        throw new UnsupportedException(inv, $"Cannot use '{name}' here.");
    }

    void IaUse()
    {
        if (iaUsed) return;
        iaUsed = true;
        IaNeedPid();
        foreach (var n in new[] { "id", "near", "hov", "site", "data", "cnt", "last", "prev", "tgt" }) IaObjective(n);
    }

    /// Compiles a handler lambda / method group to one command that runs as the current @s.
    string? IaHandler(Dictionary<string, ExpressionSyntax> a, string key, bool allowCapture = false)
    {
        if (!a.TryGetValue(key, out var e)) return null;
        if (!allowCapture) NoCapture(e, key.StartsWith("on") ? $"The {key} handler" : "This handler");
        string cmd = ActionCommand(e, true);
        return cmd.Contains("$(") ? $"function {NewSub("ia", new List<string> { cmd })}" : cmd;
    }

    RefVar IaRef(string name, InvocationExpressionSyntax inv, ITypeSymbol t)
    {
        var args = inv.ArgumentList.Arguments;
        string c = NewRefTag();
        if (name == "ia.byid")
        {
            IaNeedPid();
            var idv = EvalNum(args[0].Expression, VK.Int);
            string id = Holder(idv);
            if (id.StartsWith("@s")) id = ToTemp(idv);      // a [Score] field of this entity: @s is the player after "as @a"
            Emit($"tag @e[tag={c}] remove {c}");
            Emit($"execute as @a if score @s {IaPidObj} = {id} run tag @s add {c}");
            return new RefVar($"@a[tag={c},limit=1]") { Tag = c, Type = t };
        }

        IaUse();
        var a = IaArgs(inv);
        double reach = a.TryGetValue("reach", out var re) ? ConstDouble(re, "reach") : 4;
        double radius = a.TryGetValue("radius", out var ra) ? ConstDouble(ra, "radius") : 0.6;
        if (reach <= 0 || radius <= 0) throw new UnsupportedException(inv, "reach and radius must be greater than 0.");
        int cfg = iaCfgs.IndexOf((reach, radius));
        if (cfg < 0) { iaCfgs.Add((reach, radius)); cfg = iaCfgs.Count - 1; }
        var site = new IaSite { Index = iaSites.Count + 1, Cfg = cfg };
        site.Hover = IaHandler(a, "onHover");
        site.Unhover = IaHandler(a, "onUnhover");
        site.Press = IaHandler(a, "onPress");
        iaSites.Add(site);

        bool stick = !(a.TryGetValue("input", out var ie) && cur.Model.GetSymbolInfo(ie).Symbol?.Name == "Hook");
        if (stick) IaUseStick();

        string cfgTag = $"{IaTag}.c{cfg}";
        Emit($"tag @e[tag={c}] remove {c}");
        if (name == "ia.spawn")
        {
            var pos = EvalPos(a["pos"]);
            EmitCmd(At(pos, co => $"summon minecraft:marker {co} {{Tags:[\"{c}\",\"{IaTag}\",\"{cfgTag}\",\"{OwnedTag}\"]}}"), inv, pos);
        }
        else
        {
            string target = SingleSel(a["entity"]);
            Emit($"tag {target} add {c}");
            Emit($"tag {target} add {IaTag}");
            Emit($"tag {target} add {cfgTag}");
        }
        string sel = $"@e[tag={c},limit=1]";
        string next = H("#ia.next");
        Emit($"scoreboard players add {next} 1");
        Emit($"scoreboard players operation {sel} {IaObj("id")} = {next}");
        Emit($"scoreboard players set {sel} {IaObj("site")} {site.Index}");
        foreach (var z in new[] { "hov", "cnt", "last", "prev" }) Emit($"scoreboard players set {sel} {IaObj(z)} 0");
        if (a.TryGetValue("data", out var de))
        {
            var dv = EvalNum(de, VK.Int);
            if (dv is ConstOp k) Emit($"scoreboard players set {sel} {IaObj("data")} {k.Value}");
            else Emit($"scoreboard players operation {sel} {IaObj("data")} = {Holder(dv)}");
        }
        else Emit($"scoreboard players set {sel} {IaObj("data")} 0");
        Emit(StartTick(IaFn("tick")));
        return new RefVar(sel) { Tag = c, Type = t };
    }

    /// The right-click event of the two "on a stick" items runs the press function as the player.
    void IaUseStick()
    {
        if (iaStick) return;
        iaStick = true;
        foreach (var item in new[] { "carrot_on_a_stick", "warped_fungus_on_a_stick" })
            Source("use:minecraft:" + item, $"{ns}.ev.use.{item}", $"minecraft.used:minecraft.{item}").Raw.Add($"function {IaFn("press")}");
    }

    Operand? IaProp(string name, MemberAccessExpressionSyntax? ma)
    {
        if (ma == null) throw new UnsupportedException(cur.Info.Decl, "Use the interactable through a variable.");
        string sel = SingleSel(ma.Expression);
        switch (name)
        {
            case "ia.pid":
                IaNeedPid();
                Emit($"execute as {sel} unless score @s {IaPidObj} matches 1.. run function {IaFn("newpid")}");
                return StoreT("result", $"run scoreboard players get {sel} {IaPidObj}");
            case "ia.hovered": return StoreT("success", $"if score {sel} {IaObjective("near")} matches 1..");
            case "ia.data": return StoreT("result", $"run scoreboard players get {sel} {IaObjective("data")}");
            case "ia.presses": return StoreT("result", $"run scoreboard players get {sel} {IaObjective("cnt")}");
            case "ia.lastid": return StoreT("result", $"run scoreboard players get {sel} {IaObjective("last")}");
            case "ia.previd": return StoreT("result", $"run scoreboard players get {sel} {IaObjective("prev")}");
        }
        return null;
    }

    RefVar IaPresser(string name, ExpressionSyntax e, ITypeSymbol t)
    {
        IaNeedPid();
        string sel = SingleSel(((MemberAccessExpressionSyntax)e).Expression);
        string c = NewRefTag(), q = H("#ia.q");
        Emit($"tag @e[tag={c}] remove {c}");
        Emit($"scoreboard players set {q} 0");
        Emit($"scoreboard players operation {q} = {sel} {IaObjective(name == "ia.lastpresser" ? "last" : "prev")}");
        Emit($"execute if score {q} matches 1.. as @a if score @s {IaPidObj} = {q} run tag @s add {c}");
        return new RefVar($"@a[tag={c},limit=1]") { Tag = c, Type = t };
    }

    void FinishInteract(List<string> load)
    {
        if (iaPid)
        {
            pack.Functions[IaFn("newpid")] = new()
            {
                $"scoreboard players add {H("#ia.pidnext")} 1",
                $"scoreboard players operation @s {IaPidObj} = {H("#ia.pidnext")}",
            };
        }
        if (!iaUsed) return;
        string tag = IaTag, id = IaObj("id"), near = IaObj("near"), hov = IaObj("hov"), site = IaObj("site"), tgt = IaObj("tgt");
        string cur_ = H("#ia.cur"), o = H("#ia.o"), p = H("#ia.p"), s = H("#ia.s");

        // tick: nothing runs while there is no interactable (the function is not scheduled again)
        pack.Functions[IaFn("tick")] = new() { $"execute if entity @e[tag={tag},limit=1] run function {IaFn("step")}" };
        bool hover = iaSites.Any(x => x.Hover != null || x.Unhover != null);
        var step = new List<string>
        {
            $"scoreboard players set @e[tag={tag}] {near} 0",
            $"execute as @a[gamemode=!spectator] at @s run function {IaFn("ray")}",
        };
        if (hover)
        {
            step.Add($"execute as @e[tag={tag}] at @s if score @s {near} matches 1.. unless score @s {hov} matches 1 run function {IaFn("hover")}");
            step.Add($"execute as @e[tag={tag}] at @s if score @s {near} matches 0 if score @s {hov} matches 1 run function {IaFn("unhover")}");
        }
        step.Add($"schedule function {IaFn("tick")} 1t");
        pack.Functions[IaFn("step")] = step;
        load.Add($"execute if entity @e[tag={tag},limit=1] run schedule function {IaFn("tick")} 1t");

        // ray: as the player, at the player
        var ray = new List<string> { $"scoreboard players set {cur_} 0" };
        for (int i = 0; i < iaCfgs.Count; i++)
        {
            var (reach, radius) = iaCfgs[i];
            string ct = $"{tag}.c{i}";
            ray.Add($"execute if entity @e[tag={ct},distance=..{Fmt(reach + radius + 2)}] run function {IaFn("ray" + i)}");
            double stepLen = Math.Max(0.15, radius * 0.8);
            int n = (int)Math.Min(64, Math.Ceiling(reach / stepLen));
            var steps = new List<string>();
            for (int k = 1; k <= n; k++)
                steps.Add($"execute if score {cur_} matches 0 anchored eyes positioned ^ ^ ^{Fmt(Math.Round(k * stepLen, 3))} as @e[tag={ct},distance=..{Fmt(radius)},sort=nearest,limit=1] run function {IaFn("hit")}");
            pack.Functions[IaFn("ray" + i)] = steps;
        }
        ray.Add($"scoreboard players operation @s {tgt} = {cur_}");
        pack.Functions[IaFn("ray")] = ray;
        pack.Functions[IaFn("hit")] = new()
        {
            $"scoreboard players add @s {near} 1",
            $"scoreboard players operation {cur_} = @s {id}",
        };

        if (hover)
        {
            foreach (var (fn, set, pick) in new[] { ("hover", 1, (Func<IaSite, string?>)(x => x.Hover)), ("unhover", 0, x => x.Unhover) })
            {
                var cmds = new List<string> { $"scoreboard players set @s {hov} {set}" };
                foreach (var x in iaSites)
                    if (pick(x) is string cmd) cmds.Add($"execute if score @s {site} matches {x.Index} run {cmd}");
                pack.Functions[IaFn(fn)] = cmds;
            }
        }

        // press: as the player
        pack.Functions[IaFn("press")] = new() { $"execute if score @s {tgt} matches 1.. run function {IaFn("press2")}" };
        var press = new List<string>
        {
            $"execute unless score @s {IaPidObj} matches 1.. run function {IaFn("newpid")}",
            $"scoreboard players operation {o} = @s {tgt}",
            $"scoreboard players operation {p} = @s {IaPidObj}",
            $"scoreboard players set {s} 0",
            $"execute as @e[tag={tag}] if score @s {id} = {o} run function {IaFn("note")}",
        };
        foreach (var x in iaSites)
            if (x.Press != null) press.Add($"execute if score {s} matches {x.Index} run {x.Press}");
        press.Add($"tag @e[tag={tag}.pressed] remove {tag}.pressed");
        pack.Functions[IaFn("press2")] = press;
        pack.Functions[IaFn("note")] = new()
        {
            $"scoreboard players operation @s {IaObj("prev")} = @s {IaObj("last")}",
            $"scoreboard players operation @s {IaObj("last")} = {p}",
            $"scoreboard players add @s {IaObj("cnt")} 1",
            $"scoreboard players operation {s} = @s {site}",
            $"tag @s add {tag}.pressed",
        };
    }
}
