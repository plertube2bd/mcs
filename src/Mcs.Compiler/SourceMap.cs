using System.Text;

namespace Mcs.Compiler;

/// A text built from pieces of another one, which remembers where each piece came from.
public sealed class MappedText
{
    readonly record struct Piece(int Out, int In, int Length);

    readonly StringBuilder sb = new();
    readonly List<Piece> pieces = new();       // in the order of the output
    Piece[]? byInput;

    public MappedText Append(string s) { sb.Append(s); return this; }
    public MappedText Append(char c, int count = 1) { sb.Append(c, count); return this; }

    /// Copies a part of the input.
    public MappedText Append(string input, int start, int length)
    {
        if (length <= 0) return this;
        if (pieces.Count > 0 && pieces[^1] is var last && last.Out + last.Length == sb.Length && last.In + last.Length == start) pieces[^1] = last with { Length = last.Length + length };
        else pieces.Add(new(sb.Length, start, length));
        sb.Append(input, start, length);
        return this;
    }

    public int Length => sb.Length;

    public override string ToString() => sb.ToString();

    /// Where a character of the input is in the output, or -1.
    public int ToOutput(int at)
    {
        byInput ??= pieces.OrderBy(p => p.In).ToArray();
        return Last(byInput, p => p.In <= at) is { } p && at < p.In + p.Length ? p.Out + at - p.In : -1;
    }

    /// Where a character of the output came from, or -1.
    public int ToInput(int at) => Last(pieces, p => p.Out <= at) is { } p && at < p.Out + p.Length ? p.In + at - p.Out : -1;

    static Piece? Last(IReadOnlyList<Piece> list, Func<Piece, bool> before)
    {
        int lo = 0, hi = list.Count;
        while (lo < hi) { int mid = (lo + hi) / 2; if (before(list[mid])) lo = mid + 1; else hi = mid; }
        return lo > 0 ? list[lo - 1] : null;
    }
}

/// An asm in the source with \n line ends: from the word asm to the end of its command(s), without the semicolon.
/// Out: where its __asm(…) is after the asm step. Body: the text between the braces, the command, or the $"…" literal, which starts at BodyStart.
public sealed record AsmSource(int Start, int End, int Out, int BodyStart, string Body, bool Block, bool Interpolated = false);

/// The C# made from an MC# source, and the steps it took.
public sealed record MappedSource(string Text, List<MappedText> Steps, List<AsmSource> Asms)
{
    /// Where the __asm(…) of an asm is in the result.
    public int ToOutput(AsmSource asm)
    {
        int at = asm.Out;
        foreach (var s in Steps.Skip(2)) if ((at = s.ToOutput(at)) < 0) return -1;
        return at;
    }

    /// A position in the text with \n line ends, in the file.
    public int FromUnix(int at) => at > 0 ? Steps[0].ToInput(at - 1) + 1 : 0;

    public int ToOutput(int at)
    {
        foreach (var s in Steps) if ((at = s.ToOutput(at)) < 0) return -1;
        return at;
    }

    public int ToInput(int at)
    {
        for (int i = Steps.Count - 1; i >= 0; i--) if ((at = Steps[i].ToInput(at)) < 0) return -1;
        return at;
    }

    /// A cursor stands between two characters: it stays right behind the one before it, or else right before the one after it.
    public int CursorToOutput(int at)
    {
        if (at > 0 && ToOutput(at - 1) is var before and >= 0) return before + 1;
        return ToOutput(at);
    }
}
