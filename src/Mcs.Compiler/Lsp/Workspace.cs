using System.Text.RegularExpressions;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Mcs.Compiler.Lsp;

/// A source file as it is in the editor, and the C# made from it.
public sealed class SourceFile(string path, int number)
{
    public string Path => path;
    public int Number => number;
    public string Text = "";
    public MappedSource Map = null!;
    public SyntaxTree Tree = null!;
}

/// One entry of the completion list. Symbol: null for keywords. Use: the library that has to be added to the file for it.
public sealed record Completion(string Name, ISymbol? Symbol, string? Use = null);

/// The files that are compiled together (an mcs.json, or a single file), kept in memory. An edit parses one file again;
/// Roslyn looks at the rest only when somebody asks. Only the newest Minecraft version of the project is looked at.
public sealed class Workspace
{
    readonly Dictionary<string, SourceFile> files = new(PathComparer);
    readonly CSharpParseOptions parse;
    CSharpCompilation comp;
    int numbers;

    public static readonly StringComparer PathComparer = OperatingSystem.IsWindows() ? StringComparer.OrdinalIgnoreCase : StringComparer.Ordinal;
    static readonly CSharpParseOptions Latest = CSharpParseOptions.Default.WithLanguageVersion(LanguageVersion.Latest);
    /// The declarations of the libraries are the same for every project.
    static readonly Lazy<CSharpCompilation> Libraries = new(() => CSharpCompilation.Create("mcs_user", Compiler.BuiltIn(), Compiler.References(), Compiler.Options));

    public IEnumerable<SourceFile> Files => files.Values;
    public SourceFile? File(string path) => files.GetValueOrDefault(path);

    public Workspace(string? minecraft)
    {
        var (min, max) = Versions.ParseRange(minecraft ?? Versions.DefaultRange);
        parse = Latest.WithPreprocessorSymbols(Versions.GroupsIn(min, max)[^1].Symbols);
        comp = Libraries.Value;
    }

    public void Set(string path, string text)
    {
        if (!files.TryGetValue(path, out var f)) files[path] = f = new SourceFile(path, numbers++);
        else if (f.Text == text) return;
        var old = f.Tree;
        f.Text = text;
        f.Map = Preprocessor.Map(text, f.Number);
        f.Tree = CSharpSyntaxTree.ParseText(f.Map.Text, parse, path);
        comp = old == null ? comp.AddSyntaxTrees(f.Tree) : comp.ReplaceSyntaxTree(old, f.Tree);
    }

    public void Remove(string path)
    {
        if (files.Remove(path, out var f)) comp = comp.RemoveSyntaxTrees(f.Tree);
    }

    /// The [Test] methods of a file, with the names that mcs test gives them.
    public List<(string Name, Place At)> Tests(string path)
    {
        var f = files[path];
        return f.Tree.GetRoot().DescendantNodes().OfType<MethodDeclarationSyntax>()
            .Where(m => m.AttributeLists.SelectMany(l => l.Attributes).Any(a => a.Name.ToString() is "Test" or "TestAttribute" or "TestLib.Test"))
            .Select(m => ((m.Parent is TypeDeclarationSyntax t && t.Identifier.Text != Preprocessor.GlobalClass ? t.Identifier.Text + "." : "") + m.Identifier.Text, PlaceOf(m.Identifier.GetLocation())))
            .Where(x => x.Item2 != null).Select(x => (x.Item1, x.Item2!.Value)).ToList();
    }

    // ---------------------------------------------------------------- completion
    static readonly string[] Keywords = [.. SyntaxFacts.GetKeywordKinds().Select(SyntaxFacts.GetText).Where(k => !k.StartsWith("__")), "asm", "use", "var"];

    /// Can it be written in MC# code? What only comes from .NET cannot.
    static bool IsUsable(ISymbol s) => s.CanBeReferencedByName && !s.Name.StartsWith("__") && (s is INamespaceSymbol || s.Locations.Any(l => l.IsInSource));

    public List<Completion> Complete(string path, int at)
    {
        var found = new Dictionary<string, Completion>();
        List<Completion> Result() => [.. found.Values];
        void Add(IEnumerable<ISymbol> symbols, Func<string, string>? name = null)
        {
            foreach (var s in symbols.Where(IsUsable)) { string n = name == null ? s.Name : name(s.Name); found.TryAdd(n, new(n, s)); }
        }

        if (File(path) is not { } f) return [];
        string line = f.Text[(at == 0 ? 0 : f.Text.LastIndexOf('\n', at - 1) + 1)..at];
        // MC#'s own syntax: new Entity : Zombie z;   use PlayerLib;
        if (Regex.Match(line, @"\bnew\s+(\w+)\s*:\s*\w*$") is { Success: true } spawn)
        {
            string type = spawn.Groups[1].Value;
            if (type == "Block") Add(comp.GetSymbolsWithName(_ => true, SymbolFilter.Type).OfType<INamedTypeSymbol>().Where(t => t.BaseType?.Name == "Block"));
            else if (comp.GetSymbolsWithName(type + "Type", SymbolFilter.Type).OfType<INamedTypeSymbol>().FirstOrDefault() is { } kinds) Add(kinds.GetMembers().OfType<IFieldSymbol>());
            if (found.Count > 0) return Result();
        }
        if (Regex.IsMatch(line, @"^\s*use\s+\w*$")) { Add(LibraryNames()); return Result(); }

        if (at > 0 && f.Text[at - 1] is not ('/' or '=') && f.Map.ToOutput(at - 1) < 0) return [];      // in the commands of an asm
        int pos = f.Map.CursorToOutput(at);
        if (pos <= 0) return [];
        var root = f.Tree.GetRoot();
        var token = root.FindToken(pos - 1);
        if (token.SpanStart >= pos) token = token.GetPreviousToken();
        if (InComment(root, pos)) return [];
        if (token.Kind() is SyntaxKind.StringLiteralToken or SyntaxKind.InterpolatedStringTextToken or SyntaxKind.CharacterLiteralToken or SyntaxKind.NumericLiteralToken && pos <= token.Span.End) return [];

        // the word at the cursor is what is being typed: look at what stands before it
        bool typing = (token.IsKind(SyntaxKind.IdentifierToken) || token.IsKeyword()) && token.Span.End >= pos;
        var before = typing ? token.GetPreviousToken() : token;
        int start = typing ? token.SpanStart : pos;
        var model = comp.GetSemanticModel(f.Tree);

        bool range = before.IsKind(SyntaxKind.DotDotToken) && pos == before.SpanStart + 1;       // x.|.
        if (before.IsKind(SyntaxKind.DotToken) || range)
        {
            if (LeftOfDot(before) is { } left) Add(Members(model, left, pos, found));
            return Result();
        }
        if (before.Kind() is SyntaxKind.OpenBraceToken or SyntaxKind.CommaToken && before.Parent is InitializerExpressionSyntax { Parent: BaseObjectCreationExpressionSyntax creation } && model.GetTypeInfo(creation).Type is { } created)
            Add(model.LookupSymbols(pos, created).Where(s => s is IPropertySymbol or IFieldSymbol && !s.IsStatic));
        if (before.Parent is AttributeArgumentListSyntax { Parent: AttributeSyntax attribute } && model.GetTypeInfo(attribute).Type is { } attributeType)
            Add(model.LookupSymbols(pos, attributeType).Where(s => s is IPropertySymbol or IFieldSymbol));
        if (before.Parent is AttributeListSyntax)
        {
            Add(model.LookupNamespacesAndTypes(pos).Where(s => s.Name.EndsWith("Attribute") && !ApiDocs.IsInternal(s.Name)), n => n[..^"Attribute".Length]);
            return Result();
        }
        Add(model.LookupSymbols(start).Where(s => s is not INamespaceSymbol && !s.Name.EndsWith("Attribute")));
        foreach (var k in Keywords) found.TryAdd(k, new(k, null));
        // types of libraries that the file does not use yet
        foreach (var library in LibraryNames())
            foreach (var t in library.GetTypeMembers().Where(t => t.DeclaredAccessibility == Accessibility.Public && IsUsable(t) && !t.Name.EndsWith("Attribute") && t.BaseType?.Name != "Block"))
                found.TryAdd(t.Name, new(t.Name, t, library.Name));
        return Result();
    }

    IEnumerable<INamespaceSymbol> LibraryNames() => comp.GlobalNamespace.GetNamespaceMembers().Where(n => n.Name.EndsWith("Lib") && n.Locations.Any(l => l.IsInSource));

    static bool InComment(SyntaxNode root, int pos) => root.FindTrivia(pos - 1) is var t
        && (t.Kind() is SyntaxKind.SingleLineCommentTrivia or SyntaxKind.SingleLineDocumentationCommentTrivia
            || t.Kind() is SyntaxKind.MultiLineCommentTrivia or SyntaxKind.MultiLineDocumentationCommentTrivia && pos < t.Span.End);

    static ExpressionSyntax? LeftOfDot(SyntaxToken dot) => dot.Parent switch
    {
        MemberAccessExpressionSyntax m => m.Expression,
        QualifiedNameSyntax q => q.Left,
        MemberBindingExpressionSyntax b => b.Ancestors().OfType<ConditionalAccessExpressionSyntax>().FirstOrDefault()?.Expression,
        RangeExpressionSyntax r => r.LeftOperand,
        _ => null,
    };

    IEnumerable<ISymbol> Members(SemanticModel model, ExpressionSyntax left, int pos, Dictionary<string, Completion> found)
    {
        ISymbol? symbol = null;
        ITypeSymbol? type = null;
        if (left.Parent is not QualifiedNameSyntax) { symbol = model.GetSymbolInfo(left).Symbol; type = model.GetTypeInfo(left).Type; }
        // the line is not finished, so the parser may take "x.y" for a type: ask again as an expression
        if (symbol == null && type is null or IErrorTypeSymbol)
        {
            var again = SyntaxFactory.ParseExpression(left.ToString());
            symbol = model.GetSpeculativeSymbolInfo(left.SpanStart, again, SpeculativeBindingOption.BindAsExpression).Symbol;
            type = model.GetSpeculativeTypeInfo(left.SpanStart, again, SpeculativeBindingOption.BindAsExpression).Type;
        }
        var container = symbol as INamespaceOrTypeSymbol ?? type;
        if (container is null or IErrorTypeSymbol) return [];
        // class test : dummy {}: using test.anything declares it
        if (container is INamedTypeSymbol { BaseType.Name: "dummy" } scores)
            foreach (var name in files.Values.SelectMany(x => Regex.Matches(x.Text, $@"\b{scores.Name}\s*\.\s*([A-Za-z_]\w*)")).Where(m => m.Groups[1].Index + m.Groups[1].Length != left.Span.End).GroupBy(m => m.Groups[1].Value).Where(g => g.Count() > 1 || g.Key.Length > 1).Select(g => g.Key))
                found.TryAdd(name, new(name, null));
        bool wantStatic = symbol is INamedTypeSymbol;
        return model.LookupSymbols(pos, container, includeReducedExtensionMethods: true)
            .Where(s => container is INamespaceSymbol || s is IMethodSymbol { MethodKind: MethodKind.ReducedExtension } || (s is ITypeSymbol || s.IsStatic) == wantStatic);
    }

    // ---------------------------------------------------------------- symbols
    static ISymbol? SymbolOf(SyntaxToken token, SemanticModel model)
    {
        for (var n = token.Parent; n != null && n is not BlockSyntax; n = n.Parent)
        {
            if (model.GetDeclaredSymbol(n) is { } declared && declared.Locations.Any(l => l.SourceTree == token.SyntaxTree && l.SourceSpan == token.Span)) return Normal(declared);
            if (n is SimpleNameSyntax name && name.Identifier == token)
            {
                var info = model.GetSymbolInfo(n);
                return (info.Symbol ?? info.CandidateSymbols.FirstOrDefault()) is { } used ? Normal(used) : null;
            }
        }
        return null;
    }

    /// A constructor counts as its class: new Foo(…), [Tick].
    static ISymbol Normal(ISymbol s) => s is IMethodSymbol { MethodKind: MethodKind.Constructor } c ? c.ContainingType.OriginalDefinition : (s is IMethodSymbol { ReducedFrom: { } full } ? full : s).OriginalDefinition;

    SyntaxToken? NameAt(SourceFile f, int at)
    {
        // on the word or right behind it
        foreach (int p in new[] { at, at - 1 })
            if (p >= 0 && f.Map.ToOutput(p) is var pos and >= 0 && f.Tree.GetRoot().FindToken(pos) is var t && t.IsKind(SyntaxKind.IdentifierToken) && t.Span.Contains(pos)) return t;
        return null;
    }

    public (ISymbol Symbol, int Start, int Length)? SymbolAt(string path, int at)
    {
        if (File(path) is not { } f || NameAt(f, at) is not { } token) return null;
        return SymbolOf(token, comp.GetSemanticModel(f.Tree)) is { } s ? (s, f.Map.ToInput(token.SpanStart), token.Span.Length) : null;
    }

    public readonly record struct Place(SourceFile File, int Start, int Length);

    Place? PlaceOf(Location l) => files.Values.FirstOrDefault(f => f.Tree == l.SourceTree) is { } f && f.Map.ToInput(l.SourceSpan.Start) is var p and >= 0 ? new(f, p, l.SourceSpan.Length) : null;

    public List<Place> Definition(string path, int at) => SymbolAt(path, at) is { } s ? s.Symbol.Locations.Select(PlaceOf).OfType<Place>().ToList() : [];

    public List<Place> References(string path, int at, bool declaration, string? onlyIn = null)
    {
        if (SymbolAt(path, at)?.Symbol is not { } symbol) return [];
        var names = new HashSet<string> { symbol.Name };
        if (symbol is INamedTypeSymbol && symbol.Name.EndsWith("Attribute")) names.Add(symbol.Name[..^"Attribute".Length]);
        var places = new List<Place>();
        foreach (var f in files.Values.Where(f => (onlyIn == null || PathComparer.Equals(f.Path, onlyIn)) && names.Any(f.Text.Contains)))
        {
            var model = comp.GetSemanticModel(f.Tree);
            foreach (var t in f.Tree.GetRoot().DescendantTokens().Where(t => t.IsKind(SyntaxKind.IdentifierToken) && names.Contains(t.ValueText)))
                if (f.Map.ToInput(t.SpanStart) is var p and >= 0 && SymbolEqualityComparer.Default.Equals(SymbolOf(t, model), symbol)
                    && (declaration || !symbol.Locations.Any(l => l.SourceTree == f.Tree && l.SourceSpan == t.Span)))
                    places.Add(new(f, p, t.Span.Length));
        }
        return places;
    }

    // ---------------------------------------------------------------- parameters
    /// The methods that the call around the cursor can mean, and the number of the argument at the cursor.
    public (List<IMethodSymbol> Methods, int Best, int Argument)? Call(string path, int at)
    {
        if (File(path) is not { } f || f.Map.CursorToOutput(at) is not (var pos and > 0)) return null;
        var root = f.Tree.GetRoot();
        if (InComment(root, pos)) return null;
        for (var n = root.FindToken(pos - 1).Parent; n != null && n is not (BlockSyntax or MemberDeclarationSyntax); n = n.Parent)
        {
            var (open, close, commas) = n switch
            {
                ArgumentListSyntax a => (a.OpenParenToken, a.CloseParenToken, a.Arguments.GetSeparators()),
                AttributeArgumentListSyntax a => (a.OpenParenToken, a.CloseParenToken, a.Arguments.GetSeparators()),
                _ => (default, default, Enumerable.Empty<SyntaxToken>()),
            };
            if (n.Parent == null || !open.IsKind(SyntaxKind.OpenParenToken) || pos <= open.SpanStart || !close.IsMissing && pos > close.SpanStart) continue;
            var model = comp.GetSemanticModel(f.Tree);
            var info = model.GetSymbolInfo(n.Parent);
            var methods = (n.Parent switch
            {
                InvocationExpressionSyntax call => model.GetMemberGroup(call.Expression).AsEnumerable(),
                BaseObjectCreationExpressionSyntax creation => (model.GetTypeInfo(creation).Type as INamedTypeSymbol)?.InstanceConstructors ?? [],
                AttributeSyntax attribute => (model.GetTypeInfo(attribute).Type as INamedTypeSymbol)?.InstanceConstructors ?? [],
                _ => [],
            }).OfType<IMethodSymbol>().Where(m => m.Locations.Any(l => l.IsInSource)).ToList();
            if (methods.Count == 0) return null;
            int argument = commas.Count(c => c.SpanStart < pos);
            int best = methods.FindIndex(m => SymbolEqualityComparer.Default.Equals(m.OriginalDefinition, info.Symbol?.OriginalDefinition));
            if (best < 0 || methods[best].Parameters.Length <= argument) best = Math.Max(0, methods.FindIndex(m => m.Parameters.Length > argument));
            return (methods, best, argument);
        }
        return null;
    }

    // ---------------------------------------------------------------- outline
    public sealed record Outline(string Name, SyntaxNode Node, int Start, int Length, int From, int To, List<Outline> Children);

    public List<Outline> Symbols(string path)
    {
        if (File(path) is not { } f) return [];
        List<Outline> List(IEnumerable<MemberDeclarationSyntax> members) => members.SelectMany(m => m switch
        {
            ClassDeclarationSyntax { Identifier.ValueText: Preprocessor.GlobalClass } c => List(c.Members),
            BaseNamespaceDeclarationSyntax n => List(n.Members),
            TypeDeclarationSyntax t => One(t.Identifier, t, List(t.Members)),
            EnumDeclarationSyntax e => One(e.Identifier, e, []),
            MethodDeclarationSyntax d => One(d.Identifier, d, []),
            PropertyDeclarationSyntax p => One(p.Identifier, p, []),
            BaseFieldDeclarationSyntax d => d.Declaration.Variables.SelectMany(v => One(v.Identifier, d, [])),
            _ => [],
        }).ToList();
        IEnumerable<Outline> One(SyntaxToken name, SyntaxNode node, List<Outline> children)
        {
            int start = f.Map.ToInput(name.SpanStart);
            if (start < 0) return [];
            int from = f.Map.ToInput(node.SpanStart), to = f.Map.ToInput(node.Span.End - 1);
            return [new(name.ValueText, node, start, name.Span.Length, from < 0 ? start : Math.Min(from, start), Math.Max(to + 1, start + name.Span.Length), children)];
        }
        return List(((CompilationUnitSyntax)f.Tree.GetRoot()).Members);
    }
}
