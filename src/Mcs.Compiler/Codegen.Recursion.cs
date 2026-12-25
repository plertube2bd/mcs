using System.Text.RegularExpressions;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Mcs.Compiler;

/// Recursion. Every method keeps its locals, parameters and temporaries in fixed scores ($f.x, $f#t0, …), so a
/// call that can come back into the caller (a cycle in the call graph) would overwrite them. For those calls
/// only, the values still needed after the call are pushed onto a storage stack before it and popped after it.
/// Each call site gets its own pair (language 2.0; 1.x saved the whole frame at every site):
///   function <ns>:__frame/f/save<k>       (append {} to <ns>:mcs stack, copy the live scores into it)
///   function <ns>:f
///   function <ns>:__frame/f/restore<k>    (copy them back, remove the entry)
/// What is live is known only after the method has been generated: FinishFrames runs a liveness analysis over the
/// method's final lines (ComputeLive), fills in the pairs and, with optimization on, splices them into the caller.
/// A frame also holds every storage value of the method (NString / NArray locals and temporaries). The return
/// value is never part of it. With -O0 every site saves every score of the method.
public sealed partial class Codegen
{
    readonly Dictionary<IMethodSymbol, int> sccOf = new(SymbolEqualityComparer.Default);
    readonly HashSet<IMethodSymbol> recursive = new(SymbolEqualityComparer.Default);

    /// Call graph (calls through [Inline] methods count as calls from the method they are inlined into),
    /// then strongly connected components (Tarjan): a method is recursive if it is in a cycle.
    void FindRecursion()
    {
        var edges = new Dictionary<IMethodSymbol, HashSet<IMethodSymbol>>(SymbolEqualityComparer.Default);
        foreach (var (sym, decl) in fns.Values.Select(f => (f.Sym, f.Decl)).Concat(arrayFns.Select(f => (f.Key, f.Value))))
        {
            var targets = new HashSet<IMethodSymbol>(SymbolEqualityComparer.Default);
            CollectCalls(decl, comp.GetSemanticModel(decl.SyntaxTree), targets, new(SymbolEqualityComparer.Default));
            edges[sym] = targets;
        }

        int index = 0, comps = 0;
        var idx = new Dictionary<IMethodSymbol, int>(SymbolEqualityComparer.Default);
        var low = new Dictionary<IMethodSymbol, int>(SymbolEqualityComparer.Default);
        var stack = new Stack<IMethodSymbol>();
        var onStack = new HashSet<IMethodSymbol>(SymbolEqualityComparer.Default);
        void Visit(IMethodSymbol v)
        {
            idx[v] = low[v] = index++;
            stack.Push(v); onStack.Add(v);
            foreach (var w in edges[v])
            {
                if (!idx.ContainsKey(w)) { Visit(w); low[v] = Math.Min(low[v], low[w]); }
                else if (onStack.Contains(w)) low[v] = Math.Min(low[v], idx[w]);
            }
            if (low[v] != idx[v]) return;
            var members = new List<IMethodSymbol>();
            IMethodSymbol x;
            do { x = stack.Pop(); onStack.Remove(x); sccOf[x] = comps; members.Add(x); } while (!SymbolEqualityComparer.Default.Equals(x, v));
            if (members.Count > 1 || edges[v].Contains(v)) recursive.UnionWith(members);
            comps++;
        }
        foreach (var f in edges.Keys) if (!idx.ContainsKey(f)) Visit(f);
    }

    void CollectCalls(SyntaxNode body, SemanticModel model, HashSet<IMethodSymbol> into, HashSet<IMethodSymbol> inlined)
    {
        foreach (var inv in body.DescendantNodes().OfType<InvocationExpressionSyntax>())
        {
            if (model.GetSymbolInfo(inv).Symbol is not IMethodSymbol m) continue;
            var def = m.OriginalDefinition;
            if (fns.ContainsKey(def) || arrayFns.ContainsKey(def)) into.Add(def);
            else if (HasAttr(def, "InlineAttribute") && inlined.Add(def)
                     && def.DeclaringSyntaxReferences.FirstOrDefault()?.GetSyntax() is MethodDeclarationSyntax md)
                CollectCalls(md, comp.GetSemanticModel(md.SyntaxTree), into, inlined);
        }
    }

    /// A call from the current method that can re-enter it.
    bool IsRecursiveCall(IMethodSymbol callee) =>
        recursive.Contains(cur.Info.Sym) && sccOf.TryGetValue(callee, out var c) && sccOf[cur.Info.Sym] == c;

    readonly HashSet<FnInfo> framed = new();

    /// Marker for the save (or restore) of one recursive call site of the current method; FinishFrames fills it in.
    string FrameFn(string op, int site)
    {
        framed.Add(cur.Info);
        return $"{ns}:__frame/{cur.Info.Prefix.Replace('.', '/')}/{op}{site}";
    }

    /// Storage values of a method: v.<prefix>.<local> and the temporaries v.<prefix>_s0 / _cmp / _w / _it0
    /// (StoragePathOf). Lines of the shared macro functions it calls are searched too.
    SortedSet<string> StorageLocals(FnInfo info)
    {
        var rx = new Regex(@"(?<![\w.])v\." + Regex.Escape(info.Prefix) + @"(?:\.|_(?=(?:s\d+|cmp|w|it\d+)(?![^\s.\[\]{}"",:])))[^\s.\[\]{}"",:]+");
        var macro = new Regex(Regex.Escape($"function {ns}:__macro/") + @"\S+");
        var paths = new SortedSet<string>(StringComparer.Ordinal);
        foreach (var (path, lines) in pack.Functions.ToList())
        {
            if (path != info.Path && !path.StartsWith(info.Path + "/")) continue;
            foreach (var l in lines)
            {
                foreach (Match m in rx.Matches(l)) paths.Add(m.Value);
                foreach (Match call in macro.Matches(l))
                    if (pack.Functions.TryGetValue(call.Value["function ".Length..], out var body))
                        foreach (var bl in body)
                            foreach (Match m in rx.Matches(bl)) paths.Add(m.Value);
            }
        }
        return paths;
    }

    static readonly Regex TokenRx = new(@"(?<![\w$])\$[\w.#]+(?:\[\d+\][\w.#]*)*", RegexOptions.Compiled)   /* with the index of an array element */;

    /// Every recursive call site gets its own save / restore pair that holds only what is still read after the call
    /// (liveness over the method's functions; see ComputeLive). With optimization on, a pair whose marker line stands
    /// alone is spliced into the caller; -O0 keeps the whole frame (every score of the method) at every site.
    void FinishFrames(List<string> load)
    {
        foreach (var info in framed)
        {
            var rx = new Regex(@"(?<![^\s])(\$" + Regex.Escape(info.Prefix) + @"[.#]\S*) " + Regex.Escape(Obj) + @"(?!\S)");
            var own = new Regex(@"(?<![\w$])\$" + Regex.Escape(info.Prefix) + @"[.#][\w.#]*(?:\[\d+\][\w.#]*)*");
            var members = pack.Functions.Keys.Where(p => p == info.Path || p.StartsWith(info.Path + "/")).ToList();
            var holders = new SortedSet<string>(StringComparer.Ordinal);
            foreach (var p in members)
                foreach (var l in pack.Functions[p])
                {
                    foreach (Match m in rx.Matches(l)) holders.Add(m.Groups[1].Value);
                    foreach (Match m in own.Matches(l)) holders.Add(m.Value);
                }
            holders.Remove($"${info.Prefix}#ret");
            string dir = $"{ns}:__frame/{info.Prefix.Replace('.', '/')}";
            var siteRx = new Regex(Regex.Escape(dir) + @"/(save|restore)(\d+)(?!\d)");
            var sites = new SortedSet<int>();
            foreach (var lines in pack.Functions.Values)
                foreach (var l in lines)
                    foreach (Match m in siteRx.Matches(l)) sites.Add(int.Parse(m.Groups[2].Value));

            var storage = StorageLocals(info).ToList();
            // entity variables are tags: parameters and locals, looked-up entities (r0), foreach variables (e0), this
            var tagRx = new Regex($@"mcs\.{Regex.Escape(ns)}\.(?:[re]\d+|this\.{Regex.Escape(info.Prefix)}|{Regex.Escape(info.Prefix)}\.\w+)(?![\w.])");
            var tags = new SortedSet<string>(members.SelectMany(p => pack.Functions[p]).SelectMany(l => tagRx.Matches(l)).Select(m => m.Value), StringComparer.Ordinal);
            var liveAll = opts.Optimize || tags.Count > 0 ? ComputeLive(info, members, holders, own, siteRx, tagRx, tags) : null;
            var live = opts.Optimize ? liveAll : null;
            // a parameter that every recursive call passes on unchanged needs no saving
            var cycle = framed.Where(f => sccOf.TryGetValue(f.Sym, out var a) && sccOf.TryGetValue(info.Sym, out var b) && a == b)
                .SelectMany(f => pack.Functions.Where(x => x.Key == f.Path || x.Key.StartsWith(f.Path + "/"))).SelectMany(x => x.Value).ToList();
            bool Changes(string tag) => cycle.Any(l => l.EndsWith($" add {tag}") || l.EndsWith($" remove {tag}"));
            var inlineAt = new Dictionary<string, List<string>>();   // marker line → commands
            foreach (int k in sites)
            {
                var frame = live != null && live.TryGetValue(k, out var lv) ? lv.Where(h => !tags.Contains(h)).ToList() : holders.ToList();
                var tagFrame = liveAll != null && liveAll.TryGetValue(k, out var lt) ? lt.Where(tags.Contains).Where(Changes).ToList() : new();
                var save = new List<string>();
                var restore = new List<string>();
                if (frame.Count > 0 || storage.Count > 0 || tagFrame.Count > 0)
                {
                    save.Add($"data modify storage {Storage} stack append value {{}}");
                    for (int j = 0; j < frame.Count; j++)
                    {
                        save.Add($"execute store result storage {Storage} stack[-1].k{j} int 1 run scoreboard players get {frame[j]} {Obj}");
                        restore.Add($"execute store result score {frame[j]} {Obj} run data get storage {Storage} stack[-1].k{j}");
                    }
                    int s = 0;
                    foreach (var p in storage)
                    {
                        // a value that does not exist yet at the call must not exist after it either
                        save.Add($"execute if data storage {Storage} {p} run data modify storage {Storage} stack[-1].s{s} set from storage {Storage} {p}");
                        restore.Add($"data remove storage {Storage} {p}");
                        restore.Add($"execute if data storage {Storage} stack[-1].s{s} run data modify storage {Storage} {p} set from storage {Storage} stack[-1].s{s}");
                        s++;
                    }
                    for (int j = 0; j < tagFrame.Count; j++)
                    {
                        string tag = tagFrame[j], id = H("#cap.id"), put = $"{dir}/t{k}_{j}s", get = $"{dir}/t{k}_{j}r";
                        bool player = members.Any(p => pack.Functions[p].Any(l => l.Contains($"@a[tag={tag}") || l == $"tag @a remove {tag}"));
                        string who = player ? "@a" : "@e";
                        objectives[CapIdObj] = ("dummy", null, null);
                        pack.Functions[put] = new()
                        {
                            $"execute unless score @s {CapIdObj} matches 1.. run function {NewCapId()}",
                            $"data modify storage {Storage} stack[-1].t{j} append value 0",
                            $"execute store result storage {Storage} stack[-1].t{j}[-1] int 1 run scoreboard players get @s {CapIdObj}",
                        };
                        pack.Functions[get] = new()
                        {
                            $"execute store result score {id} run data get storage {Storage} stack[-1].t{j}[0]",
                            $"execute as {who} if score @s {CapIdObj} = {id} run tag @s add {tag}",
                            $"data remove storage {Storage} stack[-1].t{j}[0]",
                            $"execute if data storage {Storage} stack[-1].t{j}[0] run function {get}",
                        };
                        save.Add($"execute as {who}[tag={tag}] run function {put}");
                        restore.Add(ClearTag(tag, player));
                        restore.Add($"execute if data storage {Storage} stack[-1].t{j}[0] run function {get}");
                    }
                    restore.Add($"data remove storage {Storage} stack[-1]");
                }
                // every saved score exists from load on, so saving never reads an unset score
                foreach (var h in frame) load.Add($"scoreboard players add {h} {Obj} 0");
                pack.Functions[$"{dir}/save{k}"] = save;
                pack.Functions[$"{dir}/restore{k}"] = restore;
                if (opts.Optimize)
                {
                    inlineAt[$"function {dir}/save{k}"] = save;
                    inlineAt[$"function {dir}/restore{k}"] = restore;
                }
            }
            if (!opts.Optimize) continue;
            foreach (var p in pack.Functions.Keys.ToList())
            {
                var lines = pack.Functions[p];
                if (!lines.Any(inlineAt.ContainsKey)) continue;
                var outLines = new List<string>(lines.Count);
                foreach (var l in lines)
                    if (inlineAt.TryGetValue(l, out var repl)) outLines.AddRange(repl); else outLines.Add(l);
                pack.Functions[p] = outLines;
            }
            // drop the functions nothing calls any more
            foreach (int k in sites)
                foreach (var op in new[] { "save", "restore" })
                {
                    string path = $"{dir}/{op}{k}";
                    if (!pack.Functions.Any(kv => kv.Key != path && kv.Value.Any(l => l.Contains(path)))) pack.Functions.Remove(path);
                }
        }
    }

    /// Per call site: the scores of the method that something still reads after the call returns.
    /// Backward liveness over every function of the method (control flow: fall-through, 'function' calls with their
    /// returns, return commands). The recursive call itself changes nothing, the restore puts the values back.
    /// A score that anything outside the method mentions, or any method that is scheduled or tagged, is saved everywhere.
    Dictionary<int, SortedSet<string>> ComputeLive(FnInfo info, List<string> members, SortedSet<string> holders, Regex own, Regex siteRx, Regex tagRx, SortedSet<string> tags)
    {
        var memberSet = new HashSet<string>(members);
        var result = new Dictionary<int, SortedSet<string>>();
        // anything that is not plain data flow: save the whole frame
        bool all = pack.TickTag.Concat(pack.LoadTag).Any(memberSet.Contains);
        var callRx = new Regex(@"function (" + Regex.Escape(ns) + @":\S+)");
        var setRx = new Regex(@"^scoreboard players set (\$\S+) " + Regex.Escape(Obj) + @" -?\d+$");
        var opRx = new Regex(@"^scoreboard players operation (\$\S+) " + Regex.Escape(Obj) + @" = (\$\S+) " + Regex.Escape(Obj) + "$");
        var storeRx = new Regex(@"^execute store (?:result|success) score (\$\S+) " + Regex.Escape(Obj) + " run ");
        var forced = new HashSet<string>();
        foreach (var (path, lines) in pack.Functions)
        {
            if (memberSet.Contains(path) || path.StartsWith($"{ns}:__frame/", StringComparison.Ordinal) || path == $"{ns}:__load") continue;
            foreach (var l in lines)
            {
                // another method only writing a parameter (to call this one) does not read this method's frame
                int target = setRx.Match(l) is { Success: true } a1 ? a1.Groups[1].Index
                    : opRx.Match(l) is { Success: true } a2 && a2.Groups[1].Value != a2.Groups[2].Value ? a2.Groups[1].Index
                    : storeRx.Match(l) is { Success: true } a3 ? a3.Groups[1].Index : -1;
                foreach (Match m in TokenRx.Matches(l)) if (m.Index != target && holders.Contains(m.Value)) forced.Add(m.Value);
                if (l.Contains("schedule function") && members.Any(l.Contains)) all = true;
                // returns of a call from outside into the method's sub-functions are not modelled
                if (members.Any(p => p != info.Path && l.Contains("function " + p))) all = true;
            }
        }
        foreach (var l in pack.Functions.Values.SelectMany(x => x))
            if (l.Contains("schedule function") && members.Any(p => l.Contains(p))) all = true;

        // nodes: every line, plus one return node per function
        var baseOf = new Dictionary<string, int>();
        int total = 0;
        foreach (var p in members) { baseOf[p] = total; total += pack.Functions[p].Count; }
        int Ret(string p) => total + members.IndexOf(p);
        int n = total + members.Count;
        var succ = new List<int>[n];
        for (int i = 0; i < n; i++) succ[i] = new();
        var uses = new List<string>[n];
        var kill = new string?[n];
        var restoreNode = new Dictionary<int, int>();
        foreach (var p in members)
        {
            var lines = pack.Functions[p];
            for (int i = 0; i < lines.Count; i++)
            {
                string l = lines[i];
                int me = baseOf[p] + i;
                int next = i + 1 < lines.Count ? me + 1 : Ret(p);
                succ[me].Add(next);
                var toks = TokenRx.Matches(l).Where(m => holders.Contains(m.Value)).ToList();
                uses[me] = toks.Select(m => m.Value).ToList();
                bool calls = l.Contains("function ");
                if (!calls)
                {
                    Match m;
                    if ((m = setRx.Match(l)).Success && holders.Contains(m.Groups[1].Value)) { kill[me] = m.Groups[1].Value; uses[me] = new(); }
                    else if ((m = opRx.Match(l)).Success && holders.Contains(m.Groups[1].Value) && m.Groups[1].Value != m.Groups[2].Value)
                    { kill[me] = m.Groups[1].Value; uses[me] = holders.Contains(m.Groups[2].Value) ? new() { m.Groups[2].Value } : new(); }
                    else if ((m = storeRx.Match(l)).Success && holders.Contains(m.Groups[1].Value))
                    {
                        kill[me] = m.Groups[1].Value;
                        uses[me] = toks.Where(t => t.Index != m.Groups[1].Index).Select(t => t.Value).ToList();
                    }
                }
                foreach (string tag in tagRx.Matches(l).Select(m => m.Value).Distinct())
                {
                    if (l == ClearTag(tag, true) || l == ClearTag(tag, false)) kill[me] = tag;
                    else if (l.Contains($"tag={tag}")) uses[me].Add(tag);
                }
                if (IsReturnLine(l)) succ[me].Add(Ret(p));
                foreach (Match c in callRx.Matches(l))
                {
                    string target = c.Groups[1].Value;
                    if (target == info.Path) continue;                       // the recursive call
                    if (!memberSet.Contains(target)) continue;
                    succ[me].Add(baseOf[target]);
                    succ[Ret(target)].Add(next);
                    if (Repeats(l)) succ[Ret(target)].Add(baseOf[target]);   // runs again for the next entity
                }
                var rm = siteRx.Match(l);
                if (rm.Success && rm.Groups[1].Value == "restore") restoreNode[int.Parse(rm.Groups[2].Value)] = me;
            }
        }
        // an instance method called for several entities (Player.All.F(5)) starts again with the same parameters
        var self = new Regex(Regex.Escape($"function {info.Path}") + @"(?!\S)");
        if (pack.Functions.Values.Any(f => f.Any(l => self.IsMatch(l) && Repeats(l)))) succ[Ret(info.Path)].Add(baseOf[info.Path]);

        var liveIn = new HashSet<string>[n];
        for (int i = 0; i < n; i++) liveIn[i] = new();
        for (bool changed = true; changed;)
        {
            changed = false;
            for (int i = n - 1; i >= 0; i--)
            {
                var cur = new HashSet<string>();
                foreach (int s in succ[i]) cur.UnionWith(liveIn[s]);
                if (kill[i] != null) cur.Remove(kill[i]!);
                if (uses[i] != null) cur.UnionWith(uses[i]);
                if (cur.Count != liveIn[i].Count) { liveIn[i] = cur; changed = true; }
            }
        }
        foreach (var (k, node) in restoreNode)
        {
            var set = new SortedSet<string>(StringComparer.Ordinal);
            if (all) { set.UnionWith(holders); set.UnionWith(tags); }
            else
            {
                foreach (int s in succ[node]) set.UnionWith(liveIn[s]);
                set.UnionWith(forced);
            }
            set.Remove($"${info.Prefix}#ret");
            result[k] = set;
        }
        return result;
    }

    /// "execute as <several entities> run function …"
    static bool Repeats(string l) => Regex.Matches(l, @" as (@[ea]\S*)").Any(m => !m.Value.Contains("limit=1"));

    static bool IsReturnLine(string l) => l.StartsWith("return ", StringComparison.Ordinal) || l.Contains(" run return ", StringComparison.Ordinal);
}
