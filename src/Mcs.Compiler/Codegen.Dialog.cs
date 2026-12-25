using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using Microsoft.CodeAnalysis.Operations;

namespace Mcs.Compiler;

/// A Dialog variable: the expression that describes it. Texts and start values are evaluated where it is shown.
sealed class DlgVar(ExpressionSyntax expr) : Var { public ExpressionSyntax Expr = expr; }

/// DialogLib (1.21.6+): windows with buttons and inputs.
///
/// A button runs one command as the player, and a player without permissions has only /trigger, which carries one
/// integer. So a button packs its number and the values of all inputs into the digits of that integer:
///     [slider][choice, toggle, … with a fixed number of digits][button]      /trigger &lt;ns&gt;.dlg&lt;k&gt; set $(volume)$(music)1
/// The pack unpacks it, checks every value against its input (a player can type any /trigger) and calls the handler.
/// Text does not fit into a number: a dialog with an Input appends its values to storage instead, which needs
/// the permission to use /data (operators; the client asks for confirmation).
public sealed partial class Codegen
{
    enum DlgIn { Toggle, Slider, Choice, Text }

    sealed class DlgInput
    {
        public required string Key;
        public required DlgIn Type;
        public required Dictionary<string, ExpressionSyntax> Args;
        public required SyntaxNode At;
        public int Min, Max = 1, Step = 1, Digits;          // Digits 0: the one input of varying length
        public List<ExpressionSyntax> Options = new();
    }

    sealed class DlgButton { public required Dictionary<string, ExpressionSyntax> Args; public string? Run; public int Number; }

    sealed class DlgDef
    {
        public int Index, ButtonDigits = 1;
        public bool Text;                                     // has a text input: values travel through storage
        public Dictionary<string, ExpressionSyntax> Title = new();
        public List<Dictionary<string, ExpressionSyntax>> Body = new();
        public List<DlgInput> Inputs = new();
        public List<DlgButton> Buttons = new();
        public int Columns = 2;
        public bool Calls => Buttons.Any(b => b.Args.ContainsKey("onClick"));
    }

    readonly Dictionary<IFieldSymbol, DlgVar> dlgStatics = new(SymbolEqualityComparer.Default);
    readonly List<DlgDef> dlgDefs = new();
    readonly Dictionary<IFieldSymbol, DlgDef> dlgShared = new(SymbolEqualityComparer.Default);   // a static dialog is one dialog, wherever it is shown
    bool dlgWarned;

    // Stand-ins (private-use characters) while a dialog is put together: the '$' of a placeholder that the client
    // fills in / that the function macro fills in
    const char DlgClient = (char)0xE000, DlgMacro = (char)0xE001;

    string DlgObj(DlgDef d) => $"{ns}.dlg{d.Index}";
    string DlgFn(string name) => $"{ns}:__dlg/{name}";
    string DlgVal(DlgDef d, string key) => H($"$__dlg.{d.Index}.{key}");

    static bool IsDialogType(ITypeSymbol? t) => t is { Name: "Dialog" } && t.ContainingNamespace?.ToDisplayString() == "DialogLib";

    Operand? EmitDialog(string name, InvocationExpressionSyntax inv)
    {
        var sym = cur.Model.GetSymbolInfo(inv).Symbol!;
        switch (name)
        {
            case "dlg.show": CheckSince(sym, inv); ShowDialog(inv); return null;
            case "dlg.close": CheckSince(sym, inv); Emit($"dialog clear {GetRef(inv.ArgumentList.Arguments[0].Expression).Selector}"); return null;
        }
        throw new UnsupportedException(inv, $"{sym.Name}(…) describes a dialog: keep the result in a Dialog variable, or go on with .Show(player).");
    }

    // ================================================================ description
    Dictionary<string, ExpressionSyntax> DlgArgs(ExpressionSyntax call)
    {
        var d = new Dictionary<string, ExpressionSyntax>();
        var op = comp.GetSemanticModel(call.SyntaxTree).GetOperation(call);
        foreach (var a in op is IInvocationOperation io ? io.Arguments : ((IObjectCreationOperation)op!).Arguments)
        {
            if (a.ArgumentKind == ArgumentKind.DefaultValue || a.Value.Syntax is not ExpressionSyntax x || x.IsKind(SyntaxKind.NullLiteralExpression)) continue;
            d[a.Parameter!.Name] = Unparen(x);
        }
        return d;
    }

    /// The calls that build a dialog, first to last.
    List<(string op, ExpressionSyntax node)> DlgChain(ExpressionSyntax e)
    {
        e = Unparen(e);
        var model = comp.GetSemanticModel(e.SyntaxTree);
        var sym = model.GetSymbolInfo(e).Symbol;
        if (e is BaseObjectCreationExpressionSyntax && Intrinsic(sym) == "dlg.new") return new() { ("dlg.new", e) };
        if (e is InvocationExpressionSyntax { Expression: MemberAccessExpressionSyntax ma } && Intrinsic(sym) is string s && s.StartsWith("dlg."))
        {
            var list = DlgChain(ma.Expression);
            list.Add((s, e));
            return list;
        }
        var v = sym != null && cur.Locals.TryGetValue(sym, out var lv) ? lv as DlgVar : sym is IFieldSymbol f && dlgStatics.TryGetValue(f, out var fv) ? fv : null;
        if (v == null) throw new UnsupportedException(e, "Expected a dialog: new Dialog(\"…\")…, or a Dialog variable that is set where it is declared.");
        return DlgChain(v.Expr);
    }

    static int DigitsOf(int n) => n.ToString(CultureInfo.InvariantCulture).Length;

    DlgDef DescribeDialog(ExpressionSyntax e)
    {
        // any other dialog can depend on where it is written ([Inline] arguments, Unroll loops, copies of a method)
        var shared = cur.Model.GetSymbolInfo(Unparen(e)).Symbol is IFieldSymbol { IsStatic: true } sf ? sf : null;
        if (shared != null && dlgShared.TryGetValue(shared, out var d)) return d;
        var chain = DlgChain(e);
        d = new DlgDef { Index = dlgDefs.Count };
        foreach (var (op, node) in chain)
        {
            var a = DlgArgs(node);
            int Const(string name, int dflt) => a.TryGetValue(name, out var x) ? InModel(x, () => ConstSlot(x)) : dflt;
            switch (op)
            {
                case "dlg.new": d.Title = a; break;
                case "dlg.text": d.Body.Add(a); break;
                case "dlg.columns": d.Columns = Const("n", 2); if (d.Columns < 1) throw new UnsupportedException(node, "Columns must be 1 or more."); break;
                case "dlg.button": d.Buttons.Add(new DlgButton { Args = a }); break;
                default:
                {
                    string k = InModel(a["key"], () => ConstStr(a["key"]));
                    if (!Regex.IsMatch(k, "^[A-Za-z_][A-Za-z0-9_]*$")) throw new UnsupportedException(a["key"], $"'{k}' cannot be a key: use a name such as \"volume\" (the handler's parameter has the same name).");
                    if (d.Inputs.Any(i => i.Key == k)) throw new UnsupportedException(a["key"], $"The dialog has two inputs named '{k}'.");
                    var i = new DlgInput { Key = k, Type = op switch { "dlg.toggle" => DlgIn.Toggle, "dlg.slider" => DlgIn.Slider, "dlg.choice" => DlgIn.Choice, _ => DlgIn.Text }, Args = a, At = node, Digits = 1 };
                    if (i.Type == DlgIn.Slider)
                    {
                        (i.Min, i.Max, i.Step) = (Const("min", 0), Const("max", 0), Const("step", 1));
                        if (i.Min >= i.Max || i.Step < 1) throw new UnsupportedException(node, "A Slider needs min < max and a step of at least 1.");
                        if (Math.Max(Math.Abs((long)i.Min), Math.Abs((long)i.Max)) > 1 << 24) throw new UnsupportedException(node, "A Slider can go up to ±16777216 (the game calculates it with 32-bit floats).");
                        i.Digits = i.Min >= 0 && DigitsOf(i.Min) == DigitsOf(i.Max) ? DigitsOf(i.Max) : 0;
                    }
                    if (i.Type == DlgIn.Choice)
                    {
                        i.Options = DlgOptions(a["options"]);
                        i.Max = i.Options.Count - 1;
                        i.Digits = DigitsOf(i.Max);
                    }
                    d.Text |= i.Type == DlgIn.Text;
                    d.Inputs.Add(i);
                    break;
                }
            }
        }
        int n = 0;
        foreach (var b in d.Buttons) if (b.Args.ContainsKey("onClick")) b.Number = ++n;
        d.ButtonDigits = DigitsOf(n);
        if (n > 0 && !d.Text) CheckDialogSize(d, chain[^1].node);
        if (d.Text && !dlgWarned)
        {
            dlgWarned = true;
            var at = d.Inputs.First(i => i.Type == DlgIn.Text).Args["key"].GetLocation().GetLineSpan();
            Warnings.Add(new Diag(at.Path, at.StartLinePosition.Line + 1, at.StartLinePosition.Character + 1,
                "A dialog with an Input (text) works for operators only, and the game asks them to confirm: a player without permissions can send nothing but one number. Toggle, Slider and Choice work for everyone.", true));
        }
        dlgDefs.Add(d);
        if (shared != null) dlgShared[shared] = d;   // before the handlers: one of them may show this dialog again
        foreach (var b in d.Buttons)
            if (b.Number > 0) b.Run = DlgHandler(d, b.Args["onClick"]);
        return d;
    }

    T InModel<T>(SyntaxNode node, Func<T> f) { T r = default!; WithModel(node, null, () => r = f()); return r; }

    List<ExpressionSyntax> DlgOptions(ExpressionSyntax e)
    {
        var (_, items) = ArrayInit(e);
        if (items == null) throw new UnsupportedException(e, "Write the options here: [\"Easy\", \"Normal\", \"Hard\"].");
        if (items.Count == 0) throw new UnsupportedException(e, "A Choice needs at least one option.");
        return items.ToList();
    }

    void CheckDialogSize(DlgDef d, SyntaxNode at)
    {
        var free = d.Inputs.Where(i => i.Digits == 0).ToList();
        if (free.Count > 1)
            throw new UnsupportedException(free[1].Args["key"], $"The Sliders '{free[0].Key}' and '{free[1].Key}' cannot be in one dialog: a button sends all values as the digits of one number, and only one of them may have a varying number of digits. " +
                "Give one a range with a fixed number of digits (10 to 99), or use a Choice.");
        double top = free.Count == 1 ? Math.Max(Math.Abs(free[0].Min), Math.Abs(free[0].Max)) : 0;
        foreach (var i in d.Inputs.Where(i => i.Digits > 0)) top = top * Math.Pow(10, i.Digits) + i.Max;
        top = top * Math.Pow(10, d.ButtonDigits) + d.Buttons.Count;
        if (top > int.MaxValue)
            throw new UnsupportedException(at, "This dialog has too many inputs: a button sends all values as the digits of one 32-bit number (about 9 digits: 1 per Toggle and per Choice of up to 10 options, 2–3 for a Slider to 100). Split it into two dialogs.");
    }

    // ================================================================ handlers
    /// The command that runs a button's handler as the player, once the values are unpacked.
    string DlgHandler(DlgDef d, ExpressionSyntax e)
    {
        string Keys() => d.Inputs.Count == 0 ? "it has no inputs" : "its inputs are " + string.Join(", ", d.Inputs.Select(i => i.Key));
        DlgInput Find(IParameterSymbol p) => d.Inputs.FirstOrDefault(i => i.Key == p.Name)
            ?? throw new UnsupportedException(e, $"The parameter '{p.Name}' matches no input of the dialog ({Keys()}).");
        void CheckType(DlgInput i, IParameterSymbol p)
        {
            var k = Kind(p.Type);
            if (!(i.Type switch { DlgIn.Text => k == VK.NStr, DlgIn.Toggle => k is VK.Bool or VK.Int, _ => k == VK.Int }))
                throw new UnsupportedException(e, $"'{p.Name}' must be {i.Type switch { DlgIn.Text => "an NString", DlgIn.Toggle => "a bool", DlgIn.Slider => "an int", _ => "an int or an enum" }} (the value of a {(i.Type == DlgIn.Text ? "text Input" : i.Type)}).");
        }
        return InModel(e, () =>
        {
            if (e is LambdaExpressionSyntax lam)
            {
                CheckDialogLambda(lam);
                foreach (var p in ((IMethodSymbol)cur.Model.GetSymbolInfo(lam).Symbol!).Parameters)
                {
                    if (ClassOf(p.Type)?.IsPlayer == true) continue;
                    var i = Find(p);
                    CheckType(i, p);
                    cur.Locals[p] = i.Type == DlgIn.Text ? new NStrVar($"dlg.in.{i.Key}") : new ScoreVar(DlgVal(d, i.Key), Kind(p.Type));
                }
                string cmd = ActionCommand(lam, true);
                return cmd.Contains("$(") ? $"function {NewSub("dlg", new List<string> { cmd })}" : cmd;
            }
            var info = cur.Model.GetSymbolInfo(e);
            if ((info.Symbol ?? info.CandidateSymbols.FirstOrDefault()) is not IMethodSymbol m || !fns.TryGetValue(m.OriginalDefinition, out var fn) || !m.IsStatic)
                throw new UnsupportedException(e, "A button needs a lambda or a static method declared in MC# code.");
            var cmds = new List<string>();
            foreach (var p in fn.Sym.Parameters)
            {
                if (fn.Params[p] is RefVar r && ClassOf(p.Type)?.IsPlayer == true) { cmds.Add($"tag @a remove {r.Tag}"); cmds.Add($"tag @s add {r.Tag}"); continue; }
                var i = Find(p);
                CheckType(i, p);
                cmds.Add(fn.Params[p] is NStrVar s ? $"data modify storage {Storage} {s.Path} set from storage {Storage} dlg.in.{i.Key}"
                    : $"scoreboard players operation {((ScoreVar)fn.Params[p]).Holder} = {DlgVal(d, i.Key)}");
            }
            cmds.Add($"function {fn.Path}");
            return cmds.Count == 1 ? cmds[0] : $"function {NewSub("dlg", cmds)}";
        });
    }

    /// A handler runs when a button is pressed, maybe long after the method that showed the dialog has run again.
    void CheckDialogLambda(LambdaExpressionSyntax lam)
    {
        foreach (var n in lam.DescendantNodes())
        {
            string? name = n is ThisExpressionSyntax or BaseExpressionSyntax ? "this" : null;
            if (n is SimpleNameSyntax id && cur.Model.GetSymbolInfo(id).Symbol is { } s)
            {
                if (s is IFieldSymbol or IPropertySymbol or IMethodSymbol { MethodKind: MethodKind.Ordinary } && !s.IsStatic
                    && !(id.Parent is MemberAccessExpressionSyntax ma && ma.Name == id) && id.Parent is not (AssignmentExpressionSyntax { Parent: InitializerExpressionSyntax } or MemberBindingExpressionSyntax or NameColonSyntax or NameEqualsSyntax))
                    name = "this";
                else if (s is ILocalSymbol or IParameterSymbol && !s.DeclaringSyntaxReferences.Any(r => r.SyntaxTree == lam.SyntaxTree && lam.Span.Contains(r.Span))
                    && cur.Locals.TryGetValue(s, out var v)
                    && v is ScoreVar or ArrVar or ObjVar or NStrVar or NArrVar or EntVar or RayVar || s is ILocalSymbol or IParameterSymbol && Moving(s))
                    name = s.Name;
            }
            if (name != null)
                throw new UnsupportedException(n, name == "this"
                    ? "The handler of a dialog button runs later, so it cannot use 'this' or its members. Use static variables."
                    : $"The handler of a dialog button runs later, so it cannot use the local variable '{name}'. Use a static variable, or for the player who pressed a Player parameter of the handler: (Player q) => …");
        }
        // a reference to an entity that was looked up, or a position that depends on one or on run-time numbers
        bool Moving(ISymbol s) => !s.DeclaringSyntaxReferences.Any(r => r.SyntaxTree == lam.SyntaxTree && lam.Span.Contains(r.Span)) && cur.Locals.TryGetValue(s, out var v)
            && (v is RefVar r2 && (r2.Tag != null || r2.Selector.StartsWith("@s")) || v is PosVar p && (p.Pos.Args.Length > 0 || p.Pos.Prefix.Contains("tag=mcs.") || p.Pos.Prefix.Contains("@s")));
    }

    // ================================================================ showing
    void ShowDialog(InvocationExpressionSyntax inv)
    {
        var recv = ((MemberAccessExpressionSyntax)inv.Expression).Expression;
        var d = DescribeDialog(recv);
        var margs = new List<(string, Operand, VK)>();

        string Num(Operand op, VK k)
        {
            if (op is ConstOp c) return FormatConst(c.Value, k);
            string n = $"n{margs.Count}";
            margs.Add((n, new ScoreOp(ToTemp(op)), k));
            return $"{DlgMacro}({n})";
        }
        // the text of a constant or interpolated string (numbers only: the game shows no scores or storage in a dialog)
        string Raw(ExpressionSyntax e)
        {
            e = Unparen(e);
            if (TryConstString(e) is string s) return s.Replace("$(", DlgClient + "(");
            if (e is not InterpolatedStringExpressionSyntax istr)
            {
                var ek = Kind(cur.Model.GetTypeInfo(e).Type);
                if (ek is VK.Int or VK.Fixed or VK.Double) return Num(EvalNum(e, ek), ek);
                throw new UnsupportedException(e, "Dialog texts are constant strings, or $\"…\" strings with numbers in them.");
            }
            var sb = new StringBuilder();
            foreach (var c in istr.Contents)
            {
                if (c is InterpolatedStringTextSyntax t) { sb.Append(Unbrace(t.TextToken.ValueText).Replace("$(", DlgClient + "(")); continue; }
                var x = ((InterpolationSyntax)c).Expression;
                if (TryConstString(x) is string cs) { sb.Append(cs.Replace("$(", DlgClient + "(")); continue; }
                var k = Kind(cur.Model.GetTypeInfo(x).Type);
                if (k is not (VK.Int or VK.Fixed or VK.Double)) throw new UnsupportedException(x, "A dialog text can contain constants and numbers (int, Milli, Q16): the game shows no other run-time values there.");
                sb.Append(Num(EvalNum(x, k), k));
            }
            return sb.ToString();
        }
        string Label(ExpressionSyntax e) => InModel(e, () =>
        {
            if (Kind(cur.Model.GetTypeInfo(e).Type) != VK.Text) return Json.Str(Raw(e));
            var tv = (TextVar)EvalLibObject(e, VK.Text);
            string body = string.Join(",", tv.Comps);
            if (Regex.IsMatch(body, "\"(score|nbt|selector)\":")) throw new UnsupportedException(e, "The game shows no scores, storage or selectors in a dialog: put the number into a $\"…\" string instead of a Text.");
            return StyledJson($"\"text\":\"\",\"extra\":[{body}]", tv, null).Replace("$(", DlgClient + "(");
        });
        int Width(Dictionary<string, ExpressionSyntax> a, int dflt) =>
            !a.TryGetValue("width", out var w) ? dflt : InModel(w, () => ConstSlot(w)) is var v && v is >= 1 and <= 1024 ? v : throw new UnsupportedException(w, "width must be 1 to 1024.");
        string Flag(Cond c) => c.Const is bool b ? (b ? "true" : "false") : Num(new ScoreOp(Materialize(c)), VK.Int) + "b";

        string InputJson(DlgInput i)
        {
            var a = i.Args;
            string head = $"{{\"key\":\"{i.Key}\",\"label\":{Label(a["label"])}";
            a.TryGetValue("initial", out var init);
            switch (i.Type)
            {
                case DlgIn.Toggle:
                    return $"{head},\"type\":\"minecraft:boolean\",\"initial\":{(init == null ? "false" : InModel(init, () => Flag(EvalCond(init))))},\"on_true\":\"1\",\"on_false\":\"0\"}}";
                case DlgIn.Slider:
                {
                    string start = init == null ? i.Min.ToString(CultureInfo.InvariantCulture) : InModel(init, () =>
                    {
                        var v = EvalNum(init, VK.Int);
                        if (v is ConstOp c)
                            return c.Value >= i.Min && c.Value <= i.Max ? c.Value.ToString(CultureInfo.InvariantCulture) : throw new UnsupportedException(init, $"The initial value {c.Value} is outside of {i.Min} to {i.Max}.");
                        string t = ToTemp(v);   // the game refuses a dialog whose start value is out of range
                        Emit($"scoreboard players operation {t} > {ConstHolder(i.Min)}");
                        Emit($"scoreboard players operation {t} < {ConstHolder(i.Max)}");
                        return Num(new ScoreOp(t), VK.Int);
                    });
                    return $"{head},\"type\":\"minecraft:number_range\",\"start\":{i.Min},\"end\":{i.Max},\"step\":{i.Step},\"initial\":{start},\"width\":{Width(a, 200)}}}";
                }
                case DlgIn.Choice:
                {
                    Operand sel = init == null ? new ConstOp(0) : InModel(init, () => EvalNum(init, VK.Int));
                    if (sel is ConstOp sc && (sc.Value < 0 || sc.Value > i.Max)) throw new UnsupportedException(init!, $"There is no option {sc.Value} (0 to {i.Max}).");
                    if (sel is not ConstOp) sel = new ScoreOp(ToTemp(sel));
                    // padded with zeros: every option takes the same number of digits
                    string Id(int n) => d.Text ? n.ToString(CultureInfo.InvariantCulture) : n.ToString(CultureInfo.InvariantCulture).PadLeft(i.Digits, '0');
                    var opts = i.Options.Select((o, n) =>
                    {
                        string on = sel is ConstOp c ? (c.Value == n ? "true" : "false") : Flag(Cond.Of($"if score {((ScoreOp)sel).Holder} matches {n}"));
                        return $"{{\"id\":\"{Id(n)}\",\"display\":{Label(o)},\"initial\":{on}}}";
                    }).ToList();
                    return $"{head},\"type\":\"minecraft:single_option\",\"width\":{Width(a, 200)},\"options\":[{string.Join(",", opts)}]}}";
                }
                default:
                {
                    int Int(string name, int dflt, int max) => !a.TryGetValue(name, out var x) ? dflt : InModel(x, () => ConstSlot(x)) is var v && v >= 1 && v <= max ? v : throw new UnsupportedException(x, $"{name} must be 1 to {max}.");
                    int lines = Int("lines", 1, 20), max = Int("maxLength", 32, 1000);
                    string text = init == null ? "" : InModel(init, () => Raw(init));
                    if (text.Length > max && !text.Contains(DlgMacro)) throw new UnsupportedException(init!, $"The initial text is longer than maxLength ({max}).");
                    string multi = lines > 1 ? $",\"multiline\":{{\"max_lines\":{lines},\"height\":{Math.Min(512, 12 * lines + 8)}}}" : "";
                    return $"{head},\"type\":\"minecraft:text\",\"initial\":{Json.Str(text)},\"max_length\":{max},\"width\":{Width(a, 200)}{multi}}}";
                }
            }
        }
        string ButtonJson(DlgButton b)
        {
            string s = $"{{\"label\":{Label(b.Args["label"])},\"width\":{Width(b.Args, 150)}";
            if (b.Args.TryGetValue("hover", out var hv)) s += $",\"tooltip\":{Label(hv)}";
            if (b.Number > 0)
            {
                string cmd = DlgCommand(d, b);   // the game refuses a template without placeholders
                s += cmd.Contains(DlgClient) ? $",\"action\":{{\"type\":\"minecraft:dynamic/run_command\",\"template\":{Json.Str(cmd)}}}"
                    : $",\"action\":{{\"type\":\"minecraft:run_command\",\"command\":{Json.Str(cmd)}}}";
            }
            return s + "}";
        }

        var json = new StringBuilder($"{{\"type\":\"minecraft:{(d.Buttons.Count == 0 ? "notice" : "multi_action")}\",\"title\":{Label(d.Title["title"])}");
        json.Append(",\"pause\":false,\"after_action\":\"close\"");
        if (d.Body.Count > 0)
            json.Append($",\"body\":[{string.Join(",", d.Body.Select(b => $"{{\"type\":\"minecraft:plain_message\",\"contents\":{Label(b["text"])},\"width\":{Width(b, 200)}}}"))}]");
        if (d.Inputs.Count > 0) json.Append($",\"inputs\":[{string.Join(",", d.Inputs.Select(InputJson))}]");
        if (d.Buttons.Count > 0) json.Append($",\"columns\":{d.Columns},\"actions\":[{string.Join(",", d.Buttons.Select(ButtonJson))}]");
        json.Append('}');

        string target = GetRef(inv.ArgumentList.Arguments[0].Expression).Selector;
        if (d.Calls && !d.Text)
        {
            Emit($"scoreboard players set {target} {DlgObj(d)} 0");
            Emit($"scoreboard players enable {target} {DlgObj(d)}");
        }
        void Send(string to)
        {
            string cmd = $"dialog show {to} {json}";
            if (margs.Count == 0) { Emit(cmd.Replace(DlgClient, '$')); return; }
            // '$(volume)' is for the client, but a macro line replaces every '$(…)': its '$' becomes an argument itself
            if (cmd.Contains(DlgClient)) Emit($"data modify storage {Storage} arg.dd set value \"$\"");
            cur.Sink.AddRange(MacroCmd(cmd.Replace(DlgClient.ToString(), "$(dd)").Replace(DlgMacro, '$'), inv, margs.ToArray(), true));
        }
        if (d.Calls && d.Text)
        {
            // the command cannot tell who ran it: every player gets a dialog with their own number in it
            IaNeedPid();
            margs.Add(("pid", new ScoreOp($"@s {IaPidObj}"), VK.Int));
            var each = Capture(() => { Emit($"execute unless score @s {IaPidObj} matches 1.. run function {IaFn("newpid")}"); Send("@s"); });
            Emit($"execute as {target} run function {NewSub("dlg", each)}");
        }
        else Send(target);
    }

    /// The command a button runs; $(key) is filled in by the client.
    string DlgCommand(DlgDef d, DlgButton b)
    {
        string In(DlgInput i) => $"{DlgClient}({i.Key})";
        if (d.Text)
            return $"data modify storage {Storage} dlg.q append value {{d:{d.Index},b:{b.Number},p:{DlgMacro}(pid),v:{{{string.Join(",", d.Inputs.Select(i => i.Type == DlgIn.Text ? $"{i.Key}:\"{In(i)}\"" : $"{i.Key}:{In(i)}"))}}}}}";
        return $"trigger {DlgObj(d)} set {string.Concat(d.Inputs.Where(i => i.Digits == 0).Select(In))}{string.Concat(d.Inputs.Where(i => i.Digits > 0).Select(In))}{b.Number.ToString(CultureInfo.InvariantCulture).PadLeft(d.ButtonDigits, '0')}";
    }

    // ================================================================ receiving
    void FinishDialogs(List<string> load)
    {
        var used = dlgDefs.Where(d => d.Calls).ToList();
        if (used.Count == 0) return;
        var tick = new List<string>();
        string btn = H("$__dlg.button"), v = H("$__dlg.value"), neg = H("$__dlg.neg");
        foreach (var d in used)
        {
            var run = new List<string>();
            foreach (var i in d.Inputs.Where(i => i.Type != DlgIn.Text))   // typed by hand, or by an old dialog: not what this one can send
                run.Add($"execute unless score {DlgVal(d, i.Key)} matches {i.Min}..{i.Max} run return 0");
            foreach (var b in d.Buttons.Where(b => b.Number > 0))
                run.Add($"execute if score {btn} matches {b.Number} run return run {b.Run}");
            if (d.Text)
            {
                pack.Functions[DlgFn($"d{d.Index}")] = d.Inputs.Where(i => i.Type != DlgIn.Text)
                    .Select(i => $"execute store result score {DlgVal(d, i.Key)} run data get storage {Storage} dlg.in.{i.Key}")
                    .Concat(run).ToList();
                continue;
            }
            load.Add($"scoreboard objectives add {DlgObj(d)} trigger");
            var free = d.Inputs.FirstOrDefault(i => i.Digits == 0);
            var f = new List<string> { $"scoreboard players operation {v} = @s {DlgObj(d)}", $"scoreboard players set @s {DlgObj(d)} 0" };
            if (free is { Min: < 0 })
            {
                f.Add($"execute store success score {neg} if score {v} matches ..-1");
                f.Add($"execute if score {neg} matches 1 run scoreboard players operation {v} *= {ConstHolder(-1)}");
            }
            void Take(string into, int digits)
            {
                string p = ConstHolder((int)Math.Pow(10, digits));
                f.Add($"scoreboard players operation {into} = {v}");
                f.Add($"scoreboard players operation {into} %= {p}");
                f.Add($"scoreboard players operation {v} /= {p}");
            }
            Take(btn, d.ButtonDigits);
            foreach (var i in d.Inputs.Where(i => i.Digits > 0).Reverse()) Take(DlgVal(d, i.Key), i.Digits);
            if (free == null) f.Add($"execute unless score {v} matches 0 run return 0");
            else
            {
                f.Add($"scoreboard players operation {DlgVal(d, free.Key)} = {v}");
                if (free.Min < 0) f.Add($"execute if score {neg} matches 1 run scoreboard players operation {DlgVal(d, free.Key)} *= {ConstHolder(-1)}");
            }
            pack.Functions[DlgFn($"d{d.Index}")] = f.Concat(run).ToList();
            tick.Add($"execute as @a[scores={{{DlgObj(d)}=..-1}}] at @s run function {DlgFn($"d{d.Index}")}");
            tick.Add($"execute as @a[scores={{{DlgObj(d)}=1..}}] at @s run function {DlgFn($"d{d.Index}")}");
        }
        if (used.Any(d => d.Text))
        {
            string who = H("$__dlg.who"), which = H("$__dlg.which"), q = $"storage {Storage} dlg.q[0]";
            tick.Add($"execute if data {q} run function {DlgFn("next")}");
            pack.Functions[DlgFn("next")] = new()
            {
                $"data remove storage {Storage} dlg.in",
                $"data modify storage {Storage} dlg.in set from {q}.v",
                $"execute store result score {who} run data get {q}.p",
                $"execute store result score {which} run data get {q}.d",
                $"execute store result score {btn} run data get {q}.b",
                $"data remove {q}",
                $"execute as @a if score @s {IaPidObj} = {who} at @s run function {DlgFn("text")}",
                $"execute if data {q} run function {DlgFn("next")}",
            };
            pack.Functions[DlgFn("text")] = used.Where(d => d.Text).Select(d => $"execute if score {which} matches {d.Index} run return run function {DlgFn($"d{d.Index}")}").ToList();
        }
        pack.Functions[DlgFn("tick")] = tick;
        pack.TickTag.Add(DlgFn("tick"));
    }
}
