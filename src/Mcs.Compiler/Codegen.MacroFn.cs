using System.Text.RegularExpressions;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Mcs.Compiler;

/// [Macro]: a method that /function <ns>:line {text:"dir",n:3} calls with arguments. The method itself is compiled to
/// <ns>:__args/line; <ns>:line is a macro function that puts the arguments into its parameters.
public sealed partial class Codegen
{
    readonly List<(FnInfo fn, string path)> macroMethods = new();

    /// Null if the method can have [Macro], else why not.
    static string? MacroProblem(IMethodSymbol sym) =>
        !sym.IsStatic ? "a static method"
        : sym.IsExtern || HasAttr(sym, "ExternalAttribute") || HasAttr(sym, "InlineAttribute") ? "a method that becomes a function (not [Inline] or [External])"
        : IsTemplate(sym) ? "a method without type parameters"
        : null;

    void RegisterMacroMethod(FnInfo fn)
    {
        var at = ((MethodDeclarationSyntax)fn.Decl).Identifier;
        if (!prof.Macros) { Error(at, "[Macro] needs function macros (1.20.2+). Use '#if MC_1_20_2_OR_GREATER' or raise the minimum target version."); return; }
        foreach (var p in fn.Sym.Parameters)
        {
            if (fn.Params[p] is ScoreVar or NStrVar && !Regex.IsMatch(p.Name, "^[A-Za-z0-9_]+$"))
                Error(at, $"The parameter '{p.Name}' of a [Macro] method is also the name of the argument: use only letters a-z, digits and _.");
            if (fn.Params[p] is not (ScoreVar or NStrVar or RefVar or EntVar))
                Error(at, $"A [Macro] method cannot take '{p.Name}' ({p.Type.ToDisplayString()}): use int, bool, Milli, Q16, enums, NString, and a Player or entity for the one that runs it.");
        }
        if (!fn.Params.Values.Any(v => v is ScoreVar or NStrVar))
        {
            Error(at, "[Macro] is for methods with arguments (int, bool, Milli, Q16, NString). Without any, /function calls the method as it is.");
            return;
        }
        macroMethods.Add((fn, fn.Path));
        fn.Path = $"{ns}:__args/{fn.Path[(ns.Length + 1)..]}";
    }

    void FinishMacroMethods()
    {
        foreach (var (fn, path) in macroMethods)
        {
            var f = new List<string>();
            foreach (var p in fn.Sym.Parameters)
                switch (fn.Params[p])
                {
                    case NStrVar s: f.Add($"$data modify storage {Storage} {s.Path} set value \"$({p.Name})\""); break;
                    case ScoreVar { Kind: VK.Fixed or VK.Double } v:
                        f.Add($"$data modify storage {Storage} arg.n set value $({p.Name})");
                        f.Add($"execute store result score {v.Holder} run data get storage {Storage} arg.n {ScaleOf(v.Kind)}");
                        break;
                    case ScoreVar v: f.Add($"$scoreboard players set {v.Holder} $({p.Name})"); break;
                    case RefVar r: f.Add(ClearTag(r.Tag!, ClassOf(p.Type)?.IsPlayer == true)); f.Add($"tag @s add {r.Tag}"); break;
                    case EntVar e: f.Add(ClearTag(e.Tag, false)); f.Add($"tag @s add {e.Tag}"); break;
                }
            f.Add($"function {fn.Path}");
            pack.Functions[path] = f;
        }
    }
}
