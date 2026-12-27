using System.Globalization;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using Microsoft.CodeAnalysis.Operations;

namespace Mcs.Compiler;

/// FontLib: AnimatedFont.Load("x.gif") is a Text whose characters are the pieces of an animated picture. How they are laid
/// out depends on where the text is shown, so the components are made when the text is used (textPlace), not when it is loaded.
public sealed partial class Codegen
{
    AnimatedFontBake.Place textPlace = AnimatedFontBake.Place.Chat;
    /// width of the widest animated picture made since it was set to 0 (text displays wrap at line_width)
    int animatedWidth;

    T AtPlace<T>(AnimatedFontBake.Place place, Func<T> f)
    {
        var before = textPlace;
        textPlace = place;
        try { return f(); }
        finally { textPlace = before; }
    }

    /// A file named in the source: relative to the source file.
    static string BesideSource(SyntaxNode at, string file)
    {
        string source = at.SyntaxTree.GetLineSpan(at.Span).Path;
        string mapped = at.GetLocation().GetMappedLineSpan().Path;
        if (mapped.Length > 0) source = mapped;
        return Path.GetFullPath(Path.Combine(Path.GetDirectoryName(Path.GetFullPath(source))!, file));
    }

    AnimatedFontBake.Font LoadAnimatedFont(SemanticModel model, InvocationExpressionSyntax inv)
    {
        if (prof.Format < 121)
            throw new UnsupportedException(inv, "AnimatedFont needs Minecraft 26.3+ (its text shader). Use '#if MC_26_3_OR_GREATER' or raise the minimum target version.");
        var op = (IInvocationOperation)model.GetOperation(inv)!;
        var fileArg = ArgFor(op, "file")!;
        string file = model.GetConstantValue(fileArg).Value as string ?? (cur != null ? TryConstString(Unparen(fileArg)) : null)
            ?? throw new UnsupportedException(fileArg, "The GIF file must be constant text.");
        double Number(string name, double dflt, double min, double max)
        {
            if (ArgFor(op, name) is not { } a) return dflt;
            var cv = model.GetConstantValue(a);
            if (!cv.HasValue) throw new UnsupportedException(a, $"{name} must be a constant.");
            double v = System.Convert.ToDouble(cv.Value, CultureInfo.InvariantCulture);
            return v >= min && v <= max ? v : throw new UnsupportedException(a, $"{name} must be {Fmt(min)} to {Fmt(max)}.");
        }
        int height = (int)Number("height", 0, 0, 256), detail = (int)Number("detail", 2, 1, 8);
        double seconds = Number("seconds", 0, 0, 255);
        string full = BesideSource(inv, file);
        if (!File.Exists(full)) throw new UnsupportedException(fileArg, $"GIF file not found: {full}");
        AnimatedFontBake.Font font;
        try { font = AnimatedFontBake.Load(full, height, seconds, detail); }
        catch (AnimatedFontBake.Error e) { throw new UnsupportedException(fileArg, $"{file}: {e.Message}"); }
        if (font.Warning != null) FontWarning(inv, $"{file}: {font.Warning}");
        return font;
    }

    void FontWarning(SyntaxNode at, string message)
    {
        var span = at.GetLocation().GetMappedLineSpan();
        var d = new Diag(span.Path, span.StartLinePosition.Line + 1, span.StartLinePosition.Character + 1, message, true);
        if (!Warnings.Contains(d)) Warnings.Add(d);
    }

    /// The picture laid out for the place: the font and the text of every line.
    AnimatedFontBake.Layout AnimatedLayout(AnimatedFontBake.Font font, AnimatedFontBake.Place place, SyntaxNode at)
    {
        if (place == AnimatedFontBake.Place.Chat && font.Width >= 320)
            FontWarning(at, $"The picture is {font.Width} pixels wide, but the chat is 320 (default settings): its lines will break. Use a smaller height.");
        animatedWidth = Math.Max(animatedWidth, font.Width);
        var layout = AnimatedFontBake.Arrange(font, place, ns);
        foreach (var (path, bytes) in layout.Files) pack.ResourceFiles[path] = bytes;
        if (layout.Shader) pack.TextShader = true;
        return layout;
    }

    // white and without a shadow, or the picture would be tinted and drawn twice
    static string AnimatedComp(AnimatedFontBake.Layout layout, string text) =>
        $"{{\"text\":{Json.Str(text)},\"font\":\"{layout.FontId}\",\"color\":\"white\",\"shadow_color\":0,\"bold\":false,\"italic\":false}}";

    /// The components of a Text object.
    List<string> TextComps(TextVar tv, SyntaxNode at)
    {
        if (tv.Animated == null) return tv.Comps;
        var layout = AnimatedLayout(tv.Animated, textPlace, at);
        return new() { AnimatedComp(layout, string.Join("\n", layout.Lines)) };
    }

    /// Lore = AnimatedFont.Load(…) → its lines, or null when the value is something else.
    List<string>? AnimatedLore(SemanticModel model, ExpressionSyntax value)
    {
        List<string> Lines(AnimatedFontBake.Font font)
        {
            var layout = AnimatedLayout(font, AnimatedFontBake.Place.Lore, value);
            return layout.Lines.Select(l => AnimatedComp(layout, l)).ToList();
        }
        value = Unparen(value);
        if (value is InvocationExpressionSyntax inv && Intrinsic(model.GetSymbolInfo(inv).Symbol) == "font.load")
            return Lines(LoadAnimatedFont(model, inv));
        if (cur != null && Kind(model.GetTypeInfo(value).Type) == VK.Text && EvalLibObject(value, VK.Text) is TextVar { Animated: { } font })
            return Lines(font);
        return null;
    }
}
