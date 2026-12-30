using System.Collections.Concurrent;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Mcs.Compiler.Lsp;

/// `mcs lsp`: the language server for editors (Language Server Protocol on standard input and output). Completion, hovers, parameters,
/// definitions, references, the outline of a file, and "mcs/api" for the API search. Errors still come from `mcs --check`.
public sealed class Server
{
    readonly Stream output;
    readonly Dictionary<string, string> open = new(Workspace.PathComparer);                  // what the editor has open: path → text
    readonly Dictionary<string, Workspace> workspaces = new(Workspace.PathComparer);          // mcs.json (or a file without one) → its files
    readonly ConcurrentDictionary<string, bool> cancelled = new();
    List<string> roots = [];
    bool korean;
    List<Completion> last = [];         // the list the editor shows: details are asked for one by one

    Server(Stream output) => this.output = output;

    public static int Run(Stream input, Stream output)
    {
        var server = new Server(output);
        var inbox = new BlockingCollection<JsonElement>();
        // read ahead, so a request that the editor has given up on is not worked on
        var reader = new Thread(() =>
        {
            try
            {
                while (Read(input) is { } m)
                {
                    if (Method(m) == "$/cancelRequest") server.cancelled[m.GetProperty("params").GetProperty("id").GetRawText()] = true;
                    else inbox.Add(m);
                }
            }
            catch (Exception e) when (e is IOException or JsonException or FormatException) { Console.Error.WriteLine($"mcs lsp: {e.Message}"); }
            inbox.CompleteAdding();
        }) { IsBackground = true };
        reader.Start();
        bool shutdown = false;
        foreach (var m in inbox.GetConsumingEnumerable())
        {
            if (Method(m) == "exit") return shutdown ? 0 : 1;
            shutdown |= Method(m) == "shutdown";
            server.Handle(m);
            if (Method(m) == "textDocument/didOpen" && inbox.Count == 0) server.WarmUp(PathOf(m.GetProperty("params")));
        }
        return 0;       // the editor is gone
    }

    /// Does the slow first analysis while the file is still being looked at, so that the first completion is quick.
    void WarmUp(string path)
    {
        try
        {
            string text = open[path];
            foreach (int at in new[] { text.LastIndexOf('.') + 1, text.Length }) WorkspaceOf(path).Complete(path, at);
        }
        catch (Exception e) { Console.Error.WriteLine($"mcs lsp: {e}"); }
    }

    static string Method(JsonElement m) => m.TryGetProperty("method", out var x) ? x.GetString() ?? "" : "";

    static JsonElement? Read(Stream input)
    {
        int length = -1;
        while (true)
        {
            var line = new StringBuilder();
            int c;
            while ((c = input.ReadByte()) != '\n')
            {
                if (c < 0) return null;
                if (c != '\r') line.Append((char)c);
            }
            if (line.Length == 0) break;
            string header = line.ToString();
            if (header.StartsWith("Content-Length:", StringComparison.OrdinalIgnoreCase)) length = int.Parse(header["Content-Length:".Length..]);
        }
        if (length < 0) throw new FormatException("a message without Content-Length");
        var body = new byte[length];
        input.ReadExactly(body);
        return JsonDocument.Parse(body).RootElement;
    }

    void Send(JsonObject message)
    {
        message["jsonrpc"] = "2.0";
        var body = Encoding.UTF8.GetBytes(message.ToJsonString());
        output.Write(Encoding.ASCII.GetBytes($"Content-Length: {body.Length}\r\n\r\n"));
        output.Write(body);
        output.Flush();
    }

    void Handle(JsonElement m)
    {
        JsonNode? id = m.TryGetProperty("id", out var i) ? JsonNode.Parse(i.GetRawText()) : null;
        if (Method(m).Length == 0) return;       // an answer: this server asks nothing
        JsonNode? Error(int code, string message) => new JsonObject { ["code"] = code, ["message"] = message };
        try
        {
            if (id != null && cancelled.TryRemove(i.GetRawText(), out _)) { Send(new() { ["id"] = id, ["error"] = Error(-32800, "cancelled") }); return; }
            var (known, result) = Answer(Method(m), m.TryGetProperty("params", out var p) ? p : default);
            if (id == null) return;
            Send(known ? new() { ["id"] = id, ["result"] = result } : new() { ["id"] = id, ["error"] = Error(-32601, $"{Method(m)} is not supported") });
        }
        catch (Exception e)
        {
            Console.Error.WriteLine($"mcs lsp: {Method(m)}: {e}");
            if (id != null) Send(new() { ["id"] = id, ["error"] = Error(-32603, e.Message) });
        }
    }

    (bool Known, JsonNode? Result) Answer(string method, JsonElement p)
    {
        switch (method)
        {
            case "initialize": return (true, Initialize(p));
            case "shutdown": return (true, null);
            case "textDocument/didOpen": Changed(PathOf(p), p.GetProperty("textDocument").GetProperty("text").GetString()!); break;
            case "textDocument/didChange": Changed(PathOf(p), p.GetProperty("contentChanges").EnumerateArray().Last().GetProperty("text").GetString()!); break;
            case "textDocument/didClose": Closed(PathOf(p)); break;
            case "workspace/didChangeWatchedFiles": foreach (var c in p.GetProperty("changes").EnumerateArray()) FileChanged(ToPath(c.GetProperty("uri").GetString()!)); break;
            case "textDocument/completion": return (true, Complete(p));
            case "completionItem/resolve": return (true, Resolve(p));
            case "textDocument/hover": return (true, Hover(p));
            case "textDocument/signatureHelp": return (true, SignatureHelp(p));
            case "textDocument/definition": { var (w, path, at) = Place(p); return (true, Locations(w.Definition(path, at))); }
            case "textDocument/references": { var (w, path, at) = Place(p); return (true, Locations(w.References(path, at, p.GetProperty("context").GetProperty("includeDeclaration").GetBoolean()))); }
            case "textDocument/documentHighlight": { var (w, path, at) = Place(p); return (true, new JsonArray([.. w.References(path, at, true, path).Select(x => new JsonObject { ["range"] = Range(x.File.Text, x.Start, x.Length) })])); }
            case "textDocument/documentSymbol": { string path = PathOf(p); var w = WorkspaceOf(path); return (true, Outline(w.File(path)!.Text, w.Symbols(path))); }
            case "mcs/convertAsm": return (true, ConvertAsm(p));
            case "mcs/tests": return (true, Tests(p.GetProperty("uris").EnumerateArray().Select(u => ToPath(u.GetString()!))));
            case "mcs/api": return (true, JsonSerializer.SerializeToNode(ApiIndex.Entries, new JsonSerializerOptions { PropertyNamingPolicy = JsonNamingPolicy.CamelCase }));
            default: return (method.StartsWith("$/") || method is "initialized" or "workspace/didChangeConfiguration", null);
        }
        return (true, null);
    }

    JsonNode Initialize(JsonElement p)
    {
        korean = p.TryGetProperty("locale", out var l) && l.ValueKind == JsonValueKind.String && l.GetString()!.StartsWith("ko");
        if (p.TryGetProperty("workspaceFolders", out var f) && f.ValueKind == JsonValueKind.Array) roots = f.EnumerateArray().Select(x => ToPath(x.GetProperty("uri").GetString()!)).ToList();
        return JsonNode.Parse("""
            { "capabilities": {
                "textDocumentSync": { "openClose": true, "change": 1 },
                "completionProvider": { "triggerCharacters": [".", ":", "["], "resolveProvider": true },
                "signatureHelpProvider": { "triggerCharacters": ["(", ","] },
                "hoverProvider": true, "definitionProvider": true, "referencesProvider": true, "documentHighlightProvider": true, "documentSymbolProvider": true },
              "serverInfo": { "name": "mcs" } }
            """)!;
    }

    // ---------------------------------------------------------------- files
    static string ToPath(string uri) => Path.GetFullPath(new Uri(uri.Replace("%3A", ":").Replace("%3a", ":")).LocalPath);
    static string PathOf(JsonElement p) => ToPath(p.GetProperty("textDocument").GetProperty("uri").GetString()!);

    /// The nearest mcs.json above the file, inside the folder that is open in the editor.
    string? ProjectOf(string path)
    {
        string? root = roots.Where(r => path.StartsWith(r.TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar)).MaxBy(r => r.Length);
        for (string? dir = Path.GetDirectoryName(path); dir != null; dir = Path.GetDirectoryName(dir))
        {
            if (File.Exists(Path.Combine(dir, "mcs.json"))) return Path.Combine(dir, "mcs.json");
            if (dir == root?.TrimEnd(Path.DirectorySeparatorChar)) return null;
        }
        return null;
    }

    Workspace WorkspaceOf(string path)
    {
        string? project = ProjectOf(path);
        if (!workspaces.TryGetValue(project ?? path, out var w)) workspaces[project ?? path] = w = Load(project);
        if (w.File(path) == null) w.Set(path, TextOf(path));      // a new file that the project does not list yet
        return w;
    }

    Workspace Load(string? project)
    {
        if (project == null) return new Workspace(null);
        try
        {
            var p = Project.Load(project);
            var w = new Workspace(p.Minecraft);
            foreach (var f in p.Files.Concat(p.TestFiles).Select(Path.GetFullPath).Distinct()) w.Set(f, TextOf(f));
            return w;
        }
        catch (Exception e) when (e is CompileException or IOException or UnauthorizedAccessException)
        {
            Console.Error.WriteLine($"mcs lsp: {e.Message}");       // the check shows it; without the project, a file stands alone
            return new Workspace(null);
        }
    }

    /// The simple commands of the asm in a file (or of the asm at a position) as MC# code: the edits, and what stays asm.
    JsonNode ConvertAsm(JsonElement p)
    {
        string path = PathOf(p);
        var source = WorkspaceOf(path).File(path)!;
        AsmConverter.Result r;
        try
        {
            string ns = "main", mc = Versions.DefaultRange;
            var options = Program.Options(null, null, null, testing: true);
            var files = new List<(string, string)>();
            if (ProjectOf(path) is { } project)
            {
                var proj = Project.Load(project);
                (ns, mc, options) = (proj.Namespace ?? ns, proj.Minecraft ?? mc, Program.Options(proj.Division, proj.Runtime, proj.Language, testing: true));
                files = proj.Files.Concat(proj.TestFiles).Select(Path.GetFullPath).Distinct().Select(f => (f, TextOf(f))).ToList();
            }
            if (!files.Any(f => Workspace.PathComparer.Equals(f.Item1, path))) files = [(path, source.Text)];
            var (min, max) = Versions.ParseRange(mc);
            r = new AsmConverter(files, path, source, ns, min, max, options).Run(p.TryGetProperty("position", out _) ? Place(p).Item3 : null);
        }
        catch (CompileException e) { r = new([], [], 0, e.Message); }
        return new JsonObject
        {
            ["error"] = r.Error, ["converted"] = r.Converted,
            ["edits"] = new JsonArray([.. r.Edits.Select(e => new JsonObject { ["range"] = Range(source.Text, e.Start, e.Length), ["text"] = e.Text, ["before"] = e.Before })]),
            ["left"] = new JsonArray([.. r.Left.Select(l => new JsonObject { ["range"] = Range(source.Text, l.Start, l.Length), ["command"] = l.Command, ["hint"] = l.Hint })]),
        };
    }

    /// The [Test] methods of these files by what mcs test has to be given: the mcs.json that lists the file, or the file itself.
    JsonArray Tests(IEnumerable<string> paths)
    {
        var projects = new Dictionary<string, HashSet<string>>(Workspace.PathComparer);
        var targets = new SortedDictionary<string, JsonArray>(StringComparer.Ordinal);
        var one = new Workspace(null);
        foreach (string path in paths.Distinct(Workspace.PathComparer).Order(StringComparer.Ordinal))
        {
            string text = TextOf(path);
            if (!text.Contains("Test")) continue;
            one.Set(path, text);
            var tests = one.Tests(path);
            one.Remove(path);
            if (tests.Count == 0) continue;
            string target = path;
            if (ProjectOf(path) is { } project)
            {
                if (!projects.TryGetValue(project, out var listed))
                {
                    try { var p = Project.Load(project); listed = p.Files.Concat(p.TestFiles).Select(Path.GetFullPath).ToHashSet(Workspace.PathComparer); }
                    catch (Exception e) when (e is CompileException or IOException or UnauthorizedAccessException) { listed = [path]; }     // running them shows the error
                    projects[project] = listed;
                }
                if (listed.Contains(path)) target = project;
            }
            if (!targets.TryGetValue(target, out var list)) targets[target] = list = [];
            foreach (var (name, at) in tests) list.Add(new JsonObject { ["name"] = name, ["uri"] = new Uri(path).AbsoluteUri, ["range"] = Range(text, at.Start, at.Length) });
        }
        return new JsonArray([.. targets.Select(t => new JsonObject { ["target"] = t.Key, ["tests"] = t.Value })]);
    }

    string TextOf(string path)
    {
        if (open.TryGetValue(path, out var text)) return text;
        try { return File.ReadAllText(path); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return ""; }
    }

    void Changed(string path, string text)
    {
        open[path] = text;
        WorkspaceOf(path).Set(path, text);
    }

    void Closed(string path)
    {
        open.Remove(path);
        FileChanged(path);
        if (ProjectOf(path) == null) workspaces.Remove(path);
    }

    /// A file on the disk was written, created or deleted.
    void FileChanged(string path)
    {
        // which files belong together is read again when it is needed
        if (Path.GetFileName(path) == "mcs.json") { workspaces.Clear(); return; }
        if (open.ContainsKey(path)) return;
        foreach (var (key, w) in workspaces.ToList())
            if (w.File(path) == null || !File.Exists(path)) { if (ProjectOf(path) == key) workspaces.Remove(key); else w.Remove(path); }
            else w.Set(path, TextOf(path));
    }

    // ---------------------------------------------------------------- positions
    static int Offset(string text, JsonElement position)
    {
        int at = 0;
        for (int line = position.GetProperty("line").GetInt32(); line > 0; line--)
        {
            int e = text.IndexOf('\n', at);
            if (e < 0) return text.Length;
            at = e + 1;
        }
        int end = text.IndexOf('\n', at);
        return Math.Min(at + position.GetProperty("character").GetInt32(), end < 0 ? text.Length : end);
    }

    static JsonObject Position(string text, int at) => new() { ["line"] = text.AsSpan(0, at).Count('\n'), ["character"] = at - (at == 0 ? 0 : text.LastIndexOf('\n', at - 1) + 1) };
    static JsonObject Range(string text, int start, int length) => new() { ["start"] = Position(text, start), ["end"] = Position(text, start + length) };
    static JsonArray Locations(IEnumerable<Workspace.Place> places) => new([.. places.Select(x => new JsonObject { ["uri"] = new Uri(x.File.Path).AbsoluteUri, ["range"] = Range(x.File.Text, x.Start, x.Length) })]);

    (Workspace, string, int) Place(JsonElement p)
    {
        string path = PathOf(p);
        var w = WorkspaceOf(path);
        return (w, path, Offset(w.File(path)!.Text, p.GetProperty("position")));
    }

    // ---------------------------------------------------------------- completion
    JsonNode Complete(JsonElement p)
    {
        var (w, path, at) = Place(p);
        last = w.Complete(path, at);
        string text = w.File(path)!.Text;
        var items = new JsonArray();
        for (int i = 0; i < last.Count; i++)
        {
            var c = last[i];
            var item = new JsonObject { ["label"] = c.Name, ["kind"] = Kind(c.Symbol), ["data"] = i };
            // what the file can use as it is comes first, then keywords, then the libraries it would have to load
            item["sortText"] = (c.Use != null ? "3" : c.Symbol == null ? "2" : c.Symbol is INamespaceOrTypeSymbol ? "1" : "0") + c.Name;
            if (c.Use != null)
            {
                item["labelDetails"] = new JsonObject { ["description"] = $"use {c.Use};" };
                item["additionalTextEdits"] = new JsonArray(AddUse(text, c.Use));
            }
            items.Add(item);
        }
        return new JsonObject { ["isIncomplete"] = false, ["items"] = items };
    }

    /// After the last `use` line, or as the first line.
    static JsonObject AddUse(string text, string library)
    {
        var uses = Regex.Matches(text, @"^[ \t]*(use|using)[ \t]+[\w.]+[ \t]*;[^\n]*(\n|\z)", RegexOptions.Multiline);
        int at = uses.Count > 0 ? uses[^1].Index + uses[^1].Length : 0;
        return new() { ["range"] = Range(text, at, 0), ["newText"] = (at > 0 && text[at - 1] != '\n' ? "\n" : "") + $"use {library};\n" };
    }

    static int Kind(ISymbol? s) => s switch
    {
        null => 14,
        IMethodSymbol => 2,
        IFieldSymbol { ContainingType.TypeKind: TypeKind.Enum } => 20,
        IFieldSymbol { IsConst: true } => 21,
        IFieldSymbol => 5,
        IPropertySymbol => 10,
        INamespaceSymbol => 9,
        INamedTypeSymbol { TypeKind: TypeKind.Enum } => 13,
        INamedTypeSymbol { TypeKind: TypeKind.Struct } => 22,
        ITypeSymbol => 7,
        _ => 6,       // locals, parameters
    };

    JsonNode Resolve(JsonElement item)
    {
        var result = JsonNode.Parse(item.GetRawText())!.AsObject();
        if (item.TryGetProperty("data", out var d) && d.TryGetInt32(out int i) && i < last.Count && last[i] is { Symbol: { } s } c && c.Name == item.GetProperty("label").GetString())
        {
            result["detail"] = Describe.Signature(s);
            result["documentation"] = Markdown(Describe.Text(s, korean));
        }
        return result;
    }

    static JsonObject Markdown(string text) => new() { ["kind"] = "markdown", ["value"] = text };

    // ---------------------------------------------------------------- hover, parameters, outline
    JsonNode? Hover(JsonElement p)
    {
        var (w, path, at) = Place(p);
        if (w.SymbolAt(path, at) is not { } s) return null;
        string text = $"```mcs\n{Describe.Signature(s.Symbol)}\n```\n{Describe.Text(s.Symbol, korean)}".TrimEnd();
        return new JsonObject { ["contents"] = Markdown(text), ["range"] = Range(w.File(path)!.Text, s.Start, s.Length) };
    }

    JsonNode? SignatureHelp(JsonElement p)
    {
        var (w, path, at) = Place(p);
        if (w.Call(path, at) is not { } call) return null;
        return new JsonObject
        {
            ["signatures"] = new JsonArray([.. call.Methods.Select(m =>
            {
                string label = Describe.Signature(m);
                var parameters = new JsonArray();
                int from = label.IndexOf('(') + 1;
                foreach (var x in m.Parameters)
                {
                    string name = Describe.Parameter(x);
                    int start = label.IndexOf(name, from, StringComparison.Ordinal);
                    parameters.Add(new JsonObject { ["label"] = start < 0 ? name : new JsonArray(start, start + name.Length) });
                    if (start >= 0) from = start + name.Length;
                }
                return new JsonObject { ["label"] = label, ["documentation"] = Markdown(Describe.Text(m, korean)), ["parameters"] = parameters };
            })]),
            ["activeSignature"] = call.Best,
            ["activeParameter"] = call.Methods[call.Best].Parameters is { Length: > 0 } ps && ps[^1].IsParams ? Math.Min(call.Argument, ps.Length - 1) : call.Argument,
        };
    }

    static JsonArray Outline(string text, List<Workspace.Outline> list) => new([.. list.Select(o => new JsonObject
    {
        ["name"] = o.Name,
        ["kind"] = o.Node switch { EnumDeclarationSyntax => 10, StructDeclarationSyntax => 23, TypeDeclarationSyntax => 5, MethodDeclarationSyntax => 12, PropertyDeclarationSyntax => 7, _ => 8 },
        ["range"] = Range(text, o.From, o.To - o.From),
        ["selectionRange"] = Range(text, o.Start, o.Length),
        ["children"] = Outline(text, o.Children),
    })]);
}

/// Symbols as text for people.
static class Describe
{
    static readonly SymbolDisplayFormat Format = new(
        genericsOptions: SymbolDisplayGenericsOptions.IncludeTypeParameters,
        memberOptions: SymbolDisplayMemberOptions.IncludeType | SymbolDisplayMemberOptions.IncludeParameters | SymbolDisplayMemberOptions.IncludeContainingType | SymbolDisplayMemberOptions.IncludeConstantValue,
        parameterOptions: SymbolDisplayParameterOptions.IncludeType | SymbolDisplayParameterOptions.IncludeName | SymbolDisplayParameterOptions.IncludeDefaultValue | SymbolDisplayParameterOptions.IncludeParamsRefOut,
        localOptions: SymbolDisplayLocalOptions.IncludeType | SymbolDisplayLocalOptions.IncludeConstantValue,
        kindOptions: SymbolDisplayKindOptions.IncludeTypeKeyword | SymbolDisplayKindOptions.IncludeNamespaceKeyword,
        miscellaneousOptions: SymbolDisplayMiscellaneousOptions.UseSpecialTypes | SymbolDisplayMiscellaneousOptions.EscapeKeywordIdentifiers);

    /// `bool World.SetBlock(string block, Position pos)`, with MC#'s names of the types.
    public static string Signature(ISymbol s) => ApiDocs.Clean(s.ToDisplayString(Format)).Replace(Preprocessor.GlobalClass + ".", "").Replace("Builtins.", "");

    public static string Parameter(IParameterSymbol p) => ApiDocs.Clean(p.ToDisplayString(Format));

    public static string Text(ISymbol s, bool korean)
    {
        var parts = new List<string>();
        void Add(string? text) { if (!string.IsNullOrWhiteSpace(text) && !parts.Contains(text)) parts.Add(text); }
        var api = ApiIndex.Find(s);
        if (api != null && s.Locations.Any(l => l.SourceTree?.FilePath.StartsWith('<') == true || l.SourceTree?.FilePath == CoordLib.FileName))
        {
            Add(korean ? api.Ko : api.En);
            Add(s.DeclaringSyntaxReferences.FirstOrDefault() is { } own ? ApiDocs.Text(Declaration(own.GetSyntax())) : api.Doc);
            if (api.Library.Length > 0) Add($"`use {api.Library};`" + (api.Since != null ? $" · Minecraft {api.Since}+" : ""));
            else if (api.Since != null) Add($"Minecraft {api.Since}+");
        }
        else foreach (var d in s.DeclaringSyntaxReferences) Add(ApiDocs.Text(Declaration(d.GetSyntax())));
        return string.Join("\n\n", parts);
    }

    /// The comment stands before the whole field declaration, not before its name.
    static SyntaxNode Declaration(SyntaxNode n) => n is VariableDeclaratorSyntax ? n.FirstAncestorOrSelf<BaseFieldDeclarationSyntax>() ?? n : n;
}
