using System.Text.RegularExpressions;

namespace Mcs.Compiler;

/// Several reads through function macros in a row (`m.Result($"scoreboard players get {x}_{y} grid")` four times,
/// say) become one macro function with one line per read, so the arguments are stored once and the game
/// instantiates one macro instead of several.
///
/// Only macro lines that read a score of another objective or data of another storage into a compiler-visible
/// score are merged: such a line cannot change anything the code in between looks at, apart from that score.
sealed partial class Optimizer
{
    sealed class MacroRead
    {
        public int First, Call;                                   // lines [First, Call): argument stores
        public List<(string Key, string Source)> Args = new();
        public List<string> Body = new();
        public HashSet<string> Outputs = new();
    }

    int mergedMacros;

    MacroRead? ReadAt(List<string> lines, int call)
    {
        var m = Regex.Match(lines[call], $@"^function ({Regex.Escape(ns)}:__macro/\S+) with storage {Regex.Escape(ns)}:mcs arg$");
        if (!m.Success || !pack.Functions.TryGetValue(m.Groups[1].Value, out var body)) return null;
        var read = new MacroRead { Call = call, First = call };
        var allowed = new Regex($@"^\$execute store result score (\S+) {Regex.Escape(obj)} run (?:scoreboard players get \S+ (?!{Regex.Escape(obj)}$)[\w.\-+]+|data get storage (?!{Regex.Escape(ns)}:)\S+ \S+(?: [\d.\-]+)?)$");
        foreach (var line in body)
        {
            var b = allowed.Match(line);
            if (!b.Success || b.Groups[1].Value.Contains("$(")) return null;
            read.Outputs.Add(b.Groups[1].Value);
            read.Body.Add(line);
        }
        var store = ArgStore();
        while (read.First > 0 && store.Match(lines[read.First - 1]) is { Success: true } a)
        {
            read.Args.Insert(0, (a.Groups[1].Value, a.Groups[2].Value));
            read.First--;
        }
        var wanted = read.Body.SelectMany(l => Regex.Matches(l, @"\$\((\w+)\)").Select(x => x.Groups[1].Value)).Distinct();
        return wanted.All(k => read.Args.Any(a => a.Key == k)) && read.Args.Select(a => a.Key).Distinct().Count() == read.Args.Count ? read : null;
    }

    Regex ArgStore() => new($@"^execute store result storage {Regex.Escape(ns)}:mcs arg\.(\w+) int 1 run scoreboard players get (\S+) {Regex.Escape(obj)}$");

    /// A plain scoreboard command: what it reads and writes is all it does.
    (HashSet<string> Reads, HashSet<string> Writes)? PlainScore(string line)
    {
        bool plain = line.StartsWith("scoreboard players ", StringComparison.Ordinal)
                     && (operation.IsMatch(line) || players.IsMatch(line));
        var store = ArgStore().Match(line);
        if (!plain && !store.Success) return null;
        if (store.Success) return (new() { store.Groups[2].Value }, new());
        var e = LineEffects(line);
        return e.Top || e.Calls.Count > 0 ? null : (e.Reads, e.Writes);
    }

    void MergeMacroReads()
    {
        foreach (var path in pack.Functions.Keys.ToList())
        {
            if (IsFrame(path)) continue;
            var lines = pack.Functions[path].ToList();
            bool changed = false;
            for (int i = 0; i < lines.Count; i++)
            {
                if (ReadAt(lines, i) is not { } first) continue;
                int j = i + 1;
                while (j < lines.Count && !lines[j].StartsWith("function ", StringComparison.Ordinal) && !lines[j].StartsWith("execute if", StringComparison.Ordinal)) j++;
                if (j >= lines.Count || ReadAt(lines, j) is not { } second) continue;
                if (Merge(lines, path, first, second) is not { } at) continue;
                changed = true;
                i = at - 1;   // the merged call may take the next one as well
            }
            if (changed) pack.Functions[path] = lines;
        }
        if (mergedMacros == 0) return;
        var all = pack.Functions.Values.SelectMany(f => f).ToList();
        foreach (var p in pack.Functions.Keys.Where(k => k.StartsWith($"{ns}:__macro/", StringComparison.Ordinal)).ToList())
            if (!all.Any(l => l.Contains($"function {p} ", StringComparison.Ordinal) || l.EndsWith($"function {p}", StringComparison.Ordinal)))
                pack.Functions.Remove(p);
    }

    /// Returns the line of the merged call, or null when the two cannot be merged.
    int? Merge(List<string> lines, string path, MacroRead first, MacroRead second)
    {
        // between the calls: what belongs to the second read (or is independent) moves up, the rest stays
        var moved = new List<string>();
        var stayed = new List<string>();
        var stayedReads = new HashSet<string>();
        var stayedWrites = new HashSet<string>();
        var movedWrites = new HashSet<string>();
        for (int k = first.Call + 1; k < second.Call; k++)
        {
            if (PlainScore(lines[k]) is not var (reads, writes)) return null;
            bool up = !reads.Overlaps(first.Outputs) && !writes.Overlaps(first.Outputs) && !reads.Overlaps(stayedWrites)
                      && !writes.Overlaps(stayedWrites) && !writes.Overlaps(stayedReads);
            if (k >= second.First && !up) return null;
            if (up) { moved.Add(lines[k]); movedWrites.UnionWith(writes); }
            else { stayed.Add(lines[k]); stayedReads.UnionWith(reads); stayedWrites.UnionWith(writes); }
        }
        // what stayed behind now runs after both reads
        if (stayedReads.Overlaps(second.Outputs) || stayedWrites.Overlaps(second.Outputs) || first.Outputs.Overlaps(second.Outputs)) return null;

        // one argument per source score (unless the score changes between the two reads)
        var rename = new Dictionary<string, string>();
        var args = first.Args.Select((a, n) => (Key: $"a{n}", a.Source, Old: a.Key)).ToList();
        var body = first.Body.Select(l => Rekey(l, args.ToDictionary(a => a.Old, a => a.Key))).ToList();
        var stores = new List<string>();
        var argStore = ArgStore();
        foreach (var a in second.Args)
        {
            var same = args.FirstOrDefault(x => x.Source == a.Source && !movedWrites.Contains(x.Source));
            if (same.Key != null) { rename[a.Key] = same.Key; continue; }
            string key = $"a{args.Count}";
            rename[a.Key] = key;
            args.Add((key, a.Source, a.Key));
            stores.Add($"execute store result storage {ns}:mcs arg.{key} int 1 run scoreboard players get {a.Source} {obj}");
        }
        body.AddRange(second.Body.Select(l => Rekey(l, rename)));

        string merged = $"{ns}:__macro/g{mergedMacros++}";
        pack.Functions[merged] = body;
        // the argument stores end up in one block right before the call (so that the next read can join too),
        // which puts the moved commands before the first read's stores
        if (first.Args.Any(a => movedWrites.Contains(a.Source))) return null;
        var head = lines.Take(first.First).ToList();
        head.AddRange(moved.Where(l => !argStore.IsMatch(l)));
        head.AddRange(args.Take(first.Args.Count).Select(a => $"execute store result storage {ns}:mcs arg.{a.Key} int 1 run scoreboard players get {a.Source} {obj}"));
        head.AddRange(stores);
        int at = head.Count;
        head.Add($"function {merged} with storage {ns}:mcs arg");
        head.AddRange(stayed);
        head.AddRange(lines.Skip(second.Call + 1));
        lines.Clear();
        lines.AddRange(head);
        CopyOutputs(lines, path, merged, at);
        return at;
    }

    static string Rekey(string line, Dictionary<string, string> keys) =>
        Regex.Replace(line, @"\$\((\w+)\)", m => keys.TryGetValue(m.Groups[1].Value, out var k) ? $"$({k})" : m.Value);

    /// 'read into t; d = t' with t used nowhere else: read into d.
    void CopyOutputs(List<string> lines, string path, string macro, int call)
    {
        for (int c = call + 1; c < lines.Count; c++)
        {
            if (Copy(lines[c]) is not { } m) continue;
            string d = m.Groups[1].Value, t = m.Groups[3].Value;
            if (!temp.IsMatch(t) || d == t || !pack.Functions[macro].Any(l => l.StartsWith($"$execute store result score {t} ", StringComparison.Ordinal))) continue;
            bool Names(string l, string h) => Regex.IsMatch(l, $@"(?<![^\s""]){Regex.Escape(h)}(?![^\s""])");
            if (lines.Where((l, k) => k != c && Names(l, t)).Any(l => l != $"scoreboard players set {t} {obj} 0")) continue;
            if (lines.Take(c).Any(l => Names(l, d)) || pack.Functions[macro].Any(l => Names(l, d))) continue;
            if (pack.Functions.Any(f => f.Key != path && f.Key != macro && !f.Key.StartsWith($"{ns}:__macro/", StringComparison.Ordinal) && f.Value.Any(l => Names(l, t)))) continue;
            pack.Functions[macro] = pack.Functions[macro].Select(l => l.Replace($" score {t} ", $" score {d} ", StringComparison.Ordinal)).ToList();
            for (int k = 0; k < call; k++)
                if (lines[k] == $"scoreboard players set {t} {obj} 0") lines[k] = $"scoreboard players set {d} {obj} 0";
            lines.RemoveAt(c--);
        }
    }
}
