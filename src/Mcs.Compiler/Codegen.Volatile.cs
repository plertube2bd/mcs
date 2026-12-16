using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Mcs.Compiler;

/// `volatile` (as in C): the score may be changed or reset from outside at any time (another pack, a command block,
/// a player, asm). Every read in the source is one command that reads the score, every write is one command that
/// writes the finished value, in source order; the optimizer keeps them that way.
public sealed partial class Codegen
{
    readonly HashSet<ISymbol> volatileSymbols = new(SymbolEqualityComparer.Default);
    readonly HashSet<string> volatileScores = new();   // "holder objective"

    void CollectVolatiles()
    {
        foreach (var tree in userTrees)
        {
            var model = comp.GetSemanticModel(tree);
            foreach (var trivia in tree.GetRoot().DescendantTrivia())
            {
                if (!trivia.IsKind(SyntaxKind.MultiLineCommentTrivia) || trivia.ToString() != Preprocessor.VolatileMarker) continue;
                var token = trivia.Token;
                if (trivia.SpanStart >= token.Span.End) token = token.GetNextToken();   // trailing trivia
                var owner = token.Parent?.AncestorsAndSelf().FirstOrDefault(n =>
                    n is ParameterSyntax or MemberDeclarationSyntax or StatementSyntax);
                var declaration = owner switch
                {
                    FieldDeclarationSyntax f when f.Modifiers.Any(SyntaxKind.StaticKeyword) && !f.Modifiers.Any(SyntaxKind.ConstKeyword) => f.Declaration,
                    LocalDeclarationStatementSyntax { IsConst: false } l => l.Declaration,
                    ForStatementSyntax s => s.Declaration,
                    _ => null,
                };
                if (declaration == null || Kind(model.GetTypeInfo(declaration.Type).Type) is not (VK.Int or VK.Bool or VK.Fixed or VK.Double))
                {
                    Error(owner ?? tree.GetRoot(), "'volatile' works on int, bool, Milli and Q16 static fields and local variables only.");
                    continue;
                }
                foreach (var v in declaration.Variables)
                    if (model.GetDeclaredSymbol(v) is { } symbol) volatileSymbols.Add(symbol);
            }
        }
    }

    /// One read of a volatile score (a score that was reset reads as 0).
    string ReadVolatile(string holder)
    {
        string t = Temp();
        Emit($"execute store result score {t} run scoreboard players get {holder}");
        return t;
    }

    /// The value of `++x` or `x = …`: a volatile is read again, like any other read.
    ScoreOp AfterWrite(string holder) => new(volatileScores.Contains(holder) ? ReadVolatile(holder) : holder);

    static bool IsWriteTarget(SyntaxNode e)
    {
        while (e.Parent is ParenthesizedExpressionSyntax p) e = p;
        return e.Parent switch
        {
            AssignmentExpressionSyntax a => a.Left == e,
            PrefixUnaryExpressionSyntax u => u.IsKind(SyntaxKind.PreIncrementExpression) || u.IsKind(SyntaxKind.PreDecrementExpression),
            PostfixUnaryExpressionSyntax u => u.IsKind(SyntaxKind.PostIncrementExpression) || u.IsKind(SyntaxKind.PostDecrementExpression),
            _ => false,
        };
    }

    Var GetVar(ExpressionSyntax e)
    {
        var v = DeclaredVar(e);
        return v is ScoreVar sv && volatileScores.Contains(sv.Holder) && !IsWriteTarget(e) ? new ScoreVar(ReadVolatile(sv.Holder), sv.Kind) : v;
    }
}
