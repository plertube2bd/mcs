using System.Globalization;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Mcs.Compiler;

/// Entities.All<Guard>(at: true) → Entities.All<Guard>("", true). The library methods read their arguments by position, so
/// named arguments that skip a parameter or change the order are put in place, with the default values in between.
static class NamedArguments
{
    public static (CSharpCompilation, List<SyntaxTree>) Apply(CSharpCompilation comp, List<SyntaxTree> userTrees)
    {
        var trees = userTrees.ToList();
        for (int i = 0; i < trees.Count; i++)
        {
            var tree = trees[i];
            var root = tree.GetRoot();
            if (!root.DescendantNodes().OfType<NameColonSyntax>().Any(n => n.Parent is ArgumentSyntax)) continue;
            var model = comp.GetSemanticModel(tree);
            // for every argument list: what stands at each position, an argument (its old index) or the text of a default value
            var plans = new Dictionary<ArgumentListSyntax, List<(int old, string? text)>>();
            foreach (var list in root.DescendantNodes().OfType<ArgumentListSyntax>())
                if (list.Arguments.Any(a => a.NameColon != null) && list.Parent != null
                    && model.GetSymbolInfo(list.Parent).Symbol is IMethodSymbol m && Codegen.Intrinsic(m) != null && Plan(list, m) is { } plan)
                    plans[list] = plan;
            if (plans.Count == 0) continue;
            var next = CSharpSyntaxTree.Create((CSharpSyntaxNode)root.ReplaceNodes(plans.Keys, (old, now) =>
                now.WithArguments(SyntaxFactory.SeparatedList(plans[old].Select(p =>
                    p.text == null ? now.Arguments[p.old].WithNameColon(null) : SyntaxFactory.Argument(SyntaxFactory.ParseExpression(p.text))),
                    // the commas of the source: the line breaks after them keep the line numbers of the code below
                    now.Arguments.GetSeparators().Concat(Enumerable.Repeat(SyntaxFactory.Token(SyntaxKind.CommaToken), plans[old].Count)).Take(plans[old].Count - 1)))),
                (CSharpParseOptions)tree.Options, tree.FilePath, System.Text.Encoding.UTF8);
            comp = comp.ReplaceSyntaxTree(tree, next);
            trees[i] = next;
        }
        return (comp, trees);
    }

    /// null: every argument already stands at its parameter's position.
    static List<(int old, string? text)>? Plan(ArgumentListSyntax list, IMethodSymbol m)
    {
        var at = new Dictionary<int, int>();       // parameter → argument
        for (int i = 0; i < list.Arguments.Count; i++)
            at[list.Arguments[i].NameColon is { } n ? m.Parameters.First(p => p.Name == n.Name.Identifier.ValueText).Ordinal : i] = i;
        if (at.All(x => x.Key == x.Value)) return null;
        var plan = new List<(int, string?)>();
        for (int k = 0; k <= at.Keys.Max(); k++)
        {
            if (at.TryGetValue(k, out int i)) plan.Add((i, null));
            else if (Default(m.Parameters[k]) is { } text) plan.Add((-1, text));
            else return null;
        }
        return plan;
    }

    static string? Default(IParameterSymbol p)
    {
        if (!p.HasExplicitDefaultValue) return null;
        var v = p.ExplicitDefaultValue;
        if (p.Type.TypeKind == TypeKind.Enum)
            return p.Type.GetMembers().OfType<IFieldSymbol>().FirstOrDefault(f => Equals(f.ConstantValue, v)) is { } f
                ? $"{p.Type.ToDisplayString(SymbolDisplayFormat.FullyQualifiedFormat)}.{f.Name}" : null;
        return v switch
        {
            null => p.Type.IsReferenceType ? "null" : null,
            string s => SymbolDisplay.FormatLiteral(s, true),
            bool b => b ? "true" : "false",
            float f => f.ToString("R", CultureInfo.InvariantCulture) + "f",
            double d => d.ToString("R", CultureInfo.InvariantCulture) + "d",
            System.IFormattable n => n.ToString(null, CultureInfo.InvariantCulture),
            _ => null,
        };
    }
}
