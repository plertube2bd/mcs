using System.Globalization;
using System.Text;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Mcs.Compiler;

public enum VK { Int, Bool, Fixed, Double, Array, String, Entity, Position, Block, Ref, Button, Text, Gui, Item, Obj, NStr, NArr, Region, Team, Void, Unsupported }

public sealed record Diag(string File, int Line, int Col, string Message, bool Warning = false)
{
    public override string ToString() => $"{File}({Line},{Col}): {(Warning ? "warning" : "error")} MCS: {Message}";
}

/// Project-wide options (mcs.json / command line).
public enum RuntimeMode { Off, Optional, Required }
public sealed record CompileOptions(bool MinecraftDivision = true, RuntimeMode Runtime = RuntimeMode.Optional, bool Optimize = true, bool Testing = false);

sealed class UnsupportedException(SyntaxNode node, string message) : Exception(message)
{
    public SyntaxNode Node { get; } = node;
}

// ------------------------------------------------------------------ value model
abstract record Operand;
sealed record ConstOp(int Value) : Operand;
sealed record ScoreOp(string Holder) : Operand;

abstract class Var;
sealed class ScoreVar(string holder, VK kind) : Var { public string Holder = holder; public VK Kind = kind; }
sealed class StrVar(string? value) : Var { public string? Value = value; }
sealed class PosVar(Pos pos) : Var { public Pos Pos = pos; }
sealed class EntVar(string tag) : Var
{
    public string Tag = tag;
    public string? TypeId;              // minecraft:zombie; known only for entities created with new
    public bool Spawned;                // after a spawn, property writes are emitted directly
    public string? Selector;            // m.MountEntity: an existing entity (selector instead of the tag)
    public List<string> Deferred = new(); // pre-spawn property writes, applied after summon
}

/// Condition = a sequence of execute if/unless subcommands (AND), or a constant.
sealed record Cond(List<string> Parts, bool? Const)
{
    public static Cond Of(bool b) => new(new(), b);
    public static Cond Of(string part) => new(new() { part }, null);
}

sealed class FnInfo
{
    public required IMethodSymbol Sym;
    public required BaseMethodDeclarationSyntax Decl;
    public required string Prefix;   // main, foo.bar
    public required string Path;     // ns:main, ns:foo/bar
    public Dictionary<IParameterSymbol, Var> Params = new(SymbolEqualityComparer.Default);
    public required string Obj;
    public string Ret => $"${Prefix}#ret {Obj}";
    public string Ctl => $"${Prefix}#ctl {Obj}";
    public int Sites;                // recursive call sites emitted so far (frame save / restore pairs)
    public ObjVar? ThisObj;          // instance methods / constructors of plain classes: the `this` frame
    public Var? RetVal;              // class / NString / NArray return value
    public Dictionary<ITypeParameterSymbol, ITypeSymbol>? Subst;   // generic instance: type parameter → type
}

sealed class LoopCtx { public bool HasBreak, HasContinue, IsEntity, IsWait; }

sealed class FnCtx(FnInfo info, SemanticModel model)
{
    public FnInfo Info = info;
    public SemanticModel Model = model;
    public List<string> Sink = new();
    public Dictionary<ISymbol, Var> Locals = new(SymbolEqualityComparer.Default);
    public HashSet<string> UsedHolders = new();
    public Stack<LoopCtx> Loops = new();
    public int Temp, Sub;
    public bool UsesCtl;
    public bool WaitCtl;       // uses Wait() and may return early: continuation calls check the ctl flag
    public int Depth;          // execution depth (each entity foreach / Exec.Run changes @s)
    public RefVar? This;       // instance methods of entity classes
    public ObjVar? ThisObj;    // instance methods of plain classes
    // objects (entity / block / item): created where, consumed / disposed where (compile-time single-use rule)
    public Dictionary<Var, (int depth, string? flag)> Objects = new(ReferenceEqualityComparer.Instance);
    public Dictionary<Var, SyntaxNode> Consumed = new(ReferenceEqualityComparer.Instance);
    public Dictionary<Var, SyntaxNode> Disposed = new(ReferenceEqualityComparer.Instance);
    public List<string> EntryResets = new();
    public WaitFrame? Frame;    // Wait() here keeps @s (see Codegen.Waits.cs)

    public (Dictionary<Var, SyntaxNode>, Dictionary<Var, SyntaxNode>) SaveObjects() => (new(Consumed, ReferenceEqualityComparer.Instance), new(Disposed, ReferenceEqualityComparer.Instance));
    public void RestoreObjects((Dictionary<Var, SyntaxNode> c, Dictionary<Var, SyntaxNode> d) s) { Consumed = new(s.c, ReferenceEqualityComparer.Instance); Disposed = new(s.d, ReferenceEqualityComparer.Instance); }
    /// After two branches: an object is "used" if either branch used it.
    public void MergeObjects((Dictionary<Var, SyntaxNode> c, Dictionary<Var, SyntaxNode> d) other)
    {
        foreach (var (k, v) in other.c) Consumed.TryAdd(k, v);
        foreach (var (k, v) in other.d) Disposed.TryAdd(k, v);
    }
}

// ------------------------------------------------------------------ code generator
public sealed partial class Codegen
{
    const int Scale = 1000;    // float: fixed-point ×1000 (1/1000)
    const int DScale = 65536;  // double: Q15.16 fixed-point (1/65536)

    static bool IsFrac(VK k) => k is VK.Fixed or VK.Double;
    static int ScaleOf(VK k) => k switch { VK.Fixed => Scale, VK.Double => DScale, _ => 1 };
    /// Scale factor for "execute store result ... <scale>" (score → NBT value).
    static string InvScale(VK k) => k switch { VK.Fixed => "0.001", VK.Double => "0.0000152587890625", _ => "1" };
    /// Formats a scaled constant as a plain number ("1.5").
    /// A C# constant as a compile-time number of kind k, keeping its exact text for commands (0.15, not 0.1499939).
    static ConstVar ConstOf(object? v, VK k) => new(ScaleConst(v, k), k,
        IsFrac(k) && v is float or double ? ((IFormattable)v).ToString(null, CultureInfo.InvariantCulture) : null);

    /// The same for an expression. Only a literal (or a constant declared as one) keeps its text: 1f / 3f is the Milli 0.333, as on variables.
    ConstVar ConstOf(ExpressionSyntax e, object? v, VK k)
    {
        if (!IsFrac(k) || v is not (float or double) || !IsComputed(cur.Model, e)) return ConstOf(v, k);
        return new(ScaleConstExpr(cur.Model, e, v, k), k);
    }

    bool IsComputed(SemanticModel model, ExpressionSyntax e)
    {
        switch (e)
        {
            case ParenthesizedExpressionSyntax p: return IsComputed(model, p.Expression);
            case PrefixUnaryExpressionSyntax u: return IsComputed(model, u.Operand);
            case LiteralExpressionSyntax: return false;
            case IdentifierNameSyntax or MemberAccessExpressionSyntax:
                return model.GetSymbolInfo(e).Symbol?.DeclaringSyntaxReferences.FirstOrDefault()?.GetSyntax() is VariableDeclaratorSyntax { Initializer.Value: var init }
                    && IsComputed(comp.GetSemanticModel(init.SyntaxTree), init);
            default: return true;
        }
    }

    /// The text of a constant number in a string; null: not a Milli or Q16.
    string? FracText(ExpressionSyntax e, object? v) => v is float or double && Kind(cur.Model.GetTypeInfo(e).Type) is var k && IsFrac(k) ? ConstOf(e, v, k).Text : null;

    /// How a compile-time number is written into a command: integers as is, Milli / Q16 as decimals.
    internal static string FormatConst(int v, VK k) => k switch
    {
        VK.Bool => v != 0 ? "true" : "false",
        VK.Fixed or VK.Double => FmtScaled(v, k),
        _ => v.ToString(CultureInfo.InvariantCulture),
    };

    static string FmtScaled(int v, VK k) => k switch
    {
        VK.Fixed => (v / (double)Scale).ToString("0.###", CultureInfo.InvariantCulture),
        VK.Double => (v / (double)DScale).ToString("0.########", CultureInfo.InvariantCulture),
        _ => v.ToString(CultureInfo.InvariantCulture),
    };
    static long FloorDiv(long a, long b) => a / b - ((a % b != 0 && (a < 0) != (b < 0)) ? 1 : 0);

    readonly CSharpCompilation comp;
    readonly IReadOnlyList<SyntaxTree> userTrees;
    readonly string ns;
    readonly TargetProfile prof;
    readonly CompiledPack pack = new();
    public List<Diag> Diags { get; } = new();
    public List<Diag> Warnings { get; } = new();
    readonly CompileOptions opts;

    readonly Dictionary<IMethodSymbol, FnInfo> fns = new(SymbolEqualityComparer.Default);
    readonly Dictionary<IFieldSymbol, ScoreVar> statics = new(SymbolEqualityComparer.Default);
    readonly List<(ScoreVar v, int init)> staticInits = new();
    readonly SortedSet<int> consts = new();
    bool usesWorldSpawn;
    int storageCounter, macroCounter;
    FnCtx cur = null!;

    string Obj => $"mcs.{ns}";
    string Storage => $"{ns}:mcs";
    string WorldSpawnTag => $"mcs.{ns}.spawn";

    public Codegen(CSharpCompilation comp, IReadOnlyList<SyntaxTree> userTrees, string ns, TargetProfile prof, CompileOptions? opts = null)
    {
        this.comp = comp; this.userTrees = userTrees; this.ns = ns; iaNs = ns; this.prof = prof; this.opts = opts ?? new();
    }

    /// Run, with every failure as a diagnostic: null when there are errors.
    public CompiledPack? TryRun()
    {
        CompiledPack? p = null;
        try { p = Run(); }
        catch (UnsupportedException e) { Error(e.Node, e.Message); }
        catch (Exception e) when (e is not CompileException)
        {
            // after another error it is usually only a consequence of that one
            if (Diags.Count == 0) Error(userTrees.First().GetRoot(), Crash.Message(e));
        }
        return Diags.Count == 0 ? p : null;
    }

    CompiledPack Run()
    {
        // 0. m.Mount(...) bindings (compile-time, so they are known before any field is declared)
        CollectMounts();

        // 1. Collect declarations
        CollectVolatiles();
        RejectByReference();
        foreach (var tree in userTrees)
        {
            var model = comp.GetSemanticModel(tree);
            var root = tree.GetRoot();
            foreach (var fd in root.DescendantNodes().OfType<FieldDeclarationSyntax>())
                foreach (var v in fd.Declaration.Variables)
                    DeclareStatic(model, v);
            foreach (var md in root.DescendantNodes().OfType<MethodDeclarationSyntax>())
            {
                var sym = model.GetDeclaredSymbol(md)!;
                bool macro = HasAttr(sym, "MacroAttribute");
                if (macro && (MacroProblem(sym) ?? (TakesArrays(sym) ? "a method without array parameters" : null)) is { } needs) { Error(md.Identifier, $"[Macro] needs {needs}."); continue; }
                if (HasAttr(sym, "TestAttribute") && !KeepTest(sym, md)) continue;   // only in mcs test
                if (HasAttr(sym, "InlineAttribute")) continue;   // expanded at each call site
                if (IsPostEffectMethod(sym)) { postFxMethods[sym] = md; continue; }   // run at compile time (resource pack)
                if (sym.IsExtern || HasAttr(sym, "ExternalAttribute")) { RegisterExtern(sym, md); continue; }
                if (md.Body == null && md.ExpressionBody == null) continue;   // abstract / partial declarations
                if (TakesArrays(sym) && (sym.IsStatic || IsEntityClass(sym.ContainingType) || IsUserClass(sym.ContainingType)))
                {
                    // compiled per array it is called with
                    try { RegisterArrayFn(sym, md); } catch (UnsupportedException e) { Error(e.Node, e.Message); }
                    continue;
                }
                if (IsTemplate(sym)) continue;                   // generic: compiled per type arguments on first use
                if (sym is { Name: "ToString", IsOverride: true }) continue;   // evaluated where an object is printed
                if (!sym.IsStatic && sym.ContainingType.IsAbstract) continue;  // compiled for each class that inherits it
                if (!sym.IsStatic && !IsEntityClass(sym.ContainingType) && !IsUserClass(sym.ContainingType)) { Error(md.Identifier, "Instance methods are only supported in classes and entity classes ([Entity])."); continue; }
                try { fns[sym] = MakeFn(sym, md); if (macro) RegisterMacroMethod(fns[sym]); }
                catch (UnsupportedException e) { Error(e.Node, e.Message); }
            }
        }

        CollectClickObjects();   // before any item stack is generated
        CheckClassLayouts();

        FindRecursion();
        CollectLifecycle();

        // 2. Generate functions (generic instances and constructors are generated as they are first used)
        foreach (var info in fns.Values.ToList())
        {
            var model = comp.GetSemanticModel(info.Decl.SyntaxTree);
            GenFunction(info, model);
        }
        GenerateInstances();
        FinishMacroMethods();

        // 3. Load function and tags
        var load = new List<string> { $"scoreboard objectives add {Obj} dummy" };
        // top-level asm runs first, in source order (e.g. creating objectives that m.Mount uses)
        foreach (var f in fns.Values.Where(f => f.Sym.Name.StartsWith(Preprocessor.TopAsmPrefix))) load.Add($"function {f.Path}");
        load.AddRange(nbtStaticInits);
        FinishStaticObjects(load);
        FinishStrings();
        FinishTeams(load);
        FinishLibs(load);
        FinishCutscene(load);
        FinishCoord();
        FinishMath();
        FinishGui(load);
        FinishObjects(load);
        FinishDialogs(load);
        FinishRays(load);
        FinishInventories(load);
        FinishInteract(load);
        FinishZones(load);
        FinishTime(load);
        FinishMPost(load);
        FinishFrames(load);
        foreach (var l in pack.Functions.Values.SelectMany(x => x))
            foreach (System.Text.RegularExpressions.Match fm in System.Text.RegularExpressions.Regex.Matches(l, "function (" + System.Text.RegularExpressions.Regex.Escape(ns) + @":__frame/\S+)"))
                if (!pack.Functions.ContainsKey(fm.Groups[1].Value)) throw new InvalidOperationException($"internal error: missing frame function {fm.Groups[1].Value}");
        CollectEvents();
        FinishEvents(load);
        FinishDataFiles();
        FinishTests();
        foreach (var obj in mountObjectives) load.Add($"scoreboard objectives add {obj} dummy");
        FinishEntities(load);
        load.InsertRange(1, consts.Select(c => $"scoreboard players set {H($"#{c}")} {c}"));   // before the constructors of static objects
        foreach (var (v, init) in staticInits)
            load.Add($"execute unless score {v.Holder} = {v.Holder} run scoreboard players set {v.Holder} {init}");
        FinishWaits(load);
        FinishModels(load);
        // Things that need the world (spawn marker, [Load], Main)
        var start = new List<string>();
        if (usesWorldSpawn)
        {
            // Functions run from #load/schedule use world spawn as their execution position
            start.Add($"kill @e[type=minecraft:marker,tag={WorldSpawnTag}]");
            start.Add($"summon minecraft:marker ~ ~ ~ {{Tags:[\"{WorldSpawnTag}\"]}}");
        }
        var upgrade = new List<string>();
        EmitUpgrades(load, upgrade);
        start.AddRange(upgrade);
        foreach (var f in fns.Values.Where(f => HasAttr(f.Sym, "LoadAttribute"))) start.Add($"function {f.Path}");
        var main = fns.Values.FirstOrDefault(f => f.Sym.Name == "Main" && f.Sym.ContainingType.Name == Preprocessor.GlobalClass && f.Sym.Parameters.Length == 0);
        if (main != null) start.Add($"function {main.Path}");

        // Main/[Load] run at world spawn. Commands that change the world there fail when its chunk is not loaded.
        bool touchesWorld = usesWorldSpawn || pack.Functions.Values.Any(f => f.Any(l => WorldCommand.IsMatch(l)));
        if (touchesWorld && prof.ForceloadSpawn)
        {
            // 1.21.9+: spawn chunks no longer exist, so nothing is loaded when #load runs (e.g. a server with no
            // players online). Force-load the spawn chunk and start once it has loaded, like older versions did.
            load.Add("forceload add ~ ~");
            load.Add($"function {ns}:__boot");
            pack.Functions[$"{ns}:__boot"] = new()
            {
                $"execute if loaded ~ ~ ~ run function {ns}:__start",
                $"execute unless loaded ~ ~ ~ run schedule function {ns}:__boot 1t",
            };
            pack.Functions[$"{ns}:__start"] = start;
        }
        else load.AddRange(start);
        pack.Functions[$"{ns}:__load"] = load;
        pack.LoadTag.Add($"{ns}:__load");
        foreach (var f in fns.Values.Where(f => HasAttr(f.Sym, "TickAttribute"))) pack.TickTag.Add(f.Path);
        FinishRuntime(load);
        FinishPostEffects();
        if (opts.Optimize) new Optimizer(pack, ns, Obj, volatileScores, localHolders).Run();
        FinishUninstall(load);
        FinishSymbols();
        return pack;
    }

    static readonly System.Text.RegularExpressions.Regex WorldCommand =
        new(@"(^|\brun )(summon|setblock|fill|clone|place|particle|playsound) ", System.Text.RegularExpressions.RegexOptions.Compiled);

    void DeclareStatic(SemanticModel model, VariableDeclaratorSyntax v)
    {
        if (model.GetDeclaredSymbol(v) is not IFieldSymbol f) return;
        if (f.IsConst) return; // constants are folded by Roslyn
        if (f.Name.StartsWith(Preprocessor.MountFieldPrefix)) return;   // a top-level m.Mount(...)
        if (f.IsStatic && (mounts.ContainsKey(f) || IsDummyClass(f.ContainingType))) { DeclareMounted(model, f, v); return; }
        if (!f.IsStatic && IsEntityClass(f.ContainingType)) { ObjectiveOf(f); return; }   // per-entity score
        if (!f.IsStatic && (IsUserClass(f.ContainingType) || f.ContainingType.IsGenericType)) return;   // object fields: laid out per object
        if (!f.IsStatic) { Error(v, "Only static fields (or fields of entity classes) are supported."); return; }
        if (f.IsReadOnly && f.Type is IArrayTypeSymbol) { DeclareArray(model, f, v); return; }
        var k = Kind(f.Type);
        if (mountedStatics.ContainsKey(f)) { if (v.Initializer != null) Error(v.Initializer, "A mounted field cannot have an initializer."); return; }
        if (DataTypeOf(f.Type) is { } data) { DeclareData(model, f, v, data); return; }
        if (IsDialogType(f.Type))
        {
            if (v.Initializer == null) Error(v, $"{f.Name} needs a value: static Dialog {f.Name} = new Dialog(\"Title\")…;");
            else dlgStatics[f] = new DlgVar(v.Initializer.Value);
            return;
        }
        if (IsInvType(f.Type, "InvItem") || IsInvType(f.Type, "VirtualInventory")) { DeclareInventory(model, f, v); return; }
        if (k == VK.Gui) { DeclareGuiStatic(model, f, v); return; }
        if (k == VK.Item) { DeclareItemStatic(model, f, v); return; }
        if (k == VK.Array) { DeclareArrayField(model, f, v); return; }
        if (k == VK.Obj) { DeclareObjStatic(model, f, v); return; }
        if (k is VK.NStr or VK.NArr) { DeclareNbtStatic(model, f, v, k); return; }
        if (k == VK.Team) { DeclareTeamStatic(model, f, v); return; }
        if (k is VK.Entity or VK.Ref or VK.Block) { Error(v, $"Static {f.Type.Name} fields must be bound to the world with m.MountEntity / m.MountBlock (or use a local variable)."); return; }
        if (k is not (VK.Int or VK.Bool or VK.Fixed or VK.Double)) { Error(v, $"Unsupported static field type: {f.Type} (int, bool, Milli, Q16, classes, NString, NArray, Team, Objective are supported)"); return; }
        string cls = StaticPrefix(f);
        var sv = new ScoreVar(H($"$static.{cls}{f.Name}"), k);
        statics[f] = sv;
        if (volatileSymbols.Contains(f)) volatileScores.Add(sv.Holder);
        int init = 0;
        if (v.Initializer != null)
        {
            var cv = model.GetConstantValue(v.Initializer.Value);
            if (!cv.HasValue) { Error(v.Initializer, "Static field initializers must be compile-time constants."); }
            else init = ScaleConstExpr(model, v.Initializer.Value, cv.Value, k);
        }
        staticInits.Add((sv, init));
    }

    // ================================================================ function
    void GenFunction(FnInfo info, SemanticModel model)
    {
        var savedSubst = subst;
        subst = info.Subst;
        try { GenFunctionBody(info, model); }
        finally { subst = savedSubst; }
    }

    readonly Dictionary<SyntaxTree, SemanticModel> models = new();
    SemanticModel ModelOf(SyntaxTree tree) => models.TryGetValue(tree, out var m) ? m : models[tree] = comp.GetSemanticModel(tree);

    /// Can code in n run as another entity (foreach, lambdas), also through [Inline] methods? Then @s needs a tag to be found from there.
    bool NestsContext(SyntaxNode n, HashSet<SyntaxNode>? seen = null)
    {
        if (!(seen ??= new()).Add(n)) return false;
        return n.DescendantNodesAndSelf().Any(x => x is ForEachStatementSyntax or LambdaExpressionSyntax
            || x is InvocationExpressionSyntax inv && ModelOf(x.SyntaxTree).GetSymbolInfo(inv).Symbol is IMethodSymbol m && HasAttr(m, "InlineAttribute")
                && m.OriginalDefinition.DeclaringSyntaxReferences.FirstOrDefault()?.GetSyntax() is { } body && NestsContext(body, seen));
    }

    void GenFunctionBody(FnInfo info, SemanticModel model)
    {
        cur = new FnCtx(info, model) { ThisObj = info.ThisObj };
        foreach (var (p, v) in info.Params) { cur.Locals[p] = v; if (v is ScoreVar sv) cur.UsedHolders.Add(sv.Holder); }
        var d = info.Decl;
        bool tagThis = false;
        if (!info.Sym.IsStatic)
        {
            tagThis = NestsContext(d);
            cur.This = new RefVar("@s") { Depth = 0, Tag = tagThis ? $"mcs.{ns}.this.{info.Prefix}" : null, Type = info.Sym.ContainingType };
            if (tagThis && recursive.Contains(info.Sym)) Emit(ClearTag(cur.This.Tag!, ClassOf(info.Sym.ContainingType)?.IsPlayer == true));   // the entity of the outer call
            if (tagThis) Emit($"tag @s add {cur.This.Tag}");
        }
        WaitFrame? frame = null;
        string? eventTag = null;
        try
        {
            if (d.Body != null && DirectWaits(d.Body).Any())
            {
                var player = info.Sym.IsStatic && IsEventMethod(info.Sym) ? info.Sym.Parameters.FirstOrDefault(p => ClassOf(p.Type)?.IsPlayer == true) : null;
                if (!info.Sym.IsStatic && IsEntityClass(info.Sym.ContainingType))
                    frame = new WaitFrame { Scope = d.Body, SelfTag = cur.This!.Tag };
                else if (player != null)
                {
                    if (CalledFromCode(info.Sym))
                        throw new UnsupportedException(((MethodDeclarationSyntax)d).Identifier.Parent!, "An event method with a Player parameter that uses Wait() runs for the event's player: it cannot also be called from code. Move the shared part into another method.");
                    eventTag = NestsContext(d) ? $"mcs.{ns}.this.{info.Prefix}" : null;
                    if (eventTag != null) Emit($"tag @s add {eventTag}");
                    cur.Locals[player] = new RefVar("@s") { Depth = 0, Tag = eventTag, Type = player.Type };
                    frame = new WaitFrame { Scope = d.Body, SelfTag = eventTag, Self = player };
                }
                if (frame != null)
                {
                    if (!info.Sym.ReturnsVoid) throw new UnsupportedException(d.Body, "Methods that use Wait() must return void (the caller continues before the method finishes).");
                    if (recursive.Contains(info.Sym)) throw new UnsupportedException(d.Body, "A recursive method cannot use Wait() in an entity.");
                    CheckAcrossWait(d.Body, frame);
                    cur.Frame = frame;
                }
            }
            if (d is ConstructorDeclarationSyntax cd)
            {
                EmitCtorStart(cd);
            }
            if (d.Body != null && ContainsWait(d.Body) && MayAbort(d.Body)) cur.WaitCtl = cur.UsesCtl = true;
            if (d.Body != null) EmitStatements(d.Body.Statements);
            else if (d.ExpressionBody != null)
            {
                var rk = Kind(info.Sym.ReturnType);
                if (rk == VK.Void || d is ConstructorDeclarationSyntax) EmitExprStatement(d.ExpressionBody.Expression);
                else if (info.RetVal != null) EmitRefReturn(d.ExpressionBody.Expression);
                else if (rk == VK.String) throw new UnsupportedException(d.ExpressionBody, "Unsupported return type: string");
                else AssignHolder(new ScoreVar(info.Ret, rk), d.ExpressionBody.Expression);
            }
        }
        catch (UnsupportedException e) { Error(e.Node, e.Message); }
        catch (Exception e) when (e is not CompileException) { Error(((SyntaxNode?)d.Body ?? d.ExpressionBody) ?? d, Crash.Message(e)); }
        if (tagThis) Emit($"tag @s remove {cur.This!.Tag}");
        if (eventTag != null) Emit($"tag @s remove {eventTag}");
        cur.Sink.InsertRange(0, cur.EntryResets);
        if (cur.UsesCtl) cur.Sink.Insert(0, $"scoreboard players set {info.Ctl} 0");
        pack.Functions[info.Path] = cur.Sink;
        fnLocals[info] = cur.Locals.Where(kv => kv.Key is ILocalSymbol && kv.Value is ScoreVar)
            .Select(kv => (kv.Key.Name, (ScoreVar)kv.Value)).ToList();
    }

    /// k: continuation function to call after the last statement (set inside code that contains Wait()).
    void EmitStatements(IEnumerable<StatementSyntax> stmts, string? k = null)
    {
        System.Runtime.CompilerServices.RuntimeHelpers.EnsureSufficientExecutionStack();
        var list = stmts.ToList();
        for (int i = 0; i < list.Count; i++)
        {
            if (IsWaitStmt(list[i]))
            {
                // Everything after this statement becomes a function: the continuation
                var rest = list.Skip(i + 1).ToList();
                try
                {
                    // { … Wait(); … } rest: one list, so that the rest sees the values set in the block
                    if (list[i] is BlockSyntax inner) { EmitStatements(inner.Statements.Concat(rest), k); return; }
                    if (list[i] is IfStatementSyntax ci && Fold(ci.Condition) is bool yes)
                    {
                        EmitStatements((yes ? Stmts(ci.Statement) : ci.Else != null ? Stmts(ci.Else.Statement) : new()).Concat(rest), k);
                        return;
                    }
                    CheckWaitContext(list[i]);
                    var held = cur.Locals.Values.ToList();   // declared before the wait (the rest is compiled first)
                    var values = SaveValues();
                    string? kr = rest.Count > 0 ? ContFn("wait", () => EmitStatements(rest, k)) : k;
                    RestoreValues(values);   // not the values the rest sets
                    waitLocals = held;
                    EmitWaitStmt(list[i], kr);
                }
                catch (UnsupportedException e) { Error(e.Node, e.Message); }
                return;
            }
            try { EmitStmt(list[i]); }
            catch (UnsupportedException e) { Error(e.Node, e.Message); }
            catch (Exception e) when (e is not CompileException) { Error(list[i], Crash.Message(e)); }
            if (i < list.Count - 1 && cur.UsesCtl && MayAbort(list[i]))
            {
                // Run the rest only if no return/break/continue happened
                var rest = list.Skip(i + 1).ToList();
                var cmds = Capture(() => EmitStatements(rest, k));
                EmitGuarded($"if score {cur.Info.Ctl} matches 0", cmds, "cont");
                return;
            }
        }
        if (k != null) EmitCont(k);
    }

    // ================================================================ Wait() — continuation splitting
    // Wait() schedules "the rest of the method" one tick later and returns. Statements that contain a Wait()
    // are compiled in continuation-passing style: every branch / loop body ends by calling its continuation,
    // and Wait() schedules the continuation instead of calling it.

    bool IsWaitCall(ExpressionSyntax e) => e is InvocationExpressionSyntax inv && Intrinsic(cur.Model.GetSymbolInfo(inv).Symbol) == "wait";

    bool ContainsWait(SyntaxNode n) => DirectWaits(n).Any();

    bool IsWaitStmt(StatementSyntax s) => s switch
    {
        ExpressionStatementSyntax es => IsWaitCall(es.Expression),
        BlockSyntax or IfStatementSyntax or WhileStatementSyntax or ForStatementSyntax or DoStatementSyntax => ContainsWait(s),
        _ => false,   // other statements reach the "wait" intrinsic, which reports an error
    };

    void CheckWaitContext(SyntaxNode at)
    {
        if (cur.Frame != null && cur.Depth == cur.Frame.Depth) return;
        if (cur.Depth > 0 || cur.This != null)
            throw new UnsupportedException(at, "Wait() works in instance methods of entity classes, foreach over Entities.All, Execute.As(…).Run and player event methods, but not here: @s would be lost after a tick.");
        if (!cur.Info.Sym.ReturnsVoid)
            throw new UnsupportedException(at, "Methods that use Wait() must return void (the caller continues before the method finishes).");
    }

    static List<StatementSyntax> Stmts(StatementSyntax s) => s is BlockSyntax b ? b.Statements.ToList() : new() { s };

    /// A continuation function (also a possible schedule target, so it resets the control flag).
    string ContFn(string kind, Action body)
    {
        string path = ReservePath(kind);
        var cmds = Capture(body);
        if (cur.WaitCtl) cmds.Insert(0, $"scoreboard players set {cur.Info.Ctl} 0");
        pack.Functions[path] = cmds;
        return path;
    }

    void EmitCont(string k) => Emit(cur.WaitCtl ? $"execute if score {cur.Info.Ctl} matches 0 run function {k}" : $"function {k}");

    void EmitWaitStmt(StatementSyntax s, string? kr)
    {
        switch (s)
        {
            case ExpressionStatementSyntax es:
            {
                var args = ((InvocationExpressionSyntax)es.Expression).ArgumentList.Arguments;
                int ticks = args.Count > 0 ? ConstSlot(args[0].Expression) : 1;
                if (ticks < 1) throw new UnsupportedException(es, "Wait(ticks) needs at least 1 tick.");
                if (cur.Frame != null && cur.Depth == cur.Frame.Depth) EmitEntityWait(ticks, kr);
                else if (kr != null) Emit($"schedule function {kr} {ticks}t append");
                break;
            }
            case BlockSyntax b: EmitStatements(b.Statements, kr); break;
            case IfStatementSyntax ifs: EmitWaitIf(ifs, kr); break;
            case WhileStatementSyntax ws: EmitWaitLoop(ws.Condition, ws.Statement, null, kr); break;
            case ForStatementSyntax fs:
                if (fs.Declaration != null)
                    foreach (var v in fs.Declaration.Variables)
                        DeclareLocal((ILocalSymbol)cur.Model.GetDeclaredSymbol(v)!, v.Initializer?.Value, v);
                foreach (var init in fs.Initializers) EmitExprStatement(init);
                EmitWaitLoop(fs.Condition, fs.Statement, fs.Incrementors, kr);
                break;
            case DoStatementSyntax ds: EmitWaitDo(ds, kr); break;
        }
    }

    // The branch temp t is set to 2 at the start of each branch: the continuation may loop back through this
    // same code and overwrite t, and without the reset the second dispatch line could also fire on return.
    void EmitWaitIf(IfStatementSyntax s, string? kr)
    {
        var c = EvalCond(s.Condition);
        if (c.Const is bool b)
        {
            if (b) Branch(s, () => EmitStatements(Stmts(s.Statement), kr));
            else if (s.Else != null) Branch(s, () => EmitStatements(Stmts(s.Else.Statement), kr));
            else if (kr != null) EmitCont(kr);
            return;
        }
        string t = Materialize(c);
        var before = cur.SaveObjects();
        var thenCmds = Capture(() => { Emit($"scoreboard players set {t} 2"); Branch(s, () => EmitStatements(Stmts(s.Statement), kr)); });
        var afterThen = cur.SaveObjects();
        cur.RestoreObjects(before);
        var elseCmds = Capture(() =>
        {
            Emit($"scoreboard players set {t} 2");
            if (s.Else != null) Branch(s, () => EmitStatements(Stmts(s.Else.Statement), kr));
            else if (kr != null) EmitCont(kr);
        });
        cur.MergeObjects(afterThen);
        Emit($"execute if score {t} matches 1 run function {NewSub("if", thenCmds)}");
        if (elseCmds.Count > 1) Emit($"execute if score {t} matches 0 run function {NewSub("else", elseCmds)}");
    }

    /// head: condition → body or exit(kr); body ends by calling next (incrementors + head).
    void EmitWaitLoop(ExpressionSyntax? cond, StatementSyntax stmt, SeparatedSyntaxList<ExpressionSyntax>? incrementors, string? kr)
    {
        string head = ReservePath("while"), body = ReservePath("loop");
        string? t = null;
        var headCmds = Capture(() => t = EmitLoopTest(cond, body, kr));
        if (cur.WaitCtl) headCmds.Insert(0, $"scoreboard players set {cur.Info.Ctl} 0");
        pack.Functions[head] = headCmds;
        string next = incrementors is { Count: > 0 } incs
            ? ContFn("next", () => { foreach (var inc in incs) EmitExprStatement(inc); Emit($"function {head}"); })
            : head;
        EmitWaitBody(body, t, stmt, next);
        Emit($"function {head}");
    }

    void EmitWaitDo(DoStatementSyntax ds, string? kr)
    {
        string body = ReservePath("do");
        string? t = null;
        string check = ContFn("dowhile", () => t = EmitLoopTest(ds.Condition, body, kr));
        EmitWaitBody(body, t, ds.Statement, check);
        Emit($"function {body}");
    }

    /// Emits "if cond → function body, else → kr". Returns the branch temp (null for a constant condition).
    string? EmitLoopTest(ExpressionSyntax? cond, string body, string? kr)
    {
        var c = cond == null ? Cond.Of(true) : EvalCond(cond);
        if (c.Const == true) { Emit($"function {body}"); return null; }
        if (c.Const == false) { if (kr != null) EmitCont(kr); return null; }
        string t = Materialize(c);
        Emit($"execute if score {t} matches 1 run function {body}");
        if (kr != null) Emit($"execute if score {t} matches 0 run function {NewSub("exit", new() { $"scoreboard players set {t} 2", $"function {kr}" })}");
        return t;
    }

    void EmitWaitBody(string path, string? t, StatementSyntax stmt, string next)
    {
        cur.Loops.Push(new LoopCtx { IsWait = true });
        var cmds = Capture(() =>
        {
            if (t != null) Emit($"scoreboard players set {t} 2");
            EmitStatements(Stmts(stmt), next);
        });
        cur.Loops.Pop();
        if (cur.WaitCtl) cmds.Insert(0, $"scoreboard players set {cur.Info.Ctl} 0");
        pack.Functions[path] = cmds;
    }

    static bool MayAbort(SyntaxNode s) => s.DescendantNodesAndSelf(n => n is not (LambdaExpressionSyntax or LocalFunctionStatementSyntax))
        .Any(n => n is ReturnStatementSyntax or ContinueStatementSyntax || n is BreakStatementSyntax && !EndsSection(n));

    /// The break at the end of a switch section (not one that leaves a loop).
    static bool EndsSection(SyntaxNode b) => b.Ancestors().First(a => a is SwitchStatementSyntax or WhileStatementSyntax or DoStatementSyntax or ForStatementSyntax or ForEachStatementSyntax || a.Parent == null) is SwitchStatementSyntax;

    void EmitStmt(StatementSyntax s)
    {
        switch (s)
        {
            case BlockSyntax b: EmitStatements(b.Statements); break;
            case EmptyStatementSyntax: break;
            case LocalDeclarationStatementSyntax ld:
                if (ld.IsConst) break;
                foreach (var v in ld.Declaration.Variables)
                    DeclareLocal((ILocalSymbol)cur.Model.GetDeclaredSymbol(v)!, v.Initializer?.Value, v);
                break;
            case ExpressionStatementSyntax es: EmitExprStatement(es.Expression); break;
            case IfStatementSyntax ifs: EmitIf(ifs); break;
            case WhileStatementSyntax ws: EmitWhile(ws.Condition, ws.Statement, null); break;
            case ForStatementSyntax fs:
                if (fs.Declaration != null)
                    foreach (var v in fs.Declaration.Variables)
                        DeclareLocal((ILocalSymbol)cur.Model.GetDeclaredSymbol(v)!, v.Initializer?.Value, v);
                foreach (var init in fs.Initializers) EmitExprStatement(init);
                EmitWhile(fs.Condition, fs.Statement, fs.Incrementors);
                break;
            case DoStatementSyntax ds: EmitDoWhile(ds); break;
            case ForEachStatementSyntax fe: EmitForEach(fe); break;
            case SwitchStatementSyntax sw: EmitSwitch(sw); break;
            case ReturnStatementSyntax rs: EmitReturn(rs); break;
            case BreakStatementSyntax bs:
                if (cur.Loops.Count == 0) throw new UnsupportedException(bs, "break is only supported inside loops (switch is not supported).");
                if (cur.Loops.Peek().IsWait) throw new UnsupportedException(bs, "break cannot be used in a loop that contains Wait().");
                cur.Loops.Peek().HasBreak = true; cur.UsesCtl = true;
                Emit($"scoreboard players set {cur.Info.Ctl} 2");
                break;
            case ContinueStatementSyntax cs:
                if (cur.Loops.Count > 0 && cur.Loops.Peek().IsWait) throw new UnsupportedException(cs, "continue cannot be used in a loop that contains Wait().");
                cur.Loops.Peek().HasContinue = true; cur.UsesCtl = true;
                Emit($"scoreboard players set {cur.Info.Ctl} 3");
                break;
            default:
                throw new UnsupportedException(s, $"Unsupported statement: {s.Kind()}");
        }
    }

    void DeclareLocal(ILocalSymbol sym, ExpressionSyntax? init, SyntaxNode at)
    {
        var k = Kind(sym.Type);
        if (DataTypeOf(sym.Type) is { } data) throw new UnsupportedException(at, $"{An(data)} is described in a static field, not in a method: {DataExample(data)}");
        if (IsInvType(sym.Type, "InvItem") || IsInvType(sym.Type, "VirtualInventory") || IsInvType(sym.Type, "PlayerInventory"))
            throw new UnsupportedException(at, sym.Type.Name == "PlayerInventory" ? "Use the inventory of a player directly: bag[player].Add(…)." : $"{sym.Type.Name} is described in a static field, not in a method.");
        if (IsRayType(sym.Type))
        {
            cur.Locals[sym] = RayOf(init ?? throw new UnsupportedException(at, $"{sym.Name} needs a value: Ray.Cast(player, 20)"));
            return;
        }
        if (IsDialogType(sym.Type))
        {
            cur.Locals[sym] = new DlgVar(init ?? throw new UnsupportedException(at, $"{sym.Name} needs a value: new Dialog(\"Title\")…"));
            return;
        }
        switch (k)
        {
            case VK.Int or VK.Bool or VK.Fixed or VK.Double:
                var sv = new ScoreVar(UniqueHolder(sym.Name), k);
                cur.Locals[sym] = sv;
                if (volatileSymbols.Contains(sym)) volatileScores.Add(sv.Holder);
                if (init != null) AssignHolder(sv, init);
                break;
            case VK.Array:
                if (init == null) throw new UnsupportedException(at, $"{sym.Name} needs a value (new {sym.Type.ToDisplayString().TrimEnd('[', ']')}[n] or {{ … }}).");
                cur.Locals[sym] = ArrayValue(init, sym.Name, ElemKind(sym.Type));
                break;
            case VK.String:
                cur.Locals[sym] = new StrVar(init == null ? null : ConstString(init));
                break;
            case VK.Entity:
                if (init == null) { cur.Locals[sym] = new EntVar(EntityTag(sym.Name)); break; }
                if (init is BaseObjectCreationExpressionSyntax oc && Intrinsic(cur.Model.GetSymbolInfo(oc).Symbol) is ("entity.new" or "display.new") and var ctor)
                {
                    var nev = new EntVar(EntityTag(sym.Name));
                    if (ctor == "entity.new")
                    {
                        var arg = oc.ArgumentList!.Arguments[0].Expression;
                        if (cur.Model.GetSymbolInfo(arg).Symbol is not IFieldSymbol ef)
                            throw new UnsupportedException(arg, "The entity type must be a constant (e.g. EntityType.Zombie).");
                        nev.TypeId = ResolveId("entities", McIdOf(ef) ?? Snake(ef.Name), arg);
                    }
                    cur.Locals[sym] = nev;
                    RegisterObject(nev, sym, at);
                    InitEntityObject(nev, oc);
                }
                else if (IsCloneCall(init, out var cloneSrc))
                {
                    cur.Locals[sym] = CloneEntity(GetEnt(cloneSrc), EntityTag(sym.Name));
                    RegisterObject(cur.Locals[sym], sym, at);
                }
                else cur.Locals[sym] = GetEnt(init); // alias
                break;
            case VK.Position:
                cur.Locals[sym] = new PosVar(init == null ? Pos.Here : Snapshot(EvalPos(init)));
                break;
            case VK.Obj: DeclareObjLocal(sym, init, at); break;
            case VK.NStr:
            {
                var sv2 = new NStrVar(StoragePathOf(BaseOf(UniqueHolder(sym.Name))));
                cur.Locals[sym] = sv2;
                if (init == null) Emit($"data modify storage {Storage} {sv2.Path} set value \"\"");
                else StrInto(init, sv2.Path);
                break;
            }
            case VK.NArr:
                if (init == null) break;   // set at the first assignment
                cur.Locals[sym] = NewArrValue(sym, init);
                break;
            case VK.Region or VK.Team:
                if (init == null) throw new UnsupportedException(at, $"{sym.Name} needs an initial value.");
                cur.Locals[sym] = EvalCtObj(init);
                break;
            case VK.Block or VK.Ref or VK.Button or VK.Text or VK.Gui or VK.Item:
                if (init == null) throw new UnsupportedException(at, $"{sym.Name} needs an initial value.");
                cur.Locals[sym] = EvalLibObject(init, k, sym);
                if (k is VK.Block or VK.Item && (init is BaseObjectCreationExpressionSyntax || IsCloneCall(init, out _))) RegisterObject(cur.Locals[sym], sym, at);
                break;
            default:
                throw new UnsupportedException(at, sym.Type is IArrayTypeSymbol
                    ? $"Unsupported array type: {sym.Type}. Arrays hold int, bool, Milli or Q16 (string arrays only as static readonly tables; NArray<NString> for runtime strings)."
                    : $"Unsupported variable type: {sym.Type}");
        }
    }

    string EntityTag(string name)
    {
        string baseTag = $"mcs.{ns}.{cur.Info.Prefix}.{Ascii(name)}", t = baseTag;
        for (int n = 2; !cur.UsedHolders.Add("tag:" + t); n++) t = $"{baseTag}_{n}";
        return t;
    }

    string UniqueHolder(string name)
    {
        string b = $"${cur.Info.Prefix}.{name}", h = b;
        for (int n = 2; !cur.UsedHolders.Add(H(h)); n++) h = $"{b}_{n}";
        localHolders.Add(H(h));
        return H(h);
    }
    readonly HashSet<string> localHolders = new();   // every local variable (the optimizer drops the ones nothing reads)

    string Temp() => H($"${cur.Info.Prefix}#t{cur.Temp++}");
    /// A score holder in this pack's objective: "name objective"
    string H(string name) => $"{name} {Obj}";

    void EmitReturn(ReturnStatementSyntax rs)
    {
        if (rs.Expression != null && Kind(cur.Info.Sym.ReturnType) == VK.Ref)
        {
            string rt = RetTag(cur.Info);
            Emit($"tag @e[tag={rt}] remove {rt}");
            if (!rs.Expression.IsKind(SyntaxKind.NullLiteralExpression)) Emit($"tag {GetRef(rs.Expression).Selector} add {rt}");
        }
        else if (rs.Expression != null && cur.Info.RetVal != null) EmitRefReturn(rs.Expression);
        else if (rs.Expression != null)
        {
            var k = Kind(cur.Info.Sym.ReturnType);
            if (k is not (VK.Int or VK.Bool or VK.Fixed or VK.Double)) throw new UnsupportedException(rs, $"Unsupported return type: {cur.Info.Sym.ReturnType}");
            var value = rs.Expression;
            while (value is ParenthesizedExpressionSyntax p) value = p.Expression;
            // 'return c ? a : b' writes the return score in each branch, without a temporary in between
            if (opts.Optimize && k != VK.Bool && value is ConditionalExpressionSyntax ce && !cur.Model.GetConstantValue(ce).HasValue)
                TernaryInto(cur.Info.Ret, ce, k);
            else AssignHolder(new ScoreVar(cur.Info.Ret, k), rs.Expression);
        }
        bool isTail = rs.Parent == cur.Info.Decl.Body && cur.Info.Decl.Body!.Statements.Last() == rs;
        if (!isTail)
        {
            cur.UsesCtl = true;
            Emit($"scoreboard players set {cur.Info.Ctl} 1");
        }
    }

    // ================================================================ control flow
    /// `if (a && b && c) body` without else: every operand that needs commands of its own runs only when the ones
    /// before it hold, in a function nested under their condition. No flag scores.
    void EmitWhen(ExpressionSyntax cond, Func<List<string>> body, string kind)
    {
        var operands = new List<ExpressionSyntax>();
        void Flatten(ExpressionSyntax e)
        {
            while (e is ParenthesizedExpressionSyntax p) e = p.Expression;
            if (e is BinaryExpressionSyntax b && b.IsKind(SyntaxKind.LogicalAndExpression) && !cur.Model.GetConstantValue(b).HasValue)
            {
                Flatten(b.Left);
                Flatten(b.Right);
            }
            else operands.Add(e);
        }
        Flatten(cond);
        void Step(int i, Cond sofar)
        {
            while (i < operands.Count)
            {
                Cond c = null!;
                var setup = Capture(() => c = EvalCond(operands[i]));
                if (c.Const == false && setup.Count == 0) return;
                Cond next = c.Const == true ? new(new(), true) : c;
                i++;
                if (setup.Count == 0)
                {
                    if (next.Const != true) sofar = new(sofar.Parts.Concat(next.Parts).ToList(), null);
                    continue;
                }
                int after = i;
                var inner = Capture(() => { cur.Sink.AddRange(setup); Step(after, next.Const is bool k ? (k ? new(new(), null) : next) : next); });
                EmitGuarded(sofar, inner, "and");
                return;
            }
            EmitGuarded(sofar, body(), kind);
        }
        Step(0, new(new(), null));
    }

    /// The value of a condition that is known at compile time (also through [Inline] parameters and unrolled loop variables).
    bool? Fold(ExpressionSyntax e)
    {
        if (cur.Model.GetConstantValue(e) is { HasValue: true, Value: bool b }) return b;
        if (e.DescendantNodesAndSelf().Any(n => n is InvocationExpressionSyntax or AssignmentExpressionSyntax or PostfixUnaryExpressionSyntax
                || n.IsKind(SyntaxKind.PreIncrementExpression) || n.IsKind(SyntaxKind.PreDecrementExpression))) return null;
        var (temp, sub) = (cur.Temp, cur.Sub);
        var functions = pack.Functions.Keys.ToHashSet();
        Cond? c = null;
        Capture(() => c = EvalCond(e));   // only a try: its commands and functions are thrown away
        if (pack.Functions.Count > functions.Count)
            foreach (var f in pack.Functions.Keys.Where(f => !functions.Contains(f) && f.StartsWith(cur.Info.Path + "/_")).ToList()) pack.Functions.Remove(f);   // not the shared helpers
        (cur.Temp, cur.Sub) = (temp, sub);
        return c!.Const;
    }

    void EmitIf(IfStatementSyntax s)
    {
        if (s.Else == null && !cur.Model.GetConstantValue(s.Condition).HasValue && s.Condition.DescendantNodesAndSelf().Any(n => n.IsKind(SyntaxKind.LogicalAndExpression)))
        {
            if (Fold(s.Condition) is bool known) { if (known) EmitStmt(s.Statement); return; }
            EmitWhen(s.Condition, () => Capture(() => Branch(s, () => EmitStmt(s.Statement))), "if");
            return;
        }
        var c = EvalCond(s.Condition);
        if (c.Const == false && s.Else == null) return;          // compile-time false: body is not generated
        if (c.Const == true) { EmitStmt(s.Statement); return; }
        if (s.Else == null)
        {
            var body = Capture(() => Branch(s, () => EmitStmt(s.Statement)));
            EmitGuarded(c, body, "if");
            return;
        }
        if (c.Const is bool b) { EmitStmt(b ? s.Statement : s.Else.Statement); return; }
        string t = Materialize(c);
        var before = cur.SaveObjects();
        var values = SaveValues();
        var stays = OnlyArm(s);
        var thenCmds = Capture(() => Branch(s, () => EmitStmt(s.Statement), keep: true));
        var afterThenValues = SaveValues();
        RestoreValues(values);
        var afterThen = cur.SaveObjects();
        cur.RestoreObjects(before);
        var elseCmds = Capture(() => Branch(s, () => EmitStmt(s.Else.Statement), keep: stays == s.Else.Statement));
        if (stays == s.Statement) RestoreValues(afterThenValues);
        cur.MergeObjects(afterThen);
        EmitGuarded($"if score {t} matches 1", thenCmds, "if");
        EmitGuarded($"if score {t} matches 0", elseCmds, "else");
    }

    void EmitWhile(ExpressionSyntax? cond, StatementSyntax stmt, SeparatedSyntaxList<ExpressionSyntax>? incrementors) =>
        EmitLoop(body => { if (cond == null) cur.Sink.Add($"function {body}"); else EmitWhen(cond, () => new() { $"function {body}" }, "x"); },
            () => EmitStmt(stmt), MayAbort(stmt),
            incrementors == null ? null : () => { foreach (var inc in incrementors) EmitExprStatement(inc); });

    /// `head` emits the commands that run `body` when the loop goes on.
    void EmitLoop(Action<string> headCond, Action emitBody, bool abortable, Action? incr)
    {
        var loop = new LoopCtx();
        string head = ReservePath("while"), body = ReservePath("loop");
        var headCmds = Capture(() => headCond(body));
        cur.Loops.Push(loop);
        var bodyCmds = Capture(() =>
        {
            emitBody();
            if (loop.HasContinue) Emit($"execute if score {cur.Info.Ctl} matches 3 run scoreboard players set {cur.Info.Ctl} 0");
            var tail = Capture(() =>
            {
                incr?.Invoke();
                Emit($"function {head}");
            });
            if (abortable && cur.UsesCtl) EmitGuarded($"if score {cur.Info.Ctl} matches 0", tail, "next");
            else cur.Sink.AddRange(tail);
        });
        cur.Loops.Pop();
        pack.Functions[head] = headCmds;
        pack.Functions[body] = bodyCmds;
        Emit($"function {head}");
        if (loop.HasBreak) Emit($"execute if score {cur.Info.Ctl} matches 2 run scoreboard players set {cur.Info.Ctl} 0");
    }

    void EmitDoWhile(DoStatementSyntax ds)
    {
        var loop = new LoopCtx();
        string body = ReservePath("do");
        cur.Loops.Push(loop);
        var bodyCmds = Capture(() =>
        {
            EmitStmt(ds.Statement);
            if (loop.HasContinue) Emit($"execute if score {cur.Info.Ctl} matches 3 run scoreboard players set {cur.Info.Ctl} 0");
            var tail = Capture(() => EmitGuarded(EvalCond(ds.Condition), new() { $"function {body}" }, "x"));
            if (cur.UsesCtl && MayAbort(ds.Statement)) EmitGuarded($"if score {cur.Info.Ctl} matches 0", tail, "next");
            else cur.Sink.AddRange(tail);
        });
        cur.Loops.Pop();
        pack.Functions[body] = bodyCmds;
        Emit($"function {body}");
        if (loop.HasBreak) Emit($"execute if score {cur.Info.Ctl} matches 2 run scoreboard players set {cur.Info.Ctl} 0");
    }

    void EmitGuarded(Cond c, List<string> cmds, string kind)
    {
        if (c.Const == false || cmds.Count == 0) return;
        if (c.Parts.Count == 0) { cur.Sink.AddRange(cmds); return; }
        EmitGuarded(string.Join(" ", c.Parts), cmds, kind);
    }

    /// Runs cmds under an execute condition: inline for a single command, otherwise via a sub-function.
    void EmitGuarded(string guard, List<string> cmds, string kind)
    {
        if (cmds.Count == 0) return;
        string inner = cmds.Count == 1 ? cmds[0] : $"function {NewSub(kind, cmds)}";
        Emit(inner.StartsWith("execute ") ? $"execute {guard} {inner[8..]}" : $"execute {guard} run {inner}");
    }

    string ReservePath(string kind) => $"{cur.Info.Path}/_{kind}{cur.Sub++}";
    string NewSub(string kind, List<string> cmds) { var p = ReservePath(kind); pack.Functions[p] = cmds; return p; }

    List<string> Capture(Action a)
    {
        var saved = cur.Sink; cur.Sink = new();
        try { a(); return cur.Sink; } finally { cur.Sink = saved; }
    }

    void Emit(string cmd) => cur.Sink.Add(cmd);

    // ================================================================ expression statements / assignment
    void EmitExprStatement(ExpressionSyntax e)
    {
        switch (e)
        {
            case AssignmentExpressionSyntax a: EmitAssignment(a); break;
            case PrefixUnaryExpressionSyntax { RawKind: (int)SyntaxKind.PreIncrementExpression or (int)SyntaxKind.PreDecrementExpression } p:
                IncDec(p.Operand, p.IsKind(SyntaxKind.PreIncrementExpression)); break;
            case PostfixUnaryExpressionSyntax { RawKind: (int)SyntaxKind.PostIncrementExpression or (int)SyntaxKind.PostDecrementExpression } p:
                IncDec(p.Operand, p.IsKind(SyntaxKind.PostIncrementExpression)); break;
            case InvocationExpressionSyntax inv: EmitInvocation(inv, false); break;
            default: throw new UnsupportedException(e, $"This expression cannot be used as a statement: {e.Kind()}");
        }
    }

    ScoreVar IncDec(ExpressionSyntax target, bool inc)
    {
        if (IndexIncDec(target, inc) is ScoreVar iv) return iv;
        if (ElemTarget(target) is var (ea, ei))
            return new ScoreVar(((ScoreOp)ElemIncDec(ea, ei, inc, false, target)).Holder, ea.Elem);
        var v = GetVar(target) as ScoreVar ?? throw new UnsupportedException(target, "++/-- only works on numeric variables.");
        int step = ScaleOf(v.Kind);
        Emit($"scoreboard players {(inc ? "add" : "remove")} {v.Holder} {step}");
        return v;
    }

    /// Can evaluating e change the variable (or the field of some object)?
    bool MayChange(ExpressionSyntax e, ISymbol? variable)
    {
        if (IsPure(e)) return false;
        if (variable == null) return true;
        var seen = new HashSet<ISymbol>(SymbolEqualityComparer.Default);
        bool Body(IMethodSymbol m) => seen.Add(m.OriginalDefinition)
            && (m.IsVirtual || m.IsAbstract || m.IsOverride || m.DeclaringSyntaxReferences.FirstOrDefault()?.GetSyntax() is not MethodDeclarationSyntax d
                || In(d, comp.GetSemanticModel(d.SyntaxTree)));
        bool Target(ExpressionSyntax t, SemanticModel model) => Kind(model.GetTypeInfo(t).Type) == VK.Obj
            || SymbolEqualityComparer.Default.Equals(model.GetSymbolInfo(t).Symbol?.OriginalDefinition, variable.OriginalDefinition);
        bool In(SyntaxNode node, SemanticModel model) => node.DescendantNodesAndSelf().Any(n => n switch
        {
            AssignmentExpressionSyntax a => Target(a.Left, model),
            PostfixUnaryExpressionSyntax u => Target(u.Operand, model),
            PrefixUnaryExpressionSyntax u when u.Kind() is SyntaxKind.PreIncrementExpression or SyntaxKind.PreDecrementExpression => Target(u.Operand, model),
            // a method cannot reach the local variables of its caller
            InvocationExpressionSyntax i => variable is not (ILocalSymbol or IParameterSymbol)
                && (model.GetSymbolInfo(i).Symbol is not IMethodSymbol m || Intrinsic(m) == null && Body(m)),
            BaseObjectCreationExpressionSyntax o => variable is not (ILocalSymbol or IParameterSymbol) && IsUserClass(model.GetTypeInfo(o).Type),
            _ => false,
        });
        return In(e, cur.Model);
    }

    Var? EmitAssignment(AssignmentExpressionSyntax a)
    {
        if (ElemTarget(a.Left) is var (la, li)) return EmitElemAssign(a, la, li);
        if (EmitIndexAssign(a)) return null;
        var sym = cur.Model.GetSymbolInfo(a.Left).Symbol;
        if (sym is IPropertySymbol { IsStatic: true } sp && EmitStaticPropSet(sp, a)) return null;
        if (EmitRefAssign(a, sym)) return null;
        // Entity property
        if (sym is IPropertySymbol prop && a.Left is MemberAccessExpressionSyntax ma && Kind(prop.ContainingType) == VK.Entity)
        {
            if (!a.IsKind(SyntaxKind.SimpleAssignmentExpression))
                throw new UnsupportedException(a, "Entity properties only support plain '=' assignment.");
            EmitEntitySet(GetEnt(ma.Expression), prop, a.Right);
            return null;
        }
        if (sym is IPropertySymbol lprop && EmitLibPropertySet(lprop, a.Left as MemberAccessExpressionSyntax, a)) return null;
        var v = GetVar(a.Left);
        if (sym is ILocalSymbol or IParameterSymbol && v is not (ScoreVar or NStrVar)) CheckReassign(sym, a);
        switch (v)
        {
            case ScoreVar sv:
                if (a.IsKind(SyntaxKind.SimpleAssignmentExpression)) AssignHolder(sv, a.Right);
                else
                {
                    var op = a.Kind() switch
                    {
                        SyntaxKind.AddAssignmentExpression => '+', SyntaxKind.SubtractAssignmentExpression => '-',
                        SyntaxKind.MultiplyAssignmentExpression => '*', SyntaxKind.DivideAssignmentExpression => '/',
                        SyntaxKind.ModuloAssignmentExpression => '%',
                        _ => throw new UnsupportedException(a, $"Unsupported assignment operator: {a.OperatorToken.Text}"),
                    };
                    // x += x++: the old value of x counts, so it is read before the right side
                    string target = volatileScores.Contains(sv.Holder) ? ReadVolatile(sv.Holder) : MayChange(a.Right, sym) ? ToTemp(new ScoreOp(sv.Holder)) : sv.Holder;
                    ApplyOp(target, op, EvalNum(a.Right, sv.Kind), sv.Kind, HintFor(a, a.OperatorToken, op, sv.Kind, null, null));
                    if (target != sv.Holder) SetHolder(sv.Holder, new ScoreOp(target));
                }
                return sv;
            case NStrVar nsv:
                if (a.IsKind(SyntaxKind.AddAssignmentExpression))
                {
                    string old = nsv.Path;
                    if (MayChange(a.Right, sym)) Emit($"data modify storage {Storage} {old = TempPath()} set from storage {Storage} {nsv.Path}");
                    var parts = new List<SPart> { new SPath(old) };
                    StrParts(a.Right, parts);
                    StrFromParts(parts, nsv.Path, a);
                }
                else if (!a.IsKind(SyntaxKind.SimpleAssignmentExpression)) throw new UnsupportedException(a, "Only = and += work on NString.");
                else StrInto(a.Right, nsv.Path);
                return null;
            case TeamVar or RegionVar or ClipVar:
                if (sym is ILocalSymbol) { SetLocal(sym, EvalCtObj(a.Right)); return null; }
                throw new UnsupportedException(a, "Static teams / objectives cannot be reassigned.");
            case StrVar:
                if (!a.IsKind(SyntaxKind.SimpleAssignmentExpression)) throw new UnsupportedException(a, "Compile-time strings only support '='. Use NString for runtime strings.");
                SetLocal(sym!, new StrVar(ConstString(a.Right)));
                return null;
            case EntVar:
                SetLocal(sym!, GetEnt(a.Right)); return null;
            case PosVar:
                SetLocal(sym!, new PosVar(Snapshot(EvalPos(a.Right)))); return null;
            case ArrVar:
                if (!a.IsKind(SyntaxKind.SimpleAssignmentExpression)) throw new UnsupportedException(a, "Only '=' works on array variables.");
                if (sym is not ILocalSymbol) throw new UnsupportedException(a, $"{(sym is IParameterSymbol ? "Array parameters" : sym!.IsStatic ? "Static array fields" : "Array fields")} cannot be reassigned (set their elements instead).");
                SetLocal(sym, ArrayValue(a.Right, sym.Name, ElemKind(((ILocalSymbol)sym).Type)));
                return null;
            case BlockVar or RefVar or ButtonVar or TextVar or GuiVar or ItemVar:
                if (sym is IFieldSymbol) throw new UnsupportedException(a, "Static objects cannot be reassigned (use Clone() to make another).");
                SetLocal(sym!, EvalLibObject(a.Right, Kind(cur.Model.GetTypeInfo(a.Left).Type), sym));
                if (a.Right is BaseObjectCreationExpressionSyntax || IsCloneCall(a.Right, out _)) RegisterObject(cur.Locals[sym!], sym!, a);
                return null;
        }
        throw new UnsupportedException(a, "Unsupported assignment target.");
    }

    readonly List<SyntaxNode> runtimeBlocks = new(), unrolled = new();

    /// The compile-time variables, with the contents of blocks, items, texts and buttons (their properties change in place).
    sealed record Values(Dictionary<ISymbol, Var> Locals, List<(Var v, List<(System.Reflection.FieldInfo f, object? value)> fields)> Contents);

    static List<(System.Reflection.FieldInfo f, object? value)> Contents(Var v) => v.GetType()
        .GetFields(System.Reflection.BindingFlags.Public | System.Reflection.BindingFlags.Instance).Where(f => !f.IsInitOnly)
        .Select(f => (f, f.GetValue(v) switch { Dictionary<string, string> d => new Dictionary<string, string>(d), List<string> l => l.ToList(), var x => x })).ToList();

    static bool HasContents(Var v) => v is BlockVar { Mounted: null } or ItemVar or StyleVar;   // a mounted block is changed in the world

    Values SaveValues() => new(new(cur.Locals, SymbolEqualityComparer.Default), cur.Locals.Values.Where(HasContents).Distinct().Select(v => (v, Contents(v))).ToList());

    void RestoreValues(Values saved)
    {
        foreach (var (s, v) in saved.Locals) if (v is not ScoreVar) cur.Locals[s] = v;
        foreach (var (v, fields) in saved.Contents)
            foreach (var (f, value) in fields)
                f.SetValue(v, value switch { Dictionary<string, string> d => new Dictionary<string, string>(d), List<string> l => l.ToList(), _ => value });
    }

    /// Emits a branch that runs only sometimes. What it assigns to compile-time variables (strings, positions, entities, …)
    /// holds only inside it, unless every other branch leaves (keep).
    void Branch(SyntaxNode at, Action emit, bool keep = false)
    {
        var before = SaveValues();
        runtimeBlocks.Add(at);
        outside.Add((at, before));
        try { emit(); } finally { runtimeBlocks.RemoveAt(runtimeBlocks.Count - 1); outside.RemoveAt(outside.Count - 1); }
        if (!keep) RestoreValues(before);
    }

    readonly List<(SyntaxNode block, Values before)> outside = new();              // the branches being emitted
    readonly List<(InvocationExpressionSyntax call, SemanticModel model, int branches)> inlineCalls = new();   // the [Inline] calls being emitted

    /// A property of a block, item, … was set through one variable: the others that hold the same object (Item b = a, or the
    /// argument of an [Inline] method) must not read it where its value is unknown either.
    void CheckShared(Var obj, ISymbol owner, AssignmentExpressionSyntax at, string property)
    {
        static SyntaxNode? Method(SyntaxNode? n) => n?.AncestorsAndSelf().FirstOrDefault(x => x is BaseMethodDeclarationSyntax or LocalFunctionStatementSyntax);
        foreach (var (s, v) in cur.Locals.ToList())
        {
            if (!ReferenceEquals(v, obj) || SymbolEqualityComparer.Default.Equals(s, owner)) continue;
            var home = Method(s.DeclaringSyntaxReferences.FirstOrDefault()?.GetSyntax());
            if (home == null) continue;
            if (home == Method(at)) { CheckReassign(s, at, property); continue; }
            int i = inlineCalls.FindLastIndex(c => Method(c.call) == home);
            if (i < 0) continue;
            var (call, model, branches) = inlineCalls[i];
            var saved = cur.Model;
            cur.Model = model;
            try
            {
                CheckReassign(s, call, property);
                // set in a branch inside the [Inline] method
                if ((outside.Skip(branches).Any(o => o.before.Contents.Any(c => ReferenceEquals(c.v, obj))) || at.Ancestors().Any(n => n is WhileStatementSyntax or ForStatementSyntax || n is ForEachStatementSyntax && !unrolled.Contains(n)))
                    && home.DescendantNodes().OfType<IdentifierNameSyntax>().Any(r => r.SpanStart >= call.Span.End && r.Identifier.ValueText == s.Name && SymbolEqualityComparer.Default.Equals(model.GetSymbolInfo(r).Symbol, s)))
                    throw new UnsupportedException(call, $"'{s.Name}.{property}' is fixed at compile time, but this method sets it only sometimes (in an if, switch, loop or lambda), so '{s.Name}' cannot be used after the call.");
            }
            finally { cur.Model = saved; }
        }
    }

    /// Does an if / else branch or switch section never reach the statement after the if / switch?
    bool Leaves(SyntaxNode arm)
    {
        var flow = arm is SwitchSectionSyntax s ? cur.Model.AnalyzeControlFlow(s.Statements.First(), s.Statements.Last()) : cur.Model.AnalyzeControlFlow((StatementSyntax)arm);
        return flow is { Succeeded: true, EndPointIsReachable: false }
            && !(arm is SwitchSectionSyntax && flow.ExitPoints.Any(x => x is BreakStatementSyntax && EndsSection(x)));
    }

    static List<SyntaxNode> Arms(SyntaxNode block) => block switch
    {
        IfStatementSyntax i => i.Else == null ? [i.Statement] : [i.Statement, i.Else.Statement],
        SwitchStatementSyntax sw => [.. sw.Sections],
        _ => [],
    };

    /// The only branch after which the program goes on: all the others leave (return, break, continue).
    SyntaxNode? OnlyArm(SyntaxNode block)
    {
        if (block is IfStatementSyntax { Else: null } || block is SwitchStatementSyntax sw && !sw.Sections.Any(s => s.Labels.Any(l => l is DefaultSwitchLabelSyntax)) || ContainsWait(block)) return null;
        var stay = Arms(block).Where(a => !Leaves(a)).ToList();
        return stay.Count == 1 ? stay[0] : null;
    }

    /// Strings, positions, entities and other compile-time values: a value set in a branch or loop is unknown after it, and
    /// in the next round of the loop. Reading it there is an error, unless another assignment surely runs first.
    /// property: at sets this property of a block, item, … instead of the variable.
    void CheckReassign(ISymbol sym, SyntaxNode at, string? property = null)
    {
        var decl = sym.DeclaringSyntaxReferences.FirstOrDefault()?.GetSyntax();
        var root = at.Ancestors().FirstOrDefault(n => n is BaseMethodDeclarationSyntax or LocalFunctionStatementSyntax);
        if (root == null) return;
        List<IdentifierNameSyntax>? refs = null;
        bool conditional = false, left = false, onlyBreak = false;   // left: the branch ends with break / continue
        foreach (var block in at.Ancestors().TakeWhile(n => n != root))
        {
            bool header = decl != null && block is ForStatementSyntax { Declaration: { } fd } && fd.Span.Contains(decl.Span);
            if (decl != null && block.Span.Contains(decl.Span) && !header) break;
            bool loop = block is WhileStatementSyntax or DoStatementSyntax or ForStatementSyntax || block is ForEachStatementSyntax && (conditional || !unrolled.Contains(block));
            bool lambda = block is LambdaExpressionSyntax;
            if (!loop && !lambda && !runtimeBlocks.Contains(block)) continue;
            if (Arms(block).FirstOrDefault(a => a.Span.Contains(at.Span)) is { } arm)
            {
                if (Leaves(arm))
                {
                    var exits = (arm is SwitchSectionSyntax sec ? cur.Model.AnalyzeControlFlow(sec.Statements.First(), sec.Statements.Last()) : cur.Model.AnalyzeControlFlow((StatementSyntax)arm))!.ExitPoints;
                    if (exits.All(x => x is ReturnStatementSyntax)) return;   // nothing after it sees the value
                    left = true;
                    onlyBreak = exits.All(x => x is ReturnStatementSyntax or BreakStatementSyntax);
                }
                else if (OnlyArm(block) == arm) continue;   // after the block, this branch surely ran
            }
            if (!loop) conditional = true;
            refs ??= root.DescendantNodes().OfType<IdentifierNameSyntax>().Where(i => i.Identifier.ValueText == sym.Name && SymbolEqualityComparer.Default.Equals(cur.Model.GetSymbolInfo(i).Symbol, sym)).ToList();
            bool after = (loop || !left) && !header && !(loop && SurelyRan(block))
                && refs.Any(r => r.SpanStart >= block.Span.End && !OtherArm(block, r) && Reads(r, st => st.SpanStart >= block.Span.End));
            bool again = loop && !(left && onlyBreak) && refs.Any(r => block.Span.Contains(r.Span) && Reads(r, st => block.Span.Contains(st.Span)));
            if (after || again)
                throw new UnsupportedException(at, $"'{sym.Name}{(property != null ? "." + property : "")}' is fixed at compile time, so the value it gets in {(loop ? "a loop" : lambda ? "a lambda" : "an if or switch")} cannot be used {(loop ? "in the next round or after it" : "after it")}. Use it inside the block, or declare the variable there.");
            if (loop) left = false;
            if (header) break;
        }

        // The simple assignment that r is the target of: r = …, or r.property = …
        AssignmentExpressionSyntax? Sets(IdentifierNameSyntax r)
        {
            if (r.Parent is AssignmentExpressionSyntax { RawKind: (int)SyntaxKind.SimpleAssignmentExpression } a && a.Left == r) return a;
            return property != null && PropertySet(r) is { } p && ((MemberAccessExpressionSyntax)p.Left).Name.Identifier.ValueText == property ? p : null;
        }
        static AssignmentExpressionSyntax? PropertySet(IdentifierNameSyntax r) => r.Parent is MemberAccessExpressionSyntax { Parent: AssignmentExpressionSyntax { RawKind: (int)SyntaxKind.SimpleAssignmentExpression } p } m && m.Expression == r && p.Left == m ? p : null;

        // Is r a read that no assignment (accepted by where) surely comes before, in the same statement list or one around it?
        bool Reads(IdentifierNameSyntax r, Func<StatementSyntax, bool> where) => Sets(r) == null && !(property != null && PropertySet(r) != null) && !refs!.Any(x =>
            Sets(x) is { Parent: ExpressionStatementSyntax { Parent: BlockSyntax or SwitchSectionSyntax } st } a
            && !refs!.Any(y => a.Right.Span.Contains(y.Span)) && st.Span.End <= r.SpanStart && st.Parent!.Span.Contains(r.Span) && where(st));

        // Are they in different branches of one if / switch? (A loop around it is looked at when its turn comes.)
        static bool OtherArm(SyntaxNode block, SyntaxNode r) => block.Ancestors().Any(n => Arms(n) is { Count: > 1 } arms
            && arms.FindIndex(a => a.Span.Contains(block.Span)) is >= 0 and var i && arms.FindIndex(a => a.Span.Contains(r.Span)) is >= 0 and var j && i != j);

        // do { x = …; } while (…) and while (true) { x = …; … }: the body starts at least once and gets as far as this assignment
        bool SurelyRan(SyntaxNode loop)
        {
            var (body, always) = loop switch
            {
                DoStatementSyntax d => (d.Statement, true),
                WhileStatementSyntax w => (w.Statement, cur.Model.GetConstantValue(w.Condition) is { HasValue: true, Value: true }),
                ForStatementSyntax f => (f.Statement, f.Condition == null || cur.Model.GetConstantValue(f.Condition) is { HasValue: true, Value: true }),
                _ => (null, false),
            };
            if (!always || ContainsWait(loop) || at.Parent is not ExpressionStatementSyntax st) return false;
            return st == body || body is BlockSyntax b && st.Parent == b && !b.Statements.TakeWhile(x => x != st).Any(MayAbort);
        }
    }

    void SetLocal(ISymbol sym, Var v)
    {
        if (cur.Locals.ContainsKey(sym)) cur.Locals[sym] = v;
        else throw new UnsupportedException(cur.Info.Decl, $"Cannot reassign {sym.Name}.");
    }

    void AssignHolder(ScoreVar v, ExpressionSyntax e)
    {
        // the value of a volatile is computed aside and written once
        if (volatileScores.Contains(v.Holder) && !cur.Model.GetConstantValue(e).HasValue)
        {
            var t = new ScoreVar(Temp(), v.Kind);
            AssignHolder(t, e);
            SetHolder(v.Holder, new ScoreOp(t.Holder));
        }
        else if (v.Kind == VK.Bool) StoreCond(v.Holder, EvalCond(e));
        else SetHolder(v.Holder, EvalNum(e, v.Kind));
    }

    void SetHolder(string h, Operand op)
    {
        if (op is ConstOp c) Emit($"scoreboard players set {h} {c.Value}");
        else if (op is ScoreOp s && s.Holder != h)
            Emit(MayBeUnset(s.Holder)
                // a score the compiler does not own (an entity's, a player's, a mounted one) may have no value yet:
                // `operation =` would then fail and keep the old value; `store result … get` stores 0
                ? $"execute store result score {h} run scoreboard players get {s.Holder}"
                : $"scoreboard players operation {h} = {s.Holder}");
    }

    /// Holders the compiler writes itself ($locals, $static…, #constants) always have a value before they are read.
    bool MayBeUnset(string holder) => volatileScores.Contains(holder) || !(holder.StartsWith('$') || System.Text.RegularExpressions.Regex.IsMatch(holder, @"^#-?\d+ "));

    string ConstHolder(int c) { consts.Add(c); return H($"#{c}"); }

    void ApplyOp(string h, char op, Operand r, VK kind, DivHint hint = default)
    {
        // += / -= of a score that has no value fail and change nothing (= adding 0); * / % must see the 0
        if (op is not ('+' or '-') && r is ScoreOp ur && MayBeUnset(ur.Holder)) r = new ScoreOp(ToTemp(r));
        switch (op)
        {
            case '+' or '-':
                if (r is ConstOp c)
                {
                    int v = op == '+' ? c.Value : -c.Value;
                    if (v == int.MinValue) Emit($"scoreboard players operation {h} += {ConstHolder(v)}");   // |int.MinValue| does not fit (x - MIN == x + MIN)
                    else if (v != 0) Emit($"scoreboard players {(v > 0 ? "add" : "remove")} {h} {Math.Abs(v)}");
                }
                else Emit($"scoreboard players operation {h} {op}= {((ScoreOp)r).Holder}");
                break;
            case '*' when kind == VK.Double:
                // Q15.16 × Q15.16 needs a 48-bit intermediate: split into 16-bit halves (__math/dmul)
                if (r is ConstOp dm && dm.Value % DScale == 0) Emit($"scoreboard players operation {h} *= {ConstHolder(dm.Value / DScale)}");
                else if (UseCompute) ComputeInt(h, DMulExpr(new ScoreOp(h), r));
                else CallMath2("dmul", h, r);
                break;
            case '/' when kind == VK.Double:
                if (r is ConstOp dd && dd.Value != 0 && dd.Value % DScale == 0) TruncOp(h, '/', new ConstOp(dd.Value / DScale), Truncating);
                else CallMath2("ddiv", h, r);
                break;
            case '*' when kind == VK.Fixed:
                // Milli × Milli: a·b/1000 overflows 32 bits long before the result does, so split (__math/mmul)
                if (r is ConstOp fm && fm.Value % Scale == 0) Emit($"scoreboard players operation {h} *= {ConstHolder(fm.Value / Scale)}");
                else CallMath2("mmul", h, r);
                break;
            case '/' when kind == VK.Fixed:
                if (r is ConstOp fd && fd.Value != 0 && fd.Value % Scale == 0) TruncOp(h, '/', new ConstOp(fd.Value / Scale), Truncating);
                else CallMath2("mdiv", h, r);
                break;
            case '*':
                Emit($"scoreboard players operation {h} *= {Holder(r)}");
                break;
            case '/':
                TruncOp(h, '/', r, hint);
                break;
            case '%':
                // same scale on both sides, so the C# remainder works on the raw scores for every numeric type
                TruncOp(h, '%', r, kind == VK.Int ? hint : Truncating);
                break;
        }
    }

    /// Whether `/` and `%` with this hint are Minecraft's own (floor) division.
    bool Floors(DivHint hint) => hint.Mode == DivMode.Floor || hint.Mode == DivMode.Auto && McDivision();

    /// Fixed-point division and number conversions always round toward zero.
    static readonly DivHint Truncating = new(DivMode.CSharp, false);

    /// h = h / r or h % r with C# semantics: the quotient rounds toward zero and the remainder takes the
    /// sign of the dividend. (Scoreboard /= and %= floor instead: -7 / 2 = -4, -7 % 2 = 1.)
    void TruncOp(string h, char op, Operand r, DivHint hint = default)
    {
        // #/ is always C#; ~/ is always the scoreboard operation; / uses it when the result is the same anyway
        if (Floors(hint) || hint.Mode == DivMode.Auto && opts.Optimize && hint.NonNeg) { Emit($"scoreboard players operation {h} {op}= {Holder(r)}"); return; }
        if (r is ConstOp c && c.Value != 0 && c.Value != int.MinValue)
        {
            int d = Math.Abs(c.Value);
            if (d == 1)
            {
                if (op == '%') Emit($"scoreboard players set {h} 0");
                else if (c.Value < 0) Emit($"scoreboard players operation {h} *= {ConstHolder(-1)}");
                return;
            }
            if (UseCompute) { ComputeTrunc(h, op, c); return; }
            // a < 0: floor((a + d-1) / d) is the quotient rounded toward zero, and (a + d-1) mod d - (d-1) the remainder
            // (negating a first would overflow for int.MinValue)
            string s = Temp();
            Emit($"execute store success score {s} if score {h} matches ..-1");
            Emit($"execute if score {s} matches 1 run scoreboard players add {h} {d - 1}");
            Emit($"scoreboard players operation {h} {op}= {ConstHolder(d)}");
            if (op == '%') Emit($"execute if score {s} matches 1 run scoreboard players remove {h} {d - 1}");
            else if (c.Value < 0) Emit($"scoreboard players operation {h} *= {ConstHolder(-1)}");
            return;
        }
        if (UseCompute) { ComputeTrunc(h, op, r); return; }
        CallMath2(op == '/' ? "idiv" : "irem", h, r);
    }

    /// A plain scoreboard operation with a constant (for values known to be non-negative).
    void RawOp(string h, char op, int c) => Emit($"scoreboard players operation {h} {op}= {ConstHolder(c)}");

    static int? Fold(int a, char op, int b, VK kind) => op switch
    {
        '+' => a + b, '-' => a - b,
        '*' => kind switch { VK.Fixed => (int)FloorDiv((long)a * b, Scale), VK.Double => (int)FloorDiv((long)a * b, DScale), _ => a * b },
        '/' when b != 0 => kind switch { VK.Fixed => (int)((long)a * Scale / b), VK.Double => (int)Math.Clamp((long)a * DScale / b, int.MinValue, int.MaxValue), _ => a / b },
        '%' when b != 0 => a % b,
        _ => null,
    };

    string Holder(Operand op) => op switch { ConstOp c => ConstHolder(c.Value), ScoreOp s => s.Holder, _ => throw new InvalidOperationException() };

    string ToTemp(Operand op) { var t = Temp(); SetHolder(t, op); return t; }

    // ================================================================ numeric expressions
    Operand EvalNum(ExpressionSyntax e, VK target)
    {
        System.Runtime.CompilerServices.RuntimeHelpers.EnsureSufficientExecutionStack();   // an exception instead of a crash
        var cv = cur.Model.GetConstantValue(e);
        if (cv.HasValue) return new ConstOp(ScaleConstExpr(cur.Model, e, cv.Value, target));
        var src = Kind(cur.Model.GetTypeInfo(e).Type);
        return Convert(EvalRaw(e, src), src, target, e);
    }

    Operand Convert(Operand op, VK from, VK to, SyntaxNode at)
    {
        if (from == to || (from == VK.Bool && to == VK.Int)) return op;
        if (from is VK.Int or VK.Bool && IsFrac(to))
        {
            if (op is ConstOp c) return new ConstOp(c.Value * ScaleOf(to));
            var t = ToTemp(op); ApplyOp(t, '*', new ConstOp(ScaleOf(to)), VK.Int); return new ScoreOp(t);
        }
        if (IsFrac(from) && to == VK.Int)
        {
            if (op is ConstOp c) return new ConstOp(c.Value / ScaleOf(from));
            var t = ToTemp(op); ApplyOp(t, '/', new ConstOp(ScaleOf(from)), VK.Int, Truncating); return new ScoreOp(t);
        }
        // float (×1000) ↔ double (×65536): 65536/1000 = 8192/125
        if (from == VK.Fixed && to == VK.Double) return MulDiv(op, 8192, 125);
        if (from == VK.Double && to == VK.Fixed) return MulDiv(op, 125, 8192);
        if (to is VK.Unsupported) return op; // e.g. object (WriteLine(object))
        throw new UnsupportedException(at, $"Unsupported conversion: {from} -> {to}");
    }

    /// floor(op * num / den) without overflowing the intermediate product (num, den small).
    Operand MulDiv(Operand op, int num, int den)
    {
        if (op is ConstOp c) return new ConstOp((int)FloorDiv((long)c.Value * num, den));
        string q = ToTemp(op), r = ToTemp(new ScoreOp(q));
        Emit($"scoreboard players operation {q} /= {ConstHolder(den)}");
        Emit($"scoreboard players operation {r} %= {ConstHolder(den)}");
        Emit($"scoreboard players operation {q} *= {ConstHolder(num)}");
        Emit($"scoreboard players operation {r} *= {ConstHolder(num)}");
        Emit($"scoreboard players operation {r} /= {ConstHolder(den)}");
        Emit($"scoreboard players operation {q} += {r}");
        return new ScoreOp(q);
    }

    /// A constant expression as a number of kind k. Roslyn folds float / double arithmetic in floating point; the
    /// game computes it in fixed point (multiplication floors, division truncates), so a constant gets the same
    /// value as the same expression on variables.
    static int ScaleConstExpr(SemanticModel model, ExpressionSyntax e, object? v, VK k) =>
        IsFrac(k) && v is not (null or bool or string) && FoldFrac(model, e, k) is int f ? f : ScaleConst(v, k);

    static int ConvertScaled(int v, VK from, VK to) =>
        from == to ? v
        : from == VK.Fixed && to == VK.Double ? (int)Math.Clamp(FloorDiv((long)v * 8192, 125), int.MinValue, int.MaxValue)
        : from == VK.Double && to == VK.Fixed ? (int)FloorDiv((long)v * 125, 8192)
        : v;

    static int? FoldFrac(SemanticModel model, ExpressionSyntax e, VK k)
    {
        var cv = model.GetConstantValue(e);
        if (!cv.HasValue || cv.Value is null or bool or string) return null;
        var ek = Kind(model.GetTypeInfo(e).Type);
        if (!IsFrac(ek)) return ScaleConst(cv.Value, k);
        int? inner;
        switch (e)
        {
            case ParenthesizedExpressionSyntax p: return FoldFrac(model, p.Expression, k);
            case BinaryExpressionSyntax b when b.Kind() is SyntaxKind.AddExpression or SyntaxKind.SubtractExpression or SyntaxKind.MultiplyExpression or SyntaxKind.DivideExpression:
            {
                if (FoldFrac(model, b.Left, ek) is not int l || FoldFrac(model, b.Right, ek) is not int r) return null;
                char op = b.Kind() switch { SyntaxKind.AddExpression => '+', SyntaxKind.SubtractExpression => '-', SyntaxKind.MultiplyExpression => '*', _ => '/' };
                return Fold(l, op, r, ek) is int f ? ConvertScaled(f, ek, k) : null;
            }
            case PrefixUnaryExpressionSyntax u when u.IsKind(SyntaxKind.UnaryMinusExpression):
                inner = FoldFrac(model, u.Operand, ek); break;
            case PrefixUnaryExpressionSyntax u when u.IsKind(SyntaxKind.UnaryPlusExpression):
                return FoldFrac(model, u.Operand, k);
            case CastExpressionSyntax c:
                return FoldFrac(model, c.Expression, ek) is int cf ? ConvertScaled(cf, ek, k) : null;
            case LiteralExpressionSyntax: return ScaleConst(cv.Value, k);
            // a named constant (Math.PI / 4) stays exact: the whole expression is rounded once, as Roslyn computed it
            default: return null;
        }
        return inner is int i ? ConvertScaled(-i, ek, k) : null;
    }

    static int ScaleConst(object? v, VK k) => v switch
    {
        bool b => b ? 1 : 0,
        null => 0,
        char c => ScaleConst((int)c, k),
        _ when IsFrac(k) => (int)Math.Clamp(Math.Round(System.Convert.ToDouble(v, CultureInfo.InvariantCulture) * ScaleOf(k)), int.MinValue, int.MaxValue),
        _ => (int)System.Convert.ToDouble(v, CultureInfo.InvariantCulture),
    };

    Operand EvalRaw(ExpressionSyntax e, VK kind)
    {
        switch (e)
        {
            case ParenthesizedExpressionSyntax p: return EvalNum(p.Expression, kind);
            case DefaultExpressionSyntax or LiteralExpressionSyntax { RawKind: (int)SyntaxKind.DefaultLiteralExpression }: return new ConstOp(0);
            case ElementAccessExpressionSyntax iea when IndexerIntrinsic(iea) is string iname: return IndexGet(iname, iea, kind);
            case MemberAccessExpressionSyntax { Name.Identifier.ValueText: "Zero" or "One" } zm when cur.Model.GetTypeInfo(zm.Expression).Type is ITypeParameterSymbol:
                return new ConstOp(zm.Name.Identifier.ValueText == "Zero" ? 0 : ScaleOf(kind));
            case IdentifierNameSyntax or MemberAccessExpressionSyntax:
            {
                var sym = cur.Model.GetSymbolInfo(e).Symbol;
                if (sym is IPropertySymbol prop && e is MemberAccessExpressionSyntax ma && Kind(prop.ContainingType) == VK.Entity)
                    return EntityGet(GetEnt(ma.Expression), prop, kind, e);
                if (sym is IPropertySymbol lprop && TryLibPropertyGet(lprop, e as MemberAccessExpressionSyntax, kind) is Operand lop)
                    return lop;
                if (sym is IPropertySymbol { Name: "Length" } && e is MemberAccessExpressionSyntax lm2 && ArrOf(lm2.Expression) is ArrVar wa)
                    return new ConstOp(wa.Length);
                if (sym is IPropertySymbol { Name: "Length" } && e is MemberAccessExpressionSyntax lm && ArrayOf(lm.Expression) is IFieldSymbol la)
                    return new ConstOp(arrays[la].Count);
                var gv = GetVar(e);
                if (gv is ConstVar cvv) return new ConstOp(cvv.Value);
                if (gv is ScoreVar sv) return new ScoreOp(sv.Holder);
                throw new UnsupportedException(e, $"Cannot use this value as a number: {e}");
            }
            case BinaryExpressionSyntax bb when kind == VK.Bool:
            {
                if (!IsComparison(bb) && !bb.IsKind(SyntaxKind.LogicalAndExpression) && !bb.IsKind(SyntaxKind.LogicalOrExpression)
                    && !bb.IsKind(SyntaxKind.EqualsExpression) && !bb.IsKind(SyntaxKind.NotEqualsExpression))
                    throw new UnsupportedException(bb, bb.OperatorToken.Text switch
                    {
                        "&" => "'&' is not supported for bool: use '&&'.",
                        "|" => "'|' is not supported for bool: use '||'.",
                        "^" => "'^' is not supported for bool: use '!='.",
                        var o => $"Unsupported operator: {o}",
                    });
                var bc = EvalCond(bb);
                return bc.Const is bool cb ? new ConstOp(cb ? 1 : 0) : new ScoreOp(Materialize(bc));
            }
            case BinaryExpressionSyntax b when kind != VK.Bool:
            {
                char op = b.Kind() switch
                {
                    SyntaxKind.AddExpression => '+', SyntaxKind.SubtractExpression => '-', SyntaxKind.MultiplyExpression => '*',
                    SyntaxKind.DivideExpression => '/', SyntaxKind.ModuloExpression => '%',
                    _ => throw new UnsupportedException(b, $"Unsupported operator: {b.OperatorToken.Text}"),
                };
                var hint = HintFor(b, b.OperatorToken, op, kind, b.Left, b.Right);
                var lv = EvalNum(b.Left, kind);
                if (lv is ConstOp lc)
                {
                    var rv = EvalNum(b.Right, kind);
                    // constants that are not Roslyn constants (arguments of [Inline] methods) divide like run-time values
                    if (rv is ConstOp rc && op is '/' or '%' && kind == VK.Int && rc.Value != 0 && Floors(hint))
                    {
                        long fq = FloorDiv(lc.Value, rc.Value);
                        return new ConstOp(unchecked((int)(op == '/' ? fq : lc.Value - fq * rc.Value)));
                    }
                    if (rv is ConstOp rc2 && Fold(lc.Value, op, rc2.Value, kind) is int folded) return new ConstOp(folded);
                    var t0 = ToTemp(lc); ApplyOp(t0, op, rv, kind, hint); return new ScoreOp(t0);
                }
                var t = ToTemp(lv);
                ApplyOp(t, op, EvalNum(b.Right, kind), kind, hint);
                return new ScoreOp(t);
            }
            case ElementAccessExpressionSyntax wea when ElemTarget(wea) is var (ra, ri):
                return ArrGet(ra, ri, wea);
            case ElementAccessExpressionSyntax ea when ArrayOf(ea.Expression) is IFieldSymbol af:
                return ArrayElement(af, EvalNum(ea.ArgumentList.Arguments[0].Expression, VK.Int), ea);
            case PrefixUnaryExpressionSyntax u when u.IsKind(SyntaxKind.UnaryMinusExpression):
            {
                var uv = EvalNum(u.Operand, kind);
                if (uv is ConstOp uc) return new ConstOp(-uc.Value);
                var t = ToTemp(uv);
                Emit($"scoreboard players operation {t} *= {ConstHolder(-1)}");
                return new ScoreOp(t);
            }
            case PrefixUnaryExpressionSyntax u when u.IsKind(SyntaxKind.UnaryPlusExpression): return EvalNum(u.Operand, kind);
            case PrefixUnaryExpressionSyntax u when u.IsKind(SyntaxKind.PreIncrementExpression) || u.IsKind(SyntaxKind.PreDecrementExpression):
                return AfterWrite(IncDec(u.Operand, u.IsKind(SyntaxKind.PreIncrementExpression)).Holder);
            case PostfixUnaryExpressionSyntax u when ElemTarget(u.Operand) is var (pa, pi):
                return ElemIncDec(pa, pi, u.IsKind(SyntaxKind.PostIncrementExpression), true, u);
            case PostfixUnaryExpressionSyntax u:
            {
                var v = GetVar(u.Operand) as ScoreVar ?? throw new UnsupportedException(u, "++/-- only works on numeric variables.");
                var t = ToTemp(new ScoreOp(v.Holder));
                IncDec(u.Operand, u.IsKind(SyntaxKind.PostIncrementExpression));
                return new ScoreOp(t);
            }
            case AssignmentExpressionSyntax a:
                return EmitAssignment(a) is ScoreVar asv ? AfterWrite(asv.Holder) : throw new UnsupportedException(a, "This assignment expression cannot be used as a value.");
            case InvocationExpressionSyntax inv:
                return EmitInvocation(inv, true) ?? throw new UnsupportedException(inv, "This method does not return a value.");
            case ConditionalExpressionSyntax ce:
            {
                Cond? cc = null;
                var ccmds = Capture(() => cc = EvalCond(ce.Condition));
                if (ccmds.Count == 0 && cc!.Const is bool cb) return EvalNum(cb ? ce.WhenTrue : ce.WhenFalse, kind);
                var t = Temp();
                TernaryInto(t, ce, kind);
                return new ScoreOp(t);
            }
            case CastExpressionSyntax c:
            {
                var innerKind = Kind(cur.Model.GetTypeInfo(c.Expression).Type);
                return Convert(EvalNum(c.Expression, innerKind), innerKind, kind, c);
            }
        }
        if (kind == VK.Bool && e.IsKind(SyntaxKind.LogicalNotExpression)) { var bc = EvalCond(e); return bc.Const is bool cb ? new ConstOp(cb ? 1 : 0) : new ScoreOp(Materialize(bc)); }
        throw new UnsupportedException(e, $"Unsupported expression: {e.Kind()}");
    }

    /// h = c ? a : b. Neither branch writes h before its value is complete.
    void TernaryInto(string h, ConditionalExpressionSyntax ce, VK kind)
    {
        var ct = Materialize(EvalCond(ce.Condition));
        var whenTrue = Capture(() => SetHolder(h, EvalNum(ce.WhenTrue, kind)));
        var whenFalse = Capture(() => SetHolder(h, EvalNum(ce.WhenFalse, kind)));
        EmitGuarded($"if score {ct} matches 1", whenTrue, "if");
        EmitGuarded($"if score {ct} matches 0", whenFalse, "else");
    }

    // ================================================================ conditions
    Cond EvalCond(ExpressionSyntax e)
    {
        var cv = cur.Model.GetConstantValue(e);
        if (cv.HasValue && cv.Value is bool cb) return Cond.Of(cb);
        switch (e)
        {
            case ParenthesizedExpressionSyntax p: return EvalCond(p.Expression);
            case PrefixUnaryExpressionSyntax u when u.IsKind(SyntaxKind.LogicalNotExpression): return Negate(EvalCond(u.Operand));
            case BinaryExpressionSyntax b when b.IsKind(SyntaxKind.LogicalAndExpression) || b.IsKind(SyntaxKind.LogicalOrExpression):
            {
                bool and = b.IsKind(SyntaxKind.LogicalAndExpression);
                var l = EvalCond(b.Left);
                if (l.Const is bool lc) { if (lc == and) return EvalCond(b.Right); return Cond.Of(lc); }
                Cond r = null!;
                var rSetup = Capture(() => r = EvalCond(b.Right));
                if (and && rSetup.Count == 0) return r.Const switch { true => l, false => Cond.Of(false), _ => new(l.Parts.Concat(r.Parts).ToList(), null) };
                // Short-circuit: evaluate the right side only when needed
                string t = Materialize(l);
                // (in an || the flag is already 0 here, so a compound right side only has to set it)
                rSetup.AddRange(!and && Compound(r) ? new() { $"execute {string.Join(" ", r.Parts)} run scoreboard players set {t} 1" } : StoreCondCmds(t, r));
                EmitGuarded($"if score {t} matches {(and ? 1 : 0)}", rSetup, and ? "and" : "or");
                return Cond.Of($"if score {t} matches 1");
            }
            case BinaryExpressionSyntax b when (b.IsKind(SyntaxKind.EqualsExpression) || b.IsKind(SyntaxKind.NotEqualsExpression))
                && (b.Left.IsKind(SyntaxKind.NullLiteralExpression) || b.Right.IsKind(SyntaxKind.NullLiteralExpression)):
            {
                var refSide = b.Left.IsKind(SyntaxKind.NullLiteralExpression) ? b.Right : b.Left;
                var exists = Cond.Of($"if entity {GetRef(refSide).Selector}");
                return b.IsKind(SyntaxKind.NotEqualsExpression) ? exists : Negate(exists);
            }
            case InvocationExpressionSyntax ci when Intrinsic(cur.Model.GetSymbolInfo(ci).Symbol) == "check":
                return Cond.Of("if " + ConstStr(ci.ArgumentList.Arguments[0].Expression));
            case BinaryExpressionSyntax b when IsComparison(b):
                return Compare(b);
        }
        var op = EvalNum(e, VK.Bool);
        return op is ConstOp c ? Cond.Of(c.Value != 0) : Cond.Of($"if score {((ScoreOp)op).Holder} matches 1");
    }

    static bool IsComparison(BinaryExpressionSyntax b) => b.Kind() is SyntaxKind.LessThanExpression or SyntaxKind.LessThanOrEqualExpression
        or SyntaxKind.GreaterThanExpression or SyntaxKind.GreaterThanOrEqualExpression or SyntaxKind.EqualsExpression or SyntaxKind.NotEqualsExpression;

    Cond Compare(BinaryExpressionSyntax b)
    {
        if (cur.Model.GetSymbolInfo(b).Symbol is IMethodSymbol { MethodKind: MethodKind.UserDefinedOperator } uop && Intrinsic(uop) is "nstr.eq" or "nstr.ne")
            return StrEquals(b.Left, b.Right, Intrinsic(uop) == "nstr.eq");
        if (Kind(cur.Model.GetTypeInfo(b.Left).Type) == VK.String)
        {
            string? l = TryConstString(b.Left), r = TryConstString(b.Right);
            if (l == null || r == null) throw new UnsupportedException(b, "Only compile-time strings can be compared.");
            return Cond.Of(b.IsKind(SyntaxKind.EqualsExpression) ? l == r : l != r);
        }
        var k = Kind(cur.Model.GetTypeInfo(b.Left).ConvertedType);
        if (k is not (VK.Int or VK.Fixed or VK.Double or VK.Bool)) throw new UnsupportedException(b, $"Comparisons are only supported between numbers/bools ({k}).");
        if (k == VK.Int && RemainderZeroTest(b) is Cond rz) return rz;
        var L = EvalNum(b.Left, k);
        if (L is ScoreOp && !IsPure(b.Right)) L = new ScoreOp(ToTemp(L));
        var R = EvalNum(b.Right, k);
        // `if score` on a score with no value is false for every comparison; read it as 0 like everywhere else
        if (L is ScoreOp ul && MayBeUnset(ul.Holder)) L = new ScoreOp(ToTemp(L));
        if (R is ScoreOp ur && MayBeUnset(ur.Holder)) R = new ScoreOp(ToTemp(R));
        string op = b.OperatorToken.Text;
        if (L is ConstOp && R is ScoreOp)
        {
            (L, R) = (R, L);
            op = op switch { "<" => ">", ">" => "<", "<=" => ">=", ">=" => "<=", _ => op };
        }
        if (L is ConstOp lc2 && R is ConstOp rc2) // both constant at runtime (rare)
            return Cond.Of(op switch { "<" => lc2.Value < rc2.Value, "<=" => lc2.Value <= rc2.Value, ">" => lc2.Value > rc2.Value, ">=" => lc2.Value >= rc2.Value, "==" => lc2.Value == rc2.Value, _ => lc2.Value != rc2.Value });
        string lh = ((ScoreOp)L).Holder;
        if (R is ConstOp c)
        {
            int v = c.Value;
            return op switch
            {
                "<" => Cond.Of($"if score {lh} matches ..{v - 1}"),
                "<=" => Cond.Of($"if score {lh} matches ..{v}"),
                ">" => Cond.Of($"if score {lh} matches {v + 1}.."),
                ">=" => Cond.Of($"if score {lh} matches {v}.."),
                "==" => Cond.Of($"if score {lh} matches {v}"),
                _ => Cond.Of($"unless score {lh} matches {v}"),
            };
        }
        string rh = ((ScoreOp)R).Holder;
        return op switch
        {
            "==" => Cond.Of($"if score {lh} = {rh}"),
            "!=" => Cond.Of($"unless score {lh} = {rh}"),
            _ => Cond.Of($"if score {lh} {op} {rh}"),
        };
    }

    /// `a % b == 0` / `!= 0`: whether the remainder is zero does not depend on its sign, so the floored scoreboard
    /// %= answers it directly, without the sign handling of C# division. (By zero, both leave a unchanged.)
    Cond? RemainderZeroTest(BinaryExpressionSyntax b)
    {
        if (!b.IsKind(SyntaxKind.EqualsExpression) && !b.IsKind(SyntaxKind.NotEqualsExpression)) return null;
        bool IsZero(ExpressionSyntax e) => cur.Model.GetConstantValue(e) is { HasValue: true, Value: 0 };
        var side = IsZero(b.Right) ? b.Left : IsZero(b.Left) ? b.Right : null;
        while (side is ParenthesizedExpressionSyntax p) side = p.Expression;
        if (side is not BinaryExpressionSyntax m || !m.IsKind(SyntaxKind.ModuloExpression)
            || Kind(cur.Model.GetTypeInfo(m).Type) != VK.Int || cur.Model.GetConstantValue(m).HasValue) return null;
        string t = ToTemp(EvalNum(m.Left, VK.Int));
        var divisor = EvalNum(m.Right, VK.Int);
        Emit($"scoreboard players operation {t} %= {Holder(divisor)}");
        return Cond.Of($"{(b.IsKind(SyntaxKind.EqualsExpression) ? "if" : "unless")} score {t} matches 0");
    }

    static bool IsPure(ExpressionSyntax e) => !e.DescendantNodesAndSelf().Any(n =>
        n is InvocationExpressionSyntax or AssignmentExpressionSyntax or PostfixUnaryExpressionSyntax
        || n.IsKind(SyntaxKind.PreIncrementExpression) || n.IsKind(SyntaxKind.PreDecrementExpression));

    Cond Negate(Cond c)
    {
        if (c.Const is bool b) return Cond.Of(!b);
        if (!Compound(c))
        {
            var p = c.Parts[0];
            return Cond.Of(p.StartsWith("if ") ? "unless " + p[3..] : "if " + p[7..]);
        }
        return Cond.Of($"if score {Materialize(c)} matches 0");
    }

    string Materialize(Cond c) { var t = Temp(); StoreCond(t, c); return t; }
    void StoreCond(string h, Cond c)
    {
        // the reset below must neither change what the condition reads nor be seen by others
        if (Compound(c) && (volatileScores.Contains(h) || Reads(c, h))) SetHolder(h, new ScoreOp(Materialize(c)));
        else cur.Sink.AddRange(StoreCondCmds(h, c));
    }

    /// 'execute store success … if A if B' stores nothing at all when A fails (only the last condition of a chain
    /// reports its failure), so a condition of several parts resets the score first.
    static List<string> StoreCondCmds(string h, Cond c) =>
        c.Const is bool b ? new() { $"scoreboard players set {h} {(b ? 1 : 0)}" }
        : Compound(c) ? new() { $"scoreboard players set {h} 0", $"execute {string.Join(" ", c.Parts)} run scoreboard players set {h} 1" }
        : new() { $"execute store success score {h} {c.Parts[0]}" };

    /// More than one execute subcommand (also a Check("…") string that contains several).
    static bool Compound(Cond c) => c.Const == null && (c.Parts.Count != 1
        || System.Text.RegularExpressions.Regex.IsMatch(c.Parts[0], @"^(?!if |unless )|\s(?:if|unless|as|at|positioned|rotated|facing|anchored|align|in|on)\s"));

    static bool Reads(Cond c, string h)
    {
        int sp = h.IndexOf(' ');
        string name = h[0] is '$' or '#' ? h[..sp] : h[(sp + 1)..];   // an entity's score: any use of the objective
        return c.Parts.Any(p => p.Contains(name, StringComparison.Ordinal));
    }

    // ================================================================ variables
    Var DeclaredVar(ExpressionSyntax e)
    {
        if (ElemTarget(e) is var (ga, gi))
            return gi is ConstOp gc ? new ScoreVar(ElemHolder(ga, gc.Value, e), ga.Elem) : throw new UnsupportedException(e, "A runtime array index cannot be used here.");
        if (e is ThisExpressionSyntax) return cur.ThisObj != null ? cur.ThisObj : ThisRef(e);
        if (e is ElementAccessExpressionSyntax sea && IndexerIntrinsic(sea) == "score.index") return ScoreIndex(sea);
        var sym = cur.Model.GetSymbolInfo(e).Symbol;
        if (sym == null) throw new UnsupportedException(e, $"Unknown symbol: {e}");
        if (cur.Locals.TryGetValue(sym, out var v)) return v;
        if (ObjField(e, sym) is Var of) return of;
        if (sym is IFieldSymbol xf)
        {
            if (objStatics.TryGetValue(xf, out var ov)) return ov;
            if (nbtStatics.TryGetValue(xf, out var nv)) return nv;
            if (mountedStatics.TryGetValue(xf, out var mv)) return mv;
            if (teamStatics.TryGetValue(xf, out var tv)) return tv;
        }
        if (sym is IFieldSymbol { IsStatic: false } ef && IsEntityClass(ef.ContainingType))
        {
            var fk = Kind(ef.Type);
            if (fk is not (VK.Int or VK.Bool or VK.Fixed or VK.Double))
                throw new UnsupportedException(e, $"The field '{ef.Name}' of the entity class '{ef.ContainingType.Name}' has the type '{ef.Type.ToDisplayString()}', but entity fields are scoreboard scores (int, bool, Milli, Q16, double). Use a score field, or keep run-time strings (NString) in a static field, an NArray or storage.");
            var recv = e is MemberAccessExpressionSyntax ma ? GetRef(ma.Expression) : ThisRef(e);
            return new ScoreVar(FieldHolder(recv, ef), fk);
        }
        if (sym is IFieldSymbol f && statics.TryGetValue(f, out var sv)) return sv;
        if (sym is IFieldSymbol gf && guiStatics.TryGetValue(gf, out var gv)) return gv;
        if (sym is IFieldSymbol af2 && arrFields.TryGetValue(af2, out var arv)) return arv;
        if (sym is IFieldSymbol itf && itemStatics.TryGetValue(itf, out var itv)) return itv;
        if (sym is ILocalSymbol) throw new UnsupportedException(e, ""); // its declaration already failed (error reported there)
        if (sym is IFieldSymbol sf && arrays.ContainsKey(sf)) throw new UnsupportedException(e, $"Use {sf.Name}[index] (arrays are compile-time tables).");
        throw new UnsupportedException(e, $"Cannot use '{sym.Name}' as a variable here.");
    }

    EntVar GetEnt(ExpressionSyntax e)
    {
        if (IsCloneCall(e, out var src)) return CloneEntity(GetEnt(src), EntityTag("clone"));   // a temporary object
        if (Intrinsic(cur.Model.GetSymbolInfo(e).Symbol) == "ray.entity")
            return new EntVar(RayTag(RayOf(((MemberAccessExpressionSyntax)Unparen(e)).Expression).Id, "e")) { Spawned = true };
        var v = Unparen(e) is InvocationExpressionSyntax && EvalRefExpr(Unparen(e)) is { } found ? found : GetVar(e);   // Entities.First<Entity>(…)
        // an [Entity] class derived from a display (class Inter : ItemDisplay) is a reference; the Entity members work on its selector
        if (v is RefVar rv && IsEntityType(cur.Model.GetTypeInfo(e).Type))
            return new EntVar(rv.Tag ?? "ref") { Selector = SingleSelOf(Resolve(rv).Selector), Spawned = true };
        var ev = v as EntVar ?? throw new UnsupportedException(e, "Expected an Entity variable.");
        CheckNotDisposed(ev, e);
        return ev;
    }

    static string SingleSelOf(string s) => (s.StartsWith("@e") || s.StartsWith("@a")) && !s.Contains("limit=") ? s.TrimEnd(']') + (s.EndsWith(']') ? ",limit=1]" : "[limit=1]") : s;

    string Sel(EntVar ev) => ev.Selector ?? $"@e[tag={ev.Tag},limit=1]";

    string? ConstString(ExpressionSyntax e)
    {
        var cv = cur.Model.GetConstantValue(e);
        if (cv.HasValue) return cv.Value as string;
        if (TryConstString(e) is string cs) return cs;
        var sym = cur.Model.GetSymbolInfo(e).Symbol;
        if (sym != null && cur.Locals.TryGetValue(sym, out var v) && v is StrVar s) return s.Value;
        throw new UnsupportedException(e, "Strings must be compile-time constants (runtime string operations are not supported).");
    }

    // ================================================================ calls
    internal static string? Intrinsic(ISymbol? s) => s?.GetAttributes().FirstOrDefault(a => a.AttributeClass?.Name == "IntrinsicAttribute")?.ConstructorArguments[0].Value as string;
    static bool HasAttr(ISymbol s, string name) => s.GetAttributes().Any(a => a.AttributeClass?.Name == name);

    Operand? EmitInvocation(InvocationExpressionSyntax inv, bool want)
    {
        var sym = cur.Model.GetSymbolInfo(inv).Symbol as IMethodSymbol
            ?? throw new UnsupportedException(inv, $"Cannot resolve method: {inv.Expression}");
        var intr = Intrinsic(sym);
        if (intr != null) return EmitIntrinsic(intr, inv);
        if (HasAttr(sym, "InlineAttribute")) return EmitInline(sym, inv, want, out _);
        if (externs.TryGetValue(sym.OriginalDefinition, out var ext)) return EmitExternal(ext, sym, inv, want);

        // an instance method of a plain class: resolve virtual calls from the object's class
        ObjVar? recvObj = null;
        if (!sym.IsStatic && IsUserClass(sym.ContainingType))
        {
            recvObj = inv.Expression is MemberAccessExpressionSyntax om && om.Expression is not BaseExpressionSyntax
                    ? Unparen(om.Expression) is InvocationExpressionSyntax rc && !inv.ArgumentList.Arguments.Any(a => MayCall(a.Expression)) ? CallObj(rc) : GetObj(om.Expression)
                : cur.ThisObj ?? throw new UnsupportedException(inv, "No object here.");
            if (inv.Expression is not MemberAccessExpressionSyntax { Expression: BaseExpressionSyntax }) sym = Devirtualize(sym, recvObj.Type);
            if (sym.IsAbstract) throw new UnsupportedException(inv, $"{recvObj.Type.Name} does not implement {sym.Name}.");
        }
        var args = inv.ArgumentList.Arguments;
        Dictionary<int, List<string>>? made = null;   // arrays created in the argument list
        var callee = TakesArrays(sym) ? arrayCalls[inv] = ArrayFn(sym, recvObj?.Type, args, inv, recvObj, out made) : recvObj != null ? GetMethodFor(sym, recvObj.Type, inv) : GetFn(sym, inv);
        if (recvObj != null || callee.Params.Values.Any(p => p is ObjVar or NStrVar or NArrVar) || callee.RetVal != null)
        {
            if (IsRecursiveCall(callee.Sym)) throw new UnsupportedException(inv, "Recursive methods cannot take or return objects, NString or NArray yet.");
            BindArgs(callee, sym, args, inv, made);
            if (recvObj != null) EmitObjCall(callee, sym, inv, recvObj);
            else { Emit($"function {callee.Path}"); CopyBackArgs(callee, sym, args); }
            if (!want || sym.ReturnsVoid || callee.RetVal != null) return null;
            return new ScoreOp(ToTemp(new ScoreOp(callee.Ret)));
        }
        bool rec = IsRecursiveCall(callee.Sym);
        int site = 0;
        // an argument that calls a method (maybe this one) would overwrite the parameters already set
        bool spill = !rec && args.Count > 1 && args.Skip(1).Any(a => a.Expression.DescendantNodesAndSelf().OfType<InvocationExpressionSyntax>()
            .Any(i => cur.Model.GetSymbolInfo(i).Symbol is IMethodSymbol ms && Intrinsic(ms) == null));
        if (rec || spill)
        {
            if (rec && (cur.Info.Decl.Body != null && ContainsWait(cur.Info.Decl.Body) || callee.Decl.Body != null && ContainsWait(callee.Decl.Body)))
                throw new UnsupportedException(inv, "Recursive methods cannot use Wait().");
            // Arguments first (they may read the parameters this call overwrites), then save this frame
            var vals = new Operand?[args.Count];
            for (int i = 0; i < args.Count; i++)
                if (made != null && made.TryGetValue(i, out var fill)) cur.Sink.AddRange(fill);
                else if (callee.Params[ParamOf(sym, args, i).OriginalDefinition] is ScoreVar sv)
                {
                    if (sv.Kind == VK.Bool) { string t = Temp(); StoreCond(t, EvalCond(args[i].Expression)); vals[i] = new ScoreOp(t); }
                    else { var v = EvalNum(args[i].Expression, sv.Kind); vals[i] = v is ScoreOp so ? new ScoreOp(ToTemp(so)) : v; }
                }
            if (rec) site = cur.Info.Sites++;
            if (rec) Emit($"function {FrameFn("save", site)}");
            for (int i = 0; i < args.Count; i++)
                if (vals[i] != null) SetHolder(((ScoreVar)callee.Params[ParamOf(sym, args, i).OriginalDefinition]).Holder, vals[i]!);
        }
        BindDefaults(callee, sym, args);
        var ents = new List<(string sel, string tag, bool player)>();
        for (int i = 0; i < args.Count; i++)
        {
            var p = ParamOf(sym, args, i);
            if (!rec && !spill && made != null && made.TryGetValue(i, out var fill)) cur.Sink.AddRange(fill);
            switch (callee.Params[p.OriginalDefinition])
            {
                case ScoreVar sv: if (!rec && !spill) AssignHolder(sv, args[i].Expression); break;
                case EntVar ev:
                    ents.Add((Sel(GetEnt(args[i].Expression)), ev.Tag, false));
                    break;
                case RefVar pv:
                    ents.Add((GetRef(args[i].Expression).Selector, pv.Tag!, ClassOf(pv.Type)?.IsPlayer == true));
                    break;
            }
        }
        string recv = sym.IsStatic ? "@s" : (inv.Expression is MemberAccessExpressionSyntax rma ? GetRef(rma.Expression) : ThisRef(inv)).Selector;
        if (ents.Any(x => recv.Contains($"tag={x.tag},") || recv.Contains($"tag={x.tag}]")))   // o.F(…) inside F(o): read o before the parameter changes
        {
            string c = NewRefTag();
            Emit(ClearTag(c, recv.StartsWith("@a")));
            Emit($"tag {recv} add {c}");
            recv = $"{recv[..2]}[tag={c}]";
        }
        PassEntities(ents);
        Emit(recv == "@s" ? $"function {callee.Path}" : $"execute as {recv} at @s run function {callee.Path}");
        if (rec) Emit($"function {FrameFn("restore", site)}");
        if (!want || sym.ReturnsVoid || Kind(sym.ReturnType) == VK.Ref) return null;
        return new ScoreOp(ToTemp(new ScoreOp(callee.Ret)));
    }

    Operand? EmitIntrinsic(string name, InvocationExpressionSyntax inv)
    {
        var args = inv.ArgumentList.Arguments;
        switch (name)
        {
            case "asm":
            {
                var text = ConstString(args[0].Expression) ?? "";
                foreach (var line in text.Split('\n'))
                {
                    var l = line.Trim();
                    if (l.Length == 0) continue;
                    Emit(l.StartsWith('/') ? l[1..] : l);
                }
                return null;
            }
            case "console.writeline":
            {
                var comps = args.Count == 0 ? new List<string>() : Components(args[0].Expression);
                Emit($"tellraw @a [\"\"{string.Concat(comps.Select(c => "," + c))}]");
                return null;
            }
            case "spawn":
            {
                var ev = GetEnt(args[0].Expression);
                if (ev.TypeId == null) throw new UnsupportedException(args[0], "Unknown entity type. Create it with 'new Entity : Type x;'.");
                var pos = EvalPos(args[1].Expression);
                string t = Temp();
                Emit($"scoreboard players set {t} 0"); // stays 0 if the position entity is missing (execute doesn't run)
                Consume(args[0].Expression, ev, inv, () =>
                {
                    Emit($"tag @e[tag={ev.Tag}] remove {ev.Tag}");
                    EmitCmd($"execute store success score {t} {pos.ExecPrefix}run summon {ev.TypeId} {pos.Coords} {{Tags:[\"{ev.Tag}\",\"{OwnedTag}\"]}}", inv, pos);
                    EmitGuarded($"if score {t} matches 1", new List<string>(ev.Deferred), "init");
                });
                ev.Spawned = true;
                return new ScoreOp(t);
            }
            case "entity.kill":
                Emit($"kill {Sel(Receiver(inv))}");
                return null;
            case "display.animate":
                EmitAnimate(Receiver(inv), args[0].Expression);
                return null;
            case "entity.tp":
            {
                var ev = Receiver(inv);
                var tpos = EvalPos(args[0].Expression);
                EmitCmd(At(tpos, c => $"tp {Sel(ev)} {c}"), inv, tpos);
                return null;
            }
        }
        if (name.StartsWith("math.")) return EmitMath(name, inv);
        if (name == "xc.run") return EmitExecuteChain(inv);
        if (name.StartsWith("rt.")) return EmitRuntimeIntrinsic(name, inv);
        if (name.StartsWith("postfx.")) return EmitPostFx(name, inv);
        if (name.StartsWith("mpost.")) return EmitMPost(name, inv);
        if (name.StartsWith("actor.") || name.StartsWith("cam.")) return EmitCutscene(name, inv);
        if (name.StartsWith("model.")) return EmitModel(name, inv);
        if (name == "font.load") throw new UnsupportedException(inv, "AnimatedFont.Load returns a Text: give it to a variable or show it (p.SendMessage(AnimatedFont.Load(\"x.gif\"))).");
        if (name.StartsWith("xc.")) throw new UnsupportedException(inv, "An Execute chain must end with .Run(...): Execute.As(p).Run(() => { ... }).");
        if (name == "item.give") return EmitGive(inv);
        if (name == "obj.dispose") { EmitDispose(inv); return null; }
        if (name == "obj.clone") throw new UnsupportedException(inv, "Clone() makes a new object: assign it to a variable or pass it directly (m.GiveObject(wand.Clone(), p)).");
        if (name == "mount") return new ConstOp(1);   // bound at compile time (CollectMounts)
        if (name == "wait")
            throw new UnsupportedException(inv, "Wait() can only be used as a statement directly in a method body or inside if/else, while, for or do-while (not in switch, foreach, lambdas or expressions).");
        if (TryEmitWorldLib(name, inv, out var wr)) return wr;
        return EmitLibIntrinsic(name, inv);
    }

    EntVar Receiver(InvocationExpressionSyntax inv) =>
        inv.Expression is MemberAccessExpressionSyntax ma ? GetEnt(ma.Expression) : throw new UnsupportedException(inv, "No entity receiver.");

    /// The position of a block: whole coordinates without a decimal point.
    Pos EvalBlockPos(ExpressionSyntax e) => EvalPos(e).Block;

    /// Turns a Position expression into a compile-time position (execute context + coordinates).
    Pos EvalPos(ExpressionSyntax e)
    {
        var sym = cur.Model.GetSymbolInfo(e).Symbol;
        switch (Intrinsic(sym))
        {
            case "worldspawn":
                usesWorldSpawn = true;
                return new Pos($"at @e[type=minecraft:marker,tag={WorldSpawnTag},limit=1]", "~", "~", "~");
            case "pos.here": return Pos.Here;
            case "ray.pos" or "ray.blockpos" or "ray.front": return RayPos(Intrinsic(sym)!, ((MemberAccessExpressionSyntax)e).Expression);
            case "entity.pos": return new Pos($"at {Sel(GetEnt(((MemberAccessExpressionSyntax)e).Expression))}", "~", "~", "~");
            case "ent.pos": return new Pos($"at {(e is MemberAccessExpressionSyntax pm ? GetRef(pm.Expression) : ThisRef(e)).Selector}", "~", "~", "~");
            case "player.pos": return new Pos($"at {SelWith(GetRef(((MemberAccessExpressionSyntax)e).Expression).Selector, "limit=1")}", "~", "~", "~");
            case "pos.new":
            {
                var args = ((BaseObjectCreationExpressionSyntax)e).ArgumentList!.Arguments;
                var coords = new string[3];
                var margs = new List<(string, Operand, VK)>();
                for (int i = 0; i < 3; i++)
                {
                    // beyond ±2147483 a coordinate does not fit in a Milli: constants are written as they are (to 1/1000), ints stay ints
                    if (cur.Model.GetConstantValue(args[i].Expression) is { HasValue: true, Value: double or float or int or long } cv
                        && System.Convert.ToDouble(cv.Value) is var exact && Math.Abs(exact) < 1e12)
                    {
                        exact = Math.Round(exact, 3);
                        coords[i] = i != 1 && cv.Value is double or float ? Pos.Exact(exact) : Fmt(exact);
                        continue;
                    }
                    var k = Kind(cur.Model.GetTypeInfo(args[i].Expression).Type) == VK.Int ? VK.Int : VK.Fixed;
                    var op = EvalNum(args[i].Expression, k);
                    if (op is ConstOp c) coords[i] = i != 1 && k != VK.Int ? Pos.Exact(c.Value / (double)ScaleOf(k)) : Fmt(c.Value / (double)ScaleOf(k));
                    else { string n = $"{(i != 1 && k != VK.Int ? Pos.ExactArg : "p")}{refCounter++}"; margs.Add((n, op, k)); coords[i] = $"$({n})"; }
                }
                return new Pos("", coords[0], coords[1], coords[2]) { Args = margs.ToArray() };
            }
            case "pos.in":
            {
                var inv = (InvocationExpressionSyntax)e;
                var basePos = EvalPos(((MemberAccessExpressionSyntax)inv.Expression).Expression);
                string dim = DimOf(inv.ArgumentList.Arguments[0].Expression);
                // execute in … scales the position by the dimension's coordinate scale, so it goes before a fixed one
                if (basePos.Fixed) return basePos with { Prefix = $"in {dim} {basePos.Prefix}" };
                return basePos with { Prefix = (basePos.Prefix.Length > 0 ? basePos.Prefix + " " : "") + $"in {dim}" };
            }
            case "pos.coord" or "pos.coordblock": return CoordPos((InvocationExpressionSyntax)e, Intrinsic(sym) == "pos.coordblock");
            case "pos.spherical": return SphericalPos((InvocationExpressionSyntax)e);
            case "pos.offset":
            {
                var inv = (InvocationExpressionSyntax)e;
                var basePos = EvalPos(((MemberAccessExpressionSyntax)inv.Expression).Expression);
                if (basePos.Coords.Contains("$(")) throw new UnsupportedException(inv, "Offset() needs a position whose coordinates are constants, or relative like Position32.ToPosition(). Add the offset to the coordinates instead.");
                var d = inv.ArgumentList.Arguments.Select(a => ConstDouble(a.Expression, "Offset")).ToArray();
                return basePos.Offset(d[0], d[1], d[2]);
            }
        }
        if (e is ParenthesizedExpressionSyntax p) return EvalPos(p.Expression);
        if (GetVar(e) is PosVar pv) return pv.Pos;
        throw new UnsupportedException(e, "Unsupported Position expression.");
    }

    /// A Position variable keeps the coordinates of the moment it is assigned, whatever happens to the scores they came from.
    Pos Snapshot(Pos p) => p.Args.Length == 0 ? p : p with { Args = p.Args.Select(a => a.op is ScoreOp ? (a.name, new ScoreOp(ToTemp(a.op)), a.kind) : a).ToArray() };

    double ConstDouble(ExpressionSyntax e, string what)
    {
        var cv = cur.Model.GetConstantValue(e);
        if (cv.HasValue) return System.Convert.ToDouble(cv.Value, CultureInfo.InvariantCulture);
        Operand? op = null;
        var cmds = Capture(() => op = EvalNum(e, VK.Fixed));
        if (cmds.Count == 0 && op is ConstOp c) return c.Value / (double)Scale;
        throw new UnsupportedException(e, $"{what} must be compile-time constants.");
    }

    static string Fmt(double d) => d.ToString("0.######", CultureInfo.InvariantCulture);

    /// "execute <context> run <cmd>" (just the command if there is no context)
    static string At(Pos p, Func<string, string> cmd) => p.Prefix.Length > 0 ? $"execute {p.Prefix} run {cmd(p.Coords)}" : cmd(p.Coords);

    // ================================================================ entity properties
    (string? nbtPath, string? nbtType, string? attr) PropInfo(IPropertySymbol p)
    {
        foreach (var a in p.GetAttributes())
        {
            if (a.AttributeClass?.Name == "NbtAttribute") return ((string)a.ConstructorArguments[0].Value!, (string)a.ConstructorArguments[1].Value!, null);
            if (a.AttributeClass?.Name == "McAttributeAttribute") return (null, null, $"minecraft:{prof.AttributePrefix}{a.ConstructorArguments[0].Value}");
        }
        return (null, null, null);
    }

    void EmitEntitySet(EntVar ev, IPropertySymbol p, ExpressionSyntax value)
    {
        CheckSince(p, value);
        var (path, type, attr) = PropInfo(p);
        if (path != null && IsDisplayNbtType(type!)) { EmitDisplaySet(ev, p, path, type!, value); return; }
        var kind = Kind(p.Type);
        var cv = cur.Model.GetConstantValue(value);
        string cmd;
        if (path != null)
        {
            if (p.SetMethod == null || type is "int[]" or "string") throw new UnsupportedException(value, $"{p.Name} is read-only.");
            if (cv.HasValue) cmd = $"data modify entity {Sel(ev)} {path} set value {NbtLiteral(cv.Value!, type!)}";
            else
            {
                string h = ev.Spawned ? Holder(EvalNum(value, kind)) : StableCopy(ev, p, value, kind);
                cmd = $"execute store result entity {Sel(ev)} {path} {type} {InvScale(kind)} run scoreboard players get {h}";
            }
        }
        else if (attr != null)
        {
            if (cv.HasValue) cmd = $"attribute {Sel(ev)} {attr} base set {FormatNum(cv.Value!)}";
            else
            {
                // Runtime value: pass it through a function macro (1.20.2+)
                if (!prof.Macros)
                    throw new UnsupportedException(value, $"Setting {p.Name} from a runtime value needs function macros (1.20.2+). Use '#if MC_1_20_2_OR_GREATER' or raise the minimum target version.");
                string h = ev.Spawned ? Holder(EvalNum(value, kind)) : StableCopy(ev, p, value, kind);
                string macro = $"{ns}:__macro/m{macroCounter++}";
                pack.Functions[macro] = new() { $"$attribute {Sel(ev)} {attr} base set $(v)" };
                var cmds = new[]
                {
                    $"execute store result storage {Storage} arg.v double {InvScale(kind)} run scoreboard players get {h}",
                    $"function {macro} with storage {Storage} arg",
                };
                if (ev.Spawned) cur.Sink.AddRange(cmds); else ev.Deferred.AddRange(cmds);
                return;
            }
        }
        else throw new UnsupportedException(value, $"{p.Name} cannot be set.");

        if (ev.Spawned) Emit(cmd); else ev.Deferred.Add(cmd);
    }

    /// Writes to a not-yet-spawned entity are applied after summon, so copy the current value into a dedicated holder.
    string StableCopy(EntVar ev, IPropertySymbol p, ExpressionSyntax value, VK kind)
    {
        string h = H($"${ev.Tag}.{p.Name}");
        if (kind == VK.Bool) StoreCond(h, EvalCond(value)); else SetHolder(h, EvalNum(value, kind));
        return h;
    }

    Operand EntityGet(EntVar ev, IPropertySymbol p, VK kind, SyntaxNode at)
    {
        if (Intrinsic(p) == "ex.exists") return StoreT("success", $"if entity {Sel(ev)}");
        CheckSince(p, at);
        var (path, type, attr) = PropInfo(p);
        if (type == "brightness") path += ".block";
        else if (type == "scale3") path += "[0]";
        else if (type != null && IsDisplayNbtType(type)) throw new UnsupportedException(at, $"{p.Name} cannot be read.");
        string scale = ScaleOf(kind).ToString();
        string t = Temp();
        if (path != null && type is not ("int[]" or "string"))
            Emit($"execute store result score {t} run data get entity {Sel(ev)} {path} {scale}");
        else if (attr != null)
            Emit($"execute store result score {t} run attribute {Sel(ev)} {attr} get {scale}");
        else throw new UnsupportedException(at, $"{p.Name} cannot be used as a number.");
        return new ScoreOp(t);
    }

    static string NbtLiteral(object v, string type)
    {
        string n = FormatNum(v);
        if (type == "byte" && v is int iv && iv is > 127 and < 256) n = (iv - 256).ToString();   // 0–255 → signed byte
        return type switch { "byte" => (v is bool b ? (b ? "1" : "0") : n) + "b", "short" => n + "s", "long" => n + "L", "float" => n + "f", "double" => n + "d", _ => n };
    }

    static string FormatNum(object v) => v switch
    {
        bool b => b ? "1" : "0",
        float f => f.ToString("0.######", CultureInfo.InvariantCulture),
        double d => d.ToString("0.######", CultureInfo.InvariantCulture),
        _ => System.Convert.ToString(v, CultureInfo.InvariantCulture)!,
    };

    // ================================================================ text components (Console.WriteLine)
    static string Text(string s) => $"{{\"text\":{Json.Str(s)}}}";

    List<string> Components(ExpressionSyntax e)
    {
        var cv = cur.Model.GetConstantValue(e);
        if (cv.HasValue) return new() { Text(FracText(e, cv.Value) ?? cv.Value switch { null => "", bool b => b ? "True" : "False", IFormattable f => f.ToString(null, CultureInfo.InvariantCulture), var o => o.ToString()! }) };

        switch (e)
        {
            case ParenthesizedExpressionSyntax p: return Components(p.Expression);
            case ElementAccessExpressionSyntax sea when ArrayOf(sea.Expression) is IFieldSymbol stf
                && Kind(((IArrayTypeSymbol)stf.Type).ElementType) == VK.String && TryConstIndex(sea) == null:
            {
                // string table with a runtime index: copy the element to storage and show it as an nbt component
                string path = $"s{storageCounter++}";
                CopyElement(stf, EvalNum(sea.ArgumentList.Arguments[0].Expression, VK.Int), path, sea);
                return new() { StorageComp(path) };
            }
            case InterpolatedStringExpressionSyntax istr:
                return istr.Contents.SelectMany(c => c switch
                {
                    InterpolatedStringTextSyntax t => new List<string> { Text(Unbrace(t.TextToken.ValueText)) },
                    InterpolationSyntax i => Components(i.Expression),
                    _ => new List<string>(),
                }).ToList();
            case BinaryExpressionSyntax b when b.IsKind(SyntaxKind.AddExpression) && Kind(cur.Model.GetTypeInfo(b).Type) == VK.String:
                return Components(b.Left).Concat(Components(b.Right)).ToList();
            case InvocationExpressionSyntax inv:
            {
                var m = cur.Model.GetSymbolInfo(inv).Symbol as IMethodSymbol;
                if (m is { Name: "Join", ContainingType.SpecialType: SpecialType.System_String } && inv.ArgumentList.Arguments.Count == 2)
                {
                    string sep = ConstString(inv.ArgumentList.Arguments[0].Expression) ?? "";
                    if (ArrOf(inv.ArgumentList.Arguments[1].Expression) is ArrVar ja) return ArrayComps(ja, sep, inv);
                    var (sel, path) = NbtRef(inv.ArgumentList.Arguments[1].Expression);
                    return new() { $"{{\"nbt\":{Json.Str(path + "[]")},\"entity\":{Json.Str(sel)},\"separator\":{Json.Str(sep)}}}" };
                }
                if (m is { Name: "ToString" } && inv.Expression is MemberAccessExpressionSyntax tsm) return Components(tsm.Expression);
                break;
            }
            case MemberAccessExpressionSyntax ma when cur.Model.GetSymbolInfo(ma).Symbol is IPropertySymbol prop && Kind(prop.ContainingType) == VK.Entity:
            {
                var (path, type, _) = PropInfo(prop);
                if (type is "int[]" or "string")
                {
                    var (sel, p) = NbtRef(ma);
                    return new() { $"{{\"nbt\":{Json.Str(p)},\"entity\":{Json.Str(sel)}{(type == "string" ? AsText : "")}}}" };
                }
                break;
            }
        }

        if (LibComponents(e) is List<string> libComps) return libComps;
        var k = Kind(cur.Model.GetTypeInfo(e).Type);
        switch (k)
        {
            case VK.String: return new() { Text(ConstString(e) ?? "") };
            case VK.Entity: return new() { $"{{\"selector\":{Json.Str(Sel(GetEnt(e)))}}}" };
            case VK.Int: return new() { ScoreComp(Holder(EvalNum(e, VK.Int))) };
            case VK.Bool: return BoolComps(EvalCond(e));
            case VK.Fixed or VK.Double: return FixedComps(EvalNum(e, k), k);
            case VK.Array: return [Text("["), .. ArrayComps(GetArr(e), ", ", e), Text("]")];
            case VK.Obj: return ObjComps(GetObj(e), e);
            case VK.NStr: return new() { StorageComp(StrPath(e)) };
            case VK.NArr: return NArrComps(Unparen(e) is InvocationExpressionSyntax ai ? NArrResult(ai) : GetNArr(e));
            case VK.Team: return new() { Text(((TeamVar)EvalCtObj(e)).Name) };
        }
        throw new UnsupportedException(e, "This value cannot be printed.");
    }

    (string sel, string path) NbtRef(ExpressionSyntax e)
    {
        if (e is MemberAccessExpressionSyntax ma && cur.Model.GetSymbolInfo(ma).Symbol is IPropertySymbol prop && PropInfo(prop).nbtPath is string path)
            return (Sel(GetEnt(ma.Expression)), path);
        throw new UnsupportedException(e, "Only entity NBT properties are supported here (e.g. x.uuid).");
    }

    /// h = "name objective"
    static string ScoreComp(string h)
    {
        int sp = h.LastIndexOf(' ');
        return $"{{\"score\":{{\"name\":{Json.Str(h[..sp])},\"objective\":{Json.Str(h[(sp + 1)..])}}}}}";
    }

    List<string> BoolComps(Cond c)
    {
        if (c.Const is bool b) return new() { Text(b ? "True" : "False") };
        string path = $"s{storageCounter++}";
        Emit($"data modify storage {Storage} {path} set value \"False\"");
        Emit($"execute {string.Join(" ", c.Parts)} run data modify storage {Storage} {path} set value \"True\"");
        return new() { StorageComp(path) };
    }

    /// Prints a fixed-point number as "-12.345" (float) or "-12.34567" (double).
    List<string> FixedComps(Operand op, VK kind)
    {
        int scale = ScaleOf(kind), digits = kind == VK.Double ? 5 : 3;
        if (op is ConstOp c) return new() { Text((c.Value / (double)scale).ToString("0." + new string('#', digits), CultureInfo.InvariantCulture)) };
        string t = ToTemp(op), sign = $"s{storageCounter++}";
        Emit($"data modify storage {Storage} {sign} set value \"\"");
        Emit($"execute if score {t} matches ..-1 run data modify storage {Storage} {sign} set value \"-\"");
        Emit($"execute if score {t} matches ..-1 run scoreboard players operation {t} *= {ConstHolder(-1)}");
        string ip = ToTemp(new ScoreOp(t)); RawOp(ip, '/', scale);
        // fraction as a decimal integer in [0, 10^digits)
        string fr = t;   // float: the digits come straight from t (×1000)
        if (kind == VK.Double)
        {
            fr = ToTemp(new ScoreOp(t)); RawOp(fr, '%', scale);
            RawOp(fr, '*', 3125); RawOp(fr, '/', 2048); // ×100000/65536
        }
        var comps = new List<string> { StorageComp(sign), ScoreComp(ip), Text(".") };
        for (int p = digits - 1; p >= 0; p--)
        {
            string d = ToTemp(new ScoreOp(fr));
            if (p > 0) RawOp(d, '/', (int)Math.Pow(10, p));
            RawOp(d, '%', 10);
            comps.Add(ScoreComp(d));
        }
        return comps;
    }

    // ================================================================ utilities
    public static VK Kind(ITypeSymbol? t)
    {
        if (t == null) return VK.Unsupported;
        if (t is ITypeParameterSymbol tp) return subst != null && subst.TryGetValue(tp, out var ct) ? Kind(ct) : VK.Unsupported;
        if (t is IArrayTypeSymbol { Rank: 1 } arr && Kind(arr.ElementType) is VK.Int or VK.Bool or VK.Fixed or VK.Double) return VK.Array;
        switch (t.SpecialType)
        {
            case SpecialType.System_Int32 or SpecialType.System_Int16 or SpecialType.System_Byte or SpecialType.System_SByte
                or SpecialType.System_UInt16 or SpecialType.System_Int64 or SpecialType.System_Char: return VK.Int;
            case SpecialType.System_Boolean: return VK.Bool;
            case SpecialType.System_Single: return VK.Fixed;
            case SpecialType.System_Double: return VK.Double;
            case SpecialType.System_String: return VK.String;
            case SpecialType.System_Void: return VK.Void;
        }
        if (t.TypeKind == TypeKind.Enum) return VK.Int;
        string? nsName = t.ContainingNamespace?.ToDisplayString();
        if (IsEntityType(t)) return ClassOf(t) != null ? VK.Ref : VK.Entity;
        if (t.Name == "Position" && nsName == "MCS") return VK.Position;
        if (t.Name == "Button" && nsName == "TuiLib") return VK.Button;
        if (t.Name == "Text" && nsName == "TuiLib") return VK.Text;
        if (t.Name is "Board" or "BossBar" && nsName == "GuiLib") return VK.Gui;
        if (t.Name == "Item" && nsName == "ItemLib") return VK.Item;
        if (t.Name == "NString" && nsName == "MCS") return VK.NStr;
        if (t.Name == "NArray" && nsName == "MCS") return VK.NArr;
        if (t.Name is "Region" or "Clipboard" && nsName == "BlockLib") return VK.Region;
        if (t.Name is "Team" or "Objective" && nsName == "TeamLib") return VK.Team;
        for (var bt = t as INamedTypeSymbol; bt != null; bt = bt.BaseType)
        {
            if (bt.Name == "Block" && bt.ContainingNamespace?.ToDisplayString() == "BlockLib") return VK.Block;
            if (bt.Name == "EntityObject" && bt.ContainingNamespace?.ToDisplayString() == "MCS") return VK.Ref;
        }
        if (IsUserClass(t)) return VK.Obj;
        return VK.Unsupported;
    }

    string MethodPrefix(IMethodSymbol m)
    {
        string name = m.MethodKind == MethodKind.Constructor ? "ctor" : Snake(m.Name);
        if (m.IsGenericMethod) name += string.Concat(m.TypeArguments.Select(a => "_" + TypeKey(a)));
        return m.ContainingType.Name == Preprocessor.GlobalClass ? name : TypeKey(m.ContainingType) + "." + name;
    }

    /// <summary>
    /// The part of a static field's score name before the field name: every namespace and containing class,
    /// outermost first (<c>Lamps.State.lit</c> → <c>lamps.state.</c>), so fields of equally named nested classes
    /// never share a score. Top-level fields (the implicit global class) have no prefix.
    /// </summary>
    static string StaticPrefix(IFieldSymbol f)
    {
        var parts = new List<string>();
        for (var t = f.ContainingType; t != null; t = t.ContainingType)
            if (t.Name != Preprocessor.GlobalClass)
                parts.Insert(0, Snake(t.Name) + string.Concat(t.TypeArguments.Select(a => "_" + Snake(a.Name))));
        for (var n = f.ContainingType.ContainingNamespace; n is { IsGlobalNamespace: false }; n = n.ContainingNamespace)
            parts.Insert(0, Snake(n.Name));
        return string.Concat(parts.Select(p => p + "."));
    }

    /// A C# name as a part of tags, objectives and function paths: Minecraft allows only ASCII letters there.
    static string Ascii(string s) => s.All(c => char.IsAsciiLetterOrDigit(c) || c == '_') ? s : string.Concat(s.Select(c => char.IsAsciiLetterOrDigit(c) || c == '_' ? c.ToString() : $"u{(int)c:x4}"));

    public static string Snake(string s)
    {
        var sb = new StringBuilder();
        for (int i = 0; i < s.Length; i++)
        {
            char c = s[i];
            if (char.IsUpper(c) && i > 0 && (char.IsLower(s[i - 1]) || char.IsDigit(s[i - 1]) || (i + 1 < s.Length && char.IsLower(s[i + 1]) && char.IsUpper(s[i - 1]))))
                sb.Append('_');
            sb.Append(char.IsAsciiLetterOrDigit(c) ? char.ToLowerInvariant(c) : char.IsLetterOrDigit(c) ? $"u{(int)c:x4}" : "_");
        }
        return sb.ToString();
    }

    static T Unsup<T>(SyntaxNode n, string msg) => throw new UnsupportedException(n, msg);

    void Error(SyntaxNode n, string msg) => Error(n.GetLocation(), msg);
    void Error(SyntaxToken t, string msg) => Error(t.GetLocation(), msg);
    void Error(Location loc, string msg)
    {
        if (msg.Length == 0) return;
        var span = loc.GetMappedLineSpan();
        Diags.Add(new Diag(span.Path, span.StartLinePosition.Line + 1, span.StartLinePosition.Character + 1, msg));
    }
}
