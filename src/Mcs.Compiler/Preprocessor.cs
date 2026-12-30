using System.Text;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;

namespace Mcs.Compiler;

/// <summary>
/// Rewrites MC#-specific syntax into valid C# so Roslyn can parse it. Line numbers are preserved.
///   asm { ... } / asm cmd;            -> __asm("...");
///   use X;                            -> using X;
///   new T : K x;                      -> T x = new T(TType.K);
///   string.join                       -> string.Join
///   top-level m.Mount(...);           -> static readonly bool __mount_N = m.Mount(...);  (a declaration; also MountEntity / MountBlock)
///   top-level asm ...                 -> static void __topasm_N() => __asm(...);  (run on load)
///   top-level methods and fields      -> wrapped in a static partial class __Global
/// </summary>
public sealed class Preprocessor
{
    public const string GlobalClass = "__Global";
    /// Comments left after the operator token of `#/` (C# division) and `~/` (Minecraft division).
    public const string CSharpDivMarker = "/*mcs:c*/";
    public const string FloorDivMarker = "/*mcs:f*/";
    /// What `volatile` is replaced by: Roslyn rejects it on locals and on Milli / Q16, so the compiler reads the comment instead.
    public const string VolatileMarker = "/*mcsv*/";
    public const string MountFieldPrefix = "__mount_";
    public const string TopAsmPrefix = "__topasm_";

    /// In the editor the code is unfinished most of the time: a string ends at the end of its line at the latest, and an asm block without
    /// its closing brace is no error.
    readonly bool editing;
    readonly List<AsmSource> asms = [];
    Preprocessor(bool editing) => this.editing = editing;

    /// file: the number of the file in the compilation. All files share one global class, so the names of top-level asm and mounts need it.
    public static string Process(string src, int file = 0) => new Preprocessor(false).Run(src, file).Text;

    /// The same for the language server: unfinished code is fine, and positions can be converted in both directions.
    public static MappedSource Map(string src, int file = 0) => new Preprocessor(true).Run(src, file);

    MappedSource Run(string src, int file)
    {
        var steps = new List<MappedText>();
        string Step(MappedText t) { steps.Add(t); return t.ToString(); }
        string s = Step(UnixLines(src));
        s = Step(RewriteAsm(s));
        s = Step(RewriteDivisionOps(s));
        s = Step(RewriteTokens(s, file));
        // string.join -> string.Join (lowercase alias; also applies inside interpolation holes). The length stays the same.
        s = System.Text.RegularExpressions.Regex.Replace(s, @"\bstring(\s*\.\s*)join\b", "string${1}Join");
        return new MappedSource(Step(WrapTopLevel(s)), steps, asms);
    }

    static MappedText UnixLines(string s)
    {
        var to = new MappedText();
        int at = 0;
        for (int e; (e = s.IndexOf("\r\n", at, StringComparison.Ordinal)) >= 0; at = e + 1) to.Append(s, at, e - at);
        return to.Append(s, at, s.Length - at);
    }

    // ---------------------------------------------------------------- asm
    static bool IsIdent(char c) => char.IsLetterOrDigit(c) || c == '_';

    MappedText RewriteAsm(string s)
    {
        var sb = new MappedText();
        int i = 0;
        while (i < s.Length)
        {
            char c = s[i];
            if (c == '/' && i + 1 < s.Length && s[i + 1] == '/') { int e = s.IndexOf('\n', i); e = e < 0 ? s.Length : e; sb.Append(s, i, e - i); i = e; continue; }
            if (c == '/' && i + 1 < s.Length && s[i + 1] == '*') { int e = s.IndexOf("*/", i + 2); e = e < 0 ? s.Length : e + 2; sb.Append(s, i, e - i); i = e; continue; }
            if (c == '"' || c == '\'' || (c == '@' || c == '$') && i + 1 < s.Length && (s[i + 1] == '"' || s[i + 1] == '@' || s[i + 1] == '$'))
            {
                int e = SkipLiteral(s, i); sb.Append(s, i, e - i); i = e; continue;
            }
            if (c == 'a' && string.CompareOrdinal(s, i, "asm", 0, 3) == 0
                && (i == 0 || !IsIdent(s[i - 1])) && (i + 3 >= s.Length || !IsIdent(s[i + 3])))
            {
                int j = i + 3;
                while (j < s.Length && char.IsWhiteSpace(s[j])) j++;
                if (j < s.Length && s[j] == '{')
                {
                    int end = MatchAsmBrace(s, j);
                    string body = s.Substring(j + 1, end - j - 1);
                    var cmds = body.Split('\n').Select(l => WithoutComment(l).Trim()).Where(l => l.Length > 0).ToList();
                    string consumed = s.Substring(i, Math.Min(end + 1, s.Length) - i);
                    asms.Add(new(i, i + consumed.Length, sb.Length, j + 1, body, true));
                    sb.Append("__asm(").Append(Quote(string.Join("\n", cmds))).Append(");");
                    sb.Append('\n', consumed.Count(ch => ch == '\n'));
                    i = Math.Min(end + 1, s.Length);
                    continue;
                }
                else if (j + 1 < s.Length && s[j] == '$' && (s[j + 1] == '"' || s[j + 1] == '@'))
                {
                    // asm $"... {expr} ..."  ->  __asmf($"...")  (runtime values go through a macro)
                    int e = SkipLiteral(s, j);
                    asms.Add(new(i, e, sb.Length, j, s[j..e], false, true));
                    sb.Append("__asmf(").Append(s, j, e - j).Append(')');
                    int k2 = e;
                    while (k2 < s.Length && (s[k2] == ' ' || s[k2] == '\t')) k2++;
                    if (k2 >= s.Length || s[k2] is '\n' or '}' || CommentAt(s, k2, e)) sb.Append(';');   // allow omitting ';' at the end of the line
                    i = e;
                    continue;
                }
                else if (j < s.Length && s[j] != '(' && s[j] != '=' && s[j] != ';' && s[j] != '.')
                {
                    // One command: ends at ';' or an unmatched ')' outside quotes/brackets, at a // comment or at the end of the line
                    int e = j, depth = 0;
                    for (; e < s.Length && s[e] != '\n'; e++)
                    {
                        char ch = s[e];
                        if (ch is '"' or '\'') e = StringEnd(s, e);
                        else if (CommentAt(s, e, j)) break;
                        else if (ch is '{' or '[' or '(') depth++;
                        else if (ch is '}' or ']') depth--;
                        else if (ch == ')') { if (depth == 0) break; depth--; }
                        else if (ch == ';' && depth == 0) break;
                    }
                    string cmd = s.Substring(j, e - j).TrimEnd();
                    asms.Add(new(i, j + cmd.Length, sb.Length, j, cmd, false));
                    sb.Append("__asm(").Append(Quote(cmd)).Append(')');
                    if (e >= s.Length || s[e] is '\n' or '/') sb.Append(';');
                    i = e;
                    continue;
                }
            }
            sb.Append(s, i, 1);
            i++;
        }
        return sb;
    }

    static string Quote(string raw) => "\"" + raw.Replace("\\", "\\\\").Replace("\"", "\\\"").Replace("\n", "\\n") + "\"";

    /// Does a // comment start here? Only at the start of the code or after a space: the // of a URL is part of the command.
    static bool CommentAt(string s, int i, int start) =>
        s[i] == '/' && i + 1 < s.Length && s[i + 1] == '/' && (i == start || char.IsWhiteSpace(s[i - 1]));

    /// The closing quote of a string in a command. A quote inside a word, or not closed on its line, is an apostrophe (say don't).
    static int StringEnd(string s, int open)
    {
        if (s[open] == '\'' && open > 0 && char.IsLetterOrDigit(s[open - 1])) return open;
        for (int k = open + 1; k < s.Length && s[k] != '\n'; k++)
        {
            if (s[k] == '\\') k++;
            else if (s[k] == s[open]) return k;
        }
        return open;
    }

    /// A line of an asm block without its // comment.
    internal static string WithoutComment(string line)
    {
        for (int k = 0; k < line.Length; k++)
        {
            if (line[k] is '"' or '\'') k = StringEnd(line, k);
            else if (CommentAt(line, k, 0)) return line[..k];
        }
        return line;
    }

    /// Finds the closing brace of an asm block. Braces inside comments and command JSON/NBT strings are ignored.
    int MatchAsmBrace(string s, int open)
    {
        int depth = 0;
        for (int k = open; k < s.Length; k++)
        {
            char c = s[k];
            if (c == '"' || c == '\'') { k = StringEnd(s, k); continue; }
            if (CommentAt(s, k, open + 1)) { while (k + 1 < s.Length && s[k + 1] != '\n') k++; continue; }
            if (c == '{') depth++;
            else if (c == '}' && --depth == 0) return k;
        }
        if (!editing) throw new CompileException("asm block has no closing '}'.");
        for (int k = open + 1; k < s.Length; k++) if (s[k] == '}' && s[k - 1] == '\n') return k;   // probably the end of the method
        return s.Length;
    }

    /// Skips a C# string/char literal (including interpolated strings with nested holes) and returns the index after it.
    int SkipLiteral(string s, int i)
    {
        bool verbatim = false, interp = false;
        while (s[i] == '@' || s[i] == '$') { if (s[i] == '@') verbatim = true; else interp = true; i++; }
        if (i >= s.Length) return s.Length;
        char q = s[i];
        bool lines = verbatim || !editing || At(s, i + 1) == q && At(s, i + 2) == q;      // can it have more than one line?
        i++;
        while (i < s.Length)
        {
            char c = s[i];
            if (c == '\n' && !lines) return i;
            if (!verbatim && c == '\\') { i += 2; continue; }
            if (c == q)
            {
                if (verbatim && i + 1 < s.Length && s[i + 1] == q) { i += 2; continue; }
                return i + 1;
            }
            if (interp && c == '{')
            {
                if (i + 1 < s.Length && s[i + 1] == '{') { i += 2; continue; }
                i = SkipHole(s, i + 1); continue;
            }
            i++;
        }
        return i;
    }

    int SkipHole(string s, int i)
    {
        int depth = 1;
        while (i < s.Length)
        {
            char c = s[i];
            if (c == '\n' && editing) return i;
            if (c == '"' || c == '\'' || (c == '@' || c == '$') && i + 1 < s.Length && (s[i + 1] == '"' || s[i + 1] == '@' || s[i + 1] == '$'))
            { i = SkipLiteral(s, i); continue; }
            if (c == '{') depth++;
            else if (c == '}' && --depth == 0) return i + 1;
            i++;
        }
        return i;
    }

    // ---------------------------------------------------------------- #/ and ~/
    /// `a #/ b`  ->  `a / /*mcs:c*/ b`,  `a ~/ b`  ->  `a / /*mcs:f*/ b`  (also `#/=` and `~/=`). The marker is a comment right
    /// after the operator, so precedence and line numbers stay as they are. Comments, strings and chars are left alone;
    /// the holes of interpolated strings are rewritten.
    MappedText RewriteDivisionOps(string s)
    {
        var sb = new MappedText();
        ScanDivision(s, 0, sb, false);
        return sb;
    }

    static char At(string s, int i) => i >= 0 && i < s.Length ? s[i] : '\0';

    int ScanDivision(string s, int i, MappedText sb, bool hole)
    {
        int depth = 0;
        while (i < s.Length)
        {
            char c = s[i];
            if (hole && editing && c == '\n') return i;
            if (c == '/' && At(s, i + 1) == '/') { int e = s.IndexOf('\n', i); e = e < 0 ? s.Length : e; sb.Append(s, i, e - i); i = e; continue; }
            if (c == '/' && At(s, i + 1) == '*') { int e = s.IndexOf("*/", i + 2); e = e < 0 ? s.Length : e + 2; sb.Append(s, i, e - i); i = e; continue; }
            if (c == '"' || c == '\'' || (c == '@' || c == '$') && At(s, i + 1) is '"' or '@' or '$') { i = CopyLiteral(s, i, sb); continue; }
            if (hole)
            {
                if (c == '{') depth++;
                else if (c == '}' && depth-- == 0) return i;
            }
            if ((c == '#' || c == '~') && At(s, i + 1) == '/' && At(s, i + 2) != '*' && At(s, i + 2) != '/')
            {
                sb.Append('/');
                i += 2;
                if (At(s, i) == '=') { sb.Append('='); i++; }
                sb.Append(' ').Append(c == '#' ? CSharpDivMarker : FloorDivMarker);
                continue;
            }
            sb.Append(s, i, 1);
            i++;
        }
        return i;
    }

    int CopyLiteral(string s, int i, MappedText sb)
    {
        bool verbatim = false, interp = false;
        while (s[i] == '@' || s[i] == '$') { if (s[i] == '@') verbatim = true; else interp = true; sb.Append(s, i, 1); i++; }
        if (i >= s.Length) return i;
        char q = s[i];
        bool lines = verbatim || !editing || At(s, i + 1) == q && At(s, i + 2) == q;
        sb.Append(s, i, 1);
        i++;
        while (i < s.Length)
        {
            char c = s[i];
            if (c == '\n' && !lines) return i;
            if (!verbatim && c == '\\') { int n = Math.Min(2, s.Length - i); sb.Append(s, i, n); i += n; continue; }
            if (c == q)
            {
                if (verbatim && At(s, i + 1) == q) { sb.Append(q).Append(q); i += 2; continue; }
                sb.Append(s, i, 1);
                return i + 1;
            }
            if (interp && c == '{')
            {
                if (At(s, i + 1) == '{') { sb.Append("{{"); i += 2; continue; }
                sb.Append('{');
                i = ScanDivision(s, i + 1, sb, true);
                if (i < s.Length && s[i] == '}') { sb.Append(s, i, 1); i++; }
                continue;
            }
            sb.Append(s, i, 1);
            i++;
        }
        return i;
    }

    // ---------------------------------------------------------------- token rewrites
    static MappedText RewriteTokens(string s, int file)
    {
        int topLevel = 0;
        var toks = SyntaxFactory.ParseTokens(s).Where(t => !t.IsKind(SyntaxKind.EndOfFileToken)).ToList();
        var edits = new List<(int start, int len, string text)>();
        var spawns = new Dictionary<int, (string type, SyntaxToken kind, SyntaxToken name)>();      // edits that copy two names
        int depth = 0;
        for (int k = 0; k < toks.Count; k++)
        {
            var t = toks[k];
            if (t.IsKind(SyntaxKind.OpenBraceToken)) depth++;
            else if (t.IsKind(SyntaxKind.CloseBraceToken)) depth--;

            if (t.IsKind(SyntaxKind.VolatileKeyword)) { edits.Add((t.SpanStart, t.Span.Length, VolatileMarker)); continue; }

            // use A.B;  ->  using A.B;
            if (depth == 0 && t.IsKind(SyntaxKind.IdentifierToken) && t.ValueText == "use"
                && k + 1 < toks.Count && toks[k + 1].IsKind(SyntaxKind.IdentifierToken))
            {
                edits.Add((t.SpanStart, t.Span.Length, "using"));
                continue;
            }

            // top-level asm (already __asm("...");)  ->  a method that the load function calls
            if (depth == 0 && t.IsKind(SyntaxKind.IdentifierToken) && t.ValueText is "__asm" or "__asmf" && k + 1 < toks.Count
                && toks[k + 1].IsKind(SyntaxKind.OpenParenToken)
                && (k == 0 || toks[k - 1].Kind() is SyntaxKind.SemicolonToken or SyntaxKind.CloseBraceToken or SyntaxKind.CloseBracketToken))
            {
                edits.Add((t.SpanStart, 0, $"static void {TopAsmPrefix}{file}_{topLevel++}() => "));
                continue;
            }

            // top-level m.Mount(...);  ->  a field, so it can live in the class body
            if (depth == 0 && t.IsKind(SyntaxKind.IdentifierToken) && t.ValueText == "m" && k + 3 < toks.Count
                && toks[k + 1].IsKind(SyntaxKind.DotToken) && toks[k + 2].ValueText is "Mount" or "MountEntity" or "MountBlock" && toks[k + 3].IsKind(SyntaxKind.OpenParenToken)
                && (k == 0 || toks[k - 1].Kind() is SyntaxKind.SemicolonToken or SyntaxKind.CloseBraceToken or SyntaxKind.CloseBracketToken))
            {
                edits.Add((t.SpanStart, 0, $"static readonly bool {MountFieldPrefix}{file}_{topLevel++} = "));
                continue;
            }

            // new T : K x;  ->  T x = new T(TType.K);
            if (t.IsKind(SyntaxKind.NewKeyword) && k + 5 < toks.Count
                && toks[k + 1].IsKind(SyntaxKind.IdentifierToken)
                && toks[k + 2].IsKind(SyntaxKind.ColonToken)
                && toks[k + 3].IsKind(SyntaxKind.IdentifierToken)
                && toks[k + 4].IsKind(SyntaxKind.IdentifierToken)
                && toks[k + 5].IsKind(SyntaxKind.SemicolonToken))
            {
                string type = toks[k + 1].ValueText, kind = toks[k + 3].ValueText, name = toks[k + 4].ValueText;
                int start = t.SpanStart, end = toks[k + 5].Span.End;
                // Block : OakStairs → a dedicated block class; others (Entity : Zombie) → TType enum
                edits.Add((start, end - start, type == "Block"
                    ? $"{kind} {name} = new {kind}();"
                    : $"{type} {name} = new {type}({type}Type.{kind});"));
                if (type != "Block") spawns[start] = (type, toks[k + 3], toks[k + 4]);
                k += 5;
                continue;
            }

        }
        var sb = new MappedText();
        int at = 0;
        foreach (var x in edits.OrderBy(x => x.start))
        {
            sb.Append(s, at, x.start - at);
            if (spawns.TryGetValue(x.start, out var n))
                sb.Append(n.type).Append(' ').Append(s, n.name.SpanStart, n.name.Span.Length).Append($" = new {n.type}({n.type}Type.").Append(s, n.kind.SpanStart, n.kind.Span.Length).Append(");");
            else sb.Append(x.text);
            at = x.start + x.len;
        }
        sb.Append(s, at, s.Length - at);
        return sb;
    }

    // ---------------------------------------------------------------- top-level wrapping
    /// The end of the #define / #undef lines at the start of the file (and of the #if they stand in), 0 without any.
    static int AfterDefines(List<SyntaxToken> toks)
    {
        int end = 0, depth = 0;
        bool found = false;
        if (toks.Count == 0) return 0;
        foreach (var t in toks[0].LeadingTrivia)
        {
            if (t.IsKind(SyntaxKind.IfDirectiveTrivia)) depth++;
            else if (t.IsKind(SyntaxKind.EndIfDirectiveTrivia)) depth--;
            else if (t.Kind() is SyntaxKind.DefineDirectiveTrivia or SyntaxKind.UndefDirectiveTrivia) found = true;
            if (found && depth == 0 && t.IsDirective) { end = t.FullSpan.End; found = false; }
        }
        return end;
    }

    static MappedText WrapTopLevel(string s)
    {
        var toks = SyntaxFactory.ParseTokens(s).Where(t => !t.IsKind(SyntaxKind.EndOfFileToken)).ToList();
        if (toks.Any(t => t.IsKind(SyntaxKind.NamespaceKeyword))) return new MappedText().Append(s, 0, s.Length);   // explicit namespaces: leave as-is

        // Insert the wrapper header after the leading using directives
        int insertAt = 0, k = 0;
        while (k < toks.Count)
        {
            int j = k;
            if (toks[j].IsKind(SyntaxKind.GlobalKeyword)) j++;
            if (j < toks.Count && toks[j].IsKind(SyntaxKind.UsingKeyword))
            {
                while (j < toks.Count && !toks[j].IsKind(SyntaxKind.SemicolonToken)) j++;
                if (j >= toks.Count) break;
                insertAt = toks[j].Span.End;
                k = j + 1;
            }
            else break;
        }
        var o = new MappedText();
        string head = $"public static partial class {GlobalClass} {{";
        if (insertAt == 0 && AfterDefines(toks) is var p and > 0)   // #define must stay before the first token
            o.Append(s, 0, p).Append($"{head}\n#line {s[..p].Count(c => c == '\n') + 1}\n").Append(s, p, s.Length - p);
        else if (insertAt == 0)   // no usings: the header gets its own line, and #line keeps user line/column numbers exact
            o.Append($"{head}\n#line 1\n").Append(s, 0, s.Length);
        else o.Append(s, 0, insertAt).Append(" " + head).Append(s, insertAt, s.Length - insertAt);
        return o.Append("\n}\n");
    }
}

public class CompileException(string message) : Exception(message);
