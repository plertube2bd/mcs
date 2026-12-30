using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Mcs.Compiler.Lsp;

/// Turns simple asm commands into MC# code. A command is only converted when the compiler makes the same commands out of both, on every
/// Minecraft version of the project (Same): first each command on its own, then all of them together in the project.
public sealed class AsmConverter
{
    public sealed record Edit(int Start, int Length, string Text, string Before);
    public sealed record Left(int Start, int Length, string Command, string? Hint);
    public sealed record Result(List<Edit> Edits, List<Left> Left, int Converted, string? Error = null);

    /// What a rule makes of a command: statements, and the libraries they need.
    sealed record Code(string Text, params string[] Uses);

    // ---------------------------------------------------------------- the rules
    static readonly Regex Selector = new(@"^@[aesprn](\[\S*\])?$");
    const string Id = @"^[a-z0-9_.:/-]+$";

    static string Str(string s) => "\"" + s.Replace("\\", "\\\\").Replace("\"", "\\\"").Replace("\n", "\\n") + "\"";

    /// A number of a command as MC# writes it, or null.
    static string? Num(string s) => Regex.IsMatch(s, @"^-?\d+$") ? s : Regex.IsMatch(s, @"^-?\d*\.\d+$") ? s.Replace("-.", "-0.").TrimStart('.') is var t && s.StartsWith('.') ? "0." + t + "f" : s.Replace("-.", "-0.") + "f" : null;

    /// Three coordinates: all absolute or all ~.
    static string? Pos(ReadOnlySpan<string> p)
    {
        if (p.Length != 3) return null;
        bool relative = p[0].StartsWith('~');
        var n = new string[3];
        for (int i = 0; i < 3; i++)
        {
            if (p[i].StartsWith('~') != relative) return null;
            string value = relative ? p[i][1..] : p[i];
            if ((relative && value.Length == 0 ? "0" : Num(value)) is not { } x) return null;
            n[i] = x;
        }
        string list = string.Join(", ", n);
        return !relative ? $"new Position({list})" : list == "0, 0, 0" ? "Position.Here" : $"Position.Here.Offset({list})";
    }

    /// The players of a selector, or null. @s only where the command is for players: elsewhere it may be any entity.
    static string? Players(string s) => s switch
    {
        "@a" => "Player.All", "@p" => "Player.Nearest", "@r" => "Player.Random", "@s" => "Player.Self",
        _ => Regex.Match(s, @"^@a\[tag=([\w.+-]+)\]$") is { Success: true } m ? $"Player.WithTag({Str(m.Groups[1].Value)})" : null,
    };

    static string? Targets(string s) => s == "@s" ? "Entities.Self<Entity>()" : Players(s);
    static string[] TargetUses(string s) => s == "@s" ? ["EntityLib"] : ["PlayerLib"];

    static string? Each(string selector, string call) => Selector.IsMatch(selector) && selector.StartsWith("@e[")
        ? $"foreach (var e in Entities.All<Entity>({Str(selector[3..^1])})) e.{call};" : null;

    static string Pascal(string s) => string.Concat(s.Split('_').Select(p => p.Length > 0 ? char.ToUpperInvariant(p[0]) + p[1..] : ""));

    /// 600, 600t, 30s or 1d in ticks, or -1.
    static long Ticks(string s) => Regex.Match(s, @"^(\d{1,8})([tsd]?)$") is { Success: true } m ? long.Parse(m.Groups[1].Value) * (m.Groups[2].Value switch { "s" => 20, "d" => 24000, _ => 1 }) : -1;

    static Code? Rule(string command)
    {
        if (command.Contains("$(") || command.Contains('\n')) return null;
        string[] w = command.Split(' ', StringSplitOptions.RemoveEmptyEntries);
        if (w.Length == 0) return null;
        Code? Player(string who, string call) => Players(who) is { } p ? new($"{p}.{call};", "PlayerLib") : null;
        Code? Target(string who, string call) => Targets(who) is { } p ? new($"{p}.{call};", TargetUses(who)) : null;
        bool block(string s) => Regex.IsMatch(s, @"^[a-z0-9_.:/-]+(\[[a-z0-9_=,]*\])?$");
        bool id(string s) => Regex.IsMatch(s, Id);
        switch (w[0])
        {
            case "setblock" when w.Length == 5 && block(w[4]) && Pos(w.AsSpan(1, 3)) is { } p: return new($"m.SetBlock({Str(w[4])}, {p});");
            case "fill" when w.Length == 8 && block(w[7]) && Pos(w.AsSpan(1, 3)) is { } a && Pos(w.AsSpan(4, 3)) is { } b: return new($"m.FillBlock({Str(w[7])}, {a}, {b});");
            case "fill" when w.Length == 10 && w[8] == "replace" && block(w[7]) && block(w[9]) && Pos(w.AsSpan(1, 3)) is { } a && Pos(w.AsSpan(4, 3)) is { } b:
                return new($"new Region({a}, {b}).Replace({Str(w[9])}, {Str(w[7])});", "BlockLib");
            case "clone" when w.Length == 10 && Pos(w.AsSpan(1, 3)) is { } a && Pos(w.AsSpan(4, 3)) is { } b && Pos(w.AsSpan(7, 3)) is { } to:
                return new($"new Region({a}, {b}).Clone({to});", "BlockLib");
            case "kill" when w.Length <= 2:
                string victim = w.Length == 2 ? w[1] : "@s";
                return Each(victim, "Kill()") is { } kill ? new(kill, "EntityLib") : Target(victim, "Kill()");
            case "tag" when w.Length == 4 && w[2] is "add" or "remove":
                string change = $"{(w[2] == "add" ? "AddTag" : "RemoveTag")}({Str(w[3])})";
                return Each(w[1], change) is { } each ? new(each, "EntityLib") : Target(w[1], change);
            case "tp" or "teleport" when w.Length == 5 && Pos(w.AsSpan(2, 3)) is { } p: return Target(w[1], $"Teleport({p})");
            case "tp" or "teleport" when w.Length == 4 && Pos(w.AsSpan(1, 3)) is { } p: return Target("@s", $"Teleport({p})");
            case "damage" when w.Length is 3 or 4 && Num(w[2]) is { } n && (w.Length == 3 || id(w[3])): return Target(w[1], $"Damage({n}{(w.Length == 4 ? ", " + Str(w[3]) : "")})");
            case "weather" when w.Length == 2 && w[1] is "clear" or "rain" or "thunder": return new($"World.Weather = Weather.{Pascal(w[1])};", "WorldLib");
            case "weather" when w.Length == 3 && w[1] is "clear" or "rain" or "thunder" && Ticks(w[2]) is > 0 and var t && t % 20 == 0: return new($"World.SetWeather(Weather.{Pascal(w[1])}, {t / 20});", "WorldLib");
            case "time" when w.Length == 3 && w[1] is "set" or "add" && Ticks(w[2]) is >= 0 and var t: return new($"World.{(w[1] == "set" ? "SetTime" : "AddTime")}({t});", "WorldLib");
            case "difficulty" when w.Length == 2 && w[1] is "peaceful" or "easy" or "normal" or "hard": return new($"World.Difficulty = Difficulty.{Pascal(w[1])};", "WorldLib");
            case "gamerule" when w.Length == 3 && Regex.IsMatch(w[2], @"^(true|false|-?\d+)$"): return new($"World.GameRule({Str(w[1])}, {w[2]});", "WorldLib");
            case "worldborder" when w.Length is 3 or 4 && w[1] == "set" && Num(w[2]) is { } size && (w.Length == 3 || Regex.IsMatch(w[3], @"^\d+$")): return new($"World.SetBorder({size}{(w.Length == 4 ? ", " + w[3] : "")});", "WorldLib");
            case "worldborder" when w.Length == 4 && w[1] == "center" && Num(w[2]) is { } x && Num(w[3]) is { } z: return new($"World.SetBorderCenter({x}, {z});", "WorldLib");
            case "gamemode" when w.Length is 2 or 3 && w[1] is "survival" or "creative" or "adventure" or "spectator": return Players(w.Length == 3 ? w[2] : "@s") is { } g ? new($"{g}.GameMode = GameMode.{Pascal(w[1])};", "PlayerLib") : null;
            case "give" when w.Length is 3 or 4 && id(w[2]) && (w.Length == 3 || Num(w[3]) != null): return Player(w[1], $"Give({Str(w[2])}{(w.Length == 4 ? ", " + w[3] : "")})");
            case "clear" when w.Length <= 2: return Player(w.Length == 2 ? w[1] : "@s", "ClearInventory()");
            case "clear" when w.Length is 3 or 4 && id(w[2]) && (w.Length == 3 || Num(w[3]) != null): return Player(w[1], $"ClearItem({Str(w[2])}{(w.Length == 4 ? ", " + w[3] : "")})");
            case "xp" or "experience" when w.Length is 4 or 5 && w[1] == "add" && Num(w[3]) is { } n: return Player(w[2], w.Length == 5 && w[4] == "levels" ? $"AddLevels({n})" : $"AddXp({n})");
            case "spawnpoint" when w.Length == 5 && Pos(w.AsSpan(2, 3)) is { } p: return Player(w[1], $"SetSpawn({p})");
            case "effect" when w.Length is >= 5 and <= 7 && w[1] == "give" && id(w[3]) && w.Skip(4).Take(2).All(n => Regex.IsMatch(n, @"^\d+$")): return Target(w[2], $"Effect({string.Join(", ", w.Skip(4).Prepend(Str(w[3])))})");
            case "effect" when w.Length is 3 or 4 && w[1] == "clear": return Target(w[2], w.Length == 4 ? $"ClearEffect({Str(w[3])})" : "ClearEffects()");
            case "playsound" when w.Length is 4 or 7 or 8 or 9 && w[3] == "@a" && id(w[1]) && (w.Length == 4 ? "Position.Here" : Pos(w.AsSpan(4, 3))) is { } p:
                var volume = w.Skip(7).Select(Num).ToList();
                if (volume.Contains(null)) return null;
                while (volume.Count < 2) volume.Add("1");
                return new($"Sound.Play({Str(w[1])}, {p}, {string.Join(", ", volume)}, SoundSource.{Pascal(w[2])});", "SoundLib");
            case "stopsound" when w.Length == 2 && Players(w[1]) is { } p: return new($"Sound.Stop({p});", "SoundLib", "PlayerLib");
            case "stopsound" when w.Length == 4 && w[2] == "*" && id(w[3]) && Players(w[1]) is { } p: return new($"Sound.Stop({p}, {Str(w[3])});", "SoundLib", "PlayerLib");
            case "particle" when w.Length is 10 or 11 && id(w[1]) && Pos(w.AsSpan(2, 3)) is { } p && w.Skip(5).Take(5).Select(Num).ToList() is var n && !n.Contains(null) && (w.Length == 10 || w[10] is "normal" or "force"):
                return new($"Particle.Spawn({Str(w[1])}, {p}, {(n.Take(3).All(x => x == "0") ? "" : string.Join(", ", n.Take(3)) + ", ")}{n[4]}, {n[3]}{(w.Length == 11 && w[10] == "force" ? ", true" : "")});", "ParticleLib");
            case "function" when w.Length == 2 && Regex.IsMatch(w[1], @"^[a-z0-9_.-]+:[a-z0-9_./-]+$"): return new($"m.Call({Str(w[1])});");
            case "reload" when w.Length == 1: return new("m.Reload();");
            case "tellraw" when w.Length >= 3: return Message(Rest(command, 2)) is { } said ? Player(w[1], $"SendMessage({said})") is { } tell ? tell with { Uses = ["PlayerLib", "TuiLib"] } : null : null;
            case "title" when w.Length >= 4 && w[2] == "actionbar": return Message(Rest(command, 3)) is { } bar ? Player(w[1], $"ActionBar({bar})") is { } show ? show with { Uses = ["PlayerLib", "TuiLib"] } : null : null;
        }
        return null;
    }

    /// A command without its first words.
    static string Rest(string command, int words) => Regex.Match(command, @"^\s*(?:\S+\s+){" + words + "}(.*)$").Groups[1].Value;

    // ---------------------------------------------------------------- text components
    static readonly string[] Styles = ["bold", "italic", "underlined", "strikethrough", "obfuscated"];

    /// Arguments of SendMessage for a text component in JSON that has only texts, colors and styles.
    static string? Message(string json)
    {
        if (Runs(json) is not { Count: > 0 } runs) return null;
        return string.Join(", ", runs.Select(r =>
        {
            if (r.Style.Count == 0) return Str(r.Text);
            var fields = r.Style.Select(s => s.Key == "color" ? $"Color = Color.{Pascal(s.Value)}" : $"{Pascal(s.Key)} = {s.Value}");
            return $"new Text({Str(r.Text)}) {{ {string.Join(", ", fields)} }}";
        }));
    }

    /// The pieces of a text component with the style each one ends up with, or null when there is anything else in it.
    static List<(string Text, SortedDictionary<string, string> Style)>? Runs(string json)
    {
        var runs = new List<(string Text, SortedDictionary<string, string> Style)>();
        bool Add(JsonElement e, SortedDictionary<string, string> style)
        {
            switch (e.ValueKind)
            {
                case JsonValueKind.String:
                    if (e.GetString()! is { Length: > 0 } text) runs.Add((text, style));
                    return true;
                case JsonValueKind.Array:
                    // the first one is the parent of the others
                    if (e.GetArrayLength() == 0 || !Add(e[0], style)) return false;
                    var inherited = e[0].ValueKind == JsonValueKind.Object ? With(e[0], style) : style;
                    return inherited != null && e.EnumerateArray().Skip(1).All(x => Add(x, inherited));
                case JsonValueKind.Object:
                    if (With(e, style) is not { } own) return false;
                    if (!e.TryGetProperty("text", out var t) || t.ValueKind != JsonValueKind.String) return false;
                    return Add(t, own) && (!e.TryGetProperty("extra", out var extra) || extra.ValueKind == JsonValueKind.Array && extra.EnumerateArray().All(x => Add(x, own)));
                default: return false;
            }
        }
        static SortedDictionary<string, string>? With(JsonElement e, SortedDictionary<string, string> style)
        {
            var own = new SortedDictionary<string, string>(style, StringComparer.Ordinal);
            foreach (var p in e.EnumerateObject())
                if (p.Name == "color" && p.Value.ValueKind == JsonValueKind.String && Regex.IsMatch(p.Value.GetString()!, "^[a-z_]+$")) own["color"] = p.Value.GetString()!;
                else if (Styles.Contains(p.Name) && p.Value.ValueKind is JsonValueKind.True or JsonValueKind.False) own[p.Name] = p.Value.GetRawText();
                else if (p.Name is not ("text" or "extra")) return null;
            return own;
        }
        try { return Add(JsonDocument.Parse(json).RootElement, new(StringComparer.Ordinal)) ? runs : null; }
        catch (JsonException) { return null; }
    }

    // ---------------------------------------------------------------- the same commands?
    /// A command in one spelling: ids with minecraft:, arguments that are left out, and other ways to write the same.
    static string Canonical(string c, int format)
    {
        c = Regex.Replace(c.Trim(), @"\s+", " ");
        if (Regex.Match(c, @"^execute as (@\S+) run (kill|tag) @s( (?:add|remove) \S+)?$") is { Success: true } each) c = $"{each.Groups[2].Value} {each.Groups[1].Value}{each.Groups[3].Value}";
        if (Regex.Match(c, @"^(tellraw \S+|title \S+ \w+) (.*)$") is { Success: true } said && Runs(said.Groups[2].Value) is { } runs)
            return $"{said.Groups[1].Value} {string.Join("|", runs.Select(r => $"{JsonSerializer.Serialize(r.Text)}{string.Join(",", r.Style)}"))}";
        var w = c.Split(' ').Select(x =>
        {
            x = x.Replace("minecraft:", "");
            // 0.50 and .5 are 0.5; but 1.0 stays, because a whole number means the middle of the block in some commands
            return Regex.Match(x, @"^([~^]?-?)(\d*)\.(\d+)$") is { Success: true } n ? $"{n.Groups[1].Value}{(n.Groups[2].Value is { Length: > 0 } whole ? whole : "0")}.{n.Groups[3].Value[..1]}{n.Groups[3].Value[1..].TrimEnd('0')}" : x;
        }).ToList();
        switch (w[0])
        {
            case "kill" when w.Count == 1: w.Add("@s"); break;
            case "clear" when w.Count == 1: w.Add("@s"); break;
            case "gamemode" when w.Count == 2: w.Add("@s"); break;
            case "teleport": w[0] = "tp"; goto case "tp";
            case "tp": if (w.Count == 4) w.Insert(1, "@s"); break;
            case "experience": w[0] = "xp"; goto case "xp";
            case "xp": if (w.Count == 4 && w[1] == "add") w.Add("points"); break;
            case "give": if (w.Count == 3) w.Add("1"); break;
            case "damage": if (w.Count == 3) w.Add("generic"); break;
            case "effect" when w.Count > 1 && w[1] == "give":
                if (w.Count == 5) w.Add("0");
                if (w.Count == 7 && w[6] == "false") w.RemoveAt(6);
                break;
            case "playsound":
                if (w.Count == 4) w.AddRange(["~", "~", "~"]);
                while (w.Count is 7 or 8) w.Add("1");
                break;
            case "particle": if (w.Count == 11 && w[10] == "normal") w.RemoveAt(10); break;
            case "weather" when w.Count == 3 && Ticks(w[2]) >= 0: w[2] = Ticks(w[2]) + "t"; break;
            case "time" when w.Count == 3 && Ticks(w[2]) >= 0: w[2] = Ticks(w[2]) + "t"; break;
            case "gamerule" when w.Count == 3:
                // the API writes the name that the version has
                var (name, inverted) = Codegen.GameRuleName(w[1], format);
                w[1] = name;
                if (inverted) w[2] = w[2] == "true" ? "false" : "true";
                break;
        }
        return string.Join(" ", w);
    }

    /// The commands of a function. What the API adds to find out whether a command worked, and its score objective, change nothing.
    static string Canonical(List<string> lines, string ns, int format)
    {
        var kept = new List<string>();
        for (int i = 0; i < lines.Count; i++)
        {
            if (Regex.IsMatch(lines[i], $@"^scoreboard objectives (add|remove) mcs\.{Regex.Escape(ns)}( dummy)?$")) continue;
            if (Regex.Match(lines[i], @"^scoreboard players set (\$\S*#t\d+ \S+) 0$") is { Success: true } zero && i + 1 < lines.Count
                && lines[i + 1].StartsWith($"execute store success score {zero.Groups[1].Value} run ") && !lines.Skip(i + 2).Any(l => l.Contains(zero.Groups[1].Value)))
                kept.Add(Canonical(lines[++i][$"execute store success score {zero.Groups[1].Value} run ".Length..], format));
            else kept.Add(Canonical(lines[i], format));
        }
        // temporary scores are numbered: one less moves the others
        var numbers = new Dictionary<string, int>();
        return Regex.Replace(string.Join("\n", kept), @"#t\d+", m => "#t" + (numbers.TryGetValue(m.Value, out int n) ? n : numbers[m.Value] = numbers.Count));
    }

    static bool Same(CompileResult a, CompileResult b, string ns, IEnumerable<int> formats) => a.Layers != null && b.Layers != null && formats.All(f =>
    {
        CompiledPack x = At(a, f), y = At(b, f);
        return x.LoadTag.SequenceEqual(y.LoadTag) && x.TickTag.SequenceEqual(y.TickTag) && x.Functions.Count == y.Functions.Count
            && x.Advancements.Count == y.Advancements.Count && x.Advancements.All(kv => y.Advancements.TryGetValue(kv.Key, out var j) && j == kv.Value)
            && SameNames(x.Functions.Select(kv => (Canonical(kv.Value, ns, f), y.Functions.TryGetValue(kv.Key, out var l) ? Canonical(l, ns, f) : "?")), ns);
    });

    /// The compiler numbers some names through the whole pack (the tag mcs.<ns>.r29, the macro argument pos42), and one more or less moves
    /// the others. The texts are the same when each name on one side always stands for the same name on the other.
    static bool SameNames(IEnumerable<(string A, string B)> texts, string ns)
    {
        var name = new Regex($@"\bmcs\.{Regex.Escape(ns)}\.r\d+\b|(?<=\$\(|\barg\.)[a-z]+\d+\b");
        var there = new Dictionary<string, string>();
        var back = new Dictionary<string, string>();
        foreach (var (a, b) in texts)
        {
            if (a == b && !name.IsMatch(a)) continue;
            if (name.Replace(a, "#") != name.Replace(b, "#")) return false;
            foreach (var (m, n) in name.Matches(a).Zip(name.Matches(b)))
                if (there.TryGetValue(m.Value, out var to) ? to != n.Value : !there.TryAdd(m.Value, n.Value) || !back.TryAdd(n.Value, m.Value)) return false;
        }
        return true;
    }

    static CompiledPack At(CompileResult r, int format) => r.Layers!.Last(l => l.Min.Format <= format).Pack;

    // ---------------------------------------------------------------- converting a file
    /// One line of an asm: a command, a comment or nothing. In the text with \n line ends.
    sealed class Line { public required string Command, Comment; public int Start; public Code? Code; public bool Accepted; }
    sealed record Statement(AsmSource Asm, List<Line> Lines, bool Alone, bool Wanted);

    readonly List<(string Path, string Source)> files;
    readonly int file;
    readonly string ns, text;
    readonly McVersion min, max;
    readonly CompileOptions options;
    readonly SourceFile source;
    readonly List<Statement> statements = [];
    readonly System.Diagnostics.Stopwatch time = System.Diagnostics.Stopwatch.StartNew();

    /// files: all of the project; path: the one to convert.
    public AsmConverter(List<(string Path, string Source)> files, string path, SourceFile source, string ns, McVersion min, McVersion max, CompileOptions options)
    {
        (this.files, this.ns, this.min, this.max, this.options, this.source) = (files, ns, min, max, options, source);
        file = files.FindIndex(f => Workspace.PathComparer.Equals(f.Path, path));
        text = source.Text.Replace("\r\n", "\n");
    }

    /// at: only the asm at this position of the file.
    public Result Run(int? at = null)
    {
        foreach (var asm in source.Map.Asms)
        {
            if (at is { } p && (p < source.Map.FromUnix(asm.Start) || p > source.Map.FromUnix(asm.End))) continue;
            statements.Add(Read(asm));
        }
        var lines = statements.SelectMany(s => s.Lines).Where(l => l.Code != null).ToList();
        if (lines.Count > 0)
        {
            var before = Compile(source.Text);
            if (before.Layers == null) return new([], [], 0, before.Diagnostics.First(d => !d.Warning).ToString());
            Alone(lines.ToList());
            lines.RemoveAll(l => !l.Accepted);
            var formats = Versions.GroupsIn(min, max).Select(g => g.Format).ToList();
            Together(lines, before, formats);
        }

        var edits = statements.Where(s => s.Lines.Any(l => l.Accepted)).Select(EditOf).ToList();
        if (edits.Count > 0 && Uses() is { Length: > 0 } uses) edits.Insert(0, new(UseAt(), 0, uses, ""));
        var left = statements.SelectMany(s => s.Lines.Where(l => l.Command.Length > 0 && !l.Accepted).Select(l =>
            new Left(source.Map.FromUnix(l.Start), l.Command.Length, l.Command, s.Wanted ? null : Advice(l.Command)))).ToList();
        return new(edits, left, statements.Sum(s => s.Lines.Count(l => l.Accepted)));
    }

    Statement Read(AsmSource asm)
    {
        // only a statement in a method, that no comment gives a reason for (// asm: …), and with no values in it
        int at = source.Map.ToOutput(asm);
        var token = at < 0 ? default : source.Tree.GetRoot().FindToken(at);
        // in the part of an #if that is left out, there is no token at the place, but the next one after it
        var statement = token.Text == "__asm" && token.SpanStart == at ? token.Parent?.Parent?.Parent as ExpressionStatementSyntax : null;
        bool wanted = Excused(asm), convertible = statement != null && !asm.Interpolated && !wanted;
        var lines = new List<Line>();
        int start = asm.BodyStart;
        foreach (string raw in asm.Block ? asm.Body.Split('\n') : [asm.Body])
        {
            string command = asm.Block ? Preprocessor.WithoutComment(raw) : raw;
            string comment = raw[command.Length..].Trim();
            int indent = command.Length - command.TrimStart().Length;
            command = command.Trim();
            lines.Add(new Line { Command = command, Comment = comment, Start = start + indent, Code = convertible && !Regex.IsMatch(comment, Reason) ? Rule(command) : null });
            start += raw.Length + 1;
        }
        return new(asm, lines, statement?.Parent is not (BlockSyntax or SwitchSectionSyntax), wanted);
    }

    const string Reason = @"//+\s*asm\s*[:：]\s*\S";

    bool Excused(AsmSource asm)
    {
        int start = text.LastIndexOf('\n', Math.Max(0, asm.Start - 1)) + 1, end = text.IndexOf('\n', asm.Start);
        if (Regex.IsMatch(text[start..(end < 0 ? text.Length : end)], Reason)) return true;
        foreach (string above in text[..start].Split('\n').Reverse().Skip(1))
        {
            if (!above.TrimStart().StartsWith("//")) return false;
            if (Regex.IsMatch(above, Reason)) return true;
        }
        return false;
    }

    CompileResult Compile(string changed)
    {
        var all = files.ToList();
        all[file] = (all[file].Path, changed);
        return Compiler.Compile(all, ns, min, max, options);
    }

    /// Each command in two methods of its own, one with the asm and one with the code.
    void Alone(List<Line> lines)
    {
        const string name = "asm.mcs";
        while (lines.Count > 0)
        {
            var sb = new StringBuilder(string.Concat(lines.SelectMany(l => l.Code!.Uses).Distinct().Select(u => $"use {u}; ")) + "\n");
            foreach (var (l, i) in lines.Select((l, i) => (l, i))) sb.Append($"static void A{i}() {{ asm {{\n{l.Command}\n}} }}\nstatic void B{i}() {{ {l.Code!.Text} }}\n");
            var result = Compiler.Compile([(name, sb.ToString())], "asm", min, max, options);
            if (result.Layers == null)
            {
                // four lines for each command, after the line of the libraries
                var wrong = result.Diagnostics.Where(d => !d.Warning).Select(d => (d.Line - 2) / 4).ToHashSet();
                if (!wrong.Any(i => i >= 0 && i < lines.Count)) return;
                lines = lines.Where((_, i) => !wrong.Contains(i)).ToList();
                continue;
            }
            foreach (var (l, i) in lines.Select((l, i) => (l, i)))
                l.Accepted = Versions.GroupsIn(min, max).All(g =>
                {
                    var f = At(result, g.Format).Functions;
                    return Function(f, $"a{i}") is { } a && Function(f, $"b{i}") is { } b && Canonical(a, "asm", g.Format) == Canonical(b, "asm", g.Format).Replace($"$b{i}#", $"$a{i}#");
                });
            return;
        }
        static List<string>? Function(Dictionary<string, List<string>> all, string name) => all.GetValueOrDefault(name) ?? all.GetValueOrDefault("asm:" + name);
    }

    /// Keeps the commands with which the whole project stays the same.
    void Together(List<Line> lines, CompileResult before, List<int> formats)
    {
        if (lines.Count == 0 || Same(before, Compile(Converted()), ns, formats)) return;
        var kept = new List<Line>();
        void Try(List<Line> part)
        {
            foreach (var l in lines) l.Accepted = kept.Contains(l) || part.Contains(l);
            if (time.Elapsed.TotalSeconds < 20 && Same(before, Compile(Converted()), ns, formats)) { kept.AddRange(part); return; }
            if (part.Count == 1 || time.Elapsed.TotalSeconds >= 20) return;      // what was not looked at in time stays asm
            Try(part[..(part.Count / 2)]);
            Try(part[(part.Count / 2)..]);
        }
        Try(lines[..(lines.Count / 2)]);
        if (lines.Count > 1) Try(lines[(lines.Count / 2)..]);
        foreach (var l in lines) l.Accepted = kept.Contains(l);
    }

    string Converted()
    {
        var sb = new StringBuilder(source.Text);
        foreach (var e in statements.Where(s => s.Lines.Any(l => l.Accepted)).Select(EditOf).Append(new(UseAt(), 0, Uses(), "")).OrderByDescending(e => e.Start)) sb.Remove(e.Start, e.Length).Insert(e.Start, e.Text);
        return sb.ToString();
    }

    string Uses() => string.Concat(statements.SelectMany(s => s.Lines).Where(l => l.Accepted).SelectMany(l => l.Code!.Uses).Distinct()
        .Where(u => !Regex.IsMatch(text, $@"^[ \t]*(use|using)[ \t]+{u}[ \t]*;", RegexOptions.Multiline)).Select(u => $"use {u};\n"));

    /// After the last "use …;".
    int UseAt() => Regex.Matches(source.Text, @"^[ \t]*(?:use|using)[ \t]+[\w.]+[ \t]*;[^\n]*(?:\n|$)", RegexOptions.Multiline).LastOrDefault() is { } m ? m.Index + m.Length : 0;

    Edit EditOf(Statement s)
    {
        int end = s.Asm.End;
        if (!s.Asm.Block && end < text.Length && Regex.Match(text[end..], @"^[ \t]*;") is { Success: true } semicolon) end += semicolon.Length;
        int lineStart = text.LastIndexOf('\n', Math.Max(0, s.Asm.Start - 1)) + 1;
        string indent = Regex.Match(text[lineStart..], @"^[ \t]*").Value, step = indent.Contains('\t') ? "\t" : "    ";
        var parts = new List<string>();
        var raw = new List<Line>();       // what stays asm, with the comments between
        void Flush()
        {
            // comments and empty lines at the edges stay outside
            var after = new List<Line>();
            while (raw.Count > 0 && raw[^1].Command.Length == 0) { after.Insert(0, raw[^1]); raw.RemoveAt(raw.Count - 1); }
            while (raw.Count > 0 && raw[0].Command.Length == 0) { if (raw[0].Comment.Length > 0) parts.Add(raw[0].Comment); raw.RemoveAt(0); }
            if (raw.Count == 1 && !Regex.IsMatch(raw[0].Command, @"[;(){}\[\]'""]")) parts.Add($"asm {raw[0].Command};{Space(raw[0].Comment)}");
            else if (raw.Count > 0) parts.Add($"asm {{\n{string.Concat(raw.Select(l => (l.Command + (l.Command.Length > 0 ? Space(l.Comment) : l.Comment)) is { Length: > 0 } x ? $"{indent}{step}{x}\n" : "\n"))}{indent}}}");
            parts.AddRange(after.Where(l => l.Comment.Length > 0).Select(l => l.Comment));
            raw.Clear();
        }
        foreach (var l in s.Lines)
        {
            if (!l.Accepted) { raw.Add(l); continue; }
            Flush();
            parts.Add(l.Code!.Text + Space(l.Comment));
        }
        Flush();
        string code = parts.Count == 1 && !parts[0].StartsWith("//") ? parts[0]
            : s.Alone ? $"{{\n{string.Concat(parts.Select(p => $"{indent}{step}{p.Replace("\n", "\n" + step)}\n"))}{indent}}}" : string.Join("\n" + indent, parts);
        // a comment at the end must not take in what follows on the line
        int next = text.IndexOf('\n', end);
        if (parts[^1].Split('\n')[^1].Contains("//") && text[end..(next < 0 ? text.Length : next)].Trim().Length > 0) code += "\n" + indent;
        int from = source.Map.FromUnix(s.Asm.Start), to = source.Map.FromUnix(end);
        return new(from, to - from, code, text[s.Asm.Start..end]);
        static string Space(string comment) => comment.Length > 0 ? " " + comment : "";
    }

    // ---------------------------------------------------------------- hints for the rest
    static readonly Lazy<(List<(Regex Pattern, string? Text)> Rules, Dictionary<string, string> Names)> Hints = new(() =>
    {
        string python = ApiIndex.Resource("asm_check.py");
        static string Unquote(string s) => Regex.Replace(s, @"\\(.)", "$1");
        var rules = Regex.Matches(python, @"^\s*\(r'(?<p>(?:[^'\\]|\\.)*)',\s*(?:'(?<a>(?:[^'\\]|\\.)*)'|(?<none>None))\)", RegexOptions.Multiline)
            .Select(m => (new Regex("^(?:" + m.Groups["p"].Value.Replace("\\'", "'") + ")"), m.Groups["none"].Success ? null : Unquote(m.Groups["a"].Value))).ToList();
        var names = Regex.Matches(python, @"^(?<n>RAY|STORE|SCORE_IF|CONTEXT) = '(?<t>(?:[^'\\]|\\.)*)'", RegexOptions.Multiline).ToDictionary(m => m.Groups["n"].Value, m => Unquote(m.Groups["t"].Value));
        return (rules, names);
    });

    /// What to write instead, as asm_check.py says it, or null when asm is right.
    static string? Advice(string command)
    {
        command = Regex.Replace(command.TrimStart('$', '"', '/', ' '), @"\s+", " ");
        var (rules, names) = Hints.Value;
        if (command.StartsWith("execute "))
        {
            int run = command.IndexOf(" run ", StringComparison.Ordinal);
            string head = run < 0 ? command : command[..run], inner = run < 0 ? "" : command[(run + 5)..];
            if (Regex.IsMatch(head, @"anchored eyes.*positioned \^ \^ \^[\d{]")) return names["RAY"];
            if (Regex.IsMatch(head, @"\bstore (result|success)\b")) return names["STORE"];
            string? found = run < 0 ? null : Advice(inner);
            if (Regex.IsMatch(head, @"\b(if|unless) score\b")) return names["SCORE_IF"] + (found != null ? "; " + found : "");
            return found != null ? $"{found}; {names["CONTEXT"]}" : null;
        }
        return rules.FirstOrDefault(r => r.Pattern.IsMatch(command)).Text;
    }
}
