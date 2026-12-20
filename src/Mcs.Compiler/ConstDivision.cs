using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Mcs.Compiler;

/// Roslyn folds a constant `a / b` and `a % b` the C# way. Where Minecraft (floor) division applies and the two
/// differ (a negative operand with a remainder), the expression is replaced by the floored literal before anything
/// else looks at the tree, so constants and values computed in game always agree.
static class ConstDivision
{
    public static (CSharpCompilation, List<SyntaxTree>) Apply(CSharpCompilation comp, List<SyntaxTree> userTrees, CompileOptions opts)
    {
        var trees = userTrees.ToList();
        // one constant may be made of another: repeat until nothing changes
        for (int round = 0; round < 32; round++)
        {
            bool changed = false;
            for (int i = 0; i < trees.Count; i++)
            {
                var tree = trees[i];
                var model = comp.GetSemanticModel(tree);
                var found = new Dictionary<SyntaxNode, int>();
                foreach (var b in tree.GetRoot().DescendantNodes().OfType<BinaryExpressionSyntax>())
                {
                    if (!b.IsKind(SyntaxKind.DivideExpression) && !b.IsKind(SyntaxKind.ModuloExpression)) continue;
                    if (model.GetConstantValue(b.Left).Value is not int x || model.GetConstantValue(b.Right).Value is not int y || y == 0) continue;
                    if (y == -1 || (x % y == 0) || (x < 0) == (y < 0)) continue;   // both ways give the same result
                    if (!Floors(model, b, opts)) continue;
                    int q = x / y - 1;
                    found[b] = b.IsKind(SyntaxKind.DivideExpression) ? q : x - q * y;
                }
                if (found.Count == 0) continue;
                // an outer division read its operands' C# values: leave it for the next round, when the inner one is already replaced
                foreach (var outer in found.Keys.Where(k => found.Keys.Any(o => o != k && k.Contains(o))).ToList()) found.Remove(outer);
                var root = tree.GetRoot().ReplaceNodes(found.Keys, (old, _) =>
                    SyntaxFactory.ParseExpression($"({found[old]})").WithTriviaFrom(old));
                var next = CSharpSyntaxTree.Create((CSharpSyntaxNode)root, (CSharpParseOptions)tree.Options, tree.FilePath, System.Text.Encoding.UTF8);
                comp = comp.ReplaceSyntaxTree(tree, next);
                trees[i] = next;
                changed = true;
            }
            if (!changed) break;
        }
        return (comp, trees);
    }

    static bool Floors(SemanticModel model, BinaryExpressionSyntax b, CompileOptions opts)
    {
        var mode = Codegen.ModeOf(b.OperatorToken);
        if (mode != DivMode.Auto) return mode == DivMode.Floor;
        var member = b.Ancestors().OfType<MemberDeclarationSyntax>().FirstOrDefault();
        SyntaxNode? declared = member is BaseFieldDeclarationSyntax f ? f.Declaration.Variables.FirstOrDefault() : member;
        for (ISymbol? s = declared == null ? null : model.GetDeclaredSymbol(declared); s != null; s = s.ContainingType)
            foreach (var a in s.GetAttributes())
            {
                if (a.AttributeClass?.Name == "MinecraftDivisionAttribute") return true;
                if (a.AttributeClass?.Name == "CSharpDivisionAttribute") return false;
            }
        return opts.MinecraftDivision;
    }
}
