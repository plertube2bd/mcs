using System.Text.RegularExpressions;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Mcs.Compiler;

/// Installing a new version over an old one ([Upgrade(n)]) and removing the pack again (&lt;ns&gt;:__uninstall,
/// run by '/mcs remove &lt;ns&gt;' of the runtime mod).
public sealed partial class Codegen
{
    /// Entities the pack summons for the user carry this tag, so that uninstalling can find them.
    string OwnedTag => $"mcs.{ns}.owned";
    string UninstallFn => $"{ns}:__uninstall";
    string VersionHolder => H("$__version");

    readonly SortedDictionary<int, FnInfo> upgrades = new();
    readonly List<FnInfo> uninstallHooks = new();

    void CollectLifecycle()
    {
        foreach (var info in fns.Values)
            foreach (var attr in info.Sym.GetAttributes())
            {
                string? name = attr.AttributeClass?.Name;
                if (name is not ("UpgradeAttribute" or "OnUninstallAttribute")) continue;
                var at = ((MethodDeclarationSyntax)info.Decl).Identifier.Parent!;
                string label = name[..^9];
                if (!info.Sym.IsStatic || !info.Sym.ReturnsVoid || info.Sym.Parameters.Length > 0)
                    Error(at, $"[{label}] methods must be static, return void and take no parameters.");
                else if (info.Decl.DescendantNodes().OfType<InvocationExpressionSyntax>().Any(i => i.Expression.ToString().EndsWith("Wait")))
                    Error(at, $"[{label}] methods cannot use Wait(): everything has to be done at once.");
                else if (name == "OnUninstallAttribute") uninstallHooks.Add(info);
                else if (attr.ConstructorArguments.FirstOrDefault().Value is not int version || version < 1)
                    Error(at, "[Upgrade(n)]: the version must be 1 or more.");
                else if (!upgrades.TryAdd(version, info))
                    Error(at, $"There are two [Upgrade({version})] methods.");
            }
    }

    /// The data version is the highest [Upgrade(n)]. A new install starts there; an older one runs what it lacks.
    void EmitUpgrades(List<string> load, List<string> start)
    {
        if (upgrades.Count == 0) return;
        int latest = upgrades.Keys.Max();
        string v = VersionHolder;
        // whether the pack's objective could be created tells a new install from an old one
        int at = load.IndexOf($"scoreboard objectives add {Obj} dummy");
        load[at] = $"execute store success storage {Storage} __fresh byte 1 run scoreboard objectives add {Obj} dummy";
        load.Insert(at + 1, $"execute if data storage {Storage} {{__fresh:1b}} run scoreboard players set {v} {latest}");
        load.Insert(at + 2, $"data remove storage {Storage} __fresh");

        var run = new List<string> { $"execute unless score {v} = {v} run scoreboard players set {v} 0" };
        foreach (var (version, info) in upgrades)
        {
            run.Add($"execute if score {v} matches ..{version - 1} run function {info.Path}");
            run.Add($"execute if score {v} matches ..{version - 1} run scoreboard players set {v} {version}");
        }
        run.Add($"execute if score {v} matches {latest + 1}.. run tellraw @a {{\"text\":\"[{ns}] This world's data comes from a newer version of the datapack.\",\"color\":\"red\"}}");
        start.InsertRange(0, run);
    }

    static readonly Regex ObjectiveAdd = new(@"(?:^|\brun )scoreboard objectives add (\S+)", RegexOptions.Compiled);
    static readonly Regex NamedAdd = new(@"(?:^|\brun )(bossbar|team) add (\S+)", RegexOptions.Compiled);
    static readonly Regex Scheduled = new(@"\bschedule function (\S+)", RegexOptions.Compiled);

    /// &lt;ns&gt;:__uninstall: takes away what the pack added to the world. Blocks, the time, game rules and so on
    /// stay as they are; unloaded entities and offline players keep their tags.
    void FinishUninstall(List<string> load)
    {
        var all = pack.Functions.Values.SelectMany(f => f).ToList();
        var cmds = new List<string>();
        foreach (var h in uninstallHooks) cmds.Add($"function {h.Path}");
        foreach (var d in invDefs.Values) cmds.Add($"execute as @a[tag={InvTag(d)}] at @s run function {InvFn(d, "disable")}");   // the players get their items back
        if (usesCamera) cmds.Add($"execute as @a[scores={{{CamObj()}=1..}}] at @s run function {CamFn("reset")}");
        if (mpostUsed) cmds.Add($"execute as @a[tag={MpTag}] run function {MpFn("stop")}");
        foreach (var f in all.Select(l => Scheduled.Match(l)).Where(m => m.Success).Select(m => m.Groups[1].Value).Distinct().OrderBy(s => s, StringComparer.Ordinal))
            cmds.Add($"schedule clear {f}");

        // helper entities and the entities the pack summoned
        if (all.Any(l => l.Contains(OwnedTag))) cmds.Add($"kill @e[tag={OwnedTag}]");
        if (usesCamera) cmds.Add($"kill @e[tag={CamTag("ent")}]");
        if (usesWorldSpawn) cmds.Add($"kill @e[type=minecraft:marker,tag={WorldSpawnTag}]");
        if (load.Contains("forceload add ~ ~")) cmds.Add("forceload remove ~ ~");

        foreach (var m in load.Select(l => NamedAdd.Match(l)).Where(m => m.Success))
            cmds.Add($"{m.Groups[1].Value} remove {m.Groups[2].Value}");

        // namespaced tags on players and on entities the pack did not summon
        var tag = new Regex($@"(?:\btag \S+ add |Tags:\[(?:""[^""]*"",)*"")(mcs\.{Regex.Escape(ns)}\.[A-Za-z0-9_.+\-#]+)");
        foreach (var t in all.SelectMany(l => tag.Matches(l).Select(m => m.Groups[1].Value)).Distinct().OrderBy(s => s, StringComparer.Ordinal))
            if (t != OwnedTag) cmds.Add($"tag @e[tag={t}] remove {t}");

        foreach (var d in dataDefs.Values.Where(d => d.Type == "Advancement")) cmds.Add($"advancement revoke @a only {d.Id}");

        // storage: every top-level entry the pack writes in its own namespace
        var storage = new Regex($@"\bstorage ({Regex.Escape(ns)}:[a-z0-9_./\-]+) ([A-Za-z0-9_\-]+)");
        foreach (var (id, root) in all.SelectMany(l => storage.Matches(l).Select(m => (m.Groups[1].Value, m.Groups[2].Value))).Distinct().OrderBy(x => x))
            if (id != InvStore || root != "stash") cmds.Add($"data remove storage {id} {root}");   // items of players who are offline

        // objectives the pack creates itself (mounted ones belong to someone else)
        foreach (var o in load.Select(l => ObjectiveAdd.Match(l)).Where(m => m.Success).Select(m => m.Groups[1].Value).Distinct())
            if (!mountObjectives.Contains(o)) cmds.Add($"scoreboard objectives remove {o}");

        pack.Functions[UninstallFn] = cmds;
    }
}
