namespace Mcs.Compiler;

/// <summary>A Minecraft release and its data pack format.</summary>
/// Format / FormatMinor: data pack format; ResourceFormat / ResourceMinor: resource pack format (version.json pack_version).
public sealed record McVersion(string Id, int Format, int FormatMinor, int ResourceFormat, int ResourceMinor)
{
    public override string ToString() => Id;
    public string Symbol => "MC_" + Id.Replace('.', '_') + "_OR_GREATER";
}

/// <summary>
/// One group of releases that share a data pack format. The compiler generates code once per group.
/// Version-specific behavior is decided here, and only here.
/// </summary>
public sealed record TargetProfile(McVersion First, McVersion Last)
{
    public int Format => First.Format;
    public string Name => First.Id == Last.Id ? First.Id : $"{First.Id}-{Last.Id}";

    /// data/<ns>/functions (≤1.20.6) → data/<ns>/function (1.21+)
    public string FunctionDir => Format >= 45 ? "function" : "functions";
    /// Attribute IDs: minecraft:generic.max_health (≤1.21.1) → minecraft:max_health (1.21.2+)
    public string AttributePrefix => Format >= 57 ? "" : "generic.";
    /// Recipe ingredients: {"item": id} / {"tag": id} → "id" / "#id" (1.21.2+)
    public bool PlainIngredients => Format >= 57;
    /// Entity predicates: {"type": id} → {"minecraft:entity_type": id} (26.2+)
    public bool NewEntityPredicates => Format >= 107;
    /// Loot tables and advancement conditions: "conditions" / "functions" lists → "condition" / "modifier" with "type" (26.3+)
    public bool NewLootFormat => Format >= 121;
    /// Blast furnaces and smokers cook at double speed: "cookingtime" is the time in a normal furnace (26.3+), not in them
    public bool CookingSpeed => Format >= 121;
    /// Function macros ($(var)) — 1.20.2+
    public bool Macros => Format >= 18;
    /// Spawn chunks were removed in 1.21.9, so the world spawn marker chunk must be force-loaded
    public bool ForceloadSpawn => Format >= 88;
    /// execute if items / item predicates, item "count" (1.20.5+)
    public bool ItemPredicates => Format >= 41;
    /// Text components: click_event/hover_event, run_command uses "command" (1.21.5+)
    public bool NewTextComponents => Format >= 71;
    /// Any item can be made usable (right-click detection): food component (1.20.5–1.21.1) → consumable (1.21.2+)
    public bool ConsumableComponent => Format >= 57;
    /// Block state NBT: {Name, Properties} → {id, properties} (26.3+; display entities' block_state)
    public bool NewBlockStateNbt => Format >= 121;
    /// /compute (number-provider expressions in one command) — 26.3+
    public bool Compute => Format >= 121;
    /// The game's sine table (Mth.sin / cos) is read at the nearest entry (26.4+), not at the entry below
    public bool RoundedSine => Format >= 129;
    /// worldborder set: duration in whole seconds (≤1.21.10) → a time argument ("30s", 1.21.11+)
    public bool WorldBorderTime => Format >= 94;
    /// Text shows an NBT string with quotes unless it is interpreted as a text component (26.1+)
    public bool QuotedNbtText => Format >= 101;
    /// World clocks (26.1+): time of day = "time query day" (the day timeline), days = "time query time" / 24000
    public bool Timelines => Format >= 101;
    /// First pack format the MC# runtime mod (mcs.jar) exists for (26.1)
    public const int RuntimeFormat = 101;
    /// The MC# runtime mod can be installed (26.1+)
    public bool RuntimeMod => Format >= RuntimeFormat;
    /// /posteffect and resource-pack post effects for players (26.3+)
    public bool PostEffects => Format >= 121;
    /// The consumable component's "sound" field that makes an item silent: 26.4 removed minecraft:intentionally_empty,
    /// and leaving the field out means no sound there (the eating sound before)
    public string SilentConsumable => Format >= 129 ? "" : "sound:\"minecraft:intentionally_empty\",";
    /// Scoreboard display slot: belowName (≤1.20.1) → below_name (1.20.2+)
    public string BelowNameSlot => Format >= 18 ? "below_name" : "belowName";

    /// #if symbols: MC_<v>_OR_GREATER for the first version of each group up to and including this one
    public IEnumerable<string> Symbols => Versions.Groups.TakeWhile(g => g.Format <= Format).Select(g => g.First.Symbol).Concat(Language.Symbols);

}

/// <summary>The MC# language version this compiler implements (docs/ko/spec.md). The single source of truth.</summary>
public static class Language
{
    public const int Major = 3, Minor = 9;
    public static string Version => $"{Major}.{Minor}";
    /// #if symbols: MCS_<major>_<minor>_OR_GREATER for every language version up to this one
    public static IEnumerable<string> Symbols => new[] { "MCS_1_0_OR_GREATER", "MCS_2_0_OR_GREATER", "MCS_3_0_OR_GREATER", "MCS_3_1_OR_GREATER", "MCS_3_2_OR_GREATER", "MCS_3_3_OR_GREATER", "MCS_3_4_OR_GREATER", "MCS_3_5_OR_GREATER", "MCS_3_6_OR_GREATER", "MCS_3_7_OR_GREATER", "MCS_3_8_OR_GREATER", "MCS_3_9_OR_GREATER" };

    /// "language" in mcs.json / --language: the version a project needs. Newer than this compiler is an error.
    public static void Require(string spec)
    {
        var m = System.Text.RegularExpressions.Regex.Match(spec.Trim(), @"^(\d+)\.(\d+)$");
        if (!m.Success) throw new CompileException($"Invalid language version '{spec}' (expected e.g. \"{Version}\").");
        int major = int.Parse(m.Groups[1].Value), minor = int.Parse(m.Groups[2].Value);
        if (major > Major || major == Major && minor > Minor)
            throw new CompileException($"This project needs MC# {major}.{minor}, but this compiler implements MC# {Version}. Update the compiler.");
    }
}

public static class Versions
{
    /// Supported releases (1.20.1 – 26.4.1). Source: each client jar's version.json (pack_version)
    public static readonly McVersion[] Releases =
    [
        new("1.20.1", 15, 0, 15, 0), new("1.20.2", 18, 0, 18, 0), new("1.20.3", 26, 0, 22, 0), new("1.20.4", 26, 0, 22, 0),
        new("1.20.5", 41, 0, 32, 0), new("1.20.6", 41, 0, 32, 0), new("1.21", 48, 0, 34, 0), new("1.21.1", 48, 0, 34, 0),
        new("1.21.2", 57, 0, 42, 0), new("1.21.3", 57, 0, 42, 0), new("1.21.4", 61, 0, 46, 0), new("1.21.5", 71, 0, 55, 0),
        new("1.21.6", 80, 0, 63, 0), new("1.21.7", 81, 0, 64, 0), new("1.21.8", 81, 0, 64, 0), new("1.21.9", 88, 0, 69, 0),
        new("1.21.10", 88, 0, 69, 0), new("1.21.11", 94, 1, 75, 0), new("26.1", 101, 1, 84, 0), new("26.1.1", 101, 1, 84, 0),
        new("26.1.2", 101, 1, 84, 0), new("26.2", 107, 1, 88, 0), new("26.3", 121, 0, 97, 1),
        new("26.4", 129, 0, 104, 0), new("26.4.1", 129, 0, 104, 0),
    ];

    public const string DefaultRange = "1.20.1-26.4.1";

    public static readonly TargetProfile[] Groups = Releases
        .GroupBy(r => r.Format)
        .Select(g => new TargetProfile(g.First(), g.Last()))
        .ToArray();

    /// First resource pack format with the vanilla full-screen vertex shader core/screentriangle (26.4; core/screenquad before)
    public const int ScreenTriangleFormat = 104;

    public static McVersion Find(string id) =>
        Releases.FirstOrDefault(r => r.Id == id.Trim())
        ?? throw new CompileException($"Unsupported Minecraft version '{id.Trim()}'. Supported: {Releases[0]} – {Releases[^1]} ({string.Join(", ", Releases.Select(r => r.Id))})");

    /// "1.21.4" or "1.20.1-26.4.1"
    public static (McVersion min, McVersion max) ParseRange(string spec)
    {
        var parts = spec.Split('-', 2);
        var min = Find(parts[0]);
        var max = parts.Length > 1 ? Find(parts[1]) : min;
        if (Array.IndexOf(Releases, min) > Array.IndexOf(Releases, max))
            throw new CompileException($"Invalid version range '{spec}': the minimum is greater than the maximum.");
        return (min, max);
    }

    /// Groups covering the range; the first/last group is narrowed to the actual versions requested.
    public static List<TargetProfile> GroupsIn(McVersion min, McVersion max)
    {
        int lo = Array.IndexOf(Releases, min), hi = Array.IndexOf(Releases, max);
        return Releases[lo..(hi + 1)]
            .GroupBy(r => r.Format)
            .Select(g => new TargetProfile(g.First(), g.Last()))
            .ToList();
    }
}
