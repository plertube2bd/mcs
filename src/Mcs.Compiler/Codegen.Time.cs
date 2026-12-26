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
                && cur.Locals.TryGetValue(s, out var v))
            {
                if (v is ScoreVar sv) list.Add((Ascii(s.Name), sv.Holder));
                int i = 0;   // run-time coordinates of a position
                foreach (var arg in PosOf(v).SelectMany(p => p.Args)) if (arg.op is ScoreOp so) list.Add(($"{Ascii(s.Name)}__{i++}", so.Holder));
            }
        return list.Distinct().ToList();
    }

    /// Does a lambda use the entity whose method it is in ('this', or a member without a qualifier)?
    bool UsesThis(LambdaExpressionSyntax lam) => lam.DescendantNodes().Any(IsThisUse);

    bool IsThisUse(SyntaxNode n) => n is ThisExpressionSyntax or BaseExpressionSyntax
        || n is SimpleNameSyntax id && cur.Model.GetSymbolInfo(id).Symbol is (IFieldSymbol or IPropertySymbol or IMethodSymbol { MethodKind: MethodKind.Ordinary }) and { IsStatic: false }
            && !(id.Parent is MemberAccessExpressionSyntax ma && ma.Name == id)
            && !(id.Parent is AssignmentExpressionSyntax { Parent: InitializerExpressionSyntax } init && init.Left == id)   // new V { a = … }
            && id.Parent is not (MemberBindingExpressionSyntax or NameColonSyntax or NameEqualsSyntax);

    /// A method group runs without its object: only static methods can be given to something that runs later.
    void CheckMethodGroup(ExpressionSyntax e)
    {
        var info = cur.Model.GetSymbolInfo(e);
        if (e is not LambdaExpressionSyntax && (info.Symbol ?? info.CandidateSymbols.FirstOrDefault()) is IMethodSymbol { IsStatic: false } m)
            throw new UnsupportedException(e, $"'{m.Name}' is an instance method. Use a lambda: () => {e}()");
    }

    /// Does a position follow an entity (its tag, or @s) that a method looked up?
    static bool Follows(Pos p) => p.Prefix.Contains("tag=mcs.") || p.Prefix.Contains("@s");
    static IEnumerable<Pos> PosOf(Var v) => v switch { PosVar p => [p.Pos], RegionVar r => [r.From, r.To], ClipVar c => [c.Src.From, c.Src.To], _ => [] };

    /// An entity that a timer lambda reads from the method around it. The variable's own tag belongs to the latest call of
    /// that method, so each timer call stores the numbers (CapIdObj) of its entities and tags them again when it fires.
    sealed record CapRef(string Name, ISymbol? Sym, string From, string Tag, bool Player, Var Inner)
    {
        /// May stand for several entities (a parameter: F(Player.All)).
        public bool Many => !From.StartsWith("@s") && !From.Contains("limit=1");
    }
    string CapIdObj => $"{ns}.cap.id";

    List<CapRef> CapturedRefs(ExpressionSyntax e, string key, string what = "A timer")
    {
        var list = new List<CapRef>();
        CheckMethodGroup(e);
        if (e is not LambdaExpressionSyntax lam) return list;
        if (cur.ThisObj != null && UsesThis(lam))
            throw new UnsupportedException(lam.DescendantNodes().First(IsThisUse), $"{what} runs later, so it cannot use 'this' or its members in a class that is not an entity. Copy the values into local variables first, or use static variables.");
        CapRef Ref(string name, ISymbol? sym, RefVar r, ITypeSymbol? type)
        {
            string from = Resolve(r).Selector, tag = $"mcs.{ns}.cap.{key}.{Ascii(name)}";
            bool player = ClassOf(type)?.IsPlayer == true;
            // a parameter may stand for several entities (F(Player.All)): only a selector with one keeps limit=1
            string one = from.StartsWith("@s") || from.Contains("limit=1") ? ",limit=1" : "";
            return new(Ascii(name), sym, from, tag, player, new RefVar($"{(player ? "@a" : "@e")}[tag={tag}{one}]") { Tag = tag, Type = type });
        }
        if (cur.This != null && UsesThis(lam)) list.Add(Ref("this", null, cur.This, cur.This.Type));
        var flow = cur.Model.AnalyzeDataFlow(lam);
        if (flow == null || !flow.Succeeded) return list;
        foreach (var s in flow.ReadInside.Concat(flow.WrittenInside).Distinct(SymbolEqualityComparer.Default))
        {
            if (s is not (ILocalSymbol or IParameterSymbol) || flow.VariablesDeclared.Contains(s, SymbolEqualityComparer.Default) || !cur.Locals.TryGetValue(s, out var v)) continue;
            switch (v)
            {
                // Player.Named("Steve"), Player.All, … are selectors that stay what they are
                case RefVar r when r.Tag != null || r.Selector.StartsWith("@s") || r.Selector.Contains("limit=1"):
                    list.Add(Ref(s.Name, s, r, r.Type ?? (s as ILocalSymbol)?.Type ?? ((IParameterSymbol)s).Type));
                    break;
                case EntVar { Spawned: true } ev:
                {
                    string tag = $"mcs.{ns}.cap.{key}.{Ascii(s.Name)}";
                    list.Add(new(Ascii(s.Name), s, Sel(ev), tag, false, new EntVar(tag) { Spawned = true, TypeId = ev.TypeId }));
                    break;
                }
                case PosVar or RegionVar or ClipVar when PosOf(v).Any(Follows):
                    throw new UnsupportedException(e, $"{what} cannot use the {(v is PosVar ? "position" : "region")} '{s.Name}': it follows an entity that this method looked up. Use the entity itself in the lambda (p.Position).");
            }
        }
        if (list.Count > 0) objectives[CapIdObj] = ("dummy", null, null);
        return list;
    }

    /// Runs a with the captured entities in place of the variables of the method.
    T WithRefs<T>(List<CapRef> refs, Func<T> a)
    {
        var (locals, self) = (new Dictionary<ISymbol, Var>(cur.Locals, SymbolEqualityComparer.Default), cur.This);
        foreach (var r in refs)
            if (r.Sym != null) cur.Locals[r.Sym] = r.Inner; else cur.This = (RefVar)r.Inner;
        try { return a(); }
        finally
        {
            cur.This = self;
            foreach (var r in refs) if (r.Sym != null) cur.Locals[r.Sym] = locals[r.Sym];
        }
    }

    string NewCapId()
    {
        string newId = $"{ns}:__time/cap_id";
        pack.Functions[newId] = new()
        {
            $"scoreboard players add {H("#cap.idnext")} 1",
            $"scoreboard players operation @s {CapIdObj} = {H("#cap.idnext")}",
        };
        return newId;
    }

    /// Stores the numbers of the captured entities at a storage path (when the timer is started).
    void StoreRefs(List<CapRef> refs, string at)
    {
        if (refs.Count == 0) return;
        string newId = NewCapId();
        foreach (var r in refs)
        {
            string add = NewSub("cap", new List<string>
            {
                $"execute unless score @s {CapIdObj} matches 1.. run function {newId}",
                $"data modify storage {CapStore} {at}.{r.Name} append value 0",
                $"execute store result storage {CapStore} {at}.{r.Name}[-1] int 1 run scoreboard players get @s {CapIdObj}",
            });
            Emit($"execute as {r.From} run function {add}");
        }
    }

    /// Commands that tag the captured entities again (when the timer fires).
    IEnumerable<string> RestoreRefs(List<CapRef> refs, string at)
    {
        string id = H("#cap.id");
        foreach (var r in refs)
        {
            string loop = ReservePath("timer");
            pack.Functions[loop] = new()
            {
                $"execute store result score {id} run data get storage {CapStore} __ids[0]",
                $"execute as {(r.Player ? "@a" : "@e")} if score @s {CapIdObj} = {id} run tag @s add {r.Tag}",
                $"data remove storage {CapStore} __ids[0]",
                $"execute if data storage {CapStore} __ids[0] run function {loop}",
            };
            yield return $"tag {(r.Player ? "@a" : "@e")}[tag={r.Tag}] remove {r.Tag}";
            yield return $"data modify storage {CapStore} __ids set from storage {CapStore} {at}.{r.Name}";
            yield return $"execute if data storage {CapStore} __ids[0] run function {loop}";
        }
    }

    /// #cap.id = one number for the captured entity / entities, small enough for a score of a tween's target: the number of the
    /// entity, 0 for none, or below 0 the number of a set in storage (a parameter that stands for several players).
    void RefNumber(CapRef r)
    {
        string id = H("#cap.id"), n = H("#cap.n"), next = H("#cap.setnext");
        string one = NewSub("cap", new List<string>
        {
            $"execute unless score @s {CapIdObj} matches 1.. run function {NewCapId()}",
            $"scoreboard players operation {id} = @s {CapIdObj}",
            $"scoreboard players add {n} 1",
        });
        Emit($"scoreboard players set {id} 0");
        Emit($"scoreboard players set {n} 0");
        Emit($"execute as {r.From} run function {one}");
        if (!r.Many) return;
        capSets = true;
        string add = $"{ns}:__time/cap_set_add", set = $"{ns}:__time/cap_set";
        pack.Functions[add] = new()
        {
            $"data modify storage {CapStore} __sets[-1].ids append value 0",
            $"execute store result storage {CapStore} __sets[-1].ids[-1] int 1 run scoreboard players get @s {CapIdObj}",
        };
        pack.Functions[set] = new()
        {
            $"execute unless data storage {CapStore} __sets run data modify storage {CapStore} __sets set value []",
            $"execute store result score {H("#cap.sets")} run data get storage {CapStore} __sets",
            $"execute if score {H("#cap.sets")} >= {H("#cap.setmax")} run function {ns}:__time/cap_sweep",
            $"scoreboard players remove {next} 1",
            $"scoreboard players operation {id} = {next}",
            $"data modify storage {CapStore} __sets append value {{ids:[]}}",
            $"execute store result storage {CapStore} __sets[-1].id int 1 run scoreboard players get {id}",
        };
        string many = NewSub("cap", new List<string> { $"function {set}", $"execute as {r.From} run function {add}" });
        Emit($"execute if score {n} matches 2.. run function {many}");
    }

    bool capSets;

    /// Sets are thrown away when no target has their number any more. Looking for those costs time, so it is done only when
    /// the list has doubled since the last time.
    void FinishSets(List<string> load)
    {
        if (!capSets) return;
        string at = H("#cap.at"), live = H("#cap.live"), max = H("#cap.setmax"), sweep = $"{ns}:__time/cap_sweep", one = $"{ns}:__time/cap_sweep1";
        var use = new List<string> { $"execute store result score {at} run data get storage {CapStore} __old[0].id", $"scoreboard players set {live} 0" };
        foreach (var s in tweens)
            foreach (var r in s.Refs.Where(r => r.Many))
                foreach (var who in new[] { "@e", "@a" })   // @e has no dead players
                    use.Add($"execute as {who} if score @s {TwCap(s.Index, r.Name)} = {at} run scoreboard players set {live} 1");
        use.AddRange([$"execute if score {live} matches 1 run data modify storage {CapStore} __sets append from storage {CapStore} __old[0]",
            $"data remove storage {CapStore} __old[0]", $"execute if data storage {CapStore} __old[0] run function {one}"]);
        pack.Functions[one] = use;
        pack.Functions[sweep] = new()
        {
            $"data modify storage {CapStore} __old set from storage {CapStore} __sets",
            $"data modify storage {CapStore} __sets set value []",
            $"execute if data storage {CapStore} __old[0] run function {one}",
            $"execute store result score {max} run data get storage {CapStore} __sets",
            $"scoreboard players operation {max} += {max}",
            $"execute if score {max} matches ..15 run scoreboard players set {max} 16",
        };
        load.Add($"scoreboard players set {max} 16");
    }

    /// Commands that tag the entities of RefNumber again; the number is a score of @s (the tween's target).
    IEnumerable<string> RestoreNumber(CapRef r, string objective, string path)
    {
        string id = H("#cap.id"), all = r.Player ? "@a" : "@e";
        string tagIt = $"execute as {all} if score @s {CapIdObj} = {id} run tag @s add {r.Tag}";
        yield return $"tag {all}[tag={r.Tag}] remove {r.Tag}";
        yield return $"scoreboard players operation {id} = @s {objective}";
        yield return $"execute if score {id} matches 1.. {tagIt["execute ".Length..]}";
        if (!r.Many) yield break;
        string find = path + "_find", ids = path + "_ids", at = H("#cap.at");
        pack.Functions[find] = new()
        {
            $"execute store result score {at} run data get storage {CapStore} __find[0].id",
            $"execute if score {at} = {id} run data modify storage {CapStore} __ids set from storage {CapStore} __find[0].ids",
            $"data remove storage {CapStore} __find[0]",
            $"execute unless score {at} = {id} if data storage {CapStore} __find[0] run function {find}",
        };
        pack.Functions[ids] = new()
        {
            $"execute store result score {id} run data get storage {CapStore} __ids[0]",
            tagIt,
            $"data remove storage {CapStore} __ids[0]",
            $"execute if data storage {CapStore} __ids[0] run function {ids}",
        };
        yield return $"data remove storage {CapStore} __ids";
        yield return $"execute if score {id} matches ..-1 run data modify storage {CapStore} __find set from storage {CapStore} __sets";
        yield return $"execute if score {id} matches ..-1 if data storage {CapStore} __find[0] run function {find}";
        yield return $"execute if data storage {CapStore} __ids[0] run function {ids}";
    }

    /// Handlers that run later, and for many objects or players at once (zones, interactables, dialog buttons), cannot keep
    /// anything of the method that created them: its variables, looked-up entities and 'this' belong to its latest call.
    void NoCapture(ExpressionSyntax? e, string what, string why = "runs later and is shared by every object created here", string hint = "For the player it runs for, use the handler's own Player parameter.")
    {
        if (e != null) CheckMethodGroup(e);
        if (e is not LambdaExpressionSyntax lam) return;
        foreach (var n in lam.DescendantNodes())
        {
            if (IsThisUse(n)) throw This(n);
            if (n is not SimpleNameSyntax id || cur.Model.GetSymbolInfo(id).Symbol is not { } s) continue;
            if (s is not (ILocalSymbol { IsConst: false } or IParameterSymbol) || s.DeclaringSyntaxReferences.Any(r => r.SyntaxTree == lam.SyntaxTree && lam.Span.Contains(r.Span))) continue;
            if (!cur.Locals.TryGetValue(s, out var v)) continue;
            // compile-time values and fixed selectors (Player.Named("Steve"), Player.All) stay what they are
            bool changes = v switch
            {
                ScoreVar or ArrVar or ObjVar or NStrVar or NArrVar or EntVar or RayVar => true,
                RefVar r => r.Tag != null || r.Selector.StartsWith("@s"),
                PosVar or RegionVar or ClipVar => PosOf(v).Any(p => p.Args.Length > 0 || Follows(p)),
                _ => false,
            };
            if (changes)
                throw new UnsupportedException(n, $"{what} {why}, so it cannot use the local variable '{s.Name}'. Use a static variable. {(v is RefVar ? hint : "")}".TrimEnd());
        }
        UnsupportedException This(SyntaxNode at) => new(at, $"{what} {why}, so it cannot use 'this' or its members. Use static variables.");
    }

    string CapStore => $"{ns}:timer";

    string TimerBody(string name, InvocationExpressionSyntax inv, ExpressionSyntax action, string? nameArg, List<string>? tail = null, List<(string name, string holder)>? caps = null, string? key = null, bool pop = false, List<CapRef>? refs = null)
    {
        refs ??= new();
        bool any = caps is { Count: > 0 } || refs.Count > 0;
        if (nameArg != null)
        {
            CheckName(nameArg, inv, "A timer name");
            if (!timerNames.TryAdd(nameArg, inv)) throw new UnsupportedException(inv, $"The timer name '{nameArg}' is used twice.");
        }
        string cmd = WithRefs(refs, () => ActionCommand(action, false));
        if (cmd.Contains("$(")) cmd = $"function {NewSub("timer", new List<string> { cmd })}";
        var body = new List<string>();
        string? popPath = null;
        if (caps != null && key != null)
        {
            foreach (var (n, h) in caps)
                body.Add($"execute store result score {h} run data get storage {CapStore} {key}{(pop ? "[0]" : "")}.{n}");
            body.AddRange(RestoreRefs(refs, key + (pop ? "[0]" : "")));
            if (pop && any) body.Add($"data remove storage {CapStore} {key}[0]");
        }
        body.Add(cmd);
        if (pop && any)
        {
            // Minecraft drops a second "schedule function f" for the same tick, so one scheduled run may stand for several
            // calls: it runs the body for every queue entry that is due, oldest first.
            string now = H($"#cap.{key}.now"), due = H($"#cap.{key}.due");
            string basePath = nameArg != null ? $"{ns}:__timer/{nameArg}" : ReservePath("timer");
            string part = nameArg != null ? basePath + "/" : basePath;   // in a folder: another timer may be called "<name>_loop"
            popPath = part + "_one";
            pack.Functions[popPath] = body.Concat([$"function {part}_loop"]).ToList();
            pack.Functions[part + "_loop"] = new() { $"execute if data storage {CapStore} {key}[0] run function {part}_chk" };
            pack.Functions[part + "_chk"] = new()
            {
                $"execute store result score {due} run data get storage {CapStore} {key}[0].__due",
                $"execute if score {due} <= {now} run function {popPath}",
            };
            pack.Functions[basePath] = new() { $"execute store result score {now} run time query gametime", $"function {part}_loop" };
            if (tail != null) pack.Functions[basePath].AddRange(tail);
            return basePath;
        }
        string path;
        if (nameArg != null) path = $"{ns}:__timer/{nameArg}";
        else path = ReservePath("timer");
        if (tail != null) body.InsertRange(0, tail.Select(t => t.Replace("{path}", path)));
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
                string key = nm != null ? "n_" + nm : $"q{capSites++}";
                var refs = CapturedRefs(a["action"], key);
                if (caps.Count + refs.Count > 0 && t is not ConstOp)
                    throw new UnsupportedException(a["action"], $"A timer with a runtime delay cannot use {(caps.Count == 0 && refs[0].Sym == null ? "'this' or its members" : $"the local variable '{(caps.Count > 0 ? caps[0].name.Split("__")[0] : refs[0].Name)}'")} (timers with different delays do not run in order). Use a constant delay, or a static variable.");
                string path = TimerBody(name, inv, a["action"], nm, null, caps, key, true, refs);
                if (caps.Count + refs.Count > 0)
                {
                    string at = H($"#cap.{key}.at");
                    Emit($"data modify storage {CapStore} {key} append value {{}}");
                    Emit($"execute store result score {at} run time query gametime");
                    Emit($"scoreboard players add {at} {((ConstOp)t).Value}");
                    Emit($"execute store result storage {CapStore} {key}[-1].__due int 1 run scoreboard players get {at}");
                    foreach (var (n, h) in caps) Emit($"execute store result storage {CapStore} {key}[-1].{n} int 1 run scoreboard players get {h}");
                    StoreRefs(refs, key + "[-1]");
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
                var refs = CapturedRefs(a["action"], key);
                string path = TimerBody(name, inv, a["action"], nm, new() { $"schedule function {{path}} {c.Value}t" }, caps, key, false, refs);
                if (caps.Count + refs.Count > 0)
                {
                    Emit($"data modify storage {CapStore} {key} set value {{}}");
                    foreach (var (n, h) in caps) Emit($"execute store result storage {CapStore} {key}.{n} int 1 run scoreboard players get {h}");
                    StoreRefs(refs, key);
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

    /// Starts a tick function that schedules itself. Without "append", a start in the tick it is due would replace that run
    /// with one in the next tick: with a start every tick it would never run. Minecraft keeps one run per function and tick,
    /// and the function's own "schedule function" (replace) leaves one.
    static string StartTick(string function) => $"schedule function {function} 1t append";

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
                Emit(StartTick(CdTick));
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
    sealed class TweenSite { public int Index, Ticks; public string Ease = "Linear"; public string? Update, Done; public List<(string name, string holder)> Caps = new(); public List<CapRef> Refs = new(); }
    readonly List<TweenSite> tweens = new();
    string TwObj(int i, string f) => $"{ns}.tw{i}.{f}";
    string TwCap(int i, string n) => $"{ns}.tw{i}.c_{n}";   // n: Ascii
    string TwTick => $"{ns}:__time/tween";

    Operand? EmitTween(string name, InvocationExpressionSyntax inv)
    {
        if (name != "tween.start") throw new UnsupportedException(inv, $"Cannot use '{name}' here.");
        var a = IaArgs(inv);
        if (EvalNum(a["ticks"], VK.Int) is not ConstOp tc || tc.Value < 1) throw new UnsupportedException(a["ticks"], "The tween's ticks must be a constant of 1 or more.");
        if (cur.Model.GetSymbolInfo(a["ease"]).Symbol is not IFieldSymbol ef) throw new UnsupportedException(a["ease"], "The ease must be a constant (Ease.Out).");
        var site = new TweenSite { Index = tweens.Count, Ticks = tc.Value, Ease = ef.Name };
        tweens.Add(site);   // before the handlers: they may start other tweens
        string? Handler(string k)
        {
            if (!a.TryGetValue(k, out var he)) return null;
            foreach (var c in Captured(he)) if (!site.Caps.Contains(c)) site.Caps.Add(c);
            var refs = CapturedRefs(he, $"tw{site.Index}", "A tween");
            foreach (var r in refs) if (!site.Refs.Any(x => x.Name == r.Name)) site.Refs.Add(r);
            return WithRefs(refs, () => IaHandler(a, k, true));
        }
        site.Update = Handler("onUpdate");
        site.Done = Handler("onDone");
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
        foreach (var r in site.Refs)
        {
            objectives[TwCap(site.Index, r.Name)] = ("dummy", null, null);
            RefNumber(r);
            Emit($"scoreboard players operation {sel} {TwCap(site.Index, r.Name)} = {H("#cap.id")}");
        }
        Set("from", a["from"]);
        Set("to", a["to"]);
        Emit($"scoreboard players set {sel} {TwObj(site.Index, "t")} 0");
        Emit(StartTick(TwTick));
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
                var restore = s.Caps.Select(c => $"scoreboard players operation {c.holder} = @s {TwCap(s.Index, c.name)}").ToList();
                foreach (var (r, i) in s.Refs.Select((r, i) => (r, i))) restore.AddRange(RestoreNumber(r, TwCap(s.Index, r.Name), $"{ns}:__time/tw{s.Index}_c{i}"));
                step.AddRange(restore);
                if (s.Update != null) step.Add(s.Update);
                step.Add($"execute if score @s {t} matches {s.Ticks}.. run function {doneFn}");
                pack.Functions[stepFn] = step;
                pack.Functions[doneFn] = new List<string> { $"scoreboard players set @s {t} -1" }
                    .Concat(s.Done != null && s.Update != null ? restore : [])   // again: onUpdate may have changed them
                    .Concat(s.Refs.Where(r => r.Many).Select(r => $"scoreboard players reset @s {TwCap(s.Index, r.Name)}"))   // before onDone, which may start it again
                    .Concat(s.Done != null ? [s.Done] : []).ToList();
                tick.Add($"execute as @e[scores={{{t}=0..}}] at @s run function {stepFn}");
            }
            foreach (var s in tweens) tick.Add($"execute if entity @e[scores={{{TwObj(s.Index, "t")}=0..}},limit=1] run schedule function {TwTick} 1t");
            if (capSets)
                tick.Add($"execute {string.Join(" ", tweens.Select(s => $"unless entity @e[scores={{{TwObj(s.Index, "t")}=0..}},limit=1]"))} run data remove storage {CapStore} __sets");
            pack.Functions[TwTick] = tick;
            load.Add($"function {TwTick}");
            FinishSets(load);
        }
    }
}
