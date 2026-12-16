using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Mcs.Compiler;

/// Arguments are copied into the callee's scores, so nothing can be passed by reference: `ref` / `out` would compile
/// and silently lose what the method writes. (`in` only reads, and stays allowed.)
public sealed partial class Codegen
{
    void RejectByReference()
    {
        foreach (var tree in userTrees)
            foreach (var node in tree.GetRoot().DescendantNodes())
            {
                string? what = node switch
                {
                    ParameterSyntax p when p.Modifiers.Any(SyntaxKind.RefKeyword) => "'ref' parameters are",
                    ParameterSyntax p when p.Modifiers.Any(SyntaxKind.OutKeyword) => "'out' parameters are",
                    RefTypeSyntax => "'ref' locals and returns are",
                    _ => null,
                };
                if (what != null) Error(node, $"{what} not supported: values are copied, so return the result instead (or use a static field).");
            }
    }
}
