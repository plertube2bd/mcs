using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Mcs.Compiler;

/// A writable array (int[] / bool[] / float[] / double[]) with a compile-time length.
/// Element i is the score holder "<Base>[i]". Array variables are references: `b = a` makes b the same array.
sealed class ArrVar(string baseName, int length, VK elem) : Var
{
    public string Base = baseName;   // e.g. $static.grid, $main.a
    public int Length = length;
    public VK Elem = elem;
    public int TreeId = -1;          // runtime-index lookup functions, created on first use
}

/// Writable arrays. Constant indexes are plain score accesses; runtime indexes go through a per-array binary
/// dispatch tree (`execute if score $__arr.i matches …`, works on every version) or, for long arrays on versions
/// with function macros, through one macro call.
/// Out-of-range runtime reads give 0 and writes are ignored (Minecraft cannot throw).
public sealed partial class Codegen
{
    const int MaxArrayLength = 16384, ArrLeaf = 8;
    /// Longer arrays are indexed through a function macro (1.20.2+): `$function …/g/$(i)` picks one of one function
    /// per element. A dispatch tree this deep costs more than instantiating the macro.
    const int ArrMacroAbove = 32;
    readonly Dictionary<IFieldSymbol, ArrVar> arrFields = new(SymbolEqualityComparer.Default);
    int arrTreeCounter;

    string ArrI => H("$__arr.i");
    string ArrV => H("$__arr.v");

    string ElemHolder(ArrVar a, int i, SyntaxNode at) => i >= 0 && i < a.Length
        ? H($"{a.Base}[{i}]")
        : throw new UnsupportedException(at, $"Index {i} is out of range (length {a.Length}).");

    static VK ElemKind(ITypeSymbol t) => Kind(((IArrayTypeSymbol)t).ElementType);

    /// The writable array an expression refers to (variable, static field or [Inline] parameter), or null.
    ArrVar? ArrOf(ExpressionSyntax e)
    {
        if (e is ParenthesizedExpressionSyntax p) return ArrOf(p.Expression);
        var sym = cur.Model.GetSymbolInfo(e).Symbol;
        if (sym == null) return null;
        if (cur.Locals.TryGetValue(sym, out var v)) return v as ArrVar;
        if (sym is IFieldSymbol { IsStatic: false, Type: IArrayTypeSymbol } of && IsUserClass(of.ContainingType)) return ObjField(e, of) as ArrVar;
        return sym is IFieldSymbol f && arrFields.TryGetValue(f, out var a) ? a : null;
    }

    ArrVar GetArr(ExpressionSyntax e) => ArrOf(e) ?? throw new UnsupportedException(e, ArrayOf(Unparen(e)) is IFieldSymbol t
        ? $"{t.Name} is a compile-time table (static readonly): it has no scores to pass on. Remove 'readonly' to use it as an array."
        : "Expected an array variable.");

    // ---------------------------------------------------------------- array parameters
    // A method with array parameters is compiled once per combination of arrays it is called with: inside the copy the
    // parameter simply is the caller's array. Nothing is copied, writes reach the caller (like in C#), and constant
    // indexes and Length stay compile-time.
    readonly Dictionary<IMethodSymbol, BaseMethodDeclarationSyntax> arrayFns = new(SymbolEqualityComparer.Default);
    readonly Dictionary<IMethodSymbol, List<(INamedTypeSymbol? type, string arrays, FnInfo fn)>> arrayInstances = new(SymbolEqualityComparer.Default);
    readonly Dictionary<InvocationExpressionSyntax, FnInfo> arrayCalls = new();   // the copy a call ran last (for its result)
    const int MaxArrayInstances = 256;

    static bool TakesArrays(IMethodSymbol m) => m.Parameters.Any(p => p.Type is IArrayTypeSymbol);

    /// Methods with array parameters are not functions of their own: nothing but a call can run them.
    void RegisterArrayFn(IMethodSymbol sym, MethodDeclarationSyntax md)
    {
        foreach (var p in sym.Parameters)
            if (p.Type is IArrayTypeSymbol at && at.ElementType is not ITypeParameterSymbol && Kind(at) != VK.Array)
                throw new UnsupportedException(md, $"Unsupported array type: {at} {p.Name}. Array parameters hold int, bool, Milli or Q16 (NArray<NString> for runtime strings).");
        if (HasAttr(sym, "TickAttribute") || HasAttr(sym, "LoadAttribute") || IsEventMethod(sym))
            throw new UnsupportedException(md, $"{sym.Name} is run by Minecraft, so it cannot take an array.");
        arrayFns[sym] = md;
    }

    /// The fields that lead from an object to an array it holds (b, b.inner.xs → [inner, xs]), or null.
    static List<string>? PathTo(ObjVar o, ArrVar a)
    {
        foreach (var (name, v) in o.Fields)
        {
            if (v is ArrVar x && x.Base == a.Base) return [name];
            if (v is ObjVar inner && PathTo(inner, a) is { } rest) return [name, .. rest];
        }
        return null;
    }

    /// The copy of a method for the arrays in this call. made: the commands that fill arrays created in the argument list
    /// (by argument), to be run when their turn comes.
    FnInfo ArrayFn(IMethodSymbol m, INamedTypeSymbol? type, SeparatedSyntaxList<ArgumentSyntax> args, SyntaxNode at, ObjVar? recv, out Dictionary<int, List<string>> made)
    {
        made = new();
        var c = ConcreteMethod(m);
        if (c.OriginalDefinition.DeclaringSyntaxReferences.FirstOrDefault()?.GetSyntax() is not BaseMethodDeclarationSyntax decl)
            throw new UnsupportedException(at, $"'{m.Name}' cannot be used in MC#.");
        if (type != null && SymbolEqualityComparer.Default.Equals(c.ContainingType, type)) type = null;
        var bound = new Dictionary<string, ArrVar>();
        var inside = new Dictionary<string, (string owner, List<string> path)>();
        foreach (var p in c.Parameters)
        {
            if (p.Type is not IArrayTypeSymbol pt) continue;
            if (Kind(pt) != VK.Array) throw new UnsupportedException(at, $"Unsupported array type: {pt} {p.Name}. Array parameters hold int, bool, Milli or Q16.");
            var given = Enumerable.Range(0, args.Count).Where(i => ParamOf(m, args, i).Name == p.Name).Select(i => args[i].Expression).ToList();
            if (given.Count == 0 && !p.IsParams) throw new UnsupportedException(at, $"{m.Name}: the array {p.Name} needs a value.");
            ArrVar a = null!;
            var cmds = Capture(() => a = p.IsParams && !(given.Count == 1 && (cur.Model.GetTypeInfo(given[0]).Type is IArrayTypeSymbol || given[0] is CollectionExpressionSyntax))
                ? NewArray(p.Name, given, ElemKind(pt), at)
                : ArrayValue(Unparen(given[0]), p.Name, ElemKind(pt)));
            if (cmds.Count > 0) made[Enumerable.Range(0, args.Count).First(i => ParamOf(m, args, i).Name == p.Name)] = cmds;
            // the callee's copy works on this very array, but the calls in between would overwrite an array of this method
            if (IsRecursiveCall(m.OriginalDefinition) && (a.Base.StartsWith($"${cur.Info.Prefix}.", StringComparison.Ordinal) || a.Base.StartsWith($"${cur.Info.Prefix}#", StringComparison.Ordinal)))
                throw new UnsupportedException(at, "A recursive call can pass on a static array or an array parameter, but not an array created in this method (every level would need its own copy). Use a static array.");
            // An array of an object that is passed too: the callee works on a copy of that object and writes it back, so
            // the parameter has to be the array in the callee's copy.
            if (recv != null && PathTo(recv, a) is { } rp) inside[p.Name] = ("this", rp);
            else
                for (int i = 0; i < args.Count && !inside.ContainsKey(p.Name); i++)
                    if (Unparen(args[i].Expression) is IdentifierNameSyntax or MemberAccessExpressionSyntax or ThisExpressionSyntax
                        && Kind(SubstType(ParamOf(m, args, i).Type)) == VK.Obj && PathTo(GetObj(args[i].Expression), a) is { } op)
                        inside[p.Name] = (ParamOf(m, args, i).Name, op);
            bound[p.Name] = inside.TryGetValue(p.Name, out var own) ? new ArrVar($"${own.owner}.{string.Join(".", own.path)}", a.Length, a.Elem) : a;
        }
        string key = string.Join("|", bound.Values.Select(a => a.Base));
        if (!arrayInstances.TryGetValue(c, out var list)) arrayInstances[c] = list = new();
        foreach (var x in list)
            if (x.arrays == key && SymbolEqualityComparer.Default.Equals(x.type, type)) return x.fn;
        if (IsTemplate(c.OriginalDefinition) && decl.DescendantNodes().OfType<InvocationExpressionSyntax>()
                .Any(i => SymbolEqualityComparer.Default.Equals((comp.GetSemanticModel(decl.SyntaxTree).GetSymbolInfo(i).Symbol as IMethodSymbol)?.OriginalDefinition, c.OriginalDefinition)))
            throw new UnsupportedException(decl, $"Recursive generic methods are not supported ({c.Name}).");
        if (list.Count >= MaxArrayInstances) throw new UnsupportedException(at, $"{m.Name} is called with more than {MaxArrayInstances} different arrays; it is compiled once for each. Use an NArray<T> instead.");
        var fn = MakeFn(c, decl, type, bound);
        foreach (var (name, (owner, path)) in inside)
        {
            Var v = owner == "this" ? fn.ThisObj! : fn.Params.First(x => x.Key.Name == owner).Value;
            foreach (var f in path) v = ((ObjVar)v).Fields[f];
            fn.Params[fn.Params.Keys.First(x => x.Name == name)] = v;
            if (owner == "this") mutatesThis[fn] = true;
        }
        list.Add((type, key, fn));
        pendingFns.Enqueue(fn);
        return fn;
    }

    /// $static.grid → grid, $main.a → main_a: the part of a function name that tells which array it works on.
    static string ArrayKey(ArrVar a)
    {
        string s = a.Base.TrimStart('$');
        if (s.StartsWith("static.", StringComparison.Ordinal)) s = s[7..];
        return System.Text.RegularExpressions.Regex.Replace(s.ToLowerInvariant(), "[^a-z0-9]+", "_").Trim('_');
    }

    // ---------------------------------------------------------------- creation
    /// Elements of an array initializer, or the size of `new T[n]`.
    static (ExpressionSyntax? size, IReadOnlyList<ExpressionSyntax>? items) ArrayInit(ExpressionSyntax init) => init switch
    {
        ArrayCreationExpressionSyntax { Initializer: { } ini } => (null, ini.Expressions),
        ArrayCreationExpressionSyntax ac when ac.Type.RankSpecifiers.Count == 1 && ac.Type.RankSpecifiers[0].Sizes.Count == 1
            && ac.Type.RankSpecifiers[0].Sizes[0] is not OmittedArraySizeExpressionSyntax => (ac.Type.RankSpecifiers[0].Sizes[0], null),
        ImplicitArrayCreationExpressionSyntax iac => (null, iac.Initializer.Expressions),
        InitializerExpressionSyntax ie => (null, ie.Expressions),
        CollectionExpressionSyntax ce when ce.Elements.All(x => x is ExpressionElementSyntax) => (null, ce.Elements.Cast<ExpressionElementSyntax>().Select(x => x.Expression).ToList()),
        _ => (null, null),
    };

    static int CheckLength(int n, SyntaxNode at) => n is >= 0 and <= MaxArrayLength ? n
        : throw new UnsupportedException(at, $"Array length must be 0..{MaxArrayLength} (got {n}).");

    void DeclareArrayField(SemanticModel model, IFieldSymbol f, VariableDeclaratorSyntax v)
    {
        var elem = ElemKind(f.Type);
        var init = v.Initializer?.Value;
        var (size, items) = init == null ? (null, null) : ArrayInit(init);
        string cls = StaticPrefix(f);
        try
        {
            if (size == null && items == null)
                throw new UnsupportedException(v, $"Static arrays need a size or elements: static {f.Type} {f.Name} = new {f.Type.ToDisplayString().TrimEnd('[', ']')}[10]; (or {{ 1, 2, 3 }}).");
            int n = size != null
                ? CheckLength(model.GetConstantValue(size).Value is int c ? c : throw new UnsupportedException(size, "The array length must be a compile-time constant."), size)
                : CheckLength(items!.Count, init!);
            var a = new ArrVar($"$static.{cls}{f.Name}", n, elem);
            arrFields[f] = a;
            // Like other static fields: initialized once, kept across reloads
            for (int i = 0; i < n; i++)
            {
                int val = 0;
                if (items != null)
                {
                    var cv = model.GetConstantValue(items[i]);
                    if (!cv.HasValue) throw new UnsupportedException(items[i], "Static array elements must be compile-time constants.");
                    val = ScaleConstExpr(model, items[i], cv.Value, elem);
                }
                staticInits.Add((new ScoreVar(H($"{a.Base}[{i}]"), elem), val));
            }
        }
        catch (UnsupportedException e) { Error(e.Node, e.Message); }
    }

    /// `new T[n]` / `{ … }` → a new array (elements set now); any other array expression → the same array (reference).
    ArrVar ArrayValue(ExpressionSyntax init, string name, VK elem)
    {
        var (size, items) = ArrayInit(init);
        if (size == null && items == null) return GetArr(init);
        int n = size != null
            ? CheckLength(EvalNum(size, VK.Int) is ConstOp c ? c.Value : throw new UnsupportedException(size, "The array length must be a compile-time constant."), size)
            : CheckLength(items!.Count, init);
        if (items != null) return NewArray(name, items, elem, init);
        var a = new ArrVar(BaseOf(UniqueHolder(name)), n, elem);
        for (int i = 0; i < n; i++) Emit($"scoreboard players set {ElemHolder(a, i, init)} 0");
        return a;
    }

    ArrVar NewArray(string name, IReadOnlyList<ExpressionSyntax> items, VK elem, SyntaxNode at)
    {
        var a = new ArrVar(BaseOf(UniqueHolder(name)), CheckLength(items.Count, at), elem);
        for (int i = 0; i < items.Count; i++) AssignHolder(new ScoreVar(ElemHolder(a, i, at), elem), items[i]);
        return a;
    }

    // ---------------------------------------------------------------- element access
    /// For a[i] on a writable array: the array and the index (a constant, or a temp holding it — evaluated once).
    (ArrVar arr, Operand idx)? ElemTarget(ExpressionSyntax e)
    {
        if (e is not ElementAccessExpressionSyntax ea || ArrOf(ea.Expression) is not ArrVar a) return null;
        if (ea.ArgumentList.Arguments.Count != 1) throw new UnsupportedException(ea, "Only one-dimensional arrays are supported.");
        var idx = EvalNum(ea.ArgumentList.Arguments[0].Expression, VK.Int);
        if (idx is ConstOp c) { ElemHolder(a, c.Value, ea); return (a, c); }
        return (a, new ScoreOp(ToTemp(idx)));
    }

    bool UseArrayMacro(ArrVar a) => opts.Optimize && prof.Macros && a.Length > ArrMacroAbove;

    /// The command that runs the element function of a long array for the index in `index` (in range only).
    string ArrayMacroCall(ArrVar a, string op, string index)
    {
        Emit($"execute store result storage {Storage} arr.i int 1 run scoreboard players get {index}");
        return $"execute if score {index} matches 0..{a.Length - 1} run function {ns}:__arr/a{a.TreeId}/{op}_m with storage {Storage} arr";
    }

    void EnsureTrees(ArrVar a)
    {
        if (a.TreeId >= 0) return;
        a.TreeId = arrTreeCounter++;
        string dir = $"{ns}:__arr/a{a.TreeId}";
        string Elem(int k) => H($"{a.Base}[{k}]");
        if (UseArrayMacro(a))
        {
            for (int k = 0; k < a.Length; k++)
            {
                pack.Functions[$"{dir}/g/{k}"] = new() { $"scoreboard players operation {ArrV} = {Elem(k)}" };
                pack.Functions[$"{dir}/s/{k}"] = new() { $"scoreboard players operation {Elem(k)} = {ArrV}" };
            }
            pack.Functions[$"{dir}/get_m"] = new() { $"$function {dir}/g/$(i)" };
            pack.Functions[$"{dir}/set_m"] = new() { $"$function {dir}/s/$(i)" };
            return;
        }
        void Node(string op, int lo, int hi)
        {
            var cmds = new List<string>();
            // stop at the branch that matched (return run: 1.20.3+)
            string run = opts.Optimize && prof.Format >= 26 ? "run return run" : "run";
            if (hi - lo < ArrLeaf)
                for (int k = lo; k <= hi; k++)
                    cmds.Add(op == "get"
                        ? $"execute if score {ArrI} matches {k} {run} scoreboard players operation {ArrV} = {Elem(k)}"
                        : $"execute if score {ArrI} matches {k} {run} scoreboard players operation {Elem(k)} = {ArrV}");
            else
            {
                int mid = (lo + hi) / 2;
                cmds.Add($"execute if score {ArrI} matches {lo}..{mid} {run} function {dir}/{op}_{lo}_{mid}");
                cmds.Add($"execute if score {ArrI} matches {mid + 1}..{hi} run function {dir}/{op}_{mid + 1}_{hi}");
                Node(op, lo, mid); Node(op, mid + 1, hi);
            }
            pack.Functions[$"{dir}/{op}_{lo}_{hi}"] = cmds;
        }
        if (a.Length == 0) { pack.Functions[$"{dir}/get_0_-1"] = new(); pack.Functions[$"{dir}/set_0_-1"] = new(); return; }
        Node("get", 0, a.Length - 1);
        Node("set", 0, a.Length - 1);
    }

    /// Reads a[idx] into a fresh temp.
    Operand ArrGet(ArrVar a, Operand idx, SyntaxNode at)
    {
        if (idx is ConstOp c) return new ScoreOp(ElemHolder(a, c.Value, at));
        EnsureTrees(a);
        Emit($"scoreboard players set {ArrV} 0");   // out of range → 0
        if (UseArrayMacro(a) && idx is ScoreOp g) Emit(ArrayMacroCall(a, "get", g.Holder));
        else
        {
            SetHolder(ArrI, idx);
            Emit($"function {ns}:__arr/a{a.TreeId}/get_0_{a.Length - 1}");
        }
        return new ScoreOp(ToTemp(new ScoreOp(ArrV)));
    }

    void ArrSet(ArrVar a, Operand idx, Operand value, SyntaxNode at)
    {
        if (idx is ConstOp c) { SetHolder(ElemHolder(a, c.Value, at), value); return; }
        EnsureTrees(a);
        SetHolder(ArrV, value);
        if (UseArrayMacro(a) && idx is ScoreOp s) Emit(ArrayMacroCall(a, "set", s.Holder));
        else
        {
            SetHolder(ArrI, idx);
            Emit($"function {ns}:__arr/a{a.TreeId}/set_0_{a.Length - 1}");
        }
    }

    static char? CompoundOp(AssignmentExpressionSyntax a) => a.Kind() switch
    {
        SyntaxKind.SimpleAssignmentExpression => null,
        SyntaxKind.AddAssignmentExpression => '+', SyntaxKind.SubtractAssignmentExpression => '-',
        SyntaxKind.MultiplyAssignmentExpression => '*', SyntaxKind.DivideAssignmentExpression => '/',
        SyntaxKind.ModuloAssignmentExpression => '%',
        _ => throw new UnsupportedException(a, $"Unsupported assignment operator: {a.OperatorToken.Text}"),
    };

    /// a[i] = v, a[i] += v, …  Returns the stored value.
    ScoreVar EmitElemAssign(AssignmentExpressionSyntax asg, ArrVar a, Operand idx)
    {
        char? op = CompoundOp(asg);
        if (idx is ConstOp c)
        {
            var sv = new ScoreVar(ElemHolder(a, c.Value, asg), a.Elem);
            if (op == null) { AssignHolder(sv, asg.Right); return sv; }
            string target = IsPure(asg.Right) ? sv.Holder : ToTemp(new ScoreOp(sv.Holder));   // a[0] += a[0]++: the old value counts
            ApplyOp(target, op.Value, EvalNum(asg.Right, a.Elem), a.Elem, HintFor(asg, asg.OperatorToken, op.Value, a.Elem, null, null));
            if (target != sv.Holder) SetHolder(sv.Holder, new ScoreOp(target));
            return sv;
        }
        ScoreVar t;
        if (op == null) { t = new ScoreVar(Temp(), a.Elem); AssignHolder(t, asg.Right); }
        else
        {
            t = new ScoreVar(((ScoreOp)ArrGet(a, idx, asg)).Holder, a.Elem);
            if (!IsPure(asg.Right)) t = new ScoreVar(ToTemp(new ScoreOp(t.Holder)), a.Elem);
            ApplyOp(t.Holder, op.Value, EvalNum(asg.Right, a.Elem), a.Elem, HintFor(asg, asg.OperatorToken, op.Value, a.Elem, null, null));
        }
        ArrSet(a, idx, new ScoreOp(t.Holder), asg);
        return t;
    }

    /// ++/-- on an element. Returns the new value (or the old one when wantOld).
    Operand ElemIncDec(ArrVar a, Operand idx, bool inc, bool wantOld, SyntaxNode at)
    {
        string cmd(string h) => $"scoreboard players {(inc ? "add" : "remove")} {h} {ScaleOf(a.Elem)}";
        if (idx is ConstOp c)
        {
            string h = ElemHolder(a, c.Value, at);
            string? old = wantOld ? ToTemp(new ScoreOp(h)) : null;
            Emit(cmd(h));
            return new ScoreOp(old ?? h);
        }
        string cur0 = ((ScoreOp)ArrGet(a, idx, at)).Holder;
        string? prev = wantOld ? ToTemp(new ScoreOp(cur0)) : null;
        Emit(cmd(cur0));
        ArrSet(a, idx, new ScoreOp(cur0), at);
        return new ScoreOp(prev ?? cur0);
    }

    // ---------------------------------------------------------------- foreach / printing
    void EmitArrayForEach(ForEachStatementSyntax fe, ArrVar a, ILocalSymbol loopSym)
    {
        string i = UniqueHolder(loopSym.Name + "#i");
        var lv = new ScoreVar(UniqueHolder(loopSym.Name), a.Elem);
        cur.Locals[loopSym] = lv;
        Emit($"scoreboard players set {i} 0");
        EmitLoop(body => cur.Sink.Add($"execute if score {i} matches ..{a.Length - 1} run function {body}"),
            () => { SetHolder(lv.Holder, ArrGet(a, new ScoreOp(i), fe)); EmitStmt(fe.Statement); },
            MayAbort(fe.Statement),
            () => Emit($"scoreboard players add {i} 1"));
    }

    /// Text components for every element, separated by sep.
    List<string> ArrayComps(ArrVar a, string sep, SyntaxNode at)
    {
        var comps = new List<string>();
        for (int k = 0; k < a.Length; k++)
        {
            if (k > 0 && sep.Length > 0) comps.Add(Text(sep));
            string h = ElemHolder(a, k, at);
            comps.AddRange(a.Elem switch
            {
                VK.Bool => BoolComps(Cond.Of($"if score {h} matches 1")),
                VK.Fixed or VK.Double => FixedComps(new ScoreOp(h), a.Elem),
                _ => new() { ScoreComp(h) },
            });
        }
        return comps;
    }
}
