using System.Text.RegularExpressions;

namespace Mcs.Compiler;

/// <summary>
/// Optimizes the generated commands (off with -O0). Vanilla Minecraft pays for every command, so the point is to
/// run fewer of them without changing what any observable score, storage value or world change ends up being:
///   1. compiler temporaries ($method#tN) that only one function uses are propagated, coalesced and removed,
///   2. the flag of an if/else is replaced by the condition itself,
///   3. calls of one-command functions are replaced by that command (loop heads: one call per iteration less),
///   4. recursion frames only save the temporaries that are live across a call,
///   5. local variables that nothing reads are not written,
///   6. arithmetic is rewritten into the form that takes the fewest commands (Optimizer.EGraph.cs),
///   7. fixed-point products, quotients and sines of the same values are computed once (Optimizer.Share.cs).
/// Anything the pass does not understand is treated as reading and writing everything.
/// </summary>
sealed partial class Optimizer
{
    enum Role { Use, Def, UseDef, Opaque }

    readonly record struct Ref(int At, int Length, string Holder, Role Role);

    sealed class Effects
    {
        public bool Top, Returns;
        public readonly HashSet<string> Reads = new(), Writes = new();
        public readonly HashSet<string> Calls = new();
    }

    readonly CompiledPack pack;
    readonly string ns, obj;
    readonly Regex holder, operation, players, storeScore, condScore, condMatches, computeRef, call, temp;
    readonly HashSet<string> volatiles;            // 'volatile' variables: one command per access written in the source
    Dictionary<string, Effects> effects = new();
    Dictionary<string, string?> owner = new();   // temp → the only function that uses it (null: several)

    readonly HashSet<string> locals;               // local variables without the "$" / "v.": "main.x"

    public Optimizer(CompiledPack pack, string ns, string objective, IEnumerable<string> volatileScores, IEnumerable<string> localHolders)
    {
        locals = localHolders.Select(s => s[1..s.LastIndexOf(' ')]).Where(s => PlainName.IsMatch(s)).ToHashSet();
        volatiles = volatileScores.Select(s => s[..s.IndexOf(' ')]).ToHashSet();
        this.pack = pack;
        this.ns = ns;
        obj = objective;
        string o = Regex.Escape(objective), h = @"([$#][^\s""{}\[\]]*(?:\[\d+\][^\s""{}\[\]]*)*)";
        holder = new Regex($@"(?<![^\s""])[$#](?!\()[^\s""]+(?=[\s""])", RegexOptions.Compiled);
        operation = new Regex($@"\bscoreboard players operation {h} {o} (=|\+=|-=|\*=|/=|%=|<|>|><) {h} {o}$", RegexOptions.Compiled);
        players = new Regex($@"\bscoreboard players (set|add|remove|get) {h} {o}(?= |$)", RegexOptions.Compiled);
        storeScore = new Regex($@"\bstore (?:result|success) score {h} {o}(?= )", RegexOptions.Compiled);
        condScore = new Regex($@"\b(?:if|unless) score {h} {o} (?:<|<=|=|>=|>) {h} {o}(?= |$)", RegexOptions.Compiled);
        condMatches = new Regex($@"\b(?:if|unless) score {h} {o} matches (?=\S)", RegexOptions.Compiled);
        computeRef = new Regex($@"type:""minecraft:score"",target:\{{type:""fixed"",name:""([$#][^""]*)""\}},score:""{o}""", RegexOptions.Compiled);
        call = new Regex(@"(?:^|\brun )function (\S+)", RegexOptions.Compiled);
        temp = new Regex(@"^\$.*#t\d+$", RegexOptions.Compiled);
    }

    public void Run()
    {
        DropUnusedLocals();
        for (int round = 0; round < 8; round++)
        {
            Analyze();
            bool changed = false;
            foreach (var path in pack.Functions.Keys.ToList())
                if (!IsFrame(path)) changed |= Temporaries(path);
            if (!changed) break;
        }
        // 'x = x' (an element or variable that a temporary was folded back into)
        foreach (var path in pack.Functions.Keys.ToList())
            if (pack.Functions[path].Any(SelfCopy))
                pack.Functions[path] = pack.Functions[path].Where(l => !SelfCopy(l)).ToList();
        Analyze();
        ShareResults();
        Analyze();
        Arithmetic();
        MergeMacroReads();
        InlineSingleCommands();
        // a temporary that was shared with a function nothing calls any more can now be optimized away
        if (DropInlined())
        {
            Analyze();
            foreach (var path in pack.Functions.Keys.ToList())
                if (!IsFrame(path)) Temporaries(path);
            InlineSingleCommands();
            DropInlined();
        }
        DropUnusedLocals();
        Analyze();
        TrimFrames();
        TightenFrames();
    }

    // ================================================================ unused local variables
    static readonly Regex PlainName = new(@"^[\w.]+$", RegexOptions.Compiled);
    /// "$main.x", "$main.arr[3]", "$main.box.W" or a storage path "v.main.text"
    static readonly Regex VariableName = new(@"(?:\$|(?<![\w.$])v\.)([\w.]+)", RegexOptions.Compiled);
    static readonly Regex Write = new(
        @"^(?:execute (?:(?:if|unless) score \S+ \S+ (?:matches \S+|(?:<|<=|=|>=|>) \S+ \S+) )+run )?" +
        @"(?:scoreboard players (?:set|add|remove) (\S+) \S+ -?\d+$|scoreboard players operation (\S+) \S+ (?!><)\S+ \S+ \S+$|data modify storage \S+ (v\.\S+) (?:set|append|prepend|insert -?\d+) (?:value|from) )",
        RegexOptions.Compiled);

    /// The local variable a name belongs to (an array element or a field to its array or object), or null.
    string? LocalOf(string name)
    {
        name = name.TrimEnd('.');
        while (!locals.Contains(name))
        {
            int dot = name.LastIndexOf('.');
            if (dot < 0) return null;
            name = name[..dot];
        }
        return name;
    }

    /// The local variable whose value is all that a line changes, or null.
    string? OnlyWrites(string line)
    {
        string? target = null;
        if (Write.Match(line) is { Success: true } w) target = w.Groups[1].Success ? w.Groups[1].Value : w.Groups[2].Success ? w.Groups[2].Value : w.Groups[3].Value;
        else if (line.StartsWith("execute store ", StringComparison.Ordinal) && storeScore.Match(line) is { Success: true } s && FullStore(line)) target = s.Groups[1].Value;
        return target != null && VariableName.Match(target) is { Success: true, Index: 0 } v ? LocalOf(v.Groups[1].Value) : null;
    }

    /// Removes the commands that write local variables (scores, texts, arrays, objects) which no command reads. A variable that
    /// is only read to change itself (n++) or another unused one counts as unused too. Any other mention, asm included, is a read.
    void DropUnusedLocals()
    {
        locals.ExceptWith(volatiles.Select(v => v[1..]));
        while (locals.Count > 0)
        {
            var read = new HashSet<string>();
            var written = new HashSet<string>();
            void Mentions(string text, string? except)
            {
                foreach (Match m in VariableName.Matches(text))
                    if (LocalOf(m.Groups[1].Value) is { } name && name != except) read.Add(name);
            }
            foreach (var line in pack.Functions.Values.SelectMany(l => l))
            {
                string? target = OnlyWrites(line);
                if (target != null) written.Add(target);
                Mentions(line, target);
            }
            foreach (var text in pack.Advancements.Values.Concat(pack.DataFiles.Values)) Mentions(text, null);
            written.ExceptWith(read);
            if (written.Count == 0) return;
            foreach (var path in pack.Functions.Keys.ToList())
                if (pack.Functions[path].Any(l => OnlyWrites(l) is { } t && written.Contains(t)))
                    pack.Functions[path] = pack.Functions[path].Where(l => !(OnlyWrites(l) is { } t && written.Contains(t))).ToList();
            locals.ExceptWith(written);
        }
    }

    // ================================================================ analysis
    bool IsFrame(string path) => path.StartsWith($"{ns}:__frame/", StringComparison.Ordinal);

    /// The load function creates the frame scores; that is not a use.
    bool IsFrameInit(string line) => line.StartsWith("scoreboard players add $", StringComparison.Ordinal) && line.EndsWith($" {obj} 0", StringComparison.Ordinal);

    /// Commands that run no function and change no score other than the ones they name. (Not kill, damage,
    /// advancement and the like, which can set off reward functions, and nothing this pass does not know.)
    static readonly HashSet<string> Harmless = new()
    {
        "scoreboard", "data", "compute", "say", "tellraw", "title", "particle", "playsound", "tag", "schedule", "return",
        "summon", "setblock", "fill", "tp", "teleport", "effect", "bossbar", "team", "dialog",
    };

    /// The command a line finally runs ("" for an execute without run).
    static string Verb(string line)
    {
        while (true)
        {
            if (line.StartsWith("execute ", StringComparison.Ordinal))
            {
                int run = line.IndexOf(" run ", StringComparison.Ordinal);
                if (run < 0) return line.Contains(" function ") ? "?" : "";
                if (line.AsSpan(0, run).Contains(" function ", StringComparison.Ordinal)) return "?";
                line = line[(run + 5)..];
            }
            else if (line.StartsWith("return run ", StringComparison.Ordinal)) line = line[11..];
            else
            {
                int sp = line.IndexOf(' ');
                return sp < 0 ? line : line[..sp];
            }
        }
    }

    static bool IsReturn(string line) => line.StartsWith("return ", StringComparison.Ordinal) || line.Contains(" run return ", StringComparison.Ordinal);

    /// The scores of the pack's objective a line mentions, and how.
    List<Ref> Refs(string line)
    {
        var refs = new List<Ref>();
        void Add(Group g, Role role)
        {
            if (!refs.Any(r => r.At == g.Index)) refs.Add(new Ref(g.Index, g.Length, g.Value, role));
        }
        if (!line.StartsWith('$'))
        {
            bool guarded = line.StartsWith("execute ", StringComparison.Ordinal);
            foreach (Match m in operation.Matches(line))
            {
                string op = m.Groups[2].Value;
                Add(m.Groups[1], op == "><" ? Role.UseDef : op == "=" && !guarded ? Role.Def : Role.UseDef);
                Add(m.Groups[3], op == "><" ? Role.UseDef : Role.Use);
            }
            foreach (Match m in players.Matches(line))
                Add(m.Groups[2], m.Groups[1].Value switch { "get" => Role.Use, "set" when !guarded => Role.Def, _ => Role.UseDef });
            foreach (Match m in storeScore.Matches(line)) Add(m.Groups[1], FullStore(line) ? Role.Def : Role.UseDef);
            foreach (Match m in condScore.Matches(line)) { Add(m.Groups[1], Role.Use); Add(m.Groups[2], Role.Use); }
            foreach (Match m in condMatches.Matches(line)) Add(m.Groups[1], Role.Use);
            foreach (Match m in computeRef.Matches(line)) Add(m.Groups[1], Role.Use);
        }
        // any other mention (text components, macro lines, commands this pass does not know)
        foreach (Match m in holder.Matches(line + " "))
            if (!refs.Any(r => r.At == m.Index)) refs.Add(new Ref(m.Index, m.Length, m.Value, Role.Opaque));
        return refs;
    }

    /// 'execute store … score X' that always writes X.
    static bool FullStore(string line)
    {
        if (!line.StartsWith("execute store ", StringComparison.Ordinal)) return false;
        var parts = line.Split(' ', 8);
        if (parts.Length < 7 || parts[3] != "score") return false;
        string rest = line[(parts[0].Length + parts[1].Length + parts[2].Length + parts[3].Length + parts[4].Length + parts[5].Length + 6)..];
        if (rest.StartsWith("run compute ", StringComparison.Ordinal) || rest.StartsWith("run scoreboard players get ", StringComparison.Ordinal)
            || rest.StartsWith("run data get ", StringComparison.Ordinal)) return true;
        // a bare condition: success is stored either way
        return parts[2] == "success" && (rest.StartsWith("if score ", StringComparison.Ordinal) || rest.StartsWith("unless score ", StringComparison.Ordinal))
               && !rest.Contains(" run ") && Regex.Matches(rest, @"\b(if|unless) ").Count == 1;
    }

    Effects LineEffects(string line)
    {
        var e = new Effects { Returns = IsReturn(line) };
        foreach (var r in Refs(line))
        {
            if (r.Role != Role.Def) e.Reads.Add(r.Holder);
            if (r.Role != Role.Use) e.Writes.Add(r.Holder);
        }
        // `$function dir/$(i)` (a long array) runs one of the functions of that folder
        if (line.StartsWith("$function ", StringComparison.Ordinal) && line.EndsWith("/$(i)", StringComparison.Ordinal))
        {
            string prefix = line["$function ".Length..^"$(i)".Length];
            e.Calls.UnionWith(pack.Functions.Keys.Where(k => k.StartsWith(prefix, StringComparison.Ordinal)));
            return e;
        }
        if (line.StartsWith('$')) { e.Top = true; return e; }   // a macro line can be any command
        var c = call.Match(line);
        if (c.Success)
        {
            string target = c.Groups[1].Value;
            if (IsFrame(target))
            {
                // save reads the method's scores and restore writes them back: nothing may move across either
                bool saves = target[(target.LastIndexOf('/') + 1)..].StartsWith("save", StringComparison.Ordinal);
                if (pack.Functions.TryGetValue(target, out var frame))
                    foreach (var r in frame.SelectMany(Refs)) (saves ? e.Reads : e.Writes).Add(r.Holder);
                return e;
            }
            if (pack.Functions.ContainsKey(target)) e.Calls.Add(target); else e.Top = true;
        }
        else
        {
            string verb = Verb(line);
            if (verb != "" && !Harmless.Contains(verb)) e.Top = true;
        }
        if (line.Contains("players reset *") || line.Contains("if function") || line.Contains("unless function")) e.Top = true;
        return e;
    }

    void Analyze()
    {
        effects = new();
        owner = new();
        foreach (var (path, lines) in pack.Functions)
        {
            var f = new Effects();
            if (!IsFrame(path))
                foreach (var line in lines)
                {
                    if (IsFrameInit(line)) continue;
                    var e = LineEffects(line);
                    f.Top |= e.Top;
                    f.Reads.UnionWith(e.Reads);
                    f.Writes.UnionWith(e.Writes);
                    f.Calls.UnionWith(e.Calls);
                    foreach (var h in e.Reads.Concat(e.Writes))
                        if (temp.IsMatch(h)) owner[h] = !owner.TryGetValue(h, out var was) || was == path ? path : null;
                }
            effects[path] = f;
        }
        for (bool changed = true; changed;)
        {
            changed = false;
            foreach (var f in effects.Values)
                foreach (var callee in f.Calls)
                {
                    var g = effects[callee];
                    int before = f.Reads.Count + f.Writes.Count;
                    bool top = f.Top;
                    f.Top |= g.Top;
                    f.Reads.UnionWith(g.Reads);
                    f.Writes.UnionWith(g.Writes);
                    changed |= top != f.Top || before != f.Reads.Count + f.Writes.Count;
                }
        }
    }

    /// What a line touches, including everything the functions it calls touch.
    Effects Total(string line)
    {
        var e = LineEffects(line);
        foreach (var callee in e.Calls)
        {
            var g = effects[callee];
            e.Top |= g.Top;
            e.Reads.UnionWith(g.Reads);
            e.Writes.UnionWith(g.Writes);
        }
        return e;
    }

    bool Private(string h, string path) => owner.TryGetValue(h, out var o) && o == path;

    /// A rewrite made a function read x: so do its callers.
    void NowReads(string path, string x)
    {
        var queue = new Queue<string>();
        if (effects[path].Reads.Add(x)) queue.Enqueue(path);
        while (queue.Count > 0)
        {
            string callee = queue.Dequeue();
            foreach (var (name, f) in effects)
                if (f.Calls.Contains(callee) && f.Reads.Add(x)) queue.Enqueue(name);
        }
    }

    // ================================================================ temporaries
    bool SelfCopy(string line) => Copy(line) is { } m && m.Groups[1].Value == m.Groups[3].Value && !volatiles.Contains(m.Groups[1].Value);

    static string Replace(string line, IEnumerable<Ref> refs, string with)
    {
        foreach (var r in refs.OrderByDescending(r => r.At)) line = line[..r.At] + with + line[(r.At + r.Length)..];
        return line;
    }

    Match? Copy(string line)
    {
        if (!line.StartsWith("scoreboard players operation ", StringComparison.Ordinal)) return null;
        var m = operation.Match(line);
        return m.Success && m.Index == 0 && m.Groups[2].Value == "=" ? m : null;
    }

    bool Temporaries(string path)
    {
        var lines = pack.Functions[path].ToList();
        var temps = lines.SelectMany(Refs).Select(r => r.Holder).Where(h => Private(h, path)).Distinct().ToList();
        bool changed = false;
        foreach (var t in temps)
        {
            int first = lines.FindIndex(l => Mentions(l, t));
            if (first < 0) continue;
            // only temporaries that are set before they are used (nothing is carried over from an earlier run)
            var head = Refs(lines[first]).Where(r => r.Holder == t).ToList();
            if (head.Any(r => r.Role != Role.Def)) continue;
            changed |= DropDead(lines, t) | FoldFlag(lines, t) | Propagate(lines, path, t) | Coalesce(lines, path, t) | DropDead(lines, t);
        }
        if (changed) pack.Functions[path] = lines;
        return changed;
    }

    bool Mentions(string line, string h) => line.Contains(h, StringComparison.Ordinal) && Refs(line).Any(r => r.Holder == h);

    /// A command whose only effect is writing its target score.
    bool PureWrite(string line, string t)
    {
        var refs = Refs(line).Where(r => r.Holder == t).ToList();
        if (!refs.Any(r => r.Role is Role.Def or Role.UseDef) || refs.Any(r => r.Role == Role.Opaque)) return false;
        if (line.StartsWith("scoreboard players operation ", StringComparison.Ordinal))
        {
            var m = operation.Match(line);
            return m.Success && m.Index == 0 && m.Groups[1].Value == t && m.Groups[2].Value != "><";
        }
        var p = players.Match(line);
        if (p.Success && p.Index == 0) return p.Groups[2].Value == t && p.Groups[1].Value != "get";
        var s = storeScore.Match(line);
        return s.Success && s.Groups[1].Value == t && FullStore(line);
    }

    bool DropDead(List<string> lines, string t)
    {
        bool changed = false, live = false;
        for (int i = lines.Count - 1; i >= 0; i--)
        {
            var refs = Refs(lines[i]).Where(r => r.Holder == t).ToList();
            if (refs.Count == 0) continue;
            bool writes = refs.Any(r => r.Role is Role.Def or Role.UseDef);
            if (!live && writes && PureWrite(lines[i], t))
            {
                lines.RemoveAt(i);
                changed = true;
                continue;
            }
            if (refs.Any(r => r.Role == Role.Def)) live = false;
            if (refs.Any(r => r.Role != Role.Def)) live = true;
        }
        return changed;
    }

    /// 'success t if C; execute if score t matches 1 run A; execute if score t matches 0 run B' → if C / unless C.
    bool FoldFlag(List<string> lines, string t)
    {
        var at = Enumerable.Range(0, lines.Count).Where(i => Mentions(lines[i], t)).ToList();
        if (at.Count < 2) return false;
        var def = Regex.Match(lines[at[0]], $@"^execute store success score {Regex.Escape(t)} {Regex.Escape(obj)} (if|unless) (score .*)$");
        if (!def.Success || !FullStore(lines[at[0]])) return false;
        string kind = def.Groups[1].Value, cond = def.Groups[2].Value;
        var operands = Refs($"execute {kind} {cond} run say").Select(r => r.Holder).ToHashSet();
        string use = $"score {t} {obj} matches ";
        var rewritten = new Dictionary<int, string>();
        var written = new HashSet<string>();
        for (int i = at[0] + 1; i <= at[^1]; i++)
        {
            if (at.Contains(i))
            {
                var m = Regex.Match(lines[i], $@"^execute if {Regex.Escape(use)}([01]) (.*)$");
                if (!m.Success || Mentions(m.Groups[2].Value, t) || written.Overlaps(operands)) return false;
                string flipped = m.Groups[1].Value == "1" ? kind : kind == "if" ? "unless" : "if";
                rewritten[i] = $"execute {flipped} {cond} {m.Groups[2].Value}";
            }
            var e = Total(lines[i]);
            if (e.Top) return false;
            written.UnionWith(e.Writes);
        }
        foreach (var (i, line) in rewritten) lines[i] = line;
        lines.RemoveAt(at[0]);
        return true;
    }

    /// After 't = x', reads of t read x instead, as long as neither of the two changes.
    bool Propagate(List<string> lines, string path, string t)
    {
        bool changed = false;
        for (int i = 0; i < lines.Count; i++)
        {
            if (Copy(lines[i]) is not { } m || m.Groups[1].Value != t) continue;
            string x = m.Groups[3].Value;
            if (x == t || volatiles.Contains(x)) continue;
            for (int j = i + 1; j < lines.Count; j++)
            {
                var refs = Refs(lines[j]).Where(r => r.Holder == t).ToList();
                var e = Total(lines[j]);
                // a command reads its operands before it writes; a function it calls may not
                bool callWritesX = e.Calls.Any(c => effects[c].Top || effects[c].Writes.Contains(x));
                var uses = refs.Where(r => r.Role == Role.Use).ToList();
                bool inPlace = refs.Any(r => r.Role is Role.UseDef or Role.Opaque);
                // a condition's operands are read before the function it guards runs
                bool conditionOnly = lines[j].StartsWith("execute ", StringComparison.Ordinal) && uses.All(u => u.At < lines[j].IndexOf(" run ", StringComparison.Ordinal));
                if (uses.Count > 0 && !inPlace && (conditionOnly || !(callWritesX && call.IsMatch(lines[j]))))
                {
                    lines[j] = Replace(lines[j], uses, x);
                    NowReads(path, x);
                    changed = true;
                }
                if (e.Top || e.Writes.Contains(x) || refs.Any(r => r.Role is Role.Def or Role.UseDef or Role.Opaque)) break;
            }
        }
        return changed;
    }

    /// 't = …; …; d = t' with t unused afterwards: compute into d directly.
    bool Coalesce(List<string> lines, string path, string t)
    {
        for (int c = 1; c < lines.Count; c++)
        {
            if (Copy(lines[c]) is not { } m || m.Groups[3].Value != t) continue;
            string d = m.Groups[1].Value;
            if (d == t || d.StartsWith('#') || volatiles.Contains(d)) continue;   // a volatile gets its value in one write
            if (lines.Skip(c + 1).Any(l => Mentions(l, t))) continue;
            int first = lines.FindIndex(l => Mentions(l, t));
            if (first >= c) continue;
            bool ok = true;
            for (int i = first; i < c && ok; i++)
            {
                var refs = Refs(lines[i]);
                if (refs.Any(r => r.Holder == t && r.Role == Role.Opaque)) ok = false;
                var e = Total(lines[i]);
                if (i == first)
                    // d may be what the first value of t is made from
                    ok &= !refs.Any(r => r.Holder == d && r.Role != Role.Use) && e.Calls.Count == 0 && !e.Top;
                else
                    ok &= !e.Top && !e.Reads.Contains(d) && !e.Writes.Contains(d);
                // leaving early would now leave d changed
                if (e.Returns && !Private(d, path)) ok = false;
            }
            if (!ok) continue;
            for (int i = first; i < c; i++)
                lines[i] = Replace(lines[i], Refs(lines[i]).Where(r => r.Holder == t), d);
            lines.RemoveAt(c);
            for (int i = c - 1; i >= first; i--)
                if (Copy(lines[i]) is { } self && self.Groups[1].Value == self.Groups[3].Value) lines.RemoveAt(i);
            return true;
        }
        return false;
    }

    // ================================================================ calls of one-command functions
    const string ScoreTest = @"(?:if|unless) score [$#]\S+ \S+ (?:matches [-\d.]+|(?:<|<=|=|>=|>) [$#]\S+ \S+)";
    static readonly Regex Portable = new(
        $@"^(?:execute (?:{ScoreTest} )+run )?(?:function [a-z0-9_.\-]+:[a-z0-9_./\-]+|scoreboard players (?:set|add|remove|operation) [$#]\S+ \S+ (?:-?\d+|\S+ [$#]\S+ \S+))$",
        RegexOptions.Compiled);

    void InlineSingleCommands()
    {
        var single = pack.Functions.Where(f => f.Value.Count == 1 && !IsFrame(f.Key)).ToDictionary(f => f.Key, f => f.Value[0]);
        var site = new Regex(@"^(?:(execute .*?) run )?function ([^\s{#]+)$");
        foreach (var path in pack.Functions.Keys.ToList())
        {
            var lines = pack.Functions[path];
            List<string>? result = null;
            for (int i = 0; i < lines.Count; i++)
            {
                string line = lines[i];
                var seen = new HashSet<string>();
                while (site.Match(line) is { Success: true } m && single.TryGetValue(m.Groups[2].Value, out var body) && seen.Add(m.Groups[2].Value))
                {
                    // A function that fails to load takes only itself down. So nothing moves into its caller but
                    // commands every server can read (not 'mcs …', and not what the user wrote with asm).
                    if (!Portable.IsMatch(body)) break;
                    string prefix = m.Groups[1].Value;
                    // 'store' and 'return' care about what the function itself returns
                    if (prefix.Contains(" store ") || prefix.Contains("return")) break;
                    line = prefix.Length == 0 ? body
                        : body.StartsWith("execute ", StringComparison.Ordinal) ? $"{prefix} {body[8..]}" : $"{prefix} run {body}";
                }
                if (line != lines[i]) (result ??= lines.ToList())[i] = line;
            }
            if (result != null) pack.Functions[path] = result;
        }
    }

    /// Removes the loop-head functions whose one command was copied into every caller.
    bool DropInlined()
    {
        var head = new Regex(@"/_while\d+$");
        var unused = pack.Functions.Where(f => f.Value.Count == 1 && head.IsMatch(f.Key)).Select(f => f.Key).ToList();
        if (unused.Count == 0) return false;
        var named = new Regex(Regex.Escape(ns) + @":[a-z0-9_./\-]+");
        var mentioned = pack.Functions.Values.SelectMany(f => f).SelectMany(l => named.Matches(l).Select(m => m.Value))
            .Concat(pack.TickTag).Concat(pack.LoadTag).ToHashSet();
        unused.RemoveAll(mentioned.Contains);
        foreach (var path in unused) pack.Functions.Remove(path);
        return unused.Count > 0;
    }

    // ================================================================ around recursive calls
    /// Between two recursive calls the frame of the first is popped and the frame of the second pushed: keep the entry.
    /// And an argument computed into a temporary so that the frame can still be saved is computed afterwards instead.
    void TightenFrames()
    {
        string stack = Regex.Escape($"storage {ns}:mcs stack");
        var push = new Regex($@"^data modify {stack} append value \{{\}}$");
        var pop = new Regex($@"^data remove {stack}\[-1\]$");
        var keep = new Regex($@"^execute store result {stack}\[-1\]\.k\d+ int 1 run scoreboard players get (\S+) {Regex.Escape(obj)}$");
        foreach (var path in pack.Functions.Keys.ToList())
        {
            if (IsFrame(path)) continue;
            var lines = pack.Functions[path].ToList();
            if (!lines.Any(push.IsMatch)) continue;
            // frames that hold storage values (.sN) are left as they are: a kept entry could leak one into the next
            if (lines.Any(l => l.Contains("stack[-1].s", StringComparison.Ordinal))) continue;
            bool changed = false;
            for (int i = 0; i < lines.Count; i++)
            {
                if (!pop.IsMatch(lines[i])) continue;
                int j = i + 1;
                while (j < lines.Count && lines[j].StartsWith("scoreboard players ", StringComparison.Ordinal)) j++;
                if (j >= lines.Count || !push.IsMatch(lines[j])) continue;
                lines.RemoveAt(j);
                lines.RemoveAt(i);
                i--;
                changed = true;
            }
            // t = x; t ± n…; <save x>; x = t   →   <save x>; x ± n…
            for (int i = 0; i < lines.Count; i++)
            {
                if (Copy(lines[i]) is not { } m || !temp.IsMatch(m.Groups[1].Value)) continue;
                string t = m.Groups[1].Value, x = m.Groups[3].Value;
                if (volatiles.Contains(x)) continue;
                var step = new Regex($@"^scoreboard players (add|remove) {Regex.Escape(t)} {Regex.Escape(obj)} (\d+)$");
                int j = i + 1;
                var steps = new List<Match>();
                while (j < lines.Count && step.Match(lines[j]) is { Success: true } s) { steps.Add(s); j++; }
                int saves = j;
                while (j < lines.Count && (push.IsMatch(lines[j]) || keep.IsMatch(lines[j]) && !Mentions(lines[j], t))) j++;
                if (j == saves || j >= lines.Count || lines[j] != $"scoreboard players operation {x} {obj} = {t} {obj}") continue;
                if (pack.Functions.Sum(f => f.Value.Count(l => Mentions(l, t))) != steps.Count + 2) continue;
                lines.RemoveAt(j);
                lines.InsertRange(j, steps.Select(s => $"scoreboard players {s.Groups[1].Value} {x} {obj} {s.Groups[2].Value}"));
                lines.RemoveRange(i, 1 + steps.Count);
                changed = true;
            }
            if (changed) pack.Functions[path] = lines;
        }
    }

    // ================================================================ recursion frames
    /// A temporary that only one function uses has to survive a call only if a call lies between a write and a read.
    void TrimFrames()
    {
        var frames = pack.Functions.Keys.Where(IsFrame).ToList();
        if (frames.Count == 0) return;
        var needed = new HashSet<string>();
        var known = new HashSet<string>(owner.Keys);
        foreach (var (h, path) in owner)
        {
            if (path == null) { needed.Add(h); continue; }
            bool called = false, written = false;
            foreach (var line in pack.Functions[path])
            {
                var refs = Refs(line).Where(r => r.Holder == h).ToList();
                if (refs.Any(r => r.Role != Role.Def) && (called || !written)) needed.Add(h);
                if (call.Match(line) is { Success: true } c && !IsFrame(c.Groups[1].Value)) called = true;
                if (refs.Any(r => r.Role == Role.Def)) { written = true; called = false; }
            }
        }
        // a temporary that no function mentions any more, or that never crosses a call
        bool Unneeded(string line) =>
            Refs(line).Any(r => temp.IsMatch(r.Holder) && (!known.Contains(r.Holder) || !needed.Contains(r.Holder)));
        foreach (var path in frames)
            pack.Functions[path] = pack.Functions[path].Where(l => !Unneeded(l)).ToList();
        foreach (var path in pack.Functions.Keys.ToList())
        {
            var lines = pack.Functions[path];
            if (lines.Any(l => IsFrameInit(l) && Unneeded(l)))
                pack.Functions[path] = lines.Where(l => !(IsFrameInit(l) && Unneeded(l))).ToList();
        }
    }
}
