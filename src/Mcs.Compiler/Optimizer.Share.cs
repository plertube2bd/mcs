using System.Text;

namespace Mcs.Compiler;

/// Fixed-point products and quotients, sines and /compute commands are computed once when they are needed several times
/// with the same values: 'x * x + y * y' twice costs two calls of __math/mmul, not four. Each of them rounds, so
/// (unlike sums and products of ints) they are never reordered.
sealed partial class Optimizer
{
    /// The helpers whose result depends on nothing but their arguments.
    static readonly Dictionary<string, (string[] In, string Out)> Pure = new()
    {
        ["mmul"] = (new[] { "$__m.a", "$__m.b" }, "$__m.a"), ["mdiv"] = (new[] { "$__m.a", "$__m.b" }, "$__m.a"),
        ["dmul"] = (new[] { "$__m.a", "$__m.b" }, "$__m.a"), ["ddiv"] = (new[] { "$__m.a", "$__m.b" }, "$__m.a"),
        ["sin"] = (new[] { "$__m.x" }, "$__m.r"), ["cos"] = (new[] { "$__m.x" }, "$__m.r"), ["tan"] = (new[] { "$__m.x" }, "$__m.r"),
    };

    const string Saved = "$__e#s";

    sealed class Known
    {
        public int Value;
        public List<string>? At;      // the place where the result can still be saved (null: a call in between could overwrite it)
        public string Holder = "";    // where it was computed
    }

    void ShareResults()
    {
        foreach (var path in pack.Functions.Keys.ToList())
            if (!IsFrame(path) && !path.StartsWith($"{ns}:__math/", StringComparison.Ordinal)) ShareResults(path);
    }

    void ShareResults(string path)
    {
        var lines = pack.Functions[path];
        string prefix = $"function {ns}:__math/", compute = " run compute default integer ";
        if (lines.Count(l => l.StartsWith(prefix, StringComparison.Ordinal) || l.Contains(compute, StringComparison.Ordinal)) < 2) return;

        // equal numbers: equal values
        var value = new Dictionary<string, int>();
        var numbers = new Dictionary<(Op, int, int), int>();
        var known = new Dictionary<string, Known>();
        int next = 0, saved = 0;
        bool changed = false;
        int Of(string h) => value.TryGetValue(h, out int v) ? v : value[h] = next++;
        int Number(Op op, int a, int b) => numbers.TryGetValue((op, a, b), out int v) ? v : numbers[(op, a, b)] = next++;
        var output = new List<List<string>>();

        /// The command that copies a known result to a score instead of computing it again.
        bool Reuse(string key, string dest)
        {
            if (!known.TryGetValue(key, out var k)) return false;
            string? from = value.Where(v => v.Value == k.Value).Select(v => v.Key).FirstOrDefault(h => h == dest)
                           ?? value.Where(v => v.Value == k.Value).Select(v => v.Key).Order(StringComparer.Ordinal).FirstOrDefault();
            if (from == null)
            {
                if (k.At == null) return false;
                from = Saved + saved++;
                k.At.Add($"scoreboard players operation {from} {obj} = {k.Holder} {obj}");
                value[from] = k.Value;
            }
            if (from != dest) output.Add(new() { $"scoreboard players operation {dest} {obj} = {from} {obj}" });
            value[dest] = k.Value;
            changed = true;
            return true;
        }
        void Computed(string key, string dest, string line)
        {
            var at = new List<string> { line };
            output.Add(at);
            if (!known.TryGetValue(key, out var k)) known[key] = k = new Known { Value = next++ };
            k.At = at;
            k.Holder = dest;
            value[dest] = k.Value;
        }

        for (int i = 0; i < lines.Count; i++)
        {
            string line = lines[i];
            if (StepOf(line) is { } s)
            {
                int src = s.Src != null ? Of(s.Src) : Number(Op.Const, s.N, 0);
                if (s.Op is Op.Var or Op.Const) value[s.Dest] = src;
                else
                {
                    int left = Of(s.Dest);
                    value[s.Dest] = s.Op is Op.Add or Op.Mul && left > src ? Number(s.Op, src, left) : Number(s.Op, left, src);
                }
                output.Add(new() { line });
                continue;
            }
            if (line.StartsWith(prefix, StringComparison.Ordinal) && Pure.TryGetValue(line[prefix.Length..], out var pure))
            {
                var args = pure.In.Select(Of).ToList();
                if (line.EndsWith("mul", StringComparison.Ordinal)) args.Sort();
                string key = line + " " + string.Join(' ', args);
                var writes = Total(line).Writes;
                if (writes.All(w => w == pure.Out || SetBeforeRead(lines, i + 1, w)) && Reuse(key, pure.Out)) continue;
                foreach (var w in writes) value.Remove(w);
                Computed(key, pure.Out, line);
                continue;
            }
            int run = line.IndexOf(compute, StringComparison.Ordinal);
            if (run > 0 && line.StartsWith("execute store result score ", StringComparison.Ordinal) && FullStore(line)
                && line.IndexOf(" run ", StringComparison.Ordinal) == run && !line.Contains("random", StringComparison.Ordinal))
            {
                var refs = Refs(line);
                if (refs.Count > 0 && refs[0].Role == Role.Def && refs.Skip(1).All(r => r.Role == Role.Use && r.Holder[0] == '$')
                    && !refs.Any(r => volatiles.Contains(r.Holder)) && line.Split("minecraft:score").Length == refs.Count)
                {
                    var key = new StringBuilder();
                    int at = run;
                    foreach (var r in refs.Skip(1).OrderBy(r => r.At))
                    {
                        key.Append(line, at, r.At - at).Append(Of(r.Holder));
                        at = r.At + r.Length;
                    }
                    key.Append(line, at, line.Length - at);
                    if (!Reuse(key.ToString(), refs[0].Holder)) Computed(key.ToString(), refs[0].Holder, line);
                    continue;
                }
            }
            var e = Total(line);
            output.Add(new() { line });
            if (e.Top || line.Contains($"{ns}:__frame/", StringComparison.Ordinal))
            {
                value.Clear();
                known.Clear();
                continue;
            }
            foreach (var w in e.Writes) value.Remove(w);
            if (e.Calls.Count > 0)
            {
                // the function that is called may save results of its own under the same names
                foreach (var k in known.Values) k.At = null;
                foreach (var h in value.Keys.Where(h => h.StartsWith(Saved, StringComparison.Ordinal)).ToList()) value.Remove(h);
            }
        }
        if (changed) pack.Functions[path] = output.SelectMany(l => l).ToList();
    }

    /// Nothing after a line reads a score of the math helpers before setting it (each helper sets its own first).
    bool SetBeforeRead(List<string> lines, int from, string h)
    {
        for (int i = from; i < lines.Count; i++)
        {
            var roles = Refs(lines[i]).Where(r => r.Holder == h).ToList();
            if (roles.Count > 0) return roles.All(r => r.Role == Role.Def);
            if (lines[i].StartsWith($"function {ns}:__math/", StringComparison.Ordinal) && Pure.TryGetValue(lines[i][(lines[i].LastIndexOf('/') + 1)..], out var p) && p.In.Contains(h)) return false;
        }
        return true;
    }
}
