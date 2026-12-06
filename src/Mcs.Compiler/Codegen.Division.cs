using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Mcs.Compiler;

/// How one division is compiled. `a #/ b` is always C# division (truncating), `a ~/ b` is always the single
/// scoreboard operation (floor), and a plain `a / b` is automatic: the scoreboard operation when both operands are
/// provably non-negative (then both give the same result), C# division otherwise.
enum DivMode { Auto, CSharp, Floor }

/// NonNeg: the dividend is provably >= 0 and the divisor >= 1 (only meaningful for DivMode.Auto and int operands).
readonly record struct DivHint(DivMode Mode, bool NonNeg);

public sealed partial class Codegen
{
    /// The Preprocessor writes these comments right after the operator token of `#/`, `~/`, `#/=` and `~/=`.
    static DivMode ModeOf(SyntaxToken op)
    {
        foreach (var t in op.TrailingTrivia)
        {
            if (!t.IsKind(SyntaxKind.MultiLineCommentTrivia)) continue;
            string s = t.ToString();
            if (s == Preprocessor.CSharpDivMarker) return DivMode.CSharp;
            if (s == Preprocessor.FloorDivMarker) return DivMode.Floor;
        }
        return DivMode.Auto;
    }

    /// Hint for `a / b` and `a % b` (op is the operator written) with the given operand syntax (null: unknown).
    DivHint HintFor(SyntaxNode at, SyntaxToken opToken, char op, VK kind, ExpressionSyntax? left, ExpressionSyntax? right)
    {
        if (op is not ('/' or '%')) return default;
        var mode = op == '/' ? ModeOf(opToken) : DivMode.Auto;
        if (mode == DivMode.Floor && kind != VK.Int)
            throw new UnsupportedException(at, "'~/' only works on int values (Milli and Q16 division already has its own exact helpers; use '/' or '#/').");
        bool nonNeg = mode == DivMode.Auto && kind == VK.Int && left != null && right != null && IsNonNeg(left) && IntRange(right) is { lo: >= 1 };   // a zero divisor makes the game print an error; the C# helper stays silent
        return new DivHint(mode, nonNeg);
    }

    /// A constant `a ~/ b` is folded by Roslyn as C# division. When that differs from floor division (a negative
    /// operand with a remainder) the result would be silently wrong, so it is an error.
    void CheckConstFloor(ExpressionSyntax e)
    {
        foreach (var d in e.DescendantNodesAndSelf().OfType<BinaryExpressionSyntax>())
        {
            if (!d.IsKind(SyntaxKind.DivideExpression) || ModeOf(d.OperatorToken) != DivMode.Floor) continue;
            if (cur.Model.GetConstantValue(d.Left).Value is not int a || cur.Model.GetConstantValue(d.Right).Value is not int b || b == 0) continue;
            if (FloorDiv(a, b) != a / b)
                throw new UnsupportedException(d, $"'{d}': a constant '~/' with a negative operand would be folded as C# division ({a / b}) instead of floor division ({FloorDiv(a, b)}). Write the constant yourself, or use '#/' for C# division.");
        }
    }

    Var ConstOfChecked(ExpressionSyntax x, object? value, VK k) { CheckConstFloor(x); return ConstOf(value, k); }

    // ---------------------------------------------------------------- non-negative proof
    // Facts are only used when they hold for every possible value, including 32-bit wrap-around: an interval
    // that could leave the int range is "unknown".

    bool IsNonNeg(ExpressionSyntax e) => IntRange(e) is { lo: >= 0 };

    (long lo, long hi)? IntRange(ExpressionSyntax e)
    {
        var type = cur.Model.GetTypeInfo(e).Type;
        if (type?.SpecialType != SpecialType.System_Int32) return null;
        var cv = cur.Model.GetConstantValue(e);
        if (cv.HasValue) return cv.Value is int c ? (c, c) : null;
        switch (e)
        {
            case ParenthesizedExpressionSyntax p: return IntRange(p.Expression);
            case CastExpressionSyntax cast: return IntRange(cast.Expression);
            case PrefixUnaryExpressionSyntax u when u.IsKind(SyntaxKind.UnaryPlusExpression): return IntRange(u.Operand);
            case PrefixUnaryExpressionSyntax u when u.IsKind(SyntaxKind.UnaryMinusExpression):
                return IntRange(u.Operand) is { } r ? Fit(-r.hi, -r.lo) : null;
            case IdentifierNameSyntax id when cur.Model.GetSymbolInfo(id).Symbol is ILocalSymbol local:
                return LoopCounterRange(id, local);
            case BinaryExpressionSyntax b:
            {
                if (IntRange(b.Left) is not { } x || IntRange(b.Right) is not { } y) return null;
                switch (b.Kind())
                {
                    case SyntaxKind.AddExpression: return Fit(x.lo + y.lo, x.hi + y.hi);
                    case SyntaxKind.SubtractExpression: return Fit(x.lo - y.hi, x.hi - y.lo);
                    case SyntaxKind.MultiplyExpression:
                    {
                        long[] p = { x.lo * y.lo, x.lo * y.hi, x.hi * y.lo, x.hi * y.hi };
                        return Fit(p.Min(), p.Max());
                    }
                    case SyntaxKind.DivideExpression when x.lo >= 0 && y.lo >= 1: return (x.lo / y.hi, x.hi / y.lo);
                    case SyntaxKind.ModuloExpression when x.lo >= 0 && y.lo >= 1: return (0, Math.Min(x.hi, y.hi - 1));
                }
                return null;
            }
        }
        return null;
    }

    static (long, long)? Fit(long lo, long hi) => lo >= int.MinValue && hi <= int.MaxValue ? (lo, hi) : null;

    readonly Dictionary<ForStatementSyntax, (long lo, long hi)?> loopRanges = new();

    /// `for (int i = C; i < E; i++)` with a constant C >= 0, an int E and no other write to i: inside the loop
    /// 0 <= C <= i <= int.MaxValue - 1.
    (long lo, long hi)? LoopCounterRange(IdentifierNameSyntax use, ILocalSymbol local)
    {
        for (SyntaxNode? n = use.Parent; n != null; n = n.Parent)
        {
            if (n is AnonymousFunctionExpressionSyntax or LocalFunctionStatementSyntax) return null;
            if (n is not ForStatementSyntax f) continue;
            if (f.Declaration is not { Variables.Count: 1 } d || !SymbolEqualityComparer.Default.Equals(cur.Model.GetDeclaredSymbol(d.Variables[0]), local)) continue;
            if (use.Ancestors().Contains(d)) return null;   // inside its own initializer
            if (!loopRanges.TryGetValue(f, out var r)) loopRanges[f] = r = CanonicalFor(f, local);
            return r;
        }
        return null;
    }

    (long, long)? CanonicalFor(ForStatementSyntax f, ILocalSymbol local)
    {
        var v = f.Declaration!.Variables[0];
        if (local.Type.SpecialType != SpecialType.System_Int32 || v.Initializer == null) return null;
        if (cur.Model.GetConstantValue(v.Initializer.Value).Value is not int start || start < 0) return null;
        bool IsLocal(ExpressionSyntax? e)
        {
            while (e is ParenthesizedExpressionSyntax p) e = p.Expression;
            return e is IdentifierNameSyntax id && SymbolEqualityComparer.Default.Equals(cur.Model.GetSymbolInfo(id).Symbol, local);
        }
        if (f.Condition is not BinaryExpressionSyntax cond || !cond.IsKind(SyntaxKind.LessThanExpression) || !IsLocal(cond.Left)) return null;
        if (cur.Model.GetTypeInfo(cond.Right).Type?.SpecialType != SpecialType.System_Int32) return null;
        if (f.Incrementors.Count != 1) return null;
        var inc = f.Incrementors[0];
        bool step = inc switch
        {
            PostfixUnaryExpressionSyntax pu => pu.IsKind(SyntaxKind.PostIncrementExpression) && IsLocal(pu.Operand),
            PrefixUnaryExpressionSyntax pr => pr.IsKind(SyntaxKind.PreIncrementExpression) && IsLocal(pr.Operand),
            AssignmentExpressionSyntax a => a.IsKind(SyntaxKind.AddAssignmentExpression) && IsLocal(a.Left) && cur.Model.GetConstantValue(a.Right).Value is 1,
            _ => false,
        };
        if (!step) return null;
        // no other write: assignment, ++/--, ref / out
        foreach (var node in f.Condition.DescendantNodesAndSelf().Concat(f.Statement.DescendantNodesAndSelf()))
        {
            switch (node)
            {
                case AssignmentExpressionSyntax a when IsLocal(a.Left): return null;
                case PostfixUnaryExpressionSyntax pu when IsLocal(pu.Operand) && pu.Kind() is SyntaxKind.PostIncrementExpression or SyntaxKind.PostDecrementExpression: return null;
                case PrefixUnaryExpressionSyntax pr when IsLocal(pr.Operand) && pr.Kind() is SyntaxKind.PreIncrementExpression or SyntaxKind.PreDecrementExpression: return null;
                case ArgumentSyntax { RefKindKeyword.RawKind: not 0 } arg when IsLocal(arg.Expression): return null;
            }
        }
        return (start, int.MaxValue - 1);
    }
}
