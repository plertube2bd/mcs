using System.Text;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Mcs.Compiler;

/// TestLib: [Test] methods, Assert and Sim.
///
/// Only "mcs test" compiles the tests (CompileOptions.Testing); anywhere else [Test] methods are left out and
/// Assert / Sim calls produce no commands (like Debug.Assert). A failed assertion prints a tellraw that starts with a marker
/// and the number of the assertion; tools/mcsim.py looks it up in data/<ns>/mcs/tests.json.
public sealed partial class Codegen
{
    // private-use characters: no text of a program starts like this
    const char TestMark = (char)0xE0F1, TestSep = (char)0xE0F2;
    string TestCount => H("$__test.n");

    readonly List<string> testAsserts = new();   // JSON

    /// Checks a [Test] method. False: leave it out of this build.
    bool KeepTest(IMethodSymbol sym, MethodDeclarationSyntax md)
    {
        if (!sym.IsStatic || !sym.ReturnsVoid || sym.Parameters.Length > 0 || sym.IsGenericMethod || HasAttr(sym, "InlineAttribute"))
        {
            Error(md.Identifier, "[Test] methods must be static, return void and take no parameters.");
            return false;
        }
        return opts.Testing;
    }

    static string TestJson(SyntaxNode at)
    {
        var span = at.GetLocation().GetMappedLineSpan();
        return $"\"file\":{Json.Str(span.Path)},\"line\":{span.StartLinePosition.Line + 1}";
    }

    Operand? EmitTestLib(string name, InvocationExpressionSyntax inv)
    {
        if (!opts.Testing) return null;
        var args = inv.ArgumentList.Arguments;
        if (name == "sim.do")
        {
            string action = ConstStr(args[0].Expression).Trim();
            if (action.Length == 0 || action.Contains('\n')) throw new UnsupportedException(args[0], "Write one action, e.g. \"join Steve\".");
            Emit($"mcs_sim {action}");
            return null;
        }
        var method = (IMethodSymbol)cur.Model.GetSymbolInfo(inv).Symbol!;
        int values = name switch { "assert.fail" => 0, "assert.true" or "assert.false" => 1, _ => 2 };
        string? message = args.Count > values ? ConstStr(args[values].Expression) : null;
        var kind = values == 2 ? Kind(method.Parameters[0].Type) : VK.Bool;
        if (values == 2 && method.Parameters[0].Type.SpecialType == SpecialType.System_Enum) kind = VK.Int;

        Emit($"scoreboard players add {TestCount} 1");
        var shown = new List<string>();   // text components: the values
        string failed;                    // execute subcommands: true when the assertion fails ("" always)
        if (values == 0) failed = "";
        else if (values == 1)
        {
            string t = Materialize(EvalCond(args[0].Expression));
            failed = $"if score {t} matches {(name == "assert.true" ? 0 : 1)}";
        }
        else if (kind == VK.NStr)
        {
            string Copy(ExpressionSyntax e, string part)
            {
                string from = StrPathOrConst(e, out var lit), to = StoragePathOf($"${cur.Info.Prefix}#{part}");
                Emit($"data modify storage {Storage} {to} set {(lit != null ? $"value {Json.Str(lit)}" : $"from storage {Storage} {from}")}");
                shown.Add($"{{\"nbt\":\"{to}\",\"storage\":\"{Storage}\"}}");
                return to;
            }
            string want = Copy(args[0].Expression, "want"), got = Copy(args[1].Expression, "got");
            string scratch = StoragePathOf($"${cur.Info.Prefix}#cmp"), t = Temp();
            Emit($"data modify storage {Storage} {scratch} set from storage {Storage} {want}");
            Emit($"execute store success score {t} run data modify storage {Storage} {scratch} set from storage {Storage} {got}");   // 1: they differ
            failed = $"if score {t} matches {(name == "assert.equal" ? 1 : 0)}";
        }
        else
        {
            string Value(ExpressionSyntax e)
            {
                string t = ToTemp(EvalNum(e, kind));
                shown.Add($"{{\"score\":{{\"name\":\"{t.Split(' ')[0]}\",\"objective\":\"{Obj}\"}}}}");
                return t;
            }
            string want = Value(args[0].Expression), got = Value(args[1].Expression);
            failed = $"{(name == "assert.equal" ? "unless" : "if")} score {want} = {got}";
        }
        var text = new StringBuilder($"[{Json.Str($"{TestMark}{testAsserts.Count}")}");
        foreach (var s in shown) text.Append($",{Json.Str(TestSep.ToString())},{s}");
        text.Append(']');
        testAsserts.Add($"{{{TestJson(inv)},\"text\":{Json.Str(inv.ToString())},\"scale\":{ScaleOf(kind)},\"bool\":{(kind == VK.Bool ? "true" : "false")},\"not\":{(name == "assert.notequal" ? "true" : "false")}{(message != null ? $",\"message\":{Json.Str(message)}" : "")}}}");
        Emit((failed.Length > 0 ? $"execute {failed} run " : "") + $"tellraw @a {text}");
        return null;
    }

    void FinishTests()
    {
        if (!opts.Testing) return;
        var tests = fns.Values.Where(f => HasAttr(f.Sym, "TestAttribute")).Select(f =>
        {
            int ticks = f.Sym.GetAttributes().First(a => a.AttributeClass?.Name == "TestAttribute").NamedArguments.FirstOrDefault(a => a.Key == "Ticks").Value.Value as int? ?? 0;
            string name = f.Sym.ContainingType.Name == Preprocessor.GlobalClass ? f.Sym.Name : $"{f.Sym.ContainingType.Name}.{f.Sym.Name}";
            return $"{{\"name\":{Json.Str(name)},\"function\":{Json.Str(f.Path)},{TestJson(((MethodDeclarationSyntax)f.Decl).Identifier.Parent!)},\"ticks\":{ticks}}}";
        });
        pack.DataFiles[$"{ns}/mcs/tests.json"] = $"{{\"count\":{Json.Str(TestCount)},\"tests\":[{string.Join(",", tests)}],\"asserts\":[{string.Join(",", testAsserts)}]}}\n";
    }
}
