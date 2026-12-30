using System.Text.RegularExpressions;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Mcs.Compiler.Lsp;

/// Something of the libraries. Signatures: one per overload. Doc: the comment at the declaration. En, Ko: what the library reference
/// (docs/libraries.md) says about it. Commands: the Minecraft commands it stands for. Insert: how a use of it starts.
public sealed record ApiEntry(string Name, string Owner, string Library, string Kind, List<string> Signatures, string? Since, string Doc, string En, string Ko, string Commands, string Insert);

/// Everything the libraries offer, for hovers and for the API search.
public static class ApiIndex
{
    static readonly Lazy<List<ApiEntry>> entries = new(Build);
    static readonly Lazy<Dictionary<(string, string), ApiEntry>> byName = new(() => entries.Value.GroupBy(e => (e.Owner, e.Name)).ToDictionary(g => g.Key, g => g.First()));

    public static List<ApiEntry> Entries => entries.Value;

    public static ApiEntry? Find(ISymbol s) =>
        byName.Value.GetValueOrDefault(s is INamedTypeSymbol ? ("", Trim(s.Name)) : (s.ContainingType?.Name ?? "", s.Name));

    static string Trim(string name) => name.EndsWith("Attribute") ? name[..^"Attribute".Length] : name;

    internal static string Resource(string name)
    {
        using var s = typeof(ApiIndex).Assembly.GetManifestResourceStream(name) ?? throw new InvalidOperationException($"{name} is not in the compiler.");
        using var r = new StreamReader(s);
        return r.ReadToEnd().Replace("\r\n", "\n");
    }

    static List<ApiEntry> Build()
    {
        var reference = Reference.Read(Resource("docs/libraries.md"), Resource("docs/ko/libraries.md"));
        var commands = CommandsByApi(Resource("asm_check.py"));
        var list = new List<ApiEntry>();
        void Types(IEnumerable<MemberDeclarationSyntax> members, string library)
        {
            foreach (var t in members.OfType<BaseTypeDeclarationSyntax>().Where(ApiDocs.IsPublic))
            {
                string name = t.Identifier.ValueText;
                bool attribute = name.EndsWith("Attribute");
                if (ApiDocs.IsInternal(name)) continue;
                Add(Trim(name), "", library, attribute ? "attribute" : t is EnumDeclarationSyntax ? "enum" : "class", [t], [ApiDocs.Head(t)], attribute ? $"[{Trim(name)}]" : name);
                if (attribute) continue;
                if (t is EnumDeclarationSyntax e) { foreach (var v in e.Members) Add(v.Identifier.ValueText, name, library, "value", [v], [$"{name}.{v.Identifier.ValueText}"], $"{name}.{v.Identifier.ValueText}"); continue; }
                var type = (TypeDeclarationSyntax)t;
                foreach (var g in type.Members.Where(m => m is not BaseTypeDeclarationSyntax && ApiDocs.Visible(m, type) && NameOf(m) != null).GroupBy(m => NameOf(m)!))
                {
                    var first = g.First();
                    bool isStatic = first.Modifiers.Any(SyntaxKind.StaticKeyword) || first.Modifiers.Any(SyntaxKind.ConstKeyword), method = first is MethodDeclarationSyntax, extension = method && ((MethodDeclarationSyntax)first).ParameterList.Parameters.FirstOrDefault()?.Modifiers.Any(SyntaxKind.ThisKeyword) == true;
                    string from = name == "Builtins" ? "" : isStatic && !extension ? name + "." : ".";
                    Add(g.Key, name, library, method ? "method" : first is PropertyDeclarationSyntax ? "property" : "field", [.. g], g.Select(ApiDocs.Signature).ToList(), from + g.Key + (method ? "(" : ""));
                }
                Types(type.Members, library);
            }
        }
        void Add(string name, string owner, string library, string kind, List<MemberDeclarationSyntax> nodes, List<string> signatures, string insert)
        {
            string doc = string.Join("\n", nodes.Select(ApiDocs.Text).Where(d => d.Length > 0).Distinct());
            var (en, ko) = reference.About(library, owner, name, kind);
            string cmds = kind == "value" ? "" : Commands(commands, owner, name);
            list.Add(new(name, owner, library, kind, signatures.Select(s => Regex.Replace(s, @"^(public |static )+|;$|(?<=\}) *$", "")).ToList(), nodes.Select(ApiDocs.Since).FirstOrDefault(s => s != null), doc, en, ko, cmds, insert));
        }
        foreach (var source in new[] { Prelude.Source, CoordLib.Source })
        {
            string library = "";
            foreach (var m in CSharpSyntaxTree.ParseText(source).GetCompilationUnitRoot().Members)
                if (m is BaseNamespaceDeclarationSyntax n) Types(n.Members, library = n.Name.ToString() is "MCS" ? "" : n.Name.ToString());
                else Types([m], "");
        }
        return list;
    }

    static string? NameOf(MemberDeclarationSyntax m) => m switch
    {
        MethodDeclarationSyntax x => x.Identifier.ValueText,
        PropertyDeclarationSyntax x => x.Identifier.ValueText,
        FieldDeclarationSyntax x => x.Declaration.Variables[0].Identifier.ValueText,
        _ => null,
    };

    /// The hints of asm_check.py read backwards: (r'weather clear', 'World.SetWeather(…)') makes "weather" lead to World.SetWeather.
    /// The key: (owner, name), with the owner "" for types and "?" when the hint names none.
    static Dictionary<(string, string), HashSet<string>> CommandsByApi(string python)
    {
        var result = new Dictionary<(string, string), HashSet<string>>();
        foreach (Match rule in Regex.Matches(python, @"^\s*\(r'(?<pattern>(?:[^'\\]|\\.)*)',\s*'(?<advice>(?:[^'\\]|\\.)*)'\)", RegexOptions.Multiline))
        {
            // the first word of the command: (tellraw|msg|tell|w)\s, effect give\s
            var words = Regex.Match(rule.Groups["pattern"].Value, @"^\(?([a-z_]+(?:\|[a-z_]+)*)").Groups[1].Value.Split('|').Where(w => w.Length > 1).ToList();
            string owner = "?";
            foreach (Match api in Regex.Matches(rule.Groups["advice"].Value, @"(?:\b(?<of>\w+)\.)?(?<![\w"":])(?<name>[A-Z]\w+)(?!\w*\.)"))
            {
                // "Particle.Spawn / Dust / Line": the others belong to the same type
                if (api.Groups["of"].Success) owner = api.Groups["of"].Value;
                (result.TryGetValue((owner, api.Groups["name"].Value), out var set) ? set : result[(owner, api.Groups["name"].Value)] = []).UnionWith(words);
            }
        }
        return result;
    }

    static string Commands(Dictionary<(string, string), HashSet<string>> known, string owner, string name)
    {
        // p, e and b are how the hints call a player, an entity and a board
        string[] owners = owner switch { "Player" => ["Player", "p"], "Entity" or "EntityObject" => ["Entity", "p", "e", "entity"], _ => [owner] };
        return string.Join(" ", owners.Append("?").SelectMany(o => known.GetValueOrDefault((o, name)) ?? []).Distinct());
    }
}

/// docs/libraries.md in both languages. The two files have the same lines, so what is found in one is translated by the other.
sealed class Reference
{
    sealed record Line(string En, string Ko, string Topic);
    readonly Dictionary<string, List<Line>> libraries = new();

    public static Reference Read(string english, string korean)
    {
        var r = new Reference();
        string[] en = english.Split('\n'), ko = korean.Split('\n');
        bool same = en.Length == ko.Length;
        var current = new List<Line>();
        string topic = "";
        bool code = false;
        for (int i = 0; i < en.Length; i++)
        {
            if (en[i].StartsWith("```")) code = !code;
            if (code) continue;
            if (en[i].StartsWith("## "))
            {
                current = [];
                foreach (var name in en[i][3..].Split(',')) r.libraries[name.Trim() is "Core" ? "" : name.Trim()] = current;
                topic = "";
            }
            else if (en[i].StartsWith("### ")) topic = en[i];
            else if (en[i].Length > 0) current.Add(new(en[i], same ? ko[i] : en[i], topic));
        }
        return r;
    }

    public (string En, string Ko) About(string library, string owner, string name, string kind)
    {
        // types of the core: the tables name them for other reasons
        if (kind == "value" || library == "" && owner == "" || !libraries.TryGetValue(library, out var lines)) return ("", "");
        if (owner == "EntityObject") lines = libraries["EntityLib"];
        // the name in code, not as a member of something else: `Grab()`, `bag[p].Grab()`, `Zone.Box(…)`
        var use = new Regex($@"(?:\b(?<of>[A-Z]\w*)\.)?(?<![\w-]){Regex.Escape(name)}(?![\w-])");
        bool Names(string text) => Regex.Matches(text, "`([^`]+)`").Any(c => use.Matches(c.Groups[1].Value).Any(m => !m.Groups["of"].Success || m.Groups["of"].Value == owner));
        bool Row(Line l) => l.En.StartsWith('|');
        var hits = lines.Where(l => Row(l) && Names(Cells(l.En)[0])).ToList();
        // a table about this very type beats the others
        if (hits.Any(l => l.Topic.Contains(owner.Length > 0 ? owner : name))) hits = hits.Where(l => l.Topic.Contains(owner.Length > 0 ? owner : name)).ToList();
        if (hits.Count == 0) hits = lines.Where(l => !Row(l) && Names(l.En) && l.En.Length < 700).Take(1).ToList();
        string Text(Func<Line, string> side) => string.Join("\n", hits.Take(2).Select(l => Row(l) ? string.Join(" — ", Cells(side(l)).Skip(1).Where(c => c.Length > 0)) : Regex.Replace(side(l), @"^\s*(-|\d+\.)\s+", "")).Where(t => t.Length > 0));
        return (Text(l => l.En), Text(l => l.Ko));
    }

    static List<string> Cells(string row) => Regex.Split(row.Trim().Trim('|'), @"(?<!\\)\|").Select(c => c.Trim().Replace("\\|", "|")).ToList();
}
