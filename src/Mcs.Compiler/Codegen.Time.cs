using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Mcs.Compiler;

/// TimeLib: Timer (schedule), Cooldown (per-player countdown scores) and Tween (a number changing over time).
/// Cooldown and Tween tick functions reschedule themselves only while something is running.
public sealed partial class Codegen
{
    // ---------------------------------------------------------------- Timer
    readonly Dictionary<string, SyntaxNode> timerNames = new();
    int capSites;
    readonly List<(string name, SyntaxNode at)> timerCancels = new();

    static void CheckName(string n, SyntaxNode at, string what)
    {
        if (!System.Text.RegularExpressions.Regex.IsMatch(n, "^[a-z0-9_]+$"))
            throw new UnsupportedException(at, $"{what} uses only a-z, 0-9 and _.");
    }

    /// Local variables (int / bool / Milli / Q16) that a lambda reads from the method around it. The lambda
    /// reads their score holders, so a lambda that runs later must restore the values it was created with.
    List<(string name, string holder)> Captured(ExpressionSyntax e)
    {
        var list = new List<(string, string)>();
        if (e is not LambdaExpressionSyntax lam) return list;
        var flow = cur.Model.AnalyzeDataFlow(lam);
        if (flow == null || !flow.Succeeded) return list;
        var own = (lam is SimpleLambdaExpressionSyntax sl ? new List<ParameterSyntax> { sl.Parameter }
            : ((ParenthesizedLambdaExpressionSyntax)lam).ParameterList.Parameters.ToList())
            .Select(p => cur.Model.GetDeclaredSymbol(p)).ToHashSet<ISymbol?>(SymbolEqualityComparer.Default);
        foreach (var s in flow.ReadInside.Concat(flow.WrittenInside).Distinct(SymbolEqualityComparer.Default))
            if (s is ILocalSymbol or IParameterSymbol && !own.Contains(s) && !flow.VariablesDeclared.Contains(s, SymbolEqualityComparer.Default)
                && cur.Locals.TryGetValue(s, out var v) && v is ScoreVar sv)
                list.Add((s.Name, sv.Holder));
        return list.Distinct().ToList();
    }

    /// Handlers that run later and for many objects at once (zones, interactables) cannot keep per-call values.
    void NoCapture(ExpressionSyntax? e, string what)
    {
        if (e == null) return;
        var c = Captured(e);
        if (c.Count > 0)
            throw new UnsupportedException(e, $"{what} runs later and is shared by every object created here, so it cannot use the local variable '{c[0].name}'. Use a static variable, or pass a per-object value with data:.");
    }

    string CapStore => $"{ns}:timer";

    string TimerBody(string name, InvocationExpressionSyntax inv, ExpressionSyntax action, string? nameArg, List<string>? tail = null, List<(string name, string holder)>? caps = null, string? key = null, bool pop = false)
    {
        string cmd = ActionCommand(action, false);
        if (cmd.Contains("$(")) cmd = $"function {NewSub("timer", new List<string> { cmd })}";
        var body = new List<string>();
        string? popPath = null;
        if (caps != null && key != null)
        {
            foreach (var (n, h) in caps)
                body.Add($"execute store result score {h} run data get storage {CapStore} {key}{(pop ? "[0]" : "")}.{n}");
            if (pop) body.Add($"data remove storage {CapStore} {key}[0]");
        }
        body.Add(cmd);
        if (pop && caps is { Count: > 0 })
        {
            // Minecraft drops a second "schedule function f" for the same tick, so one scheduled run may stand for several
            // calls: it runs the body for every queue entry that is due, oldest first.
            string now = H($"#cap.{key}.now"), due = H($"#cap.{key}.due");
            string basePath = nameArg != null ? $"{ns}:__timer/{nameArg}" : ReservePath("timer");
            popPath = basePath + "_one";
            pack.Functions[popPath] = body.Concat([$"function {basePath}_loop"]).ToList();
            pack.Functions[basePath + "_loop"] = new() { $"execute if data storage {CapStore} {key}[0] run function {basePath}_chk" };
            pack.Functions[basePath + "_chk"] = new()
            {
                $"execute store result score {due} run data get storage {CapStore} {key}[0].due",
                $"execute if score {due} <= {now} run function {popPath}",
            };
            pack.Functions[basePath] = new() { $"execute store result score {now} run time query gametime", $"function {basePath}_loop" };
            if (tail != null) pack.Functions[basePath].AddRange(tail);
            return basePath;
        }
        string path;
        if (nameArg != null)
        {
            CheckName(nameArg, inv, "A timer name");
            if (!timerNames.TryAdd(nameArg, inv)) throw new UnsupportedException(inv, $"The timer name '{nameArg}' is used twice.");
            path = $"{ns}:__timer/{nameArg}";
        }
        else path = ReservePath("timer");
        if (tail != null) body.AddRange(tail.Select(t => t.Replace("{path}", path)));
        pack.Functions[path] = body;
        return path;
    }

    Operand? EmitTimer(string name, InvocationExpressionSyntax inv)
    {
        var a = IaArgs(inv);
        var args = inv.ArgumentList.Arguments;
        string? nm = a.TryGetValue("name", out var ne) ? ConstStr(ne) : null;
        switch (name)
        {
            case "timer.after":
            {
                var caps = Captured(a["action"]);
                var t = EvalNum(a["ticks"], VK.Int);
                if (caps.Count > 0 && t is not ConstOp)
                    throw new UnsupportedException(a["action"], $"A timer with a runtime delay cannot use the local variable '{caps[0].name}' (timers with different delays do not run in order). Use a constant delay, or a static variable.");
                string key = nm != null ? "n_" + nm : $"q{capSites++}";
                string path = TimerBody(name, inv, a["action"], nm, null, caps, key, true);
                if (caps.Count > 0)
                {
                    string at = H($"#cap.{key}.at");
                    Emit($"data modify storage {CapStore} {key} append value {{}}");
                    Emit($"execute store result score {at} run time query gametime");
                    Emit($"scoreboard players add {at} {((ConstOp)t).Value}");
                    Emit($"execute store result storage {CapStore} {key}[-1].due int 1 run scoreboard players get {at}");
                    foreach (var (n, h) in caps) Emit($"execute store result storage {CapStore} {key}[-1].{n} int 1 run scoreboard players get {h}");
                }
                if (t is ConstOp c) Emit($"schedule function {path} {c.Value}t append");
                else
                {
                    if (!prof.Macros) throw new UnsupportedException(inv, "A runtime delay needs function macros (1.20.2+). Use a constant, '#if MC_1_20_2_OR_GREATER', or raise the minimum target version.");
                    cur.Sink.AddRange(MacroCmd($"schedule function {path} $(t)t append", inv, ("t", t, VK.Int)));
                }
                return null;
            }
            case "timer.every":
            {
                if (EvalNum(a["ticks"], VK.Int) is not ConstOp c || c.Value < 1)
                    throw new UnsupportedException(a["ticks"], "Timer.Every needs a constant of 1 or more ticks.");
                var caps = Captured(a["action"]);
                string key = nm != null ? "n_" + nm : $"q{capSites++}";
                string path = TimerBody(name, inv, a["action"], nm, new() { $"schedule function {{path}} {c.Value}t" }, caps, key, false);
                if (caps.Count > 0)
                {
                    Emit($"data modify storage {CapStore} {key} set value {{}}");
                    foreach (var (n, h) in caps) Emit($"execute store result storage {CapStore} {key}.{n} int 1 run scoreboard players get {h}");
                }
                Emit($"schedule function {path} {c.Value}t");
                return null;
            }
            case "timer.cancel":
            {
                string n = ConstStr(args[0].Expression);
                timerCancels.Add((n, args[0].Expression));
                Emit($"schedule clear {ns}:__timer/{n}");
                Emit($"data remove storage {CapStore} n_{n}");
                return null;
            }
        }
        throw new UnsupportedException(inv, $"Cannot use '{name}' here.");
    }

    // ---------------------------------------------------------------- Cooldown
    readonly HashSet<string> cooldowns = new();
    string CdObj(string n) => $"{ns}.cd.{n}";
    string CdTick => $"{ns}:__time/cooldown";

    string CdName(ExpressionSyntax e)
    {
        string n = ConstStr(e);
        CheckName(n, e, "A cooldown name");
        cooldowns.Add(n);
        string o = CdObj(n);
        if (!objectives.ContainsKey(o)) objectives[o] = ("dummy", null, null);
        return o;
    }

    Operand? EmitCooldown(string name, InvocationExpressionSyntax inv)
    {
        var args = inv.ArgumentList.Arguments;
        string obj = CdName(args[1].Expression);
        string sel = AnySel(args[0].Expression);
        string one = (sel.StartsWith("@e") || sel.StartsWith("@a")) && !sel.Contains("limit=") ? SelWith(sel, "limit=1") : sel;
        switch (name)
        {
            case "cooldown.start":
            {
                var t = EvalNum(args[2].Expression, VK.Int);
                if (t is ConstOp c) Emit($"scoreboard players set {sel} {obj} {c.Value}");
                else Emit($"scoreboard players operation {sel} {obj} = {Holder(t)}");
                Emit($"schedule function {CdTick} 1t");
                return null;
            }
            case "cooldown.ready": return StoreT("success", $"unless score {one} {obj} matches 1..");
            case "cooldown.left":
            {
                var r = StoreT("result", $"run scoreboard players get {one} {obj}");
                Emit($"execute if score {((ScoreOp)r).Holder} matches ..-1 run scoreboard players set {((ScoreOp)r).Holder} 0");
                return r;
            }
            case "cooldown.clear": Emit($"scoreboard players reset {sel} {obj}"); return null;
        }
        throw new UnsupportedException(inv, $"Cannot use '{name}' here.");
    }

    // ---------------------------------------------------------------- Tween
    sealed class TweenSite { public int Index, Ticks; public string Ease = "Linear"; public string? Update, Done; public List<(string name, string holder)> Caps = new(); }
    readonly List<TweenSite> tweens = new();
    string TwObj(int i, string f) => $"{ns}.tw{i}.{f}";
    string TwCap(int i, string n) => $"{ns}.tw{i}.c_{n}";
    string TwTick => $"{ns}:__time/tween";

    Operand? EmitTween(string name, InvocationExpressionSyntax inv)
    {
        if (name != "tween.start") throw new UnsupportedException(inv, $"Cannot use '{name}' here.");
        var a = IaArgs(inv);
        if (EvalNum(a["ticks"], VK.Int) is not ConstOp tc || tc.Value < 1) throw new UnsupportedException(a["ticks"], "The tween's ticks must be a constant of 1 or more.");
        if (cur.Model.GetSymbolInfo(a["ease"]).Symbol is not IFieldSymbol ef) throw new UnsupportedException(a["ease"], "The ease must be a constant (Ease.Out).");
        var site = new TweenSite { Index = tweens.Count, Ticks = tc.Value, Ease = ef.Name };
        site.Update = IaHandler(a, "onUpdate", true);
        site.Done = IaHandler(a, "onDone", true);
        foreach (var k in new[] { "onUpdate", "onDone" })
            if (a.TryGetValue(k, out var he)) foreach (var c in Captured(he)) if (!site.Caps.Contains(c)) site.Caps.Add(c);
        tweens.Add(site);
        foreach (var f in new[] { "t", "from", "to" }) objectives[TwObj(site.Index, f)] = ("dummy", null, null);
        string sel = AnySel(a["target"]);
        void Set(string f, ExpressionSyntax e)
        {
            var v = EvalNum(e, VK.Int);
            if (v is ConstOp c) Emit($"scoreboard players set {sel} {TwObj(site.Index, f)} {c.Value}");
            else Emit($"scoreboard players operation {sel} {TwObj(site.Index, f)} = {Holder(v)}");
        }
        foreach (var (n, h) in site.Caps)
        {
            objectives[TwCap(site.Index, n)] = ("dummy", null, null);
            Emit($"scoreboard players operation {sel} {TwCap(site.Index, n)} = {h}");
        }
        Set("from", a["from"]);
        Set("to", a["to"]);
        Emit($"scoreboard players set {sel} {TwObj(site.Index, "t")} 0");
        Emit($"schedule function {TwTick} 1t");
        return null;
    }

    Operand? TweenProp(string name) => name switch
    {
        "tween.value" => StoreT("result", $"run scoreboard players get {H("#tw.v")}"),
        "tween.progress" => StoreT("result", $"run scoreboard players get {H("#tw.p")}"),
        _ => null,
    };

    void FinishTime(List<string> load)
    {
        foreach (var (n, at) in timerCancels)
            if (!timerNames.ContainsKey(n)) Error(at, $"There is no timer named '{n}': give it to Timer.After / Timer.Every with name: \"{n}\".");

        if (cooldowns.Count > 0)
        {
            var cmds = new List<string>();
            foreach (var n in cooldowns.OrderBy(x => x, StringComparer.Ordinal))
                cmds.Add($"scoreboard players remove @a[scores={{{CdObj(n)}=1..}}] {CdObj(n)} 1");
            foreach (var n in cooldowns.OrderBy(x => x, StringComparer.Ordinal))
                cmds.Add($"execute if entity @a[scores={{{CdObj(n)}=1..}},limit=1] run schedule function {CdTick} 1t");
            pack.Functions[CdTick] = cmds;
            load.Add($"function {CdTick}");
        }

        if (tweens.Count > 0)
        {
            string P = H("#tw.p"), E = H("#tw.e"), Q = H("#tw.q"), V = H("#tw.v");
            var tick = new List<string>();
            foreach (var s in tweens)
            {
                string t = TwObj(s.Index, "t"), from = TwObj(s.Index, "from"), to = TwObj(s.Index, "to");
                string stepFn = $"{ns}:__time/tw{s.Index}", doneFn = $"{ns}:__time/tw{s.Index}_done";
                var step = new List<string>
                {
                    $"scoreboard players add @s {t} 1",
                    $"scoreboard players operation {P} = @s {t}",
                    $"scoreboard players operation {P} *= {ConstHolder(1000)}",
                    $"scoreboard players operation {P} /= {ConstHolder(s.Ticks)}",
                    $"execute if score {P} matches 1001.. run scoreboard players set {P} 1000",
                };
                switch (s.Ease)
                {
                    case "In":
                        step.AddRange([$"scoreboard players operation {E} = {P}", $"scoreboard players operation {E} *= {P}", $"scoreboard players operation {E} /= {ConstHolder(1000)}"]);
                        break;
                    case "Out":
                        step.AddRange([$"scoreboard players set {Q} 1000", $"scoreboard players operation {Q} -= {P}", $"scoreboard players operation {E} = {Q}",
                            $"scoreboard players operation {E} *= {Q}", $"scoreboard players operation {E} /= {ConstHolder(1000)}",
                            $"scoreboard players set {Q} 1000", $"scoreboard players operation {Q} -= {E}", $"scoreboard players operation {E} = {Q}"]);
                        break;
                    case "InOut":
                    {
                        string hi = $"{ns}:__time/tw{s.Index}_hi";
                        pack.Functions[hi] = new()
                        {
                            $"scoreboard players set {Q} 1000", $"scoreboard players operation {Q} -= {P}", $"scoreboard players operation {E} = {Q}",
                            $"scoreboard players operation {E} *= {Q}", $"scoreboard players operation {E} *= {ConstHolder(2)}", $"scoreboard players operation {E} /= {ConstHolder(1000)}",
                            $"scoreboard players set {Q} 1000", $"scoreboard players operation {Q} -= {E}", $"scoreboard players operation {E} = {Q}",
                        };
                        step.AddRange([$"scoreboard players operation {E} = {P}", $"scoreboard players operation {E} *= {P}", $"scoreboard players operation {E} *= {ConstHolder(2)}",
                            $"scoreboard players operation {E} /= {ConstHolder(1000)}", $"execute if score {P} matches 500.. run function {hi}"]);
                        break;
                    }
                    default: step.Add($"scoreboard players operation {E} = {P}"); break;
                }
                step.AddRange([$"scoreboard players operation {V} = @s {to}", $"scoreboard players operation {V} -= @s {from}", $"scoreboard players operation {V} *= {E}",
                    $"scoreboard players operation {V} /= {ConstHolder(1000)}", $"scoreboard players operation {V} += @s {from}"]);
                foreach (var (n, h) in s.Caps) step.Add($"scoreboard players operation {h} = @s {TwCap(s.Index, n)}");
                if (s.Update != null) step.Add(s.Update);
                step.Add($"execute if score @s {t} matches {s.Ticks}.. run function {doneFn}");
                pack.Functions[stepFn] = step;
                pack.Functions[doneFn] = new List<string> { $"scoreboard players set @s {t} -1" }.Concat(s.Done != null ? [s.Done] : []).ToList();
                // the done function runs after the last update, so the captured values are still restored
                tick.Add($"execute as @e[scores={{{t}=0..}}] at @s run function {stepFn}");
            }
            foreach (var s in tweens) tick.Add($"execute if entity @e[scores={{{TwObj(s.Index, "t")}=0..}},limit=1] run schedule function {TwTick} 1t");
            pack.Functions[TwTick] = tick;
            load.Add($"function {TwTick}");
        }
    }
}
