using System.Globalization;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using Microsoft.CodeAnalysis.Operations;

namespace Mcs.Compiler;

/// Compile-time integer (unrolled loop variables, constant arguments of [Inline] methods).
/// A compile-time number (an [Inline] parameter, an unrolled loop variable). Value is the score value (×1000 for
/// Milli, ×65536 for Q16); Text is how it is written into commands ($"…{v}…").
sealed class ConstVar(int value, VK kind = VK.Int, string? text = null) : Var
{
    public int Value = value;
    public VK Kind = kind;
    public string Text => text ?? Codegen.FormatConst(Value, Kind);
}

public sealed partial class Codegen
{
    sealed record EntityClass(string Type, string? Tag)
    {
        public bool IsPlayer => Type == "minecraft:player";
        public string BaseSelector => Type.Length == 0 ? "@e" : IsPlayer ? (Tag == null ? "@a" : $"@a[tag={Tag}]") : (Tag == null ? $"@e[type={Type}]" : $"@e[type={Type},tag={Tag}]");
    }

    readonly Dictionary<string, (string criteria, string? display, string? color)> objectives = new();
    readonly Dictionary<IFieldSymbol, List<object?>> arrays = new(SymbolEqualityComparer.Default);
    readonly HashSet<IFieldSymbol> runtimeArrays = new(SymbolEqualityComparer.Default);
    int refCounter, inlineDepth;

    /// <summary>The inside of an SNBT compound: removes exactly one outer <c>{ }</c> pair (nested braces stay).</summary>
    static string SnbtBody(string snbt)
    {
        string s = snbt.Trim();
        if (s.StartsWith('{') && s.EndsWith('}')) s = s[1..^1];
        return s.Trim();
    }

    /// NBT written as a constant: a missing bracket or quote is found here, not when the game refuses the function.
    static string CheckSnbt(string snbt, SyntaxNode at)
    {
        var open = new Stack<int>();
        string Near(int i) => $"'{snbt[i]}' at character {i + 1} ({snbt.Substring(i, Math.Min(20, snbt.Length - i))}{(snbt.Length - i > 20 ? "…" : "")})";
        for (int i = 0; i < snbt.Length; i++)
        {
            char c = snbt[i];
            if (c is '"' or '\'')
            {
                int start = i;
                for (i++; i < snbt.Length && snbt[i] != c; i++) if (snbt[i] == '\\') i++;
                if (i >= snbt.Length) throw new UnsupportedException(at, $"This NBT has a string that is not closed: {Near(start)}.");
            }
            else if (c is '{' or '[') open.Push(i);
            else if (c is '}' or ']')
            {
                if (open.Count == 0) throw new UnsupportedException(at, $"This NBT has a bracket that closes nothing: {Near(i)}.");
                int o = open.Pop();
                if (snbt[o] != (c == '}' ? '{' : '[')) throw new UnsupportedException(at, $"This NBT has a bracket that is not closed: {Near(o)}.");
            }
        }
        if (open.Count > 0) throw new UnsupportedException(at, $"This NBT has a bracket that is not closed: {Near(open.Peek())}.");
        return snbt;
    }

    /// Takes the Tags out of an SNBT compound. A compound with the key twice keeps only one of the two lists, and
    /// without the compiler's own tags the new entity could not be found again.
    static (List<string> tags, string rest) TakeTags(string snbt)
    {
        var tags = new List<string>();
        var rest = new List<string>();
        bool found = false;
        foreach (var entry in SplitTop(SnbtBody(snbt)))
        {
            int colon = entry.IndexOf(':');
            string value = entry[(colon + 1)..].Trim();
            if (colon < 0 || entry[..colon].Trim().Trim('"', '\'') != "Tags" || !value.StartsWith('[') || !value.EndsWith(']')) { rest.Add(entry); continue; }
            found = true;
            tags.AddRange(SplitTop(value[1..^1]).Select(x => x[0] is '"' or '\'' ? x : $"\"{x}\""));
        }
        return (tags, found ? string.Join(",", rest) : SnbtBody(snbt));
    }

    // ================================================================ entity classes
    static EntityClass? ClassOf(ITypeSymbol? t)
    {
        for (var bt = t as INamedTypeSymbol; bt != null; bt = bt.BaseType)
        {
            var a = bt.GetAttributes().FirstOrDefault(x => x.AttributeClass?.Name == "EntityAttribute");
            if (a == null) continue;
            string? type = a.ConstructorArguments.Length > 0 ? a.ConstructorArguments[0].Value as string : null;
            // class Inter : ItemDisplay: the entity type comes from the display base class
            for (var d = bt.BaseType; type == null && d != null; d = d.BaseType) type = DisplayTypeId(d);
            if (type == null) continue;
            string? tagArg = a.ConstructorArguments.Length > 1 ? a.ConstructorArguments[1].Value as string : null;
            if (a.NamedArguments.FirstOrDefault(n => n.Key == "Tag").Value.Value is string namedTag) tagArg = namedTag;
            var ec = new EntityClass(type, tagArg);
            // class Guide : Actor { } — a subclass of the library's Actor without its own [Entity]: its own tag
            if (!SymbolEqualityComparer.Default.Equals(bt, t) && bt.Name == "Actor" && bt.ContainingNamespace?.ToDisplayString() == "CutsceneLib")
                ec = ec with { Tag = $"mcs.actor.{Snake(t!.Name)}" };
            // Interactable: tagged per pack (mcs.<ns>.ia), like the objectives
            if (bt.Name == "Interactable" && bt.ContainingNamespace?.Name == "InteractLib") ec = ec with { Tag = $"mcs.{iaNs}.ia" };
            return ec;
        }
        return null;
    }

    /// What a query (Entities.All<T> …) looks through: an [Entity] class, a display class, or all entities (Entity).
    EntityClass QueryClass(ITypeSymbol t, SyntaxNode at)
    {
        t = SubstType(t);
        if (ClassOf(t) is { } c) return c;
        if (IsEntityType(t) && t.ContainingNamespace?.Name is "DisplayLib" or "EntityLib")
        {
            if (DisplayTypeId(t) is { } id) return new EntityClass(id, null);
            if (t.Name == "Interaction") return new EntityClass("minecraft:interaction", null);
            if (t.Name == "Entity") return new EntityClass("", null);
        }
        if (t is { Name: "EntityObject", ContainingNamespace.Name: "MCS" }) return new EntityClass("", null);
        throw new UnsupportedException(at, $"{t.Name} does not say which entities it stands for: put [Entity(\"minecraft:zombie\")] on the class, or use Entity for any entity.");
    }

    static bool IsEntityClass(ITypeSymbol? t) => ClassOf(t) != null;

    string ObjectiveOf(IFieldSymbol f)
    {
        var a = f.GetAttributes().FirstOrDefault(x => x.AttributeClass?.Name == "ScoreAttribute");
        string name = a?.ConstructorArguments.FirstOrDefault().Value as string ?? $"{ns}.{Snake(f.Name)}";
        string Named(string key) => a?.NamedArguments.FirstOrDefault(n => n.Key == key).Value.Value as string ?? "";
        if (!objectives.ContainsKey(name) || objectives[name] == ("dummy", null, null))
            objectives[name] = (Named("Criteria") is { Length: > 0 } c ? c : "dummy", Named("Display") is { Length: > 0 } d ? d : null, Named("Color") is { Length: > 0 } col ? col : null);
        return name;
    }

    /// "selector objective" holder of an entity field
    string FieldHolder(RefVar r, IFieldSymbol f)
    {
        string sel = Resolve(r).Selector;
        // A score holder must be a single entity
        if ((sel.StartsWith("@e") || sel.StartsWith("@a")) && !sel.Contains("limit=")) sel = SelWith(sel, "limit=1");
        return $"{sel} {ObjectiveOf(f)}";
    }

    RefVar Resolve(RefVar r)
    {
        if (r.Depth < 0 || r.Depth == cur.Depth) return r;
        if (r.Tag == null) throw new UnsupportedException(cur.Info.Decl, "Internal: entity reference used from a nested context without a tag.");
        return new RefVar($"@e[tag={r.Tag},limit=1]") { Tag = r.Tag, Type = r.Type };
    }

    RefVar ThisRef(SyntaxNode at) => cur.This ?? throw new UnsupportedException(at, "'this' is only available in instance methods of entity classes.");

    /// Entity references from expressions (queries, this, method results). Returns null if not one of these forms.
    RefVar? EvalRefExpr(ExpressionSyntax e)
    {
        if (e is ThisExpressionSyntax) return ThisRef(e);
        if (e is not InvocationExpressionSyntax inv) return null;
        var m = cur.Model.GetSymbolInfo(inv).Symbol as IMethodSymbol;
        if (m == null) return null;
        var args = inv.ArgumentList.Arguments;
        string Filter(int i) => args.Count > i ? ConstStr(args[i].Expression) : "";
        var t = m.TypeArguments.FirstOrDefault() ?? m.ReturnType;
        switch (Intrinsic(m))
        {
            case "ents.self": return new RefVar("@s") { Depth = cur.Depth, Type = t };
            case "actor.spawn": return EmitActorSpawn(inv, m);
            case "model.spawn": return EmitModelSpawn(inv, m);
            case "ia.spawn" or "ia.attach" or "ia.byid": return IaRef(Intrinsic(m)!, inv, t);
            case "zone.players": return new RefVar($"@a[tag={ZoneTag(ZoneName(args[0].Expression))}]") { Type = t };
            case "ents.uuid": return new RefVar(ConstStr(args[0].Expression)) { Type = t };
            case "ents.first": return CaptureRef(t, "", SelWith(QueryClass(t, e).BaseSelector, Join(Filter(0), "limit=1")));
            case "ents.random": return CaptureRef(t, "", SelWith(QueryClass(t, e).BaseSelector, Join(Filter(0), "sort=random,limit=1")));
            case "ents.nearest":
            {
                var pos = EvalPos(args[0].Expression);
                double d = args.Count > 1 ? ConstDouble(args[1].Expression, "maxDistance") : -1;
                string f = Join(d >= 0 ? $"distance=..{Fmt(d)}" : "", Join(Filter(2), "sort=nearest,limit=1"));
                return CaptureRef(t, PosContext(pos), SelWith(QueryClass(t, e).BaseSelector, f), pos);
            }
            case "ents.spawn":
            {
                var cls = QueryClass(t, e);
                if (cls.IsPlayer) throw new UnsupportedException(e, "Players cannot be spawned.");
                if (cls.Type.Length == 0) throw new UnsupportedException(e, "Entities.Spawn needs to know what to summon: use an [Entity(\"minecraft:zombie\")] class (or new Entity : Zombie z; with m.SpawnEntityObject).");
                var pos = EvalPos(args[0].Expression);
                string nbt = Filter(1), c = NewRefTag();
                var (own, rest) = TakeTags(CheckSnbt(nbt, args.Count > 1 ? args[1].Expression : inv));
                string tags = string.Join(",", SpawnTags(t).Append(c).Append(OwnedTag).Select(x => $"\"{x}\"").Concat(own).Distinct());
                Emit($"tag @e[tag={c}] remove {c}");
                EmitCmd(At(pos, co => $"summon {cls.Type} {co} {{Tags:[{tags}]{(rest.Length > 0 ? "," + rest : "")}}}"), inv, pos);
                return new RefVar($"@e[tag={c},limit=1]") { Tag = c, Type = t };
            }
        }
        if ((fns.TryGetValue(m.OriginalDefinition, out var callee) || arrayFns.ContainsKey(m.OriginalDefinition)) && Kind(m.ReturnType) == VK.Ref)
        {
            EmitInvocation(inv, false);
            callee ??= arrayCalls[inv];
            string c = NewRefTag();
            Emit($"tag @e[tag={c}] remove {c}");
            Emit($"tag @e[tag={RetTag(callee)}] add {c}");
            return new RefVar($"@e[tag={c},limit=1]") { Tag = c, Type = t };
        }
        return null;
    }

    /// Text of an interpolated string part ("{{" / "}}" are escapes for literal braces)
    static string Unbrace(string s) => s.Replace("{{", "{").Replace("}}", "}");

    string NewRefTag() => $"mcs.{ns}.r{refCounter++}";
    string RetTag(FnInfo f) => $"mcs.{ns}.ret.{f.Prefix}";
    static string Join(string a, string b) => a.Length == 0 ? b : b.Length == 0 ? a : a + "," + b;

    RefVar CaptureRef(ITypeSymbol t, string context, string selector, params Pos[] ps)
    {
        string c = NewRefTag();
        Emit($"tag @e[tag={c}] remove {c}");
        EmitCmd(context.Length > 0 ? $"execute {context} as {selector} run tag @s add {c}" : $"tag {selector} add {c}", cur.Info.Decl, ps);
        return new RefVar($"@e[tag={c},limit=1]") { Tag = c, Type = t };
    }

    /// Execute context that puts the position at p: "at ... positioned X Y Z"
    static string PosContext(Pos p) => string.Join(" ", new[] { p.Prefix, p.Coords == "~ ~ ~" ? "" : $"positioned {p.Coords}" }.Where(x => x.Length > 0));

    /// Emits a command; if a position has runtime coordinates, it goes through a macro.
    void EmitCmd(string cmd, SyntaxNode at, params Pos[] ps)
    {
        var args = ps.SelectMany(p => p.Args).ToArray();
        if (args.Length == 0) Emit(cmd); else cur.Sink.AddRange(MacroCmd(cmd, at, args));
    }

    // ================================================================ entity intrinsics
    Operand? EmitEntityIntrinsic(string name, InvocationExpressionSyntax inv)
    {
        var args = inv.ArgumentList.Arguments;
        RefVar Recv() => inv.Expression is MemberAccessExpressionSyntax ma ? GetRef(ma.Expression) : ThisRef(inv);
        Operand Store(string mode, string tail) { var t = Temp(); Emit($"scoreboard players set {t} 0"); Emit($"execute store {mode} score {t} {tail}"); return new ScoreOp(t); }
        var m = (IMethodSymbol)cur.Model.GetSymbolInfo(inv).Symbol!;
        string Sel0() => QueryClass(m.TypeArguments[0], inv).BaseSelector;
        string Filter(int i) => args.Count > i ? ConstStr(args[i].Expression) : "";
        switch (name)
        {
            case "ent.addtag": Emit($"tag {Recv().Selector} add {ConstStr(args[0].Expression)}"); return null;
            case "ent.removetag": Emit($"tag {Recv().Selector} remove {ConstStr(args[0].Expression)}"); return null;
            case "ent.hastag": return Store("success", $"if entity {SelWith(Recv().Selector, "tag=" + ConstStr(args[0].Expression))}");
            case "ent.kill": Emit($"kill {Recv().Selector}"); return null;
            case "ent.merge": Emit($"data merge entity {Recv().Selector} {{{SnbtBody(CheckSnbt(ConstStr(args[0].Expression), args[0].Expression))}}}"); return null;
            case "ent.tp": { var r = Recv(); var pos = EvalPos(args[0].Expression); EmitCmd(At(pos, c => $"tp {r.Selector} {c}"), inv, pos); return null; }
            case "ent.run" or "player.run": { var r = Recv(); Emit($"execute as {r.Selector} at @s run {ActionCommand(args[0].Expression, true)}"); return null; }
            case "ents.count": return Store("result", $"if entity {SelWith(Sel0(), Filter(0))}".Replace("[]", ""));
            case "ents.any": return Store("success", $"if entity {SelWith(Sel0(), Filter(0))}".Replace("[]", ""));
            case "ents.spawn" or "ents.nearest" or "ents.random" or "ents.first": EvalRefExpr(inv); return null;
            case "check": return Store("success", $"if {ConstStr(args[0].Expression)}");
            case "result": return StoreCommand("result", args[0].Expression);
            case "success": return StoreCommand("success", args[0].Expression);
            case "random":
            {
                var t = Temp();
                cur.Sink.AddRange(MacroCmd($"execute store result score {t} run random value $(a)..$(b)", inv,
                    ("a", EvalNum(args[0].Expression, VK.Int), VK.Int), ("b", EvalNum(args[1].Expression, VK.Int), VK.Int)));
                return new ScoreOp(t);
            }
            case "schedule": Emit($"schedule function {FunctionOf(args[0].Expression)} {ConstSlot(args[1].Expression)}t"); return null;
            case "schedule.clear": Emit($"schedule clear {FunctionOf(args[0].Expression)}"); return null;
            case "exec.run":
            {
                // the subcommands may contain runtime values ($"as @a[scores={{pid={who}}}]"): they go through a function macro, like asm $"..."
                var (pre, margs, force) = BuildTemplate(args[0].Expression);
                string inner = ActionCommand(args[1].Expression, true);
                if (margs.Length == 0 && !force) { Emit($"execute {pre} run {inner}"); return null; }
                if (inner.Contains("$(")) inner = $"function {NewSub("fn", new List<string> { inner })}";   // keep its own macros out of this template
                cur.Sink.AddRange(MacroCmd($"execute {pre} run {inner}", inv, margs, force));
                return null;
            }
            case "exec.at":
            {
                var pos = EvalPos(args[0].Expression);
                string ctx = PosContext(pos);
                string cmd = ActionCommand(args[1].Expression, false);
                EmitCmd(ctx.Length > 0 ? $"execute {ctx} run {cmd}" : cmd, inv, pos);
                return null;
            }
            case "asmf": EmitAsmf(args[0].Expression); return null;
        }
        return null;
    }

    string FunctionOf(ExpressionSyntax e)
    {
        var info = cur.Model.GetSymbolInfo(e);
        var m = (info.Symbol ?? info.CandidateSymbols.FirstOrDefault()) as IMethodSymbol;
        if (m == null || !fns.TryGetValue(m.OriginalDefinition, out var f) || f.Params.Count > 0)
            throw new UnsupportedException(e, "Expected a static MC# method without parameters.");
        return f.Path;
    }

    /// Command that runs a lambda or a method group (as the current @s).
    string ActionCommand(ExpressionSyntax arg, bool changesSelf)
    {
        if (arg is not LambdaExpressionSyntax lam) return CallbackCommand(arg);
        if (lam.DescendantNodes().OfType<ReturnStatementSyntax>().Any())
            throw new UnsupportedException(lam, "'return' is not supported inside lambdas; use if/else.");
        // Execute.As(…).Run(() => { …; Wait(n); … }): each of those entities continues on its own
        WaitFrame? frame = null;
        var outerFrame = cur.Frame;
        if (lam.Body is BlockSyntax block && ContainsWait(block) && chainDepth >= 0 && cur.Depth > chainDepth)
        {
            frame = new WaitFrame { Scope = lam, Depth = cur.Depth + (changesSelf ? 1 : 0), Loop = true };
            CheckAcrossWait(lam, frame);
            cur.Frame = frame;
        }
        var cmds = Capture(() =>
        {
            if (changesSelf) cur.Depth++;
            try
            {
                var lps = lam is SimpleLambdaExpressionSyntax sl ? new List<ParameterSyntax> { sl.Parameter }
                    : ((ParenthesizedLambdaExpressionSyntax)lam).ParameterList.Parameters.ToList();
                foreach (var p in lps)
                    if (cur.Model.GetDeclaredSymbol(p) is IParameterSymbol ps && !(Kind(ps.Type) != VK.Ref && cur.Locals.ContainsKey(ps)))   // a dialog's values are bound already
                        cur.Locals[ps] = new RefVar("@s") { Depth = cur.Depth, Type = ps.Type };
                Branch(lam, () => { if (lam.Body is BlockSyntax b) EmitStatements(b.Statements); else EmitExprStatement((ExpressionSyntax)lam.Body); });
            }
            finally { if (changesSelf) cur.Depth--; }
        });
        cur.Frame = outerFrame;
        return cmds.Count == 1 ? cmds[0] : $"function {NewSub("fn", cmds)}";
    }

    // ================================================================ asm $"..." (macro commands)
    void EmitAsmf(ExpressionSyntax e)
    {
        var (cmd, args, force) = BuildTemplate(e);
        if (args.Length == 0 && !force) { Emit(cmd); return; }
        cur.Sink.AddRange(MacroCmd(cmd, e, args, force));
    }

    /// Emits "execute store <mode> score t run <command>" (command may contain runtime values) and returns t.
    Operand StoreCommand(string mode, ExpressionSyntax e)
    {
        var (cmd, args, force) = BuildTemplate(e);
        var t = Temp();
        Emit($"scoreboard players set {t} 0");
        string full = $"execute store {mode} score {t} run {cmd}";
        if (args.Length == 0 && !force) Emit(full); else cur.Sink.AddRange(MacroCmd(full, e, args, force));
        return new ScoreOp(t);
    }

    /// The run-time parts of a command: macro arguments, and the commands that put texts into them (run right before the call).
    sealed class MacroTpl
    {
        public readonly List<(string, Operand, VK)> Args = new();
        public readonly List<string> Prep = new();
        public bool Force;
        public bool Words;              // a run-time bool becomes true / false, as a constant one does (asm and Exec write 1 / 0)
        public int Strings;
    }

    /// Emits a command written with TemplateText: as it is, or through a function macro.
    void EmitT(MacroTpl t, string cmd, SyntaxNode at)
    {
        if (t.Args.Count == 0 && !t.Force) { Emit(cmd); return; }
        cur.Sink.AddRange(t.Prep);
        cur.Sink.AddRange(MacroCmd(cmd, at, t.Args.ToArray(), t.Force));
    }

    /// Command text from a constant or interpolated string; runtime holes become macro arguments.
    (string cmd, (string, Operand, VK)[] args, bool force) BuildTemplate(ExpressionSyntax e)
    {
        var t = new MacroTpl();
        if (TryConstString(e) == null && Unparen(e) is not (InterpolatedStringExpressionSyntax or BinaryExpressionSyntax)) throw new UnsupportedException(e, "A command string is required.");
        string cmd = TemplateText(e, t).TrimStart('/');
        cur.Sink.AddRange(t.Prep);
        return (cmd, t.Args.ToArray(), t.Force);
    }

    /// The text of a string with run-time values in it: "$(a0)" for a number, "$(s0)" for a text.
    /// after: what is evaluated between here and the command; if it can change a variable, the values are copied now.
    string TemplateText(ExpressionSyntax e, MacroTpl t, params ExpressionSyntax[] after)
    {
        var sb = new System.Text.StringBuilder();
        bool Changes(ExpressionSyntax x) => !IsPure(x) && TryConstString(x) == null;
        void Text(string path, bool copy)
        {
            if (copy) { string now = TempPath(); Emit($"data modify storage {Storage} {now} set from storage {Storage} {path}"); path = now; }
            string name = $"s{t.Strings++}";
            t.Prep.Add($"data modify storage {Storage} arg.{name} set from storage {Storage} {path}");
            sb.Append($"$({name})");
            t.Force = true;
        }
        // copy: something evaluated after this part, also in the same string, can change its value
        void Add(ExpressionSyntax x, bool copy)
        {
            x = Unparen(x);
            if (TryConstString(x) is string s) { sb.Append(s); return; }
            var k = Kind(cur.Model.GetTypeInfo(x).Type);
            switch (x)
            {
                case InterpolatedStringExpressionSyntax istr:
                {
                    int last = -1;                  // the last hole that can change something
                    for (int i = istr.Contents.Count - 1; i > 0 && last < 0; i--)
                        if (istr.Contents[i] is InterpolationSyntax h && Changes(h.Expression)) last = i;
                    for (int i = 0; i < istr.Contents.Count; i++)
                        if (istr.Contents[i] is InterpolatedStringTextSyntax part) sb.Append(Unbrace(part.TextToken.ValueText));
                        else Add(((InterpolationSyntax)istr.Contents[i]).Expression, copy || i < last);
                    return;
                }
                case BinaryExpressionSyntax b when b.IsKind(SyntaxKind.AddExpression) && k == VK.String:
                    Add(b.Left, copy || Changes(b.Right)); Add(b.Right, copy);
                    return;
                case ElementAccessExpressionSyntax ea when k == VK.String && ArrayOf(ea.Expression) is IFieldSymbol af:
                {
                    string at = TempPath();
                    CopyElement(af, EvalNum(ea.ArgumentList.Arguments[0].Expression, VK.Int), at, ea);
                    Text(at, copy);
                    return;
                }
            }
            switch (k)
            {
                case VK.Ref: sb.Append(GetRef(x).Selector); return;
                case VK.Entity: sb.Append(Sel(GetEnt(x))); return;
                case VK.NStr: Text(StrPath(x), copy); return;
                case VK.Int or VK.Fixed or VK.Double or VK.Bool:
                {
                    var op = EvalNum(x, k);
                    if (k == VK.Bool && t.Words)
                    {
                        if (op is ConstOp cb) { sb.Append(cb.Value != 0 ? "true" : "false"); return; }
                        string word = TempPath();
                        Emit($"data modify storage {Storage} {word} set value \"false\"");
                        Emit($"execute if score {Holder(op)} matches 1 run data modify storage {Storage} {word} set value \"true\"");
                        Text(word, false);
                        return;
                    }
                    if (op is ConstOp co && !IsFrac(k)) { sb.Append(co.Value); return; }
                    string name = $"a{t.Args.Count}";
                    t.Args.Add((name, copy ? new ScoreOp(ToTemp(op)) : op, k));
                    sb.Append($"$({name})");
                    return;
                }
            }
            throw new UnsupportedException(x, "This value cannot be used in a command.");
        }
        Add(e, after.Any(x => !IsPure(x)));
        return sb.ToString();
    }

    // ================================================================ constants, arrays, unrolling
    /// Compile-time string if e is fully constant (literals, consts, string arrays, [Inline] results, interpolation of constants).
    string? TryConstString(ExpressionSyntax e)
    {
        var cv = cur.Model.GetConstantValue(e);
        if (cv.HasValue) return FracText(e, cv.Value) ?? cv.Value switch { null => null, bool b => b ? "true" : "false", IFormattable f => f.ToString(null, CultureInfo.InvariantCulture), var o => o.ToString() };
        switch (e)
        {
            case ParenthesizedExpressionSyntax p: return TryConstString(p.Expression);
            case ConditionalExpressionSyntax ce when Kind(cur.Model.GetTypeInfo(ce).Type) == VK.String:
            {
                Cond? c = null;
                var cmds = Capture(() => c = EvalCond(ce.Condition));
                return cmds.Count == 0 && c!.Const is bool b ? TryConstString(b ? ce.WhenTrue : ce.WhenFalse) : null;
            }
            case InterpolatedStringExpressionSyntax istr:
            {
                var sb = new System.Text.StringBuilder();
                foreach (var c in istr.Contents)
                {
                    if (c is InterpolatedStringTextSyntax t) sb.Append(Unbrace(t.TextToken.ValueText));
                    else if (TryConstString(((InterpolationSyntax)c).Expression) is string s) sb.Append(s);
                    else return null;
                }
                return sb.ToString();
            }
            case BinaryExpressionSyntax b when b.IsKind(SyntaxKind.AddExpression) && Kind(cur.Model.GetTypeInfo(b).Type) == VK.String:
                return TryConstString(b.Left) is string l && TryConstString(b.Right) is string r ? l + r : null;
            case ElementAccessExpressionSyntax ea when ArrayOf(ea.Expression) is IFieldSymbol af:
                return TryConstIndex(ea) is int i ? Element(af, i, ea)?.ToString() : null;
            case InvocationExpressionSyntax inv when cur.Model.GetSymbolInfo(inv).Symbol is IMethodSymbol m && HasAttr(m, "InlineAttribute") && m.ReturnType.SpecialType == SpecialType.System_String:
                EmitInline(m, inv, true, out var str);
                return str;
        }
        var sym = cur.Model.GetSymbolInfo(e).Symbol;
        if (sym != null && cur.Locals.TryGetValue(sym, out var v))
            return v switch { StrVar s => s.Value, ConstVar c => c.Text, _ => null };
        // compile-time number expression (e.g. {U.Atk[t] / 10}, {i * 0.25} in an unrolled loop)
        if (Kind(cur.Model.GetTypeInfo(e).Type) is VK.Int or VK.Fixed or VK.Double && Kind(cur.Model.GetTypeInfo(e).Type) is var ek)
        {
            Operand? op = null;
            List<string> cmds;
            try { cmds = Capture(() => op = EvalNum(e, ek)); } catch (UnsupportedException) { return null; }
            if (cmds.Count == 0 && op is ConstOp c) return FormatConst(c.Value, ek);
        }
        return null;
    }

    int? TryConstIndex(ElementAccessExpressionSyntax ea)
    {
        int? r = null;
        var cmds = Capture(() => { if (EvalNum(ea.ArgumentList.Arguments[0].Expression, VK.Int) is ConstOp c) r = c.Value; });
        return cmds.Count == 0 ? r : null;
    }

    IFieldSymbol? ArrayOf(ExpressionSyntax e) =>
        cur.Model.GetSymbolInfo(e).Symbol is IFieldSymbol f && arrays.ContainsKey(f) ? f : null;

    object? Element(IFieldSymbol f, int i, SyntaxNode at)
    {
        var list = arrays[f];
        if (i < 0 || i >= list.Count) throw new UnsupportedException(at, $"Index {i} is out of range for {f.Name} (length {list.Count}).");
        return list[i];
    }

    string ArrayPath(IFieldSymbol f) => $"arr.{Snake(f.ContainingType.Name)}_{Snake(f.Name)}";

    void DeclareArray(SemanticModel model, IFieldSymbol f, VariableDeclaratorSyntax v)
    {
        var init = v.Initializer?.Value;
        IEnumerable<ExpressionSyntax>? items = init switch
        {
            InitializerExpressionSyntax ie => ie.Expressions,
            ArrayCreationExpressionSyntax ac => ac.Initializer?.Expressions,
            ImplicitArrayCreationExpressionSyntax iac => iac.Initializer.Expressions,
            CollectionExpressionSyntax ce => ce.Elements.OfType<ExpressionElementSyntax>().Select(x => x.Expression),
            _ => null,
        };
        if (items == null) { Error(v, "Static readonly arrays need an initializer with constant elements."); return; }
        var list = new List<object?>();
        foreach (var it in items)
        {
            var cv = model.GetConstantValue(it);
            if (!cv.HasValue) { Error(it, "Array elements must be compile-time constants."); return; }
            list.Add(cv.Value);
        }
        arrays[f] = list;
    }

    /// Runtime read of an int array element (storage + macro).
    Operand ArrayElement(IFieldSymbol f, Operand idx, SyntaxNode at)
    {
        if (idx is ConstOp c) return new ConstOp(ScaleConst(Element(f, c.Value, at), Kind(((IArrayTypeSymbol)f.Type).ElementType)));
        runtimeArrays.Add(f);
        var t = Temp();
        var k = Kind(((IArrayTypeSymbol)f.Type).ElementType);
        cur.Sink.AddRange(MacroCmd($"execute store result score {t} run data get storage {Storage} {ArrayPath(f)}[$(i)] {ScaleOf(k)}", at, ("i", idx, VK.Int)));
        return new ScoreOp(t);
    }

    /// Copies a string array element (runtime index) to a storage path.
    void CopyElement(IFieldSymbol f, Operand idx, string path, SyntaxNode at)
    {
        runtimeArrays.Add(f);
        cur.Sink.AddRange(MacroCmd($"data modify storage {Storage} {path} set from storage {Storage} {ArrayPath(f)}[$(i)]", at, ("i", idx, VK.Int)));
    }

    List<Var>? UnrollValues(ExpressionSyntax src)
    {
        if (src is InvocationExpressionSyntax inv && Intrinsic(cur.Model.GetSymbolInfo(inv).Symbol) == "unroll.range")
        {
            int a = ConstSlot(inv.ArgumentList.Arguments[0].Expression), b = ConstSlot(inv.ArgumentList.Arguments[1].Expression);
            return Enumerable.Range(a, Math.Max(0, b - a)).Select(i => (Var)new ConstVar(i)).ToList();
        }
        if (ArrayOf(src) is IFieldSymbol f)
            return arrays[f].Select(o => o is string s ? new StrVar(s) : (Var)ConstOf(o, Kind(((IArrayTypeSymbol)f.Type).ElementType))).ToList();
        return null;
    }

    int ConstSlot2(ExpressionSyntax e) => EvalNum(e, VK.Int) is ConstOp c ? c.Value : throw new UnsupportedException(e, "A compile-time constant is required.");

    // ================================================================ foreach
    void EmitForEach(ForEachStatementSyntax fe)
    {
        bool waits = ContainsWait(fe.Statement);
        if (waits && !IsEntityLoop(fe)) throw new UnsupportedException(fe, "Wait() cannot be used inside foreach over arrays or compile-time lists (foreach over entities can).");
        var loopSym = cur.Model.GetDeclaredSymbol(fe)!;
        if (UnrollValues(fe.Expression) is List<Var> values)
        {
            if (fe.Statement.DescendantNodes(n => n is not (ForStatementSyntax or WhileStatementSyntax or DoStatementSyntax or ForEachStatementSyntax or SwitchStatementSyntax))
                .Any(n => n is BreakStatementSyntax or ContinueStatementSyntax)
                || fe.Statement.DescendantNodes(n => n is not (ForStatementSyntax or WhileStatementSyntax or DoStatementSyntax or ForEachStatementSyntax)).Any(n => n is ContinueStatementSyntax))   // also in a switch
                throw new UnsupportedException(fe, "break/continue are not supported in compile-time (unrolled) loops.");
            unrolled.Add(fe);
            bool may = MayAbort(fe.Statement);
            foreach (var v in values)
            {
                cur.Locals[loopSym] = v;
                if (!may || !cur.UsesCtl) { EmitStmt(fe.Statement); continue; }
                EmitGuarded($"if score {cur.Info.Ctl} matches 0", Capture(() => EmitStmt(fe.Statement)), "cont");   // an earlier copy may have returned
            }
            unrolled.RemoveAt(unrolled.Count - 1);
            return;
        }
        if (ArrOf(fe.Expression) is ArrVar fa) { EmitArrayForEach(fe, fa, (ILocalSymbol)loopSym); return; }
        if (Kind(cur.Model.GetTypeInfo(fe.Expression).Type) == VK.NArr) { EmitNArrForEach(fe, GetNArr(fe.Expression), (ILocalSymbol)loopSym); return; }
        if (fe.Expression is not InvocationExpressionSyntax src || cur.Model.GetSymbolInfo(src).Symbol is not IMethodSymbol m || Intrinsic(m) != "ents.all")
            throw new UnsupportedException(fe.Expression, "foreach works over Entities.All<T>(...), Unroll.Range(...), an array, an NArray or a static readonly array.");
        var args = src.ArgumentList.Arguments;
        var t = m.TypeArguments[0];
        var cls = QueryClass(t, src);
        string sel = cls.BaseSelector;
        if (args.Count > 0 && ConstStr(args[0].Expression) is { Length: > 0 } filter) sel = SelWith(sel, filter);
        bool at = args.Count > 1 && cur.Model.GetConstantValue(args[1].Expression).Value is true;
        bool needTag = NestsContext(fe.Statement);
        string tag = $"mcs.{ns}.e{refCounter++}";

        WaitFrame? frame = null;
        if (waits)
        {
            // each entity continues on its own: nothing can leave the loop for all of them
            if (fe.Statement.DescendantNodesAndSelf(n => !IsLambdaOrLocalFunction(n)).Any(n => n is ReturnStatementSyntax or BreakStatementSyntax or ContinueStatementSyntax))
                throw new UnsupportedException(fe, "return, break and continue cannot be used in a foreach that uses Wait().");
            frame = new WaitFrame { Scope = fe, Depth = cur.Depth + 1, SelfTag = needTag ? tag : null, Self = loopSym, Loop = true };
            CheckAcrossWait(fe, frame);
        }

        var loop = new LoopCtx { IsEntity = true };
        cur.Loops.Push(loop);
        cur.Depth++;
        cur.Locals[loopSym] = new RefVar("@s") { Depth = cur.Depth, Tag = needTag ? tag : null, Type = t };
        var outerFrame = cur.Frame;
        if (frame != null) cur.Frame = frame;
        List<string> body;
        try
        {
            body = Capture(() =>
            {
                if (needTag && recursive.Contains(cur.Info.Sym)) Emit(ClearTag(tag, cls.IsPlayer));   // the entity of the outer call
                if (needTag) Emit($"tag @s add {tag}");
                if (frame != null) EmitStatements(Stmts(fe.Statement));
                else EmitStmt(fe.Statement);
                if (loop.HasContinue) Emit($"execute if score {cur.Info.Ctl} matches 3 run scoreboard players set {cur.Info.Ctl} 0");
                if (needTag) Emit($"tag @s remove {tag}");
            });
        }
        finally { cur.Depth--; cur.Loops.Pop(); cur.Frame = outerFrame; }
        if (loop.HasBreak) throw new UnsupportedException(fe, "break is not supported in entity loops (use continue or return).");
        if (cur.UsesCtl && fe.Statement.DescendantNodes().OfType<ReturnStatementSyntax>().Any())
            body.Insert(0, $"execute unless score {cur.Info.Ctl} matches 0 run return 0");
        string cmd = body.Count == 1 ? body[0] : $"function {NewSub("each", body)}";
        string head = $"execute as {sel} {(at ? "at @s " : "")}";
        Emit(cmd.StartsWith("execute ") ? head + cmd[8..] : head + "run " + cmd);
    }

    // ================================================================ switch
    void EmitSwitch(SwitchStatementSyntax sw)
    {
        if (ContainsWait(sw)) throw new UnsupportedException(sw, "Wait() cannot be used inside switch.");
        var v = EvalNum(sw.Expression, VK.Int);
        var sections = sw.Sections.Select(s => (s, values: s.Labels.OfType<CaseSwitchLabelSyntax>().Select(l => ConstSlot(l.Value)).ToList(),
            isDefault: s.Labels.Any(l => l is DefaultSwitchLabelSyntax), stmts: Body(s))).ToList();
        if (v is ConstOp c)
        {
            var pick = sections.FirstOrDefault(x => x.values.Contains(c.Value));
            if (pick.s == null) pick = sections.FirstOrDefault(x => x.isDefault);
            if (pick.s != null) EmitStatements(pick.stmts);
            return;
        }
        string t = ToTemp(v);
        var all = sections.SelectMany(x => x.values).ToList();
        var objectsBefore = cur.SaveObjects();
        var stays = OnlyArm(sw);
        Values? kept = null;
        var objectsAfter = new List<(Dictionary<Var, SyntaxNode>, Dictionary<Var, SyntaxNode>)>();
        foreach (var (s, values, isDefault, stmts) in sections)
        {
            cur.RestoreObjects(objectsBefore);
            var values0 = SaveValues();
            var cmds = Capture(() => Branch(sw, () => EmitStatements(stmts), keep: true));
            if (s == stays) kept = SaveValues();
            RestoreValues(values0);
            objectsAfter.Add(cur.SaveObjects());
            if (cmds.Count == 0) continue;
            string cmd = cmds.Count == 1 ? cmds[0] : $"function {NewSub("case", cmds)}";
            if (isDefault) EmitGuarded(string.Join(" ", all.Where(x => !values.Contains(x)).Select(x => $"unless score {t} matches {x}")) is { Length: > 0 } g ? g : "if score " + t + " matches -2147483648..", new() { cmd }, "case");
            else foreach (var x in values) EmitGuarded($"if score {t} matches {x}", new() { cmd }, "case");
        }
        cur.RestoreObjects(objectsBefore);
        foreach (var o in objectsAfter) cur.MergeObjects(o);
        if (kept != null) RestoreValues(kept);   // all the other sections leave

        static List<StatementSyntax> Body(SwitchSectionSyntax s)
        {
            var list = s.Statements.Count == 1 && s.Statements[0] is BlockSyntax b ? b.Statements.ToList() : s.Statements.ToList();
            if (list.Count > 0 && list[^1] is BreakStatementSyntax) list.RemoveAt(list.Count - 1);
            if (list.SelectMany(x => x.DescendantNodesAndSelf(n => n is not (ForStatementSyntax or WhileStatementSyntax or DoStatementSyntax or ForEachStatementSyntax or SwitchStatementSyntax)))
                .Any(n => n is BreakStatementSyntax))
                throw new UnsupportedException(s, "'break' is only supported as the last statement of a switch section.");
            return list;
        }
    }

    // ================================================================ [Inline]
    Operand? EmitInline(IMethodSymbol m, InvocationExpressionSyntax inv, bool want, out string? strResult) => EmitInline(m, inv, want, out strResult, out _);

    Operand? EmitInline(IMethodSymbol m, InvocationExpressionSyntax inv, bool want, out string? strResult, out Var? objResult)
    {
        strResult = null; objResult = null;
        if (++inlineDepth > 32) throw new UnsupportedException(inv, "[Inline] recursion is too deep.");
        var decl = (MethodDeclarationSyntax)m.DeclaringSyntaxReferences[0].GetSyntax();
        var op = (IInvocationOperation)cur.Model.GetOperation(inv)!;
        var bound = new List<(ISymbol sym, Var? old)>();
        foreach (var a in op.Arguments)
        {
            var p = a.Parameter!;
            Var val;
            var k = Kind(p.Type);
            if (a.ArgumentKind == ArgumentKind.DefaultValue)
                val = k == VK.String ? new StrVar(p.ExplicitDefaultValue as string) : ConstOf(p.ExplicitDefaultValue, k);
            else
            {
                var x = (ExpressionSyntax)a.Value.Syntax;
                val = k switch
                {
                    VK.String => new StrVar(ConstString(x)),
                    VK.Int or VK.Bool or VK.Fixed or VK.Double => cur.Model.GetConstantValue(x) is { HasValue: true } xc ? ConstOf(x, xc.Value, k)
                        : EvalNum(x, k) is var ev && ev is ConstOp c ? new ConstVar(c.Value, k) : new ScoreVar(ToTemp(ev), k),
                    VK.Position => new PosVar(EvalPos(x)),
                    VK.Ref => Resolve(GetRef(x)),
                    VK.Block or VK.Button or VK.Text or VK.Gui or VK.Item => EvalLibObject(x, k),
                    VK.Array => GetArr(x),
                    _ => throw new UnsupportedException(x, $"Unsupported [Inline] parameter type: {p.Type}"),
                };
            }
            bound.Add((p, cur.Locals.GetValueOrDefault(p)));
            cur.Locals[p] = val;
        }
        var savedModel = cur.Model;
        cur.Model = ModelOf(decl.SyntaxTree);
        inlineCalls.Add((inv, savedModel, outside.Count));
        Operand? result = null;
        try
        {
            ExpressionSyntax? ret = decl.ExpressionBody?.Expression;
            if (decl.Body != null)
            {
                var stmts = decl.Body.Statements.ToList();
                if (stmts.Count > 0 && stmts[^1] is ReturnStatementSyntax rs) { ret = rs.Expression; stmts.RemoveAt(stmts.Count - 1); }
                if (stmts.SelectMany(s => s.DescendantNodesAndSelf()).Any(n => n is ReturnStatementSyntax))
                    throw new UnsupportedException(decl, "[Inline] methods may only return at the end.");
                if (stmts.Any(ContainsWait)) throw new UnsupportedException(decl, "[Inline] methods cannot use Wait().");
                EmitStatements(stmts);
            }
            if (ret != null)
            {
                var rk = Kind(m.ReturnType);
                if (rk == VK.String) strResult = ConstString(ret);
                else if (rk is VK.Int or VK.Bool or VK.Fixed or VK.Double) result = EvalNum(ret, rk);
                else if (rk is VK.Button or VK.Text or VK.Block or VK.Ref or VK.Gui or VK.Item) objResult = EvalLibObject(ret, rk);
                else if (rk == VK.Void) EmitExprStatement(ret);
            }
        }
        finally
        {
            cur.Model = savedModel;
            inlineCalls.RemoveAt(inlineCalls.Count - 1);
            foreach (var (sym, old) in bound) { if (old == null) cur.Locals.Remove(sym); else cur.Locals[sym] = old; }
            inlineDepth--;
        }
        return want ? result : null;
    }

    // ================================================================ load additions
    void FinishEntities(List<string> load)
    {
        foreach (var (name, (crit, disp, color)) in objectives)
            load.Insert(1, disp == null
                ? $"scoreboard objectives add {name} {crit}"
                : $"scoreboard objectives add {name} {crit} {{\"text\":{Json.Str(disp)}{(color != null ? $",\"color\":\"{color}\"" : "")}}}");
        foreach (var f in runtimeArrays)
            load.Add($"data modify storage {Storage} {ArrayPath(f)} set value [{string.Join(",", arrays[f].Select(o => o is string s ? Json.Str(s) : System.Convert.ToString(o, CultureInfo.InvariantCulture)))}]");
    }
}
