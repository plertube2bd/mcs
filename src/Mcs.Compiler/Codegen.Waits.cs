using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Mcs.Compiler;

/// Wait() while @s is an entity (instance methods of entity classes, foreach over entities, Execute.As(…).Run,
/// player event methods). /schedule loses @s, so the entity keeps its own state: its int locals (per-entity
/// scores), the game time at which it continues and a tag that the scheduled function looks for. A dead or
/// unloaded entity is not there at that time, and the rest of its method is dropped.

/// The code whose @s a Wait() keeps.
sealed class WaitFrame
{
    public required SyntaxNode Scope;    // method body, foreach statement or lambda
    public int Depth;                    // Wait() belongs to this frame at this execution depth
    public string? SelfTag;              // temporary tag that stands for @s deeper inside (re-added on resume)
    public ISymbol? Self;                // the variable that is @s (foreach variable, event Player parameter)
    public bool Loop;                    // a foreach / lambda: 'this' is someone else, no return
    public List<string> Sites = new();   // the tags of its Wait() calls
}

public sealed partial class Codegen
{
    int waitSites;
    const string RestartMark = "#restart ";
    List<Var> waitLocals = new();   // the locals that exist where the current Wait() is
    readonly List<string> waitObjectives = new();

    static bool IsEventMethod(IMethodSymbol m) =>
        m.GetAttributes().Any(a => a.AttributeClass?.Name is { } n && n.EndsWith("Attribute") && EventAttrs.Contains(n[..^9]));

    bool IsEntityLoop(ForEachStatementSyntax fe) =>
        fe.Expression is InvocationExpressionSyntax src && Intrinsic(cur.Model.GetSymbolInfo(src).Symbol) == "ents.all";

    static bool IsLambdaOrLocalFunction(SyntaxNode n) => n is LambdaExpressionSyntax or LocalFunctionStatementSyntax or AnonymousMethodExpressionSyntax;

    /// The Wait() calls that belong to `scope` itself (not to lambdas or entity loops inside it).
    IEnumerable<InvocationExpressionSyntax> DirectWaits(SyntaxNode scope) =>
        scope.DescendantNodesAndSelf(x => x == scope || !IsLambdaOrLocalFunction(x) && !(x is ForEachStatementSyntax f && IsEntityLoop(f)))
            .Where(x => x == scope || !(x is ForEachStatementSyntax f && IsEntityLoop(f)))
            .OfType<InvocationExpressionSyntax>().Where(IsWaitCall);

    /// Only int, bool, Milli and Q16 values (and compile-time strings) can be kept for one entity across a Wait().
    void CheckAcrossWait(SyntaxNode scope, WaitFrame frame)
    {
        var waits = DirectWaits(scope).ToList();
        var loops = scope.DescendantNodes().Where(n => n is ForStatementSyntax or WhileStatementSyntax or DoStatementSyntax && ContainsWait(n)).ToList();
        foreach (var node in scope.DescendantNodes())
        {
            bool outerThis = node is ThisExpressionSyntax;
            ISymbol? sym = null;
            if (node is IdentifierNameSyntax id)
            {
                sym = cur.Model.GetSymbolInfo(id).Symbol;
                if (sym is IFieldSymbol or IPropertySymbol or IMethodSymbol)
                {
                    // an unqualified instance member means this.member
                    bool qualified = id.Parent is MemberAccessExpressionSyntax ma && ma.Name == id || id.Parent is AssignmentExpressionSyntax { Parent: InitializerExpressionSyntax };
                    outerThis = !qualified && !sym.IsStatic && sym is not IMethodSymbol { MethodKind: not MethodKind.Ordinary }
                                && IsEntityClass(sym.ContainingType);
                    if (!outerThis) continue;
                }
                else if (sym is not (ILocalSymbol or IParameterSymbol)) continue;
            }
            else if (!outerThis) continue;
            if (outerThis && !frame.Loop) continue;   // the method's own entity

            var declaration = outerThis ? null : sym!.DeclaringSyntaxReferences.FirstOrDefault();
            bool inScope = declaration != null && scope.Span.Contains(declaration.Span);
            int from = inScope ? declaration!.Span.End : scope.SpanStart;
            bool crossed = waits.Any(w => w.SpanStart >= from && w.SpanStart < node.SpanStart)
                           || loops.Any(l => l.Span.Contains(node.Span) && !(inScope && l.Span.Contains(declaration!.Span)));
            if (!crossed) continue;
            if (!outerThis)
            {
                if (SymbolEqualityComparer.Default.Equals(sym, frame.Self)) continue;
                var type = sym is ILocalSymbol l ? l.Type : ((IParameterSymbol)sym!).Type;
                if (Kind(type) is VK.Int or VK.Bool or VK.Fixed or VK.Double or VK.String) continue;
            }
            string what = outerThis ? "this" : sym!.Name;
            throw new UnsupportedException(node, $"'{what}' cannot be used after a Wait() here: each entity keeps only its int, bool, Milli and Q16 locals (and @s). Read what you need into such a variable before the Wait(), or look the entity up again.");
        }
    }

    void EmitEntityWait(int ticks, string? kr)
    {
        if (kr == null) return;   // nothing left to do afterwards
        var frame = cur.Frame!;
        int k = ++waitSites;
        string key = $"mcs.{ns}.w{k}";
        waitObjectives.Add(key);
        frame.Sites.Add(key);
        if (!waitFrames.Contains(frame)) waitFrames.Add(frame);
        Emit($"{RestartMark}{waitFrames.IndexOf(frame)} {key}");
        var locals = waitLocals.OfType<ScoreVar>().Select(v => v.Holder).Where(h => !h.StartsWith("@")).Distinct().OrderBy(h => h, StringComparer.Ordinal).ToList();

        var resume = new List<string> { $"tag @s remove {key}" };
        for (int i = 0; i < locals.Count; i++)
        {
            string slot = $"{key}.{i}";
            waitObjectives.Add(slot);
            Emit($"scoreboard players operation @s {slot} = {locals[i]}");
            resume.Add($"scoreboard players operation {locals[i]} = @s {slot}");
        }
        string wake = $"{ns}:__wait/{k}/wake", run = $"{ns}:__wait/{k}/resume";
        Emit($"execute store result score @s {key} run time query gametime");
        Emit($"scoreboard players add @s {key} {ticks}");
        Emit($"tag @s add {key}");
        Emit($"schedule function {wake} {ticks}t append");

        if (frame.SelfTag != null) resume.Add($"tag @s add {frame.SelfTag}");
        resume.Add($"function {kr}");
        if (frame.SelfTag != null) resume.Add($"tag @s remove {frame.SelfTag}");
        pack.Functions[run] = resume;

        string now = H("$__wait.now");
        pack.Functions[wake] = new()
        {
            $"execute store result score {now} run time query gametime",
            $"execute as @e[tag={key}] if score @s {key} = {now} at @s run function {run}",
            // it was not there when its time came (unloaded): it does not continue later
            $"execute as @e[tag={key}] if score @s {key} < {now} run tag @s remove {key}",
        };
    }

    readonly List<WaitFrame> waitFrames = new();

    void FinishWaits(List<string> load)
    {
        // Reaching a Wait() cancels what the entity was waiting for in the same code (the other Wait() calls of the
        // frame; its own is simply set again). A run that returns before any Wait() leaves the earlier one alone.
        // The placeholders are filled in now that every frame knows all its calls.
        foreach (var path in pack.Functions.Keys.ToList())
        {
            var lines = pack.Functions[path];
            if (!lines.Any(l => l.StartsWith(RestartMark, StringComparison.Ordinal))) continue;
            pack.Functions[path] = lines.SelectMany(l =>
            {
                if (!l.StartsWith(RestartMark, StringComparison.Ordinal)) return new[] { l };
                var part = l[RestartMark.Length..].Split(' ');
                return waitFrames[int.Parse(part[0])].Sites.Where(s => s != part[1]).Select(s => $"tag @s remove {s}").ToArray();
            }).ToList();
        }
        foreach (var o in waitObjectives) load.Add($"scoreboard objectives add {o} dummy");
    }
}
public sealed partial class Codegen
{
    bool CalledFromCode(IMethodSymbol method) => userTrees.Any(tree =>
    {
        var model = comp.GetSemanticModel(tree);
        return tree.GetRoot().DescendantNodes().OfType<IdentifierNameSyntax>().Any(id => id.Identifier.Text == method.Name
            && SymbolEqualityComparer.Default.Equals(model.GetSymbolInfo(id).Symbol, method));
    });
}
