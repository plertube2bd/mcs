using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using Microsoft.CodeAnalysis.Operations;

namespace Mcs.Compiler;

/// RecipeLib, LootLib, AdvancementLib: static fields that become JSON files of the datapack.
///
///     static Recipe sword = Recipe.Shaped(excalibur, "D", "D", "S").Key('D', "diamond").Key('S', "stick");
///
/// The file is named after the field (&lt;ns&gt;:sword). The fields are described by constants only, so the files are
/// written after all methods are compiled; methods refer to them by their ID.
public sealed partial class Codegen
{
    sealed class DataDef
    {
        public required IFieldSymbol Field;
        public required ExpressionSyntax Init;
        public required string Type, Id;      // Recipe / LootTable / Advancement, <ns>:<path>
    }

    readonly Dictionary<IFieldSymbol, DataDef> dataDefs = new(SymbolEqualityComparer.Default);
    readonly Dictionary<IFieldSymbol, List<FnInfo>> advancementHandlers = new(SymbolEqualityComparer.Default);

    static string? DataTypeOf(ITypeSymbol? t) => (t?.ContainingNamespace?.ToDisplayString(), t?.Name) switch
    {
        ("RecipeLib", "Recipe") => "Recipe",
        ("LootLib", "LootTable") => "LootTable",
        ("AdvancementLib", "Advancement") => "Advancement",
        _ => null,
    };

    static string DataExample(string type) => type switch
    {
        "Recipe" => "static Recipe torch = Recipe.Shapeless(\"torch\", \"coal\", \"stick\");",
        "LootTable" => "static LootTable prize = new LootTable().Add(\"diamond\");",
        _ => "static Advancement start = new Advancement(\"Title\", \"Description\", \"diamond\");",
    };

    static string An(string type) => (type == "Advancement" ? "An " : "A ") + type;

    void DeclareData(SemanticModel model, IFieldSymbol f, VariableDeclaratorSyntax v, string type)
    {
        if (!f.IsStatic || v.Initializer == null) { Error(v, $"{An(type)} is a static field with a value: {DataExample(type)}"); return; }
        string id = $"{ns}:{Snake(f.Name)}";
        if (type == "LootTable")
            try
            {
                // new LootTable(replaces: "entities/zombie") is the vanilla table itself
                var first = DataChain(model, v.Initializer.Value, type)[0];
                if (first.Args.TryGetValue("replaces", out var r)) id = ResourceId(ConstText(model, r[0]), r[0], "minecraft");
            }
            catch (UnsupportedException e) { Error(e.Node, e.Message); return; }
        if (dataDefs.Values.FirstOrDefault(d => d.Type == type && d.Id == id) is { } other)
        {
            Error(v, $"{f.ContainingType.Name}.{f.Name} and {other.Field.ContainingType.Name}.{other.Field.Name} would be the same file ({id}): rename one.");
            return;
        }
        dataDefs[f] = new DataDef { Field = f, Init = v.Initializer.Value, Type = type, Id = id };
    }

    // ================================================================ reading a description
    sealed record DataCall(string Op, ExpressionSyntax Node, Dictionary<string, List<ExpressionSyntax>> Args);

    /// The calls that describe a data object, first to last. Arguments by parameter name (several for params).
    List<DataCall> DataChain(SemanticModel model, ExpressionSyntax e, string type)
    {
        e = Unparen(e);
        var sym = model.GetSymbolInfo(e).Symbol;
        if (Intrinsic(sym) is not string op || !op.StartsWith(type switch { "Recipe" => "rcp.", "LootTable" => "loot.", _ => "adv." }))
            throw new UnsupportedException(e, $"Describe the {type} here: {DataExample(type)}");
        var list = new List<DataCall>();
        if (e is InvocationExpressionSyntax { Expression: MemberAccessExpressionSyntax ma } && !sym!.IsStatic) list = DataChain(model, ma.Expression, type);
        var args = new Dictionary<string, List<ExpressionSyntax>>();
        var opn = model.GetOperation(e);
        foreach (var a in opn is IInvocationOperation io ? io.Arguments : ((IObjectCreationOperation)opn!).Arguments)
        {
            if (a.ArgumentKind == ArgumentKind.DefaultValue) continue;
            var value = a.Value;
            while (value is IConversionOperation c) value = c.Operand;
            IEnumerable<SyntaxNode>? items = a.Parameter!.Type is not IArrayTypeSymbol ? null : value switch
            {
                IArrayCreationOperation ac => ac.Initializer?.ElementValues.Select(v => v.Syntax) ?? [],
                { Syntax: CollectionExpressionSyntax ce } when ce.Elements.All(x => x is ExpressionElementSyntax) => ce.Elements.Select(x => ((ExpressionElementSyntax)x).Expression),
                _ => throw new UnsupportedException(a.Syntax, "Write the values here, one after the other."),
            };
            args[a.Parameter.Name] = items == null ? [Unparen((ExpressionSyntax)value.Syntax)] : items.Select(i => Unparen((ExpressionSyntax)i)).ToList();
        }
        list.Add(new DataCall(op, e, args));
        return list;
    }

    static string ConstText(SemanticModel model, ExpressionSyntax e) =>
        model.GetConstantValue(e) is { HasValue: true, Value: string s } ? s : throw new UnsupportedException(e, "A string constant is required.");

    static int DataInt(SemanticModel model, DataCall c, string name, int dflt, int min, int max = int.MaxValue)
    {
        if (!c.Args.TryGetValue(name, out var x)) return dflt;
        if (model.GetConstantValue(x[0]) is not { HasValue: true, Value: int v }) throw new UnsupportedException(x[0], $"{name} must be a constant.");
        if (v < min || v > max) throw new UnsupportedException(x[0], max == int.MaxValue ? $"{name} must be {min} or more." : $"{name} must be {min} to {max}.");
        return v;
    }

    static string DataNumber(SemanticModel model, DataCall c, string name, double min, double max)
    {
        if (!c.Args.TryGetValue(name, out var x)) return "0";
        if (model.GetConstantValue(x[0]) is not { HasValue: true, Value: float or double or int } cv) throw new UnsupportedException(x[0], $"{name} must be a constant.");
        double v = System.Convert.ToDouble(cv.Value is float f ? decimal.Parse(f.ToString(CultureInfo.InvariantCulture), NumberStyles.Float, CultureInfo.InvariantCulture) : cv.Value, CultureInfo.InvariantCulture);
        if (v < min || v > max) throw new UnsupportedException(x[0], max == double.MaxValue ? $"{name} must be {Fmt(min)} or more." : $"{name} must be {Fmt(min)} to {Fmt(max)}.");
        return Fmt(v);
    }

    static readonly Regex ResourcePath = new("^[a-z0-9_.-]+:[a-z0-9_./-]+$", RegexOptions.Compiled);

    static string ResourceId(string raw, SyntaxNode at, string defaultNs)
    {
        string id = raw.Contains(':') ? raw : defaultNs + ":" + raw;
        return ResourcePath.IsMatch(id) ? id : throw new UnsupportedException(at, $"Invalid ID '{raw}' (only a-z 0-9 _ . - / after an optional namespace:).");
    }

    /// The ID of a data field used in a description or a method.
    DataDef DataRef(SemanticModel model, ExpressionSyntax e, string type) =>
        model.GetSymbolInfo(Unparen(e)).Symbol is IFieldSymbol f && dataDefs.TryGetValue(f, out var d) && d.Type == type ? d
        : throw new UnsupportedException(e, $"Expected a static {type} field: {DataExample(type)}");

    // ================================================================ items
    /// An item with its contents in the form of this version: components (1.20.5+) or an SNBT tag.
    sealed record DataItem(string Id, List<string> Components, string? Tag);

    /// "diamond", "stick[…]", a static Item field or new Item("…") { … }.
    DataItem DataItemOf(SemanticModel model, ExpressionSyntax e, string objId)
    {
        if (model.GetConstantValue(e) is { HasValue: true, Value: string raw })
        {
            var (id, comps) = ItemSpec(raw, e);
            return new(id, comps, null);
        }
        ItemVar item = model.GetSymbolInfo(e).Symbol is IFieldSymbol f && itemStatics.TryGetValue(f, out var iv) ? iv
            : e is BaseObjectCreationExpressionSyntax oc && Intrinsic(model.GetSymbolInfo(oc).Symbol) == "item.new" ? CreateItem(model, oc, objId, false)
            : throw new UnsupportedException(e, "Expected an item: an ID (\"diamond\"), a static Item field, or new Item(\"…\") { … }.");
        string contents = ItemStack(item)[item.Id.Length..];
        return contents.StartsWith('{') ? new(item.Id, new(), contents) : new(item.Id, SplitTop(contents[1..^1]), null);
    }

    string ComponentsJson(DataItem item) => "{" + string.Join(",", item.Components.Select(c =>
    {
        string t = c.Trim(), name = ComponentName(t);
        if (t.StartsWith('!')) return $"\"!{name}\":{{}}";
        int eq = t.IndexOf('=');
        string value = eq < 0 ? "{}" : t[(eq + 1)..].Trim();
        // custom data keeps its number types (1b, 2.5f) only as SNBT text, which the game reads there from 1.21 on
        bool custom = name == "minecraft:custom_data";
        return $"{Json.Str(name)}:{(custom && prof.Format >= 48 ? Json.Str(value) : new SnbtToJson(value, bytes: custom).Convert())}";
    })) + "}";

    /// {"id":…,"count":…,"components":…} (1.20.5+)
    string StackJson(DataItem item, int count) =>
        $"{{\"id\":\"{item.Id}\"{(count != 1 ? $",\"count\":{count}" : "")}{(item.Components.Count > 0 ? $",\"components\":{ComponentsJson(item)}" : "")}}}";

    /// SNBT → JSON for component values: 1b / 0b are booleans there (bytes: numbers, in custom data), other number suffixes are dropped.
    sealed class SnbtToJson(string s, bool bytes = false)
    {
        int i;

        public string Convert()
        {
            string v = Value();
            Skip();
            return i == s.Length ? v : throw Bad();
        }

        CompileException Bad() => new($"This item component value cannot be written as JSON: {s}");
        void Skip() { while (i < s.Length && char.IsWhiteSpace(s[i])) i++; }
        bool Take(char c) { Skip(); if (i >= s.Length || s[i] != c) return false; i++; return true; }

        string Value()
        {
            Skip();
            if (Take('{'))
            {
                var parts = new List<string>();
                while (!Take('}'))
                {
                    Skip();
                    string key = i < s.Length && s[i] is '"' or '\'' ? Quoted() : Word();
                    if (!Take(':')) throw Bad();
                    parts.Add(Json.Str(key) + ":" + Value());
                    if (!Take(',') && (i >= s.Length || s[i] != '}')) throw Bad();
                }
                return "{" + string.Join(",", parts) + "}";
            }
            if (Take('['))
            {
                if (i + 1 < s.Length && s[i] is 'I' or 'B' or 'L' && s[i + 1] == ';') i += 2;
                var parts = new List<string>();
                while (!Take(']'))
                {
                    parts.Add(Value());
                    if (!Take(',') && (i >= s.Length || s[i] != ']')) throw Bad();
                }
                return "[" + string.Join(",", parts) + "]";
            }
            if (i < s.Length && s[i] is '"' or '\'') return Json.Str(Quoted());
            string w = Word();
            if (w is "true" or "false") return !bytes ? w : w == "true" ? "1" : "0";
            if (!bytes && w is "1b" or "0b") return w == "1b" ? "true" : "false";
            var m = Regex.Match(w, @"^([+-]?)(\d*)(?:\.(\d*))?([eE][+-]?\d+)?[bBsSlLfFdD]?$");
            if (!m.Success || m.Groups[2].Length + m.Groups[3].Length == 0) return Json.Str(w);
            string whole = m.Groups[2].Value.TrimStart('0');
            return (m.Groups[1].Value == "-" ? "-" : "") + (whole.Length == 0 ? "0" : whole) + (m.Groups[3].Length > 0 ? "." + m.Groups[3].Value : "") + m.Groups[4].Value;
        }

        string Word()
        {
            int start = i;
            while (i < s.Length && (char.IsAsciiLetterOrDigit(s[i]) || s[i] is '_' or '-' or '.' or '+')) i++;
            return i > start ? s[start..i] : throw Bad();
        }

        string Quoted()
        {
            char q = s[i++];
            var sb = new StringBuilder();
            while (i < s.Length && s[i] != q)
            {
                if (s[i] == '\\' && i + 1 < s.Length)
                {
                    char c = s[++i];
                    if (c == 'u' && i + 4 < s.Length && int.TryParse(s.AsSpan(i + 1, 4), NumberStyles.HexNumber, CultureInfo.InvariantCulture, out int code)) { sb.Append((char)code); i += 5; continue; }
                    sb.Append(c switch { 'n' => '\n', 't' => '\t', 'r' => '\r', _ => c });
                    i++;
                    continue;
                }
                sb.Append(s[i++]);
            }
            if (i >= s.Length) throw Bad();
            i++;
            return sb.ToString();
        }
    }

    // ================================================================ writing the files
    void FinishDataFiles()
    {
        foreach (var d in dataDefs.Values)
            try
            {
                var model = comp.GetSemanticModel(d.Init.SyntaxTree);
                var chain = DataChain(model, d.Init, d.Type);
                int colon = d.Id.IndexOf(':');
                string File(string dir) => $"{d.Id[..colon]}/{(prof.Format >= 45 ? dir : dir + "s")}/{d.Id[(colon + 1)..]}.json";
                switch (d.Type)
                {
                    case "Recipe": pack.DataFiles[File("recipe")] = RecipeJson(model, d, chain) + "\n"; break;
                    case "LootTable": pack.DataFiles[File("loot_table")] = LootJson(model, d, chain) + "\n"; break;
                    default: pack.Advancements[d.Id] = AdvancementJson(model, d, chain); break;
                }
            }
            catch (UnsupportedException e) { Error(e.Node, e.Message); }
    }

    // ---------------------------------------------------------------- recipes
    string RecipeJson(SemanticModel model, DataDef d, List<DataCall> chain)
    {
        // "stick" / "#planks" → this version's form; several → any of them
        string One(ExpressionSyntax e)
        {
            string raw = ConstText(model, e);
            if (raw.Contains('[')) throw new UnsupportedException(e, "The game compares only the type of an ingredient, not its components: write the item ID alone.");
            bool tag = raw.StartsWith('#');
            string id = tag ? ResourceId(raw[1..], e, "minecraft") : ResolveId("items", raw, e);
            return prof.PlainIngredients ? $"\"{(tag ? "#" : "")}{id}\"" : $"{{\"{(tag ? "tag" : "item")}\":\"{id}\"}}";
        }
        string Ingredient(List<ExpressionSyntax> any, SyntaxNode at)
        {
            if (any.Count == 0) throw new UnsupportedException(at, "Write at least one item.");
            if (any.Count == 1) return One(any[0]);
            if (prof.PlainIngredients && any.FirstOrDefault(e => ConstText(model, e).StartsWith('#')) is { } t)
                throw new UnsupportedException(t, "A tag has to be the only choice (Minecraft 1.21.2+): list the items, or make a tag that contains them all.");
            return "[" + string.Join(",", any.Select(One)) + "]";
        }

        var make = chain[0];
        string kind = make.Op[4..];
        var result = DataItemOf(model, make.Args["result"][0], d.Id);
        if (!prof.ItemPredicates && result.Tag != null)
            throw new UnsupportedException(make.Args["result"][0], "A recipe can make an Item object only on Minecraft 1.20.5+ (older versions craft plain items). Use an item ID, or raise the minimum target version.");
        int count = 1;
        string? group = null;
        var keys = new List<(char c, string json)>();
        var extra = new List<string>();
        foreach (var c in chain.Skip(1))
            switch (c.Op)
            {
                case "rcp.count":
                    if (kind is "smelting" or "blasting" or "smoking" or "campfire_cooking") throw new UnsupportedException(c.Node, "Cooking makes one item at a time: Count() works for crafting, stonecutting and smithing.");
                    count = DataInt(model, c, "n", 1, 1, 99);
                    break;
                case "rcp.group": group = ConstText(model, c.Args["name"][0]); break;
                case "rcp.add":
                    if (kind != "shapeless") throw new UnsupportedException(c.Node, "Add() belongs to Recipe.Shapeless.");
                    extra.Add(Ingredient(c.Args["anyOf"], c.Node));
                    break;
                case "rcp.key":
                {
                    if (kind != "shaped") throw new UnsupportedException(c.Node, "Key() belongs to Recipe.Shaped.");
                    if (model.GetConstantValue(c.Args["symbol"][0]).Value is not char ch) throw new UnsupportedException(c.Args["symbol"][0], "The symbol must be a constant, e.g. 'D'.");
                    if (ch == ' ') throw new UnsupportedException(c.Args["symbol"][0], "A space is an empty slot: use another symbol.");
                    if (keys.Any(k => k.c == ch)) throw new UnsupportedException(c.Node, $"'{ch}' has two Key() calls. For a choice, list the items in one: .Key('{ch}', \"coal\", \"charcoal\").");
                    keys.Add((ch, Ingredient(c.Args["anyOf"], c.Node)));
                    break;
                }
                default: throw new UnsupportedException(c.Node, "Give and Take are for methods; describe the recipe here.");
            }

        string g = group != null ? $",\"group\":{Json.Str(group)}" : "";
        string stack = prof.ItemPredicates ? StackJson(result, count) : $"{{\"item\":\"{result.Id}\"{(count != 1 ? $",\"count\":{count}" : "")}}}";
        switch (kind)
        {
            case "shaped":
            {
                var rowsAt = make.Args.TryGetValue("rows", out var re) ? re : new();
                var rows = rowsAt.Select(r => ConstText(model, r)).ToList();
                if (rows.Count is < 1 or > 3 || rows.Any(r => r.Length is < 1 or > 3)) throw new UnsupportedException(make.Node, "A shape has 1 to 3 rows of 1 to 3 characters.");
                if (rows.Any(r => r.Length != rows[0].Length)) throw new UnsupportedException(make.Node, "All rows must have the same length: fill them up with spaces.");
                if (rows.All(r => r.Trim().Length == 0)) throw new UnsupportedException(make.Node, "The shape is empty.");
                foreach (char c in rows.SelectMany(r => r))
                    if (c != ' ' && keys.All(k => k.c != c)) throw new UnsupportedException(make.Node, $"What is '{c}'? Add .Key('{c}', \"item\").");
                foreach (var k in keys)
                    if (!rows.Any(r => r.Contains(k.c))) throw new UnsupportedException(make.Node, $"'{k.c}' has a Key() but is not in the shape.");
                return $"{{\"type\":\"minecraft:crafting_shaped\"{g},\"pattern\":[{string.Join(",", rows.Select(Json.Str))}],\"key\":{{{string.Join(",", keys.Select(k => $"{Json.Str(k.c.ToString())}:{k.json}"))}}},\"result\":{stack}}}";
            }
            case "shapeless":
            {
                var all = (make.Args.TryGetValue("ingredients", out var ing) ? ing.Select(One) : []).Concat(extra).ToList();
                if (all.Count is < 1 or > 9) throw new UnsupportedException(make.Node, "A shapeless recipe has 1 to 9 ingredients.");
                return $"{{\"type\":\"minecraft:crafting_shapeless\"{g},\"ingredients\":[{string.Join(",", all)}],\"result\":{stack}}}";
            }
            case "stonecutting":
                return $"{{\"type\":\"minecraft:stonecutting\"{g},\"ingredient\":{One(make.Args["ingredient"][0])},"
                    + (prof.ItemPredicates ? $"\"result\":{stack}}}" : $"\"result\":\"{result.Id}\",\"count\":{count}}}");
            case "smithing_transform":
                return $"{{\"type\":\"minecraft:smithing_transform\",\"template\":{One(make.Args["template"][0])},\"base\":{One(make.Args["item"][0])},\"addition\":{One(make.Args["addition"][0])},\"result\":{stack}}}";
            default:
            {
                int ticks = DataInt(model, make, "ticks", kind switch { "smelting" => 200, "campfire_cooking" => 600, _ => 100 }, 1, 32767);
                if (prof.CookingSpeed && kind is "blasting" or "smoking") ticks *= 2;
                return $"{{\"type\":\"minecraft:{kind}\"{g},\"ingredient\":{One(make.Args["ingredient"][0])},\"result\":{(prof.ItemPredicates ? stack : $"\"{result.Id}\"")},"
                    + $"\"experience\":{DataNumber(model, make, "xp", 0, double.MaxValue)},\"cookingtime\":{ticks}}}";
            }
        }
    }

    // ---------------------------------------------------------------- loot tables
    sealed class LootPart { public string Head = ""; public List<string> Conditions = new(), Functions = new(); public List<LootPart> Entries = new(); public required SyntaxNode At; }

    /// {"condition":"minecraft:x",…} / {"function":…}; 26.3+: {"type":…}
    string LootTerm(string kind, string id, string fields = "") => $"{{\"{(prof.NewLootFormat ? "type" : kind)}\":\"minecraft:{id}\"{(fields.Length > 0 ? "," + fields : "")}}}";

    /// ,"conditions":[…] / 26.3+: ,"condition":{…}
    string LootList(string kind, List<string> terms)
    {
        if (terms.Count == 0) return "";
        if (!prof.NewLootFormat) return $",\"{kind}s\":[{string.Join(",", terms)}]";
        string key = kind == "function" ? "modifier" : kind;
        if (terms.Count == 1) return $",\"{key}\":{terms[0]}";
        return kind == "function" ? $",\"{key}\":[{string.Join(",", terms)}]" : $",\"{key}\":{LootTerm(kind, "all_of", $"\"terms\":[{string.Join(",", terms)}]")}";
    }

    static string LootRange(int min, int max) => min == max ? min.ToString(CultureInfo.InvariantCulture) : $"{{\"type\":\"minecraft:uniform\",\"min\":{min},\"max\":{max}}}";

    string LootJson(SemanticModel model, DataDef d, List<DataCall> chain)
    {
        var pools = new List<LootPart>();
        LootPart? last = null;   // what Chance() and KilledByPlayer() apply to
        LootPart Entry(DataCall c, string head)
        {
            if (pools.Count == 0) pools.Add(new LootPart { Head = "\"rolls\":1", At = c.Node });
            int weight = DataInt(model, c, "weight", 1, 1);
            last = new LootPart { Head = head + (weight != 1 ? $",\"weight\":{weight}" : ""), At = c.Node };
            pools[^1].Entries.Add(last);
            return last;
        }
        (int, int) Range(DataCall c, int dflt)
        {
            int min = DataInt(model, c, "min", dflt, 0), max = DataInt(model, c, "max", min, 0);
            return max >= min ? (min, max) : throw new UnsupportedException(c.Node, "max must not be less than min.");
        }
        foreach (var c in chain.Skip(1))
            switch (c.Op)
            {
                case "loot.pool":
                {
                    var (min, max) = Range(c, 1);
                    pools.Add(last = new LootPart { Head = $"\"rolls\":{LootRange(min, max)}", At = c.Node });
                    break;
                }
                case "loot.add":
                {
                    var item = DataItemOf(model, c.Args["item"][0], $"{d.Id}/item");
                    var (min, max) = Range(c, 1);
                    var e = Entry(c, $"\"type\":\"minecraft:item\",\"name\":\"{item.Id}\"");
                    if ((min, max) != (1, 1)) e.Functions.Add(LootTerm("function", "set_count", $"\"count\":{LootRange(min, max)}"));
                    if (item.Tag != null) e.Functions.Add(LootTerm("function", "set_nbt", $"\"tag\":{Json.Str(item.Tag)}"));
                    if (item.Components.Count > 0) e.Functions.Add(LootTerm("function", "set_components", $"\"components\":{ComponentsJson(item)}"));
                    break;
                }
                case "loot.addtable":
                {
                    var x = c.Args["table"][0];
                    string id = model.GetConstantValue(x) is { HasValue: true, Value: string s } ? ResourceId(s, x, "minecraft") : DataRef(model, x, "LootTable").Id;
                    if (id == d.Id) throw new UnsupportedException(x, "A loot table cannot contain itself.");
                    Entry(c, $"\"type\":\"minecraft:loot_table\",\"{(prof.ItemPredicates ? "value" : "name")}\":\"{id}\"");
                    break;
                }
                case "loot.nothing": Entry(c, "\"type\":\"minecraft:empty\""); break;
                case "loot.chance" or "loot.byplayer":
                    if (last == null) throw new UnsupportedException(c.Node, "This belongs to the pool or the entry before it: write it after Pool(), Add(), AddTable() or Nothing().");
                    last.Conditions.Add(c.Op == "loot.byplayer" ? LootTerm("condition", "killed_by_player") : LootTerm("condition", "random_chance", $"\"chance\":{DataNumber(model, c, "chance", 0, 1)}"));
                    break;
                default: throw new UnsupportedException(c.Node, "Give, Drop and Fill are for methods; describe the loot table here.");
            }
        if (pools.FirstOrDefault(p => p.Entries.Count == 0) is { } none) throw new UnsupportedException(none.At, "This pool is empty: add an item with Add(), or Nothing().");
        string EntryJson(LootPart e) => $"{{{e.Head}{LootList("condition", e.Conditions)}{LootList("function", e.Functions)}}}";
        return $"{{\"pools\":[{string.Join(",", pools.Select(p => $"{{{p.Head},\"entries\":[{string.Join(",", p.Entries.Select(EntryJson))}]{LootList("condition", p.Conditions)}}}"))}]}}";
    }

    // ---------------------------------------------------------------- advancements
    string AdvancementJson(SemanticModel model, DataDef d, List<DataCall> chain)
    {
        var criteria = new List<string>();
        var groups = new List<List<string>>();   // all of the groups, one criterion of each
        bool any = false;
        string Add(string trigger, string conditions = "")
        {
            string name = $"c{criteria.Count}";
            criteria.Add($"\"{name}\":{{\"trigger\":\"minecraft:{trigger}\"{(conditions.Length > 0 ? $",\"conditions\":{{{conditions}}}" : "")}}}");
            return name;
        }
        foreach (var c in chain.Skip(1))
            switch (c.Op)
            {
                case "adv.has":
                    if (c.Args["anyOf"].Count == 0) throw new UnsupportedException(c.Node, "Write at least one item.");
                    groups.Add(c.Args["anyOf"].Select(e =>
                    {
                        string raw = ConstText(model, e);
                        bool tag = raw.StartsWith('#');
                        string id = tag ? ResourceId(raw[1..], e, "minecraft") : ResolveId("items", raw, e);
                        return Add("inventory_changed", "\"items\":[" + (prof.ItemPredicates ? $"{{\"items\":\"{(tag ? "#" : "")}{id}\"}}" : tag ? $"{{\"tag\":\"{id}\"}}" : $"{{\"items\":[\"{id}\"]}}") + "]");
                    }).ToList());
                    break;
                case "adv.kills":
                    if (c.Args["anyOf"].Count == 0) { groups.Add([Add("player_killed_entity")]); break; }
                    groups.Add(c.Args["anyOf"].Select(e =>
                    {
                        string id = ResolveId("entities", ConstText(model, e), e);
                        string test = LootTerm("condition", "entity_properties", $"\"entity\":\"this\",\"predicate\":{{\"{(prof.NewEntityPredicates ? "minecraft:entity_type" : "type")}\":\"{id}\"}}");
                        return Add("player_killed_entity", $"\"entity\":{(prof.NewLootFormat ? test : $"[{test}]")}");
                    }).ToList());
                    break;
                case "adv.crafts":
                {
                    var r = DataRef(model, c.Args["recipe"][0], "Recipe");
                    string made = DataChain(comp.GetSemanticModel(r.Init.SyntaxTree), r.Init, "Recipe")[0].Op;
                    if (made is not ("rcp.shaped" or "rcp.shapeless" or "rcp.smithing_transform")) throw new UnsupportedException(c.Args["recipe"][0], "The game reports only crafting and smithing recipes: use Has(\"item\") for the others.");
                    groups.Add([Add("recipe_crafted", $"\"{(prof.NewLootFormat ? "recipes" : "recipe_id")}\":\"{r.Id}\"")]);
                    break;
                }
                case "adv.always": groups.Add([Add("tick")]); break;
                case "adv.any": any = true; break;
                default: throw new UnsupportedException(c.Node, "Grant, Revoke and IsDoneBy are for methods; describe the advancement here.");
            }
        if (criteria.Count == 0) groups.Add([Add("impossible")]);   // only Grant() gives it
        if (any) groups = [groups.SelectMany(g => g).ToList()];

        var make = chain[0];
        string Txt(string name) => make.Args.TryGetValue(name, out var x) ? $"{{\"text\":{Json.Str(ConstText(model, x[0]))}}}" : "{\"text\":\"\"}";
        var icon = DataItemOf(model, make.Args["icon"][0], $"{d.Id}/icon");
        string? parent = null, background = null;
        string display = "";
        var rewards = new List<string>();
        foreach (var a in (make.Node as BaseObjectCreationExpressionSyntax)?.Initializer?.Expressions.OfType<AssignmentExpressionSyntax>() ?? [])
        {
            string p = model.GetSymbolInfo(a.Left).Symbol!.Name;
            var cv = model.GetConstantValue(a.Right);
            string Flag() => cv.Value is bool b ? (b ? "true" : "false") : throw new UnsupportedException(a.Right, $"{p} must be a constant (true or false).");
            switch (p)
            {
                case "Parent":
                    parent = cv.Value is string ps ? ResourceId(ps, a.Right, "minecraft") : DataRef(model, a.Right, "Advancement").Id;
                    if (parent == d.Id) throw new UnsupportedException(a.Right, "An advancement cannot be its own parent.");
                    break;
                case "Background": background = ResourceId(ConstText(model, a.Right), a.Right, "minecraft"); break;
                case "Frame": display += $",\"frame\":\"{(model.GetSymbolInfo(a.Right).Symbol is IFieldSymbol { ContainingType.TypeKind: TypeKind.Enum } ff ? Snake(ff.Name) : throw new UnsupportedException(a.Right, "Frame must be a constant (Frame.Goal)."))}\""; break;
                case "Hidden": display += $",\"hidden\":{Flag()}"; break;
                case "Toast": display += $",\"show_toast\":{Flag()}"; break;
                case "Announce": display += $",\"announce_to_chat\":{Flag()}"; break;
                case "Xp": rewards.Add($"\"experience\":{(cv.Value is int xp and >= 0 ? xp : throw new UnsupportedException(a.Right, "Xp must be a constant of 0 or more."))}"); break;
                case "Loot": rewards.Add($"\"loot\":[\"{DataRef(model, a.Right, "LootTable").Id}\"]"); break;
                case "Unlocks": rewards.Add($"\"recipes\":[\"{DataRef(model, a.Right, "Recipe").Id}\"]"); break;
            }
        }
        if (parent != null && background != null) throw new UnsupportedException(make.Node, "Only an advancement without a Parent has a Background: it is the background of the whole tab.");
        if (parent == null)
        {
            string bg = background ?? "minecraft:gui/advancements/backgrounds/stone";
            display += $",\"background\":\"{(prof.NewTextComponents ? bg : bg.Replace(":", ":textures/") + ".png")}\"";
        }
        else CheckParents(d);
        if (advancementHandlers.TryGetValue(d.Field, out var handlers))
        {
            string fn = $"{ns}:__adv/{d.Id[(d.Id.IndexOf(':') + 1)..]}";
            pack.Functions[fn] = handlers.SelectMany(h => CallHandler(h, null)).ToList();
            rewards.Add($"\"function\":\"{fn}\"");
        }
        string iconJson = prof.ItemPredicates ? StackJson(icon, 1) : $"{{\"item\":\"{icon.Id}\"{(icon.Tag != null ? $",\"nbt\":{Json.Str(icon.Tag)}" : "")}}}";
        return $"{{{(parent != null ? $"\"parent\":\"{parent}\"," : "")}\"display\":{{\"icon\":{iconJson},\"title\":{Txt("title")},\"description\":{Txt("description")}{display}}},"
            + $"\"criteria\":{{{string.Join(",", criteria)}}},\"requirements\":[{string.Join(",", groups.Select(g => $"[{string.Join(",", g.Select(n => $"\"{n}\""))}]"))}]"
            + $"{(rewards.Count > 0 ? $",\"rewards\":{{{string.Join(",", rewards)}}}" : "")}}}";
    }

    /// a.Parent = b, b.Parent = a: the game would drop both.
    void CheckParents(DataDef start)
    {
        var seen = new HashSet<DataDef> { start };
        for (var d = start; ;)
        {
            var model = comp.GetSemanticModel(d.Init.SyntaxTree);
            var node = DataChain(model, d.Init, "Advancement")[0].Node as BaseObjectCreationExpressionSyntax;
            var p = node?.Initializer?.Expressions.OfType<AssignmentExpressionSyntax>().FirstOrDefault(a => a.Left.ToString() == "Parent");
            if (p == null || model.GetSymbolInfo(Unparen(p.Right)).Symbol is not IFieldSymbol f || !dataDefs.TryGetValue(f, out var next)) return;
            if (!seen.Add(next)) throw new UnsupportedException(p.Right, "These advancements are each other's Parent: one of them has to be the root.");
            d = next;
        }
    }

    // ================================================================ use in methods
    Operand? EmitDataObject(string name, InvocationExpressionSyntax inv)
    {
        var sym = cur.Model.GetSymbolInfo(inv).Symbol!;
        string type = sym.ContainingType.Name;
        if (name is not ("rcp.give" or "rcp.take" or "loot.give" or "loot.drop" or "loot.fill" or "adv.grant" or "adv.revoke" or "adv.done"))
            throw new UnsupportedException(inv, $"{An(type)} is described in a static field, not in a method: {DataExample(type)}");
        var arg = inv.ArgumentList.Arguments[0].Expression;
        string id = DataRef(cur.Model, ((MemberAccessExpressionSyntax)inv.Expression).Expression, type).Id;
        switch (name)
        {
            case "rcp.give": Emit($"recipe give {GetRef(arg).Selector} {id}"); return null;
            case "rcp.take": Emit($"recipe take {GetRef(arg).Selector} {id}"); return null;
            case "loot.give": Emit($"loot give {GetRef(arg).Selector} loot {id}"); return null;
            case "loot.drop": { var p = EvalPos(arg); EmitCmd(At(p, c => $"loot spawn {c} loot {id}"), inv, p); return null; }
            case "loot.fill": { var p = EvalBlockPos(arg); EmitCmd(At(p, c => $"loot insert {c} loot {id}"), inv, p); return null; }
            case "adv.grant": Emit($"advancement grant {GetRef(arg).Selector} only {id}"); return null;
            case "adv.revoke": Emit($"advancement revoke {GetRef(arg).Selector} only {id}"); return null;
            default: return StoreT("success", $"if entity {SelWith(GetRef(arg).Selector, $"advancements={{{id}=true}}")}");
        }
    }
}
