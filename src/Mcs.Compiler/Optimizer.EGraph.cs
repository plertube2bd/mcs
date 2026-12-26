using System.Collections.Concurrent;
using System.Text.RegularExpressions;

namespace Mcs.Compiler;

/// Arithmetic: runs of plain score commands are read as expressions over 32-bit integers, an e-graph collects the
/// equal ways to compute them, and the one that takes the fewest commands is written back.
///
/// Scores wrap around, so + - * may be reordered, factored and distributed freely. Divisions, remainders, minimum and
/// maximum are only shared, never rewritten. A run is replaced only if the result is shorter and computes the
/// same values as the original for a set of test inputs.
sealed partial class Optimizer
{
    enum Op : byte { Const, Var, Add, Sub, Mul, Div, Mod, Min, Max }

    /// dest = src (Op.Var), dest = number (Op.Const) or dest op= src. Src null: the number N.
    readonly record struct Step(Op Op, string Dest, string? Src, int N);

    static readonly Regex ConstName = new(@"^#(-?\d+)$", RegexOptions.Compiled);
    static readonly ConcurrentDictionary<string, List<Step>?> solved = new();   // the same run in several versions or functions
    const string Scratch = "$__e#t";

    void Arithmetic()
    {
        var needed = new SortedSet<int>();
        foreach (var path in pack.Functions.Keys.ToList())
        {
            if (IsFrame(path) || path == $"{ns}:__load") continue;
            var lines = pack.Functions[path];
            List<string>? result = null;
            for (int i = 0; i < lines.Count;)
            {
                int end = i;
                var steps = new List<Step>();
                while (end < lines.Count && StepOf(lines[end]) is { } s) { steps.Add(s); end++; }
                if (steps.Count >= 3 && Shorter(steps, DeadAfter(lines, path, i, end)) is { } better)
                {
                    result ??= lines.Take(i).ToList();
                    result.AddRange(better.Select(s => LineOf(s, needed)));
                }
                else result?.AddRange(lines.Skip(i).Take(end - i));
                if (end < lines.Count) result?.Add(lines[end]);
                i = end + 1;
            }
            if (result != null) pack.Functions[path] = result;
        }
        if (needed.Count == 0) return;
        var load = pack.Functions[$"{ns}:__load"];
        var add = needed.Select(c => $"scoreboard players set #{c} {obj} {c}").Where(l => !load.Contains(l)).ToList();
        if (add.Count > 0) pack.Functions[$"{ns}:__load"] = load.Take(1).Concat(add).Concat(load.Skip(1)).ToList();
    }

    Step? StepOf(string line)
    {
        if (!line.StartsWith("scoreboard players ", StringComparison.Ordinal)) return null;
        bool Plain(string h) => h[0] == '$' && !volatiles.Contains(h);   // always has a value; nothing else changes it
        var m = operation.Match(line);
        if (m.Success)
        {
            string d = m.Groups[1].Value, s = m.Groups[3].Value;
            Op? op = m.Groups[2].Value switch { "=" => Op.Var, "+=" => Op.Add, "-=" => Op.Sub, "*=" => Op.Mul, "/=" => Op.Div, "%=" => Op.Mod, "<" => Op.Min, ">" => Op.Max, _ => null };
            if (op == null || !Plain(d)) return null;
            if (ConstName.Match(s) is { Success: true } c && int.TryParse(c.Groups[1].Value, out int k)) return new Step(op == Op.Var ? Op.Const : op.Value, d, null, k);
            return Plain(s) ? new Step(op.Value, d, s, 0) : null;
        }
        var parts = line.Split(' ');
        if (parts.Length != 6 || parts[4] != obj || !int.TryParse(parts[5], out int n) || !players.IsMatch(line) || !Plain(parts[3])) return null;
        return parts[2] switch { "set" => new Step(Op.Const, parts[3], null, n), "add" => new Step(Op.Add, parts[3], null, n), "remove" => new Step(Op.Sub, parts[3], null, n), _ => null };
    }

    string LineOf(Step s, ISet<int> needed)
    {
        if (s.Op == Op.Const) return $"scoreboard players set {s.Dest} {obj} {s.N}";
        if (s.Src == null && s.Op is Op.Add or Op.Sub && s.N != int.MinValue)
            return $"scoreboard players {((s.Op == Op.Add) == (s.N >= 0) ? "add" : "remove")} {s.Dest} {obj} {Math.Abs(s.N)}";
        if (s.Src == null) needed.Add(s.N);
        string op = s.Op switch { Op.Var => "=", Op.Add => "+=", Op.Sub => "-=", Op.Mul => "*=", Op.Div => "/=", Op.Mod => "%=", Op.Min => "<", _ => ">" };
        return $"scoreboard players operation {s.Dest} {obj} {op} {s.Src ?? "#" + s.N} {obj}";
    }

    /// Temporaries whose value nothing reads after lines[start, end).
    HashSet<string> DeadAfter(List<string> lines, string path, int start, int end)
    {
        var dead = new HashSet<string>();
        foreach (var t in lines.Skip(start).Take(end - start).SelectMany(Refs).Select(r => r.Holder).Where(h => Private(h, path)).Distinct())
        {
            bool SetFirst(int from)
            {
                int at = lines.FindIndex(from, l => Mentions(l, t));
                return at < 0 || Refs(lines[at]).Where(r => r.Holder == t).All(r => r.Role == Role.Def);
            }
            if (SetFirst(0) && SetFirst(end)) dead.Add(t);
        }
        foreach (var h in lines.Skip(start).Take(end - start).SelectMany(Refs).Select(r => r.Holder).Where(h => h.StartsWith("$__m.", StringComparison.Ordinal)).Distinct())
            for (int i = end; i <= lines.Count; i++)
            {
                if (i == lines.Count)
                {
                    // the end of a method: only its own branches and loops pass values on in these scores
                    if (!path.Contains("/_", StringComparison.Ordinal) && !path.Contains(":__", StringComparison.Ordinal)) dead.Add(h);
                    break;
                }
                if (Refs(lines[i]).Where(r => r.Holder == h).ToList() is { Count: > 0 } refs)
                {
                    if (refs.All(r => r.Role == Role.Def)) dead.Add(h);
                    break;
                }
                var e = Total(lines[i]);
                if (e.Top || e.Returns || e.Reads.Contains(h)) break;
            }
        return dead;
    }

    static List<Step>? Shorter(List<Step> steps, HashSet<string> dead)
    {
        string key = string.Join('\n', steps) + "\n" + string.Join(' ', dead.Order(StringComparer.Ordinal));
        return solved.GetOrAdd(key, _ =>
        {
            // very long runs (unrolled loops) are split: the search is not linear
            const int Window = 48;
            if (steps.Count <= Window) return Solve(steps, dead);
            var all = new List<Step>();
            for (int i = 0; i < steps.Count; i += Window)
            {
                var part = steps.GetRange(i, Math.Min(Window, steps.Count - i));
                var later = steps.Skip(i + Window).ToList();
                bool Unread(string t)
                {
                    foreach (var s in later)
                    {
                        if (s.Src == t || s.Dest == t && s.Op is not (Op.Var or Op.Const)) return false;
                        if (s.Dest == t) return true;
                    }
                    return dead.Contains(t);
                }
                all.AddRange(Solve(part, part.Select(s => s.Dest).Where(Unread).ToHashSet()) ?? part);
            }
            return all.Count < steps.Count ? all : null;
        });
    }

    static List<Step>? Solve(List<Step> steps, HashSet<string> dead)
    {
        var graph = new EGraph();
        var value = new Dictionary<string, int>();
        var original = new List<(int Class, ENode Node)>();
        int Read(string h) => value.TryGetValue(h, out int c) ? c : value[h] = graph.Var(h);
        foreach (var s in steps)
        {
            int src = s.Src != null ? Read(s.Src) : graph.Const(s.N);
            if (s.Op is Op.Var or Op.Const) { value[s.Dest] = src; continue; }
            int left = Read(s.Dest);
            int made = graph.Make(s.Op, left, src);
            original.Add((made, EGraph.Normal(s.Op, left, src)));
            value[s.Dest] = made;
        }
        graph.Saturate();
        var outputs = steps.Select(s => s.Dest).Where(d => !dead.Contains(d)).Reverse().Distinct().Reverse()
            .Select(d => (Holder: d, Class: graph.Find(value[d]))).Where(o => o.Class != graph.Find(graph.Var(o.Holder))).ToList();
        var best = new Extractor(graph, outputs, dead).Best(original);
        return best != null && best.Count < steps.Count && SameResult(steps, best, dead) ? best : null;
    }

    // ================================================================ checking a replacement
    static bool SameResult(List<Step> before, List<Step> after, HashSet<string> dead)
    {
        var names = before.Concat(after).SelectMany(s => new[] { s.Dest, s.Src }).OfType<string>().Distinct().ToList();
        var random = new Random(12345);
        int[] edge = { 0, 1, -1, 2, -2, 3, 7, -7, 1000, 46341, 65536, int.MaxValue, int.MinValue };
        for (int round = 0; round < 64; round++)
        {
            var a = names.ToDictionary(n => n, _ => round % 3 == 0 ? edge[random.Next(edge.Length)] : round % 3 == 1 ? random.Next(-50, 50) : (int)random.NextInt64(int.MinValue, 1L + int.MaxValue));
            var b = new Dictionary<string, int>(a);
            Execute(before, a);
            Execute(after, b);
            if (names.Any(n => a[n] != b[n] && !dead.Contains(n) && !n.StartsWith(Scratch, StringComparison.Ordinal))) return false;
        }
        return true;
    }

    static void Execute(List<Step> steps, Dictionary<string, int> scores)
    {
        foreach (var s in steps)
        {
            int y = s.Src != null ? scores[s.Src] : s.N;
            scores[s.Dest] = s.Op is Op.Var or Op.Const ? y : Apply(s.Op, scores[s.Dest], y);
        }
    }

    /// What the game does, including division by zero (the score stays as it is).
    static int Apply(Op op, int x, int y)
    {
        unchecked
        {
            return op switch
            {
                Op.Add => x + y, Op.Sub => x - y, Op.Mul => x * y, Op.Min => Math.Min(x, y), Op.Max => Math.Max(x, y),
                Op.Div => y == 0 ? x : (int)(((long)x - (((long)x % y + y) % y)) / y),
                _ => y == 0 ? x : (int)(((long)x % y + y) % y),
            };
        }
    }

    // ================================================================ the e-graph
    /// Var: A is the variable; Const: A is the value; otherwise A and B are classes.
    readonly record struct ENode(Op Op, int A, int B);

    sealed class EGraph
    {
        const int MaxNodes = 1500, MaxRounds = 8;
        readonly List<int> parent = new();
        readonly List<List<ENode>> nodes = new();
        readonly List<int?> constant = new();
        readonly List<string> vars = new();
        readonly Dictionary<ENode, int> index = new();
        int count;

        public IReadOnlyList<ENode> Nodes(int c) => nodes[Find(c)];
        public int? ConstantOf(int c) => constant[Find(c)];
        public string VarName(ENode n) => vars[n.A];
        public int Classes => parent.Count;

        public int Find(int c)
        {
            while (parent[c] != c) c = parent[c] = parent[parent[c]];
            return c;
        }

        public static ENode Normal(Op op, int a, int b) => op is Op.Add or Op.Mul or Op.Min or Op.Max && a > b ? new(op, b, a) : new(op, a, b);
        public ENode Canonical(ENode n) => n.Op is Op.Const or Op.Var ? n : Normal(n.Op, Find(n.A), Find(n.B));

        int Insert(ENode n)
        {
            if (index.TryGetValue(n, out int c)) return Find(c);
            c = parent.Count;
            parent.Add(c);
            nodes.Add(new() { n });
            constant.Add(n.Op == Op.Const ? n.A : null);
            index[n] = c;
            count++;
            return c;
        }

        public int Const(int value) => Insert(new(Op.Const, value, 0));

        public int Var(string name)
        {
            int i = vars.IndexOf(name);
            if (i < 0) { i = vars.Count; vars.Add(name); }
            return Insert(new(Op.Var, i, 0));
        }

        public int Make(Op op, int a, int b)
        {
            a = Find(a);
            b = Find(b);
            int? x = constant[a], y = constant[b];
            if (x != null && y != null) return Const(Apply(op, x.Value, y.Value));
            switch (op)
            {
                case Op.Add when x == 0: return b;
                case Op.Add or Op.Sub when y == 0: return a;
                case Op.Sub when a == b: return Const(0);
                case Op.Mul when x == 1: return b;
                case Op.Mul or Op.Div when y == 1: return a;
                case Op.Mul when x == 0 || y == 0: return Const(0);
                case Op.Min or Op.Max when a == b: return a;
            }
            return Insert(Normal(op, a, b));
        }

        bool Union(int a, int b)
        {
            a = Find(a);
            b = Find(b);
            if (a == b) return false;
            if (a > b) (a, b) = (b, a);
            parent[b] = a;
            nodes[a].AddRange(nodes[b]);
            nodes[b] = new();
            constant[a] ??= constant[b];
            return true;
        }

        /// Equal nodes in different classes make those classes equal, until nothing changes.
        void Rebuild()
        {
            for (bool changed = true; changed;)
            {
                changed = false;
                index.Clear();
                count = 0;
                for (int c = 0; c < parent.Count; c++)
                {
                    if (parent[c] != c) continue;
                    nodes[c] = nodes[c].Select(Canonical).Distinct().ToList();
                    foreach (var n in nodes[c])
                    {
                        count++;
                        if (!index.TryAdd(n, c)) changed |= Union(index[n], c);
                        if (Find(c) != c) break;
                        if (constant[c] == null && n.Op is not (Op.Const or Op.Var) && constant[Find(n.A)] is { } x && constant[Find(n.B)] is { } y)
                        {
                            constant[c] = Apply(n.Op, x, y);
                            nodes[c].Add(new(Op.Const, constant[c]!.Value, 0));
                            changed = true;
                            break;
                        }
                    }
                }
            }
        }

        public void Saturate()
        {
            Rebuild();
            for (int round = 0; round < MaxRounds && count < MaxNodes; round++)
            {
                int before = count, classes = parent.Count;
                bool merged = false;
                for (int c = 0; c < classes && count < MaxNodes; c++)
                {
                    if (parent[c] != c || constant[c] != null) continue;
                    foreach (var n in nodes[c].ToList())
                        foreach (int equal in Rewrites(n).ToList())
                            merged |= Union(c, equal);
                }
                Rebuild();
                if (!merged && count == before) break;
            }
        }

        IEnumerable<int> Rewrites(ENode node)
        {
            var n = Canonical(node);
            if (n.Op == Op.Sub) { yield return Make(Op.Add, n.A, Make(Op.Mul, Const(-1), n.B)); yield break; }
            if (n.Op is not (Op.Add or Op.Mul)) yield break;
            foreach (var (p, q) in n.A == n.B ? new[] { (n.A, n.B) } : new[] { (n.A, n.B), (n.B, n.A) })
            {
                foreach (var l in Nodes(p).ToList())
                {
                    // (x + y) + q = x + (y + q)
                    if (l.Op == n.Op)
                    {
                        yield return Make(n.Op, l.A, Make(n.Op, l.B, q));
                        yield return Make(n.Op, l.B, Make(n.Op, l.A, q));
                    }
                    // (x + y) * q = x * q + y * q
                    if (n.Op == Op.Mul && l.Op == Op.Add) yield return Make(Op.Add, Make(Op.Mul, l.A, q), Make(Op.Mul, l.B, q));
                    if (n.Op == Op.Mul && l.Op == Op.Sub) yield return Make(Op.Sub, Make(Op.Mul, l.A, q), Make(Op.Mul, l.B, q));
                    if (n.Op != Op.Add || l.Op != Op.Mul) continue;
                    foreach (var (x, y) in new[] { (Find(l.A), Find(l.B)), (Find(l.B), Find(l.A)) })
                    {
                        // x * y + x = x * (y + 1)
                        if (x == Find(q)) yield return Make(Op.Mul, x, Make(Op.Add, y, Const(1)));
                        // x * y + x * z = x * (y + z)
                        foreach (var r in Nodes(q).ToList())
                            if (r.Op == Op.Mul)
                            {
                                if (Find(r.A) == x) yield return Make(Op.Mul, x, Make(Op.Add, y, r.B));
                                if (Find(r.B) == x) yield return Make(Op.Mul, x, Make(Op.Add, y, r.A));
                            }
                        // q + -k * y = q - k * y
                        if (constant[x] is < 0 and > int.MinValue and { } k) yield return Make(Op.Sub, q, Make(Op.Mul, Const(-k), y));
                    }
                }
            }
            if (n.Op == Op.Add && n.A == n.B) yield return Make(Op.Mul, Const(2), n.A);
            if (n.Op == Op.Mul && constant[Find(n.A)] == 2) yield return Make(Op.Add, n.B, n.B);
            if (n.Op == Op.Mul && constant[Find(n.B)] == 2) yield return Make(Op.Add, n.A, n.A);
        }
    }

    // ================================================================ choosing the cheapest form
    /// The cost of a choice (one node per class) is the number of commands it is written with, shared values and
    /// registers included, so choices are compared by writing them out.
    sealed class Extractor
    {
        const int MaxTries = 1500;
        readonly EGraph graph;
        readonly List<(string Holder, int Class)> outputs;
        readonly List<string> spare;
        readonly List<int[]> orders;
        readonly ENode?[] simplest;   // the smallest tree of each class
        int tries;

        public Extractor(EGraph graph, List<(string Holder, int Class)> outputs, HashSet<string> dead)
        {
            this.graph = graph;
            this.outputs = outputs;
            spare = dead.Order(StringComparer.Ordinal).ToList();
            var first = Enumerable.Range(0, outputs.Count).ToArray();
            orders = outputs.Count == 3
                ? new() { first, new[] { 0, 2, 1 }, new[] { 1, 0, 2 }, new[] { 1, 2, 0 }, new[] { 2, 0, 1 }, new[] { 2, 1, 0 } }
                : outputs.Count > 1 ? new() { first, first.Reverse().ToArray() } : new() { first };
            simplest = Trees();
        }

        static bool IsLeaf(ENode n) => n.Op is Op.Const or Op.Var;

        ENode?[] Trees()
        {
            var cost = new int[graph.Classes];
            var pick = new ENode?[graph.Classes];
            Array.Fill(cost, int.MaxValue / 4);
            for (bool changed = true; changed;)
            {
                changed = false;
                for (int c = 0; c < cost.Length; c++)
                {
                    if (graph.Find(c) != c) continue;
                    foreach (var n in graph.Nodes(c))
                    {
                        int price = 0;
                        if (!IsLeaf(n))
                        {
                            int a = cost[graph.Find(n.A)], b = cost[graph.Find(n.B)];
                            price = a + b + 1 + (a == 0 && b == 0 ? 1 : 0);
                        }
                        if (price >= cost[c]) continue;
                        cost[c] = price;
                        pick[c] = n;
                        changed = true;
                    }
                }
            }
            return pick;
        }

        public List<Step>? Best(List<(int Class, ENode Node)> original)
        {
            // from the expressions as they were written, and from the smallest trees
            var written = (ENode?[])simplest.Clone();
            foreach (var (c, n) in original.AsEnumerable().Reverse())
                if (graph.ConstantOf(c) == null && !graph.Nodes(c).Any(IsLeaf)) written[graph.Find(c)] = graph.Canonical(n);
            var a = Improve(written);
            tries = 0;
            var b = Improve((ENode?[])simplest.Clone());
            return a == null || b != null && b.Count < a.Count ? b : a;
        }

        List<Step>? Improve(ENode?[] choice)
        {
            var best = Write(choice);
            for (bool better = true; better && tries < MaxTries;)
            {
                better = false;
                foreach (int c in Reachable(choice))
                {
                    var was = choice[c];
                    var kept = was;
                    foreach (var n in graph.Nodes(c))
                    {
                        if (n == kept || tries >= MaxTries) continue;
                        choice[c] = n;
                        var now = Write(choice);
                        if (now == null || best != null && now.Count >= best.Count) continue;
                        best = now;
                        kept = n;
                        better = true;
                    }
                    choice[c] = kept;
                }
            }
            return best;
        }

        List<int> Reachable(ENode?[] choice)
        {
            var seen = new HashSet<int>();
            var list = new List<int>();
            var todo = new Stack<int>(outputs.Select(o => o.Class));
            while (todo.TryPop(out int c))
            {
                if (!seen.Add(c)) continue;
                list.Add(c);
                if (choice[c] is not { } n || IsLeaf(n)) continue;
                todo.Push(graph.Find(n.A));
                todo.Push(graph.Find(n.B));
            }
            return list;
        }

        /// The commands for a choice, or null if it is circular.
        List<Step>? Write(ENode?[] choice)
        {
            tries++;
            var depth = new Dictionary<int, int>();
            var uses = new Dictionary<int, int>();
            foreach (var (_, c) in outputs)
            {
                if (Measure(c, choice, depth, uses) < 0) return null;
                uses[c]++;
            }
            List<Step>? best = null;
            foreach (var order in orders)
            {
                for (int style = 0; style < (outputs.Count > 1 ? 2 : 1); style++)
                {
                    var steps = new Writer(this, choice, depth, uses).Run(order, style == 1);
                    if (best == null || steps.Count < best.Count) best = steps;
                }
            }
            return best;
        }

        /// Depth of the expression (-1: it contains itself); counts how often each class is used.
        int Measure(int c, ENode?[] choice, Dictionary<int, int> depth, Dictionary<int, int> uses)
        {
            if (depth.TryGetValue(c, out int d)) return d;
            depth[c] = -1;
            uses[c] = 0;
            var n = choice[c]!.Value;
            if (IsLeaf(n)) return depth[c] = 0;
            int a = graph.Find(n.A), b = graph.Find(n.B);
            int x = Measure(a, choice, depth, uses), y = x < 0 ? -1 : Measure(b, choice, depth, uses);
            if (x < 0 || y < 0) return -1;
            uses[a]++;
            uses[b]++;
            return depth[c] = Math.Max(x, y) + 1;
        }

        sealed class Writer
        {
            readonly Extractor x;
            readonly ENode?[] choice;
            readonly Dictionary<int, int> depth, left;          // left: uses that are still to come
            readonly Dictionary<string, int> content = new();   // score → the class it holds
            readonly HashSet<string> open;                      // scores that may be overwritten
            readonly List<Step> steps = new();
            int extra;

            public Writer(Extractor x, ENode?[] choice, Dictionary<int, int> depth, Dictionary<int, int> uses)
            {
                this.x = x;
                this.choice = choice;
                this.depth = depth;
                left = new(uses);
                open = x.outputs.Select(o => o.Holder).Concat(x.spare).ToHashSet();
                foreach (int c in depth.Keys)
                    foreach (var n in x.graph.Nodes(c))
                        if (n.Op == Op.Var) content[x.graph.VarName(n)] = c;
            }

            int[] pending = Array.Empty<int>();                 // outputs that shared values may be computed in

            public List<Step> Run(int[] order, bool inOutputs)
            {
                if (inOutputs) pending = order.Reverse().ToArray();
                foreach (int i in order)
                {
                    var (holder, c) = x.outputs[i];
                    if (x.graph.ConstantOf(c) is { } k)
                    {
                        Vacate(holder);
                        steps.Add(new(Op.Const, holder, null, k));
                    }
                    else
                    {
                        string at = Compute(c, holder);
                        if (at != holder)
                        {
                            Vacate(holder);
                            steps.Add(new(Op.Var, holder, at, 0));
                        }
                    }
                    content[holder] = c;
                    left[c]--;
                    open.Remove(holder);
                }
                return steps;
            }

            string? Where(int c, string? except = null)
            {
                foreach (var (h, held) in content) if (held == c && h != except) return h;
                return null;
            }

            /// Whether a score may be overwritten, once 'done' uses of its value are over.
            bool Free(string h, int done = 0) =>
                open.Contains(h) && (!content.TryGetValue(h, out int c) || left[c] - done <= 0 || Where(c, h) != null);

            string Spare()
            {
                foreach (int i in pending) if (Free(x.outputs[i].Holder)) return x.outputs[i].Holder;
                foreach (var h in x.spare) if (Free(h)) return h;
                for (int i = 0; i < extra; i++) if (Free(Scratch + i)) return Scratch + i;
                open.Add(Scratch + extra);
                return Scratch + extra++;
            }

            /// Moves a value that is still needed out of the way.
            void Vacate(string h)
            {
                if (Free(h)) return;
                string to = Spare();
                steps.Add(new(Op.Var, to, h, 0));
                content[to] = content[h];
            }

            string Compute(int c, string? hint)
            {
                if (Where(c) is { } at) return at;
                var n = choice[c]!.Value;
                int a = x.graph.Find(n.A), b = x.graph.Find(n.B);
                bool swap = n.Op is Op.Add or Op.Mul or Op.Min or Op.Max && a != b;
                bool Ready(int k) => x.graph.ConstantOf(k) != null || Where(k) != null;
                // start from a value that ends here, or that is already in the right place
                int Rank(int k) => x.graph.ConstantOf(k) != null ? 0 : !Ready(k) ? (left[k] == 1 ? 4 : 1)
                    : hint != null && content.TryGetValue(hint, out int held) && held == k && Free(hint, 1) ? 5 : Free(Where(k)!, 1) ? 3 : 1;
                if (swap && Rank(b) > Rank(a)) (a, b) = (b, a);
                // the deeper operand first; a value that ends here is computed where the result goes
                string? place = left[a] == 1 ? hint : null;
                if (!Ready(b) && (Ready(a) || depth[b] > depth[a])) { Compute(b, null); if (!Ready(a)) Compute(a, place); }
                else
                {
                    if (!Ready(a)) Compute(a, place);
                    if (!Ready(b)) Compute(b, null);
                }
                int? ka = x.graph.ConstantOf(a), kb = x.graph.ConstantOf(b);
                string? src = kb != null ? null : Where(b);
                string dest;
                string? from = ka != null ? null : Where(a);
                int same = a == b ? 2 : 1;
                if (from != null && hint != null && content.TryGetValue(hint, out int there) && there == a) from = hint;
                if (from != null && Free(from, same) && (from != src || a == b)) dest = from;
                else
                {
                    dest = hint != null && hint != src && Free(hint) ? hint : Spare();
                    steps.Add(ka != null ? new(Op.Const, dest, null, ka.Value) : new(Op.Var, dest, from, 0));
                    if (a == b) src = from;
                }
                steps.Add(new(n.Op, dest, src, kb ?? 0));
                left[a]--;
                left[b]--;
                content[dest] = c;
                return dest;
            }
        }
    }
}
