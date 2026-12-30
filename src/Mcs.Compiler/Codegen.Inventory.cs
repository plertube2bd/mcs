using System.Text.RegularExpressions;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using Microsoft.CodeAnalysis.Operations;

namespace Mcs.Compiler;

/// InventoryLib (1.21.5+): an inventory of its own, drawn in the action bar with a font made from a style sheet.
///
/// The player's inventory slots are filled with invisible items, which turn the keys into something a datapack can see:
///   right click   the items are carrots on a stick: "used" statistic
///   F             the off hand holds a marked item: it is in the main hand afterwards
///   Q             "drop" statistic
///   left click    (1.21.11+) the items are piercing weapons without reach, with an enchantment of the pack that runs a function.
///                 Enchantments are read only when the world is opened, so these items come from a function of their own ("arm"):
///                 if that one cannot load, everything else still works
///   wheel / 1-9   SelectedItemSlot changes (the game does not tell which of the two it was)
///   movement keys the "input" of the player predicate
/// What was in the slots before is kept in storage <ns>:mcs_inv stash.p<Player.Id> until Disable. That entry is
/// removed only after the items are back, and never overwritten, so nothing is lost or doubled.
/// The contents are scores of the player: t<i> the number of the item (0 = empty), n<i> how many. The hotbar comes first,
/// then the grid. Moving items is done from slot to slot (score grab: where the item comes from), so they are never "in the hand".
public sealed partial class Codegen
{
    sealed class InvItemDef
    {
        public required int Number;
        public required IFieldSymbol Field;
        public int MaxStack = 1;
        public ExpressionSyntax? IconAt, OnUse;
        public string? Name;
        public required SyntaxNode At;
        public SemanticModel Model = null!;
    }

    sealed class InvDef
    {
        public required string Id;
        public required SemanticModel Model;
        public required SyntaxNode At;
        public ExpressionSyntax? Style;
        public int Slots, ShowFor, Columns, Rows;
        public string? Grid;                                            // its id
        public bool ShowNames;
        public List<InvKey> Keys = new();
        public List<(string Text, int Width)> Messages = new();         // the score msg is the place in here + 1
        public int Total => Slots + Columns * Rows;

        public int Message(string text, SyntaxNode at)
        {
            int i = Messages.FindIndex(m => m.Text == text);
            if (i >= 0) return i + 1;
            var (width, unknown) = InventoryBake.TextWidth(text);
            if (unknown is { } c) throw new UnsupportedException(at, $"The width of '{c}' is not known, so this text cannot be centred above the inventory. Use Latin letters, digits, Hangul, kana or Chinese characters.");
            Messages.Add((text, width));
            return Messages.Count;
        }
    }

    sealed record InvKey(string Key, ExpressionSyntax Handler, string? With, string When);

    static readonly Dictionary<string, string> InvInputs = new()
    {
        ["Space"] = "jump", ["Shift"] = "sneak", ["Ctrl"] = "sprint", ["W"] = "forward", ["A"] = "left", ["S"] = "backward", ["D"] = "right",
    };

    readonly Dictionary<IFieldSymbol, InvItemDef> invItems = new(SymbolEqualityComparer.Default);
    readonly Dictionary<IFieldSymbol, InvDef> invDefs = new(SymbolEqualityComparer.Default);

    static bool IsInvType(ITypeSymbol? t, string name) => t?.Name == name && t.ContainingNamespace?.ToDisplayString() == "InventoryLib";

    string InvObj(InvDef d, string name) => $"{ns}.inv.{d.Id}.{name}";
    string InvTag(InvDef d) => $"mcs.{ns}.inv.{d.Id}";
    string InvFn(string name) => $"{ns}:__inv/{name}";
    string InvFn(InvDef d, string name) => $"{ns}:__inv/{d.Id}/{name}";
    string InvStore => $"{ns}:mcs_inv";
    string InvMark(string? kind) => $"*[custom_data~{{mcs_inv:{{ns:\"{ns}\"{(kind == null ? "" : $",k:\"{kind}\"")}}}}}]";
    /// a predicate: is this key down?
    string InvDown(string key)
    {
        string input = $"{{\"input\":{{\"{InvInputs[key]}\":true}}";
        string player = prof.NewEntityPredicates ? $"\"minecraft:type_specific/player\":{input}}}" : $"\"type_specific\":{{\"type\":\"minecraft:player\",{input[1..]}}}";
        return $"predicate {LootTerm("condition", "entity_properties", $"\"entity\":\"this\",\"predicate\":{{{player}}}")}";
    }

    const string InvClickMark = "*[custom_data~{mcs_inv:{c:1b}}]";
    string InvClickItem => InvKeyItem("lock").Replace("enchantments={vanishing_curse:1}", $"enchantments={{vanishing_curse:1,\"{ns}:mcs_inv_click\":1}}").Replace(",k:\"lock\"", ",k:\"lock\",c:1b")[..^1]
        + ",piercing_weapon={deals_knockback:false},attack_range={max_reach:0f,max_creative_reach:0f,hitbox_margin:0f}]";

    string InvKeyItem(string kind) => $"minecraft:carrot_on_a_stick[item_model=\"{ns}:mcs_inv/empty\",tooltip_display={{hide_tooltip:true}},custom_name=\"\",unbreakable={{}},"
        + $"enchantments={{vanishing_curse:1}},enchantment_glint_override=false,custom_data={{mcs_inv:{{ns:\"{ns}\",k:\"{kind}\"}}}}]";   // vanishing: gone when the player dies

    // ================================================================ declarations
    static string InvConst(SemanticModel model, ExpressionSyntax e, string what) =>
        model.GetConstantValue(e).Value as string ?? throw new UnsupportedException(e, $"{what} must be constant text.");

    static int InvNumber(SemanticModel model, ExpressionSyntax e, string what, int min, int max) =>
        model.GetConstantValue(e).Value is int n && n >= min && n <= max ? n : throw new UnsupportedException(e, $"{what} must be a constant from {min} to {max}.");

    static string InvId(SemanticModel model, ExpressionSyntax e) =>
        InvConst(model, e, "The id") is var id && Regex.IsMatch(id, "^[a-z0-9_]+$") ? id : throw new UnsupportedException(e, "Invalid id: use lowercase letters, digits and '_'.");

    void DeclareInventory(SemanticModel model, IFieldSymbol f, VariableDeclaratorSyntax v)
    {
        try
        {
            if (prof.Format < 71) throw new UnsupportedException(v, "InventoryLib needs Minecraft 1.21.5+ (this build also targets older versions). Use '#if MC_1_21_5_OR_GREATER' or raise the minimum target version.");
            if (v.Initializer?.Value is not { } init) throw new UnsupportedException(v, $"{f.Name} needs a value: static {f.Type.Name} {f.Name} = new {f.Type.Name}(\"{Snake(f.Name)}\"…);");
            if (f.Type.Name == "InvItem") DeclareInvItem(model, f, init); else DeclareInvWindow(model, f, init);
        }
        catch (UnsupportedException e) { Error(e.Node, e.Message); }
    }

    void DeclareInvItem(SemanticModel model, IFieldSymbol f, ExpressionSyntax init)
    {
        if (init is not BaseObjectCreationExpressionSyntax { ArgumentList: { } args } oc) throw new UnsupportedException(init, "Expected new InvItem(\"id\", \"Name\") { Icon = \"…\" }.");
        var given = ((IObjectCreationOperation)model.GetOperation(oc)!).Arguments.Where(a => a.ArgumentKind != ArgumentKind.DefaultValue).ToDictionary(a => a.Parameter!.Name, a => (ExpressionSyntax)a.Value.Syntax);
        InvId(model, given.GetValueOrDefault("id") ?? args.Arguments[0].Expression);
        var d = new InvItemDef { Number = invItems.Count + 1, Field = f, At = oc, Model = model, Name = given.TryGetValue("name", out var named) ? InvConst(model, named, "The name") : null };
        foreach (var x in oc.Initializer?.Expressions ?? default)
        {
            if (x is not AssignmentExpressionSyntax { Left: IdentifierNameSyntax p } set) continue;
            switch (p.Identifier.ValueText)
            {
                case "Icon": d.IconAt = set.Right; break;
                case "MaxStack": d.MaxStack = InvNumber(model, set.Right, "MaxStack", 1, 99); break;
                case "OnUse": d.OnUse = set.Right; break;
            }
        }
        if (d.IconAt == null) throw new UnsupportedException(oc, "An InvItem needs an Icon: a PNG next to the source file (\"icons/key.png\"), or a texture of the game (\"minecraft:item/redstone\").");
        invItems[f] = d;
    }

    void DeclareInvWindow(SemanticModel model, IFieldSymbol f, ExpressionSyntax init)
    {
        var calls = new List<(string Op, IMethodSymbol M, ExpressionSyntax Node)>();
        for (var e = Unparen(init); ;)
        {
            var sym = model.GetSymbolInfo(e).Symbol as IMethodSymbol;
            string? op = Intrinsic(sym);
            if (op is not ("inv.new" or "inv.style" or "inv.hotbar" or "inv.grid" or "inv.names" or "inv.on")) throw new UnsupportedException(e, "Expected new VirtualInventory(\"id\").Hotbar(…)… written out here.");
            calls.Insert(0, (op, sym!, e));
            if (op == "inv.new") break;
            e = Unparen(((MemberAccessExpressionSyntax)((InvocationExpressionSyntax)e).Expression).Expression);
        }
        InvDef? d = null;
        foreach (var (op, _, node) in calls)
        {
            var o = model.GetOperation(node);
            var given = (o is IInvocationOperation io ? io.Arguments : ((IObjectCreationOperation)o!).Arguments)
                .Where(a => a.ArgumentKind != ArgumentKind.DefaultValue).ToDictionary(a => a.Parameter!.Name, a => (ExpressionSyntax)a.Value.Syntax);
            switch (op)
            {
                case "inv.new":
                    d = new InvDef { Id = InvId(model, given["id"]), Model = model, At = node };
                    if (invDefs.Values.Any(x => x.Id == d.Id)) throw new UnsupportedException(node, $"There are two inventories with the id '{d.Id}'.");
                    break;
                case "inv.style":
                    if (d!.Style != null) throw new UnsupportedException(given["file"], "An inventory has one style sheet.");
                    d.Style = given["file"];
                    break;
                case "inv.hotbar":
                    if (d!.Slots > 0) throw new UnsupportedException(node, "An inventory has one hotbar.");
                    d.Slots = InvNumber(model, given["slots"], "The number of slots", 1, 9);
                    if (given.TryGetValue("showFor", out var sf)) d.ShowFor = InvNumber(model, sf, "showFor", 0, 72000);
                    break;
                case "inv.grid":
                    if (d!.Grid != null) throw new UnsupportedException(node, "An inventory has one grid.");
                    d.Grid = InvId(model, given["id"]);
                    if (d.Grid is "hotbar" or "message") throw new UnsupportedException(given["id"], $"'{d.Grid}' is taken: the style sheet uses #{d.Grid}. Choose another id.");
                    d.Columns = InvNumber(model, given["columns"], "The number of columns", 1, 9);
                    d.Rows = InvNumber(model, given["rows"], "The number of rows", 1, 6);
                    break;
                case "inv.names": d!.ShowNames = true; break;
                case "inv.on":
                {
                    string? Name(string arg, string example) => !given.TryGetValue(arg, out var e) ? null
                        : (model.GetSymbolInfo(Unparen(e)).Symbol as IFieldSymbol)?.Name ?? throw new UnsupportedException(e, $"'{arg}' must be a constant ({example}).");
                    string key = Name("key", "Key.F")!, when = Name("when", "InvState.Open") ?? "Any";
                    string? with = Name("with", "Key.Shift");
                    if (with != null && !InvInputs.ContainsKey(with)) throw new UnsupportedException(given["with"], $"Key.{with} cannot be held: 'with' takes {string.Join(", ", InvInputs.Keys)}.");
                    if (with == key) throw new UnsupportedException(given["with"], $"Key.{key} cannot be combined with itself.");
                    if (key == "LeftClick" && prof.Format < 94) throw new UnsupportedException(given["key"], "Key.LeftClick needs Minecraft 1.21.11+ (this build also targets older versions). Use '#if MC_1_21_11_OR_GREATER' or raise the minimum target version.");
                    d!.Keys.Add(new(key, given["handler"], with, when));
                    break;
                }
            }
        }
        if (d!.Slots == 0) throw new UnsupportedException(init, "The inventory has no slots: add .Hotbar(9).");
        if (d.Grid == null && d.Keys.FirstOrDefault(k => k.When == "Open") is { } never) throw new UnsupportedException(never.Handler, "This never runs: an inventory without .Grid(…) cannot be opened.");
        invDefs[f] = d;
    }

    // ================================================================ use in code
    InvDef InvOf(ExpressionSyntax e) => cur.Model.GetSymbolInfo(Unparen(e)).Symbol is IFieldSymbol f && invDefs.TryGetValue(f, out var d) ? d
        : throw new UnsupportedException(e, "Expected a static VirtualInventory field.");

    InvItemDef InvItemOf(ExpressionSyntax e) => cur.Model.GetSymbolInfo(Unparen(e)).Symbol is IFieldSymbol f && invItems.TryGetValue(f, out var d) ? d
        : throw new UnsupportedException(e, "Expected a static InvItem field.");

    /// bag[player]
    (InvDef Def, string Player) InvPlayer(ExpressionSyntax e) => Unparen(e) is ElementAccessExpressionSyntax ea
        ? (InvOf(ea.Expression), SingleSel(ea.ArgumentList.Arguments[0].Expression))
        : throw new UnsupportedException(e, "Write the inventory and the player together: bag[player].Add(…).");

    Operand? EmitInventory(string name, InvocationExpressionSyntax inv)
    {
        var recv = ((MemberAccessExpressionSyntax)inv.Expression).Expression;
        var a = IaArgs(inv);
        if (name is "inv.enable" or "inv.disable")
        {
            Emit($"execute as {GetRef(a["players"]).Selector} at @s run function {InvFn(InvOf(recv), name[4..])}");
            return null;
        }
        if (name is "inv.open" or "inv.close" or "inv.toggle")
        {
            var o = InvOf(recv);
            if (o.Grid == null) throw new UnsupportedException(inv, "This inventory has nothing to open: add .Grid(\"pack\", columns: 9, rows: 3) to it.");
            Emit($"execute as {GetRef(a["players"]).Selector} at @s run function {InvFn(o, name[4..])}");
            return null;
        }
        if (name == "inv.message")
        {
            var o = InvOf(recv);
            if (cur.Model.GetConstantValue(a["text"]).Value is not string text)
                throw new UnsupportedException(a["text"], "The text must be constant: it is centred when compiling. Texts with values: player.SendMessage(…) or player.Title(…).");
            int k = o.Message(text, a["text"]);
            SetHolder(H("#inv.n"), a.TryGetValue("ticks", out var tk) ? EvalNum(tk, VK.Int) : new ConstOp(60));
            Emit($"scoreboard players set {H("#inv.m")} {k}");
            Emit($"execute as {GetRef(a["players"]).Selector} at @s run function {InvFn(o, "message")}");
            return null;
        }
        if (name is "inv.new" or "inv.style" or "inv.hotbar" or "inv.grid" or "inv.names" or "inv.on") throw new UnsupportedException(inv, "An inventory is described in a static field, not in a method.");
        var (d, who) = InvPlayer(recv);
        void Item() { var i = InvItemOf(a["item"]); Emit($"scoreboard players set {H("#inv.t")} {i.Number}"); Emit($"scoreboard players set {H("#inv.m")} {i.MaxStack}"); }
        void Amount() => SetHolder(H("#inv.n"), a.TryGetValue("count", out var n) ? EvalNum(n, VK.Int) : new ConstOp(1));
        void Call(string fn) => Emit($"execute as {who} at @s run function {InvFn(d, fn)}");
        Operand Result(string holder) { string t = Temp(); Emit($"scoreboard players operation {t} = {holder}"); return new ScoreOp(t); }
        Emit($"scoreboard players set {H("#inv.ok")} 0");    // the result when the player is not online
        switch (name)
        {
            case "inv.add": Amount(); Item(); Call("add"); return Result(H("#inv.ok"));
            case "inv.take": Amount(); Item(); Call("take"); return Result(H("#inv.ok"));
            case "inv.takesel": Amount(); Call("take_selected"); return Result(H("#inv.ok"));
            case "inv.count": Item(); Emit($"scoreboard players set {H("#inv.c")} 0"); Call("count"); return Result(H("#inv.c"));
            case "inv.has": Item(); Emit($"scoreboard players set {H("#inv.c")} 0"); Call("count"); return StoreT("success", $"if score {H("#inv.c")} matches 1..");
            case "inv.selected": Emit($"scoreboard players set {H("#inv.t")} 0"); Call("current"); return StoreT("success", $"if score {H("#inv.t")} matches {InvItemOf(a["item"]).Number}");
            case "inv.clear": Call("clear"); return null;
            case "inv.grab" or "inv.move":
                if (d.Grid == null) throw new UnsupportedException(inv, "This moves items between the hotbar and the grid: add .Grid(\"pack\", columns: 9, rows: 3) to the inventory.");
                Call(name[4..]);
                return null;
            case "inv.show": Call("show"); return null;
        }
        throw new UnsupportedException(inv, $"Cannot use '{name}' here.");
    }

    Operand InvProp(string name, ExpressionSyntax e)
    {
        var (d, who) = InvPlayer(e);
        return name == "inv.enabled" ? StoreT("success", $"if entity {SelWith(who, $"tag={InvTag(d)}")}")
            : name == "inv.isopen" ? StoreT("success", $"if score {who} {InvObj(d, "open")} matches 1")
            : StoreT("result", $"run scoreboard players get {who} {InvObj(d, "sel")}");
    }

    // ================================================================ functions
    IEnumerable<string> InvCall(SemanticModel model, ExpressionSyntax handler, InvDef d)
    {
        var info = model.GetSymbolInfo(Unparen(handler));
        if ((info.Symbol ?? info.CandidateSymbols.FirstOrDefault()) is not IMethodSymbol { IsStatic: true } m || !fns.TryGetValue(m, out var fn))
            throw new UnsupportedException(handler, "The handler must be the name of a static method: static void OnKey(Player p) { … }");
        if (fn.Params.Any(p => !(p.Value is ScoreVar { Kind: VK.Int } || p.Value is RefVar && ClassOf(p.Key.Type)?.IsPlayer == true)) || fn.Params.Values.Count(p => p is ScoreVar) > 1)
            throw new UnsupportedException(handler, $"{m.Name} can take a Player and an int (the number of the selected slot, from 0).");
        return CallHandler(fn, $"@s {InvObj(d, "sel")}");
    }

    InventoryBake.Icon InvIcon(InvItemDef item, ref Vanilla? jar)
    {
        var at = item.IconAt!;
        string s = InvConst(item.Model, at, "Icon");
        if (s.StartsWith("minecraft:"))
        {
            // the pack names the game's texture, it does not copy it: only its width is needed here
            string path = s[10..].EndsWith(".png") ? s[10..^4] : s[10..];
            jar ??= Vanilla.Open(prof.Last);
            if (jar == null)
            {
                FontWarning(at, $"No Minecraft {prof.Last} client jar was found (Prism Launcher, ~/.minecraft or MCS_CLIENT_JAR): the width of {s} is not known, so the slots after it may be a few pixels off. A PNG of your own does not have this problem.");
                return new($"minecraft:{path}.png", 16, 16, null);
            }
            var bytes = jar.ReadBytes($"assets/minecraft/textures/{path}.png") ?? throw new UnsupportedException(at, $"Minecraft {prof.Last} has no texture {s}.");
            var img = ModelBake.DecodePng(bytes) ?? throw new UnsupportedException(at, $"{s} cannot be read. Use a PNG of your own.");
            if (img.W != img.H) throw new UnsupportedException(at, $"{s} is {img.W} × {img.H} pixels: an icon must be square (animated textures do not work).");
            int w = img.W;
            while (w > 1 && Enumerable.Range(0, img.H).All(y => img.Rgba[(y * img.W + w - 1) * 4 + 3] == 0)) w--;
            return new($"minecraft:{path}.png", w, img.H, null);
        }
        string file = BesideSource(at, s);
        if (!File.Exists(file)) throw new UnsupportedException(at, $"Icon not found: {file}");
        var own = ModelBake.DecodePng(File.ReadAllBytes(file)) ?? throw new UnsupportedException(at, $"{s} is not a PNG the compiler can read (8 bits per channel, not interlaced).");
        if (own.W > own.H || own.H > 128) throw new UnsupportedException(at, $"{s} is {own.W} × {own.H} pixels: an icon is drawn 16 pixels high, may not be wider than high, and has at most 128 × 128 pixels.");
        return new(null, own.W, own.H, own.Rgba);
    }

    void FinishInventories(List<string> load)
    {
        if (invDefs.Count == 0) return;
        try
        {
            Vanilla? jar = null;
            try
            {
                var items = invItems.Values.OrderBy(i => i.Number).ToList();
                var icons = items.Select(i => InvIcon(i, ref jar)).ToList();
                foreach (var (path, bytes) in InventoryBake.Common(ns)) pack.ResourceFiles[path] = bytes;
                InvShared();
                foreach (var d in invDefs.Values) FinishInventory(load, d, items, icons);
            }
            finally { jar?.Dispose(); }
        }
        catch (UnsupportedException e) { Error(e.Node, e.Message); }
        catch (InvCss.Error e) { Diags.Add(e.Diag); }
    }

    /// What does not depend on the inventory: the key items and the stash.
    void InvShared()
    {
        IaNeedPid();
        string lockItem = InvMark("lock"), f = InvMark("f"), n = H("#inv.x"), ok = H("#inv.ok"), tmp = $"mcs.{ns}.inv_tmp", drop = $"mcs.{ns}.inv_out";
        var slots = Enumerable.Range(0, 36).Select(i => $"container.{i}").ToList();
        var fill = slots.Select(s => $"execute unless items entity @s {s} {lockItem} run item replace entity @s {s} with {InvKeyItem("lock")}").ToList();
        // anything else that got into a slot is not deleted: it falls to the ground
        var relock = slots.Select(s => $"execute if items entity @s {s} * unless items entity @s {s} {InvMark(null)} run function {InvFn("eject")} {{s:\"{s}\"}}").Concat(fill).ToList();
        relock.Add($"execute store result score {n} run clear @s {lockItem} 0");
        relock.Add($"execute if score {n} matches 37.. run function {InvFn("reset")}");   // more were at the cursor or in the crafting grid
        pack.Functions[InvFn("relock")] = relock;
        pack.Functions[InvFn("reset")] = fill.Prepend($"clear @s {lockItem}").ToList();
        pack.Functions[InvFn("relock_f")] = new()
        {
            $"execute if items entity @s weapon.offhand * unless items entity @s weapon.offhand {InvMark(null)} run function {InvFn("eject")} {{s:\"weapon.offhand\"}}",
            $"clear @s {f}",
            $"item replace entity @s weapon.offhand with {InvKeyItem("f")}",
        };
        pack.Functions[InvFn("eject")] = new()
        {
            $"summon minecraft:item ~ ~ ~ {{Tags:[\"{drop}\"],Item:{{id:\"minecraft:stone\",count:1}},PickupDelay:20s}}",
            $"$item replace entity @e[type=minecraft:item,tag={drop},limit=1] contents from entity @s $(s)",
            $"$item replace entity @s $(s) with minecraft:air",
            $"tag @e[type=minecraft:item,tag={drop}] remove {drop}",
        };

        pack.Functions[InvFn("id")] = new()
        {
            $"execute unless score @s {IaPidObj} matches 1.. run function {IaFn("newpid")}",
            $"execute store result storage {InvStore} a.id int 1 run scoreboard players get @s {IaPidObj}",
        };
        // an older stash (someone removed the tag by hand) is kept: the slots are then handled by relock
        pack.Functions[InvFn("stash")] = new()
        {
            $"scoreboard players set {ok} 1",
            $"$execute if data storage {InvStore} stash.p$(id) run return 0",
            $"$execute store success score {ok} run data modify storage {InvStore} stash.p$(id).items set from entity @s Inventory",
            $"execute if score {ok} matches 0 run return 0",
            $"$execute if items entity @s weapon.offhand * run data modify storage {InvStore} stash.p$(id).off set from entity @s equipment.offhand",
            "item replace entity @s weapon.offhand with minecraft:air",
        };
        pack.Functions[InvFn("stash")].AddRange(slots.Select(s => $"item replace entity @s {s} with minecraft:air"));
        string holder = $"@e[type=minecraft:item_display,tag={tmp},limit=1]";
        pack.Functions[InvFn("restore")] = new()
        {
            $"data remove storage {InvStore} w",
            $"$data modify storage {InvStore} w set from storage {InvStore} stash.p$(id)",
            $"summon minecraft:item_display ~ ~ ~ {{Tags:[\"{tmp}\"]}}",
            $"execute if data storage {InvStore} w.items[0] run function {InvFn("back")}",
            $"execute if data storage {InvStore} w.off run data modify entity {holder} item set from storage {InvStore} w.off",
            $"execute if data storage {InvStore} w.off run item replace entity @s weapon.offhand from entity {holder} contents",
            $"kill @e[type=minecraft:item_display,tag={tmp}]",
            $"data remove storage {InvStore} w",
            $"$data remove storage {InvStore} stash.p$(id)",
        };
        pack.Functions[InvFn("back")] = new()
        {
            $"item replace entity {holder} contents with minecraft:air",
            $"data modify entity {holder} item set from storage {InvStore} w.items[0]",
            $"data modify storage {InvStore} a.s set from storage {InvStore} w.items[0].Slot",
            $"function {InvFn("put")} with storage {InvStore} a",
            $"data remove storage {InvStore} w.items[0]",
            $"execute if data storage {InvStore} w.items[0] run function {InvFn("back")}",
        };
        pack.Functions[InvFn("put")] = new() { $"$item replace entity @s container.$(s) from entity {holder} contents" };

        // the events of the keys, for whichever inventory the player uses
        Source("use:minecraft:carrot_on_a_stick", $"{ns}.ev.use.carrot_on_a_stick", "minecraft.used:minecraft.carrot_on_a_stick").Raw
            .AddRange(invDefs.Values.Select(d => $"execute if entity @s[tag={InvTag(d)}] run function {InvFn(d, "use")}"));
        const string dropStat = "minecraft.custom:minecraft.drop";
        Source("stat:" + dropStat, $"{ns}.ev.inv_drop", dropStat).Raw
            .AddRange(invDefs.Values.Select(d => $"execute if entity @s[tag={InvTag(d)}] run function {InvFn(d, "drop")}"));
        var left = invDefs.Values.Where(d => d.Keys.Any(k => k.Key == "LeftClick")).ToList();
        if (left.Count == 0) return;
        pack.Functions[InvFn("left")] = left.Select(d => $"execute if entity @s[tag={InvTag(d)}] at @s run function {InvFn(d, "left")}").ToList();
        pack.Functions[InvFn("arm")] = Enumerable.Range(0, 9).Select(i => $"execute if items entity @s container.{i} {lockItem} run item replace entity @s container.{i} with {InvClickItem}").ToList();
        pack.DataFiles[$"{ns}/enchantment/mcs_inv_click.json"] = $"{{\"description\":\"\",\"supported_items\":\"minecraft:carrot_on_a_stick\",\"weight\":1,\"max_level\":1,\"min_cost\":{{\"base\":1,\"per_level_above_first\":0}},"
            + $"\"max_cost\":{{\"base\":1,\"per_level_above_first\":0}},\"anvil_cost\":0,\"slots\":[\"mainhand\"],\"effects\":{{\"minecraft:post_piercing_attack\":[{{\"effect\":{{\"type\":\"minecraft:run_function\",\"function\":\"{InvFn("left")}\"}}}}]}}}}\n";
    }

    void FinishInventory(List<string> load, InvDef d, List<InvItemDef> items, List<InventoryBake.Icon> icons)
    {
        string? css = d.Style == null ? null : BesideSource(d.Style, InvConst(d.Model, d.Style, "The style sheet"));
        if (css != null && !File.Exists(css)) throw new UnsupportedException(d.Style!, $"Style sheet not found: {css}");
        int maxStack = items.Select(i => i.MaxStack).DefaultIfEmpty(1).Max();
        var style = InvCss.Load(css, d.Grid);
        if (d.ShowNames)
        {
            if (items.All(i => i.Name == null)) throw new UnsupportedException(d.At, "ShowNames: no InvItem has a name (new InvItem(\"key\", \"Key\")).");
            foreach (var i in items.Where(i => i.Name != null)) d.Message(i.Name!, i.At);
        }
        bool grid = d.Grid != null, messages = d.Messages.Count > 0;
        int states = grid ? 4 : 2;
        var baked = InventoryBake.Bake(style, d.Slots, d.Columns, d.Rows, icons, maxStack, d.Messages.Select(m => m.Width).ToList(), ns, d.Id);
        foreach (var (path, bytes) in baked.Files) pack.ResourceFiles[path] = bytes;
        if (baked.TooLarge) FontWarning(d.At, "The pictures of this inventory may not fit into one font texture (256 × 256), and then some are drawn behind others: use smaller icons or fewer items.");

        string tag = InvTag(d);
        string T(int i) => "@s " + InvObj(d, "t" + i);
        string N(int i) => "@s " + InvObj(d, "n" + i);
        string sel = "@s " + InvObj(d, "sel"), last = "@s " + InvObj(d, "last"), hold = "@s " + InvObj(d, "hold"), show = "@s " + InvObj(d, "show"), draw = "@s " + InvObj(d, "draw");
        string open = "@s " + InvObj(d, "open"), grab = "@s " + InvObj(d, "grab"), msg = "@s " + InvObj(d, "msg"), msgt = "@s " + InvObj(d, "msgt");
        string isOpen = $"if score {open} matches 1";
        string t = H("#inv.t"), n = H("#inv.n"), m = H("#inv.m"), c = H("#inv.c"), r = H("#inv.r"), x = H("#inv.x"), ok = H("#inv.ok"), step = H("#inv.d");
        string table = $"t_{d.Id}";
        string F(string name) => InvFn(d, name);
        var all = Enumerable.Range(0, d.Total).ToList();
        void Fn(string name, IEnumerable<string> cmds) => pack.Functions[F(name)] = cmds.ToList();
        bool Covers(InvKey k, bool opened) => k.When == "Any" || k.When == (opened ? "Open" : "Closed");
        bool Bound(string key, string? with, bool opened) => d.Keys.Any(k => k.Key == key && k.With == with && Covers(k, opened));
        // What a key does. A handler can open or close the inventory, so the state is looked at once, before the first one.
        // A handler for a combination (Shift + F) runs instead of those for the key alone.
        List<string> Press(string name, string key, List<string>? whenOpen = null, List<string>? whenClosed = null)
        {
            List<string> Body(bool opened, string suffix)
            {
                var cmds = new List<string>();
                var mine = d.Keys.Where(k => k.Key == key && Covers(k, opened)).ToList();
                foreach (var g in mine.Where(k => k.With != null).GroupBy(k => k.With!))
                {
                    string fn = $"{name}{suffix}_{g.Key.ToLowerInvariant()}";
                    Fn(fn, g.SelectMany(k => InvCall(d.Model, k.Handler, d)));
                    cmds.Add($"execute if {InvDown(g.Key)} run return run function {F(fn)}");
                }
                var plain = mine.Where(k => k.With == null).SelectMany(k => InvCall(d.Model, k.Handler, d)).ToList();
                cmds.AddRange(plain.Count > 0 ? plain : (opened ? whenOpen : whenClosed) ?? []);
                return cmds;
            }
            var closed = Body(false, "");
            if (!grid || whenOpen == null && d.Keys.All(k => k.Key != key || k.When == "Any")) return closed;
            Fn(name + "_open", Body(true, "_open"));
            return [$"execute {isOpen} run return run function {F(name + "_open")}", .. closed];
        }
        bool left = d.Keys.Any(k => k.Key == "LeftClick");
        var held = d.Keys.Select(k => k.Key).Where(InvInputs.ContainsKey).Distinct().ToList();       // keys that are looked at every tick

        foreach (var o in all.SelectMany(i => new[] { "t" + i, "n" + i }).Concat(["sel", "last", "hold", "show", "draw", .. grid ? ["open", "grab"] : Array.Empty<string>(), .. messages ? ["msg", "msgt"] : Array.Empty<string>(), .. held.Select(k => "k_" + k.ToLowerInvariant())])) load.Add($"scoreboard objectives add {InvObj(d, o)} dummy");
        string Snbt(string[] l) => "[" + string.Join(",", l.Select(Json.Str)) + "]";
        load.Add($"data modify storage {InvStore} {table} set value {{g:[{string.Join(",", baked.Slots.Select(Snbt))}],c:[{string.Join(",", baked.Counts.Select(Snbt))}]}}");
        if (messages)
        {
            string colour = $"#{style.Message.R:x2}{style.Message.G:x2}{style.Message.B:x2}";
            string Part(string s) => $"{{\"text\":{Json.Str(s)},\"font\":\"{baked.Font}\",\"shadow_color\":0}}";
            load.Add($"data modify storage {InvStore} {table}.m set value {Snbt([" ", .. d.Messages.Select((m, i) => $",{Part(baked.Messages[i].Before)},{{\"text\":{Json.Str(m.Text)},\"font\":\"{ns}:mcs_inv/text\",\"color\":\"{colour}\"}},{Part(baked.Messages[i].After)}")])}");
        }

        // ---- contents
        // slot by slot: an inventory that got more slots in a newer version of the pack keeps its contents
        string init = $"execute unless score {T(d.Total - 1)} = {T(d.Total - 1)} run function {F("init")}";
        Fn("init", all.SelectMany(i => new[] { $"execute unless score {T(i)} = {T(i)} run scoreboard players set {N(i)} 0", $"execute unless score {T(i)} = {T(i)} run scoreboard players set {T(i)} 0" })
            .Prepend($"execute unless score {sel} = {sel} run scoreboard players set {sel} 0"));
        Fn("current", all.Select(i => $"execute if score {sel} matches {i} run scoreboard players operation {t} = {T(i)}").Prepend($"scoreboard players set {t} 0"));
        Fn("count", all.Select(i => $"execute if score {T(i)} = {t} run scoreboard players operation {c} += {N(i)}").Prepend($"scoreboard players set {c} 0"));
        Fn("clear", [.. all.SelectMany(i => new[] { $"scoreboard players set {T(i)} 0", $"scoreboard players set {N(i)} 0" }), $"function {F("show")}"]);
        Fn("add", [
            init,
            $"execute if score {n} matches ..0 run return 0",
            $"scoreboard players set {c} 0",
            .. all.SelectMany(i => new[]
            {
                $"execute if score {T(i)} = {t} run scoreboard players operation {c} += {m}",
                $"execute if score {T(i)} = {t} run scoreboard players operation {c} -= {N(i)}",
                $"execute if score {T(i)} matches 0 run scoreboard players operation {c} += {m}",
            }),
            $"execute unless score {c} >= {n} run return 0",      // all or nothing
            $"scoreboard players set {ok} 1",
            .. all.Select(i => $"execute if score {n} matches 1.. if score {T(i)} = {t} run function {F($"add{i}")}"),
            .. all.Select(i => $"execute if score {n} matches 1.. if score {T(i)} matches 0 run function {F($"add{i}")}"),
            $"function {F("show")}",
        ]);
        Fn("take", [
            init,
            $"execute if score {n} matches ..0 run return 0",
            $"function {F("count")}",
            $"execute unless score {c} >= {n} run return 0",
            $"scoreboard players set {ok} 1",
            .. all.AsEnumerable().Reverse().Select(i => $"execute if score {n} matches 1.. if score {T(i)} = {t} run function {F($"take{i}")}"),
            $"function {F("show")}",
        ]);
        Fn("take_selected", [init, .. all.Select(i => $"execute if score {sel} matches {i} run function {F($"use{i}")}")]);
        foreach (int i in all)
        {
            Fn($"add{i}", [
                $"scoreboard players operation {T(i)} = {t}",
                $"scoreboard players operation {r} = {m}",
                $"scoreboard players operation {r} -= {N(i)}",
                $"scoreboard players operation {r} < {n}",
                $"scoreboard players operation {N(i)} += {r}",
                $"scoreboard players operation {n} -= {r}",
            ]);
            string empty = $"execute if score {N(i)} matches ..0 run scoreboard players set {T(i)} 0";
            Fn($"take{i}", [
                $"scoreboard players operation {r} = {N(i)}",
                $"scoreboard players operation {r} < {n}",
                $"scoreboard players operation {N(i)} -= {r}",
                $"scoreboard players operation {n} -= {r}",
                empty,
            ]);
            Fn($"use{i}", [
                $"execute if score {n} matches ..0 run return 0",
                $"execute unless score {N(i)} >= {n} run return 0",
                $"scoreboard players operation {N(i)} -= {n}",
                empty,
                $"scoreboard players set {ok} 1",
                $"function {F("show")}",
            ]);
        }

        // ---- on and off
        Fn("enable", [
            $"execute if entity @s[tag={tag}] run return 0",
            .. invDefs.Values.Where(o => o != d).Select(o => $"execute if entity @s[tag={InvTag(o)}] run function {InvFn(o, "disable")}"),
            init,
            $"function {InvFn("id")}",
            $"function {InvFn("stash")} with storage {InvStore} a",
            $"execute if score {ok} matches 0 run return 0",
            $"tag @s add {tag}",
            $"function {InvFn("relock")}",
            $"function {InvFn("relock_f")}",
            $"execute store result score {last} run data get entity @s SelectedItemSlot",
            $"scoreboard players operation {sel} %= {ConstHolder(d.Slots)}",
            $"scoreboard players set {hold} 0",
            .. grid ? [$"scoreboard players set {open} 0", $"scoreboard players set {grab} -1"] : Array.Empty<string>(),
            .. messages ? [$"scoreboard players set {msg} 0", $"scoreboard players set {msgt} 0"] : Array.Empty<string>(),
            .. held.Select(k => $"scoreboard players set @s {InvObj(d, "k_" + k.ToLowerInvariant())} 1"),        // a key that is down already does not count
            .. left ? [
                $"function {InvFn("arm")}",
                $"execute unless items entity @s container.0 {InvClickMark} run tellraw @s {{\"text\":\"[{ns}] The left button works after the world is opened (or the server is started) again.\",\"color\":\"gray\"}}",
            ] : Array.Empty<string>(),
            $"function {F("show")}",
        ]);
        Fn("disable", [
            $"execute unless entity @s[tag={tag}] run return 0",
            $"function {InvFn("relock")}",
            $"function {InvFn("relock_f")}",
            $"clear @s {InvMark(null)}",
            $"tag @s remove {tag}",
            .. grid ? [$"scoreboard players set {open} 0"] : Array.Empty<string>(),
            "title @s actionbar \"\"",
            $"function {InvFn("id")}",
            $"function {InvFn("restore")} with storage {InvStore} a",
        ]);

        // ---- keys
        var use = new List<string>();
        if (!Bound("RightClick", null, false))
        {
            use.Add($"function {F("current")}");
            foreach (var i in items.Where(i => i.OnUse != null))
            {
                pack.Functions[F($"item{i.Number}")] = InvCall(i.Model, i.OnUse!, d).ToList();
                use.Add($"execute if score {t} matches {i.Number} run return run function {F($"item{i.Number}")}");   // the handler may change #inv.t
            }
        }
        // the game repeats a right click every 4 ticks while the button is held
        Fn("use", [
            $"scoreboard players operation {x} = {hold}",
            $"scoreboard players set {hold} 6",
            $"execute if score {x} matches 1.. run return 0",
            $"function {F("show")}",
            $"function {F("click")}",
        ]);
        // in the open inventory a click takes an item and puts it down again; with Shift it goes to the other part
        Fn("click", Press("click", "RightClick", Bound("RightClick", "Shift", true) ? [$"function {F("grab")}"]
            : [$"execute if {InvDown("Shift")} run return run function {F("move")}", $"function {F("grab")}"], use));
        Fn("drop", [
            $"kill @e[type=minecraft:item,distance=..16,nbt={{Item:{{components:{{\"minecraft:custom_data\":{{mcs_inv:{{ns:\"{ns}\"}}}}}}}}}}]",
            $"function {InvFn("relock")}",
            $"function {F("show")}",
            .. Press("on_q", "Q"),
        ]);
        Fn("f", [
            $"item replace entity @s weapon.mainhand with {InvKeyItem("lock")}",
            $"item replace entity @s weapon.offhand with {InvKeyItem("f")}",
            .. Press("on_f", "F"),
        ]);
        if (left) Fn("left", [$"function {F("show")}", .. Press("on_left", "LeftClick")]);
        foreach (var k in held)
            Fn("key_" + k.ToLowerInvariant(), [$"scoreboard players set @s {InvObj(d, "k_" + k.ToLowerInvariant())} 1", .. Press("on_" + k.ToLowerInvariant(), k)]);

        // the wheel goes through the hotbar, or through all slots of the open inventory; with Shift from row to row
        bool byRow = grid && !Bound("ScrollUp", "Shift", true) && !Bound("ScrollDown", "Shift", true);
        string wrap = $"scoreboard players operation {sel} %= {ConstHolder(d.Slots)}";
        Fn("scroll", [
            $"scoreboard players operation {last} += {step}",
            $"execute if score {step} matches 5.. run scoreboard players remove {step} 9",
            $"execute if score {step} matches ..-5 run scoreboard players add {step} 9",
            .. byRow ? [
                $"scoreboard players set {x} 0",
                $"execute {isOpen} if {InvDown("Shift")} run scoreboard players set {x} 1",
                $"execute if score {x} matches 0 run scoreboard players operation {sel} += {step}",
                $"execute if score {x} matches 1 run function {F("row")}",
            ] : new[] { $"scoreboard players operation {sel} += {step}" },
            .. grid ? [$"execute {isOpen} run scoreboard players operation {sel} %= {ConstHolder(d.Total)}", $"execute unless score {open} matches 1 run {wrap}"] : new[] { wrap },
            $"function {F("show")}",
            .. d.ShowNames ? [$"function {F("name")}"] : Array.Empty<string>(),
            // one function each: a handler may change the scratch score
            $"execute if score {step} matches 1.. run return run function {F("scroll_down")}",
            $"function {F("scroll_up")}",
        ]);
        Fn("scroll_down", Press("scroll_down", "ScrollDown"));
        Fn("scroll_up", Press("scroll_up", "ScrollUp"));
        if (byRow)
        {
            // on the screen the rows of the grid are above the hotbar
            var lines = Enumerable.Range(0, d.Rows).Select(y => Enumerable.Range(d.Slots + y * d.Columns, d.Columns).ToList()).Append(Enumerable.Range(0, d.Slots).ToList()).ToList();
            IEnumerable<string> To(int by, string when) => lines.SelectMany((l, y) => l.Select((slot, col) =>
            {
                var to = lines[(y + by + lines.Count) % lines.Count];
                return $"execute if score {step} matches {when} if score {r} matches {slot} run scoreboard players set {sel} {to[Math.Min(col, to.Count - 1)]}";
            }));
            Fn("row", [$"scoreboard players operation {r} = {sel}", .. To(1, "1.."), .. To(-1, "..-1")]);
        }

        // ---- opening, and moving items from slot to slot
        if (grid)
        {
            string st = H("#inv.st"), sn = H("#inv.sn"), dt = H("#inv.dt"), dn = H("#inv.dn"), g = H("#inv.g");
            string[] drop = [$"scoreboard players set {grab} -1", $"function {F("show")}"];
            Fn("open", [$"execute unless entity @s[tag={tag}] run return 0", $"scoreboard players set {open} 1", .. drop]);
            Fn("close", [$"execute unless entity @s[tag={tag}] run return 0", $"scoreboard players set {open} 0", wrap, .. drop]);
            Fn("toggle", [$"execute {isOpen} run return run function {F("close")}", $"function {F("open")}"]);
            // the slot of the score 'slot' ↔ two scratch scores
            IEnumerable<string> Read(string slot, string type, string count) => all.SelectMany(i => new[] { $"execute if score {slot} matches {i} run scoreboard players operation {type} = {T(i)}", $"execute if score {slot} matches {i} run scoreboard players operation {count} = {N(i)}" });
            IEnumerable<string> Write(string slot, string type, string count) => all.SelectMany(i => new[] { $"execute if score {slot} matches {i} run scoreboard players operation {T(i)} = {type}", $"execute if score {slot} matches {i} run scoreboard players operation {N(i)} = {count}" });
            IEnumerable<string> Max(string type) => items.Select(i => $"execute if score {type} matches {i.Number} run scoreboard players set {m} {i.MaxStack}");
            Fn("grab", [
                init,
                $"execute if score {grab} matches 0.. run return run function {F("place")}",
                $"function {F("current")}",
                $"execute if score {t} matches 0 run return 0",
                $"scoreboard players operation {grab} = {sel}",
                $"function {F("show")}",
            ]);
            Fn("place", [
                $"scoreboard players operation {g} = {grab}",
                .. drop,
                $"execute if score {g} = {sel} run return 0",
                .. Read(g, st, sn),
                $"execute if score {st} matches 0 run return 0",       // it was used up in the meantime
                .. Read(sel, dt, dn),
                $"execute if score {st} = {dt} run return run function {F("merge")}",
                .. Write(g, dt, dn),
                .. Write(sel, st, sn),
            ]);
            Fn("merge", [
                .. Max(st),
                $"scoreboard players operation {m} -= {dn}",
                $"scoreboard players operation {m} < {sn}",
                $"scoreboard players operation {dn} += {m}",
                $"scoreboard players operation {sn} -= {m}",
                $"execute if score {sn} matches ..0 run scoreboard players set {st} 0",
                .. Write(g, st, sn),
                .. Write(sel, dt, dn),
            ]);
            IEnumerable<string> Fill(IEnumerable<int> to) => to.Select(i => $"execute if score {n} matches 1.. if score {T(i)} = {t} run function {F($"add{i}")}")
                .Concat(to.Select(i => $"execute if score {n} matches 1.. if score {T(i)} matches 0 run function {F($"add{i}")}"));
            Fn("fill_grid", Fill(all.Skip(d.Slots)));
            Fn("fill_hotbar", Fill(all.Take(d.Slots)));
            Fn("move", [
                init,
                .. Read(sel, t, n),
                $"execute if score {t} matches 0 run return 0",
                .. Max(t),
                $"execute if score {sel} matches ..{d.Slots - 1} run function {F("fill_grid")}",
                $"execute if score {sel} matches {d.Slots}.. run function {F("fill_hotbar")}",
                $"execute if score {n} matches ..0 run scoreboard players set {t} 0",
                .. Write(sel, t, n),                                      // what did not fit stays
                .. drop,
            ]);
        }

        // ---- the text above
        if (messages)
        {
            Fn("message", [
                $"scoreboard players operation {msg} = {m}",
                $"scoreboard players operation {msgt} = {n}",
                $"function {F("show")}",
                $"scoreboard players operation {show} > {n}",
            ]);
            Fn("message_end", [$"scoreboard players set {msg} 0", $"scoreboard players set {draw} 0"]);
        }
        if (d.ShowNames)
            Fn("name", [
                $"function {F("current")}",
                $"scoreboard players set {msg} 0",
                .. items.Where(i => i.Name != null).Select(i => $"execute if score {t} matches {i.Number} run scoreboard players set {msg} {d.Message(i.Name!, i.At)}"),
                $"scoreboard players set {msgt} 40",
            ]);

        // ---- drawing
        Fn("show", [$"scoreboard players set {show} {Math.Max(1, d.ShowFor)}", $"scoreboard players set {draw} 0"]);
        int RowOf(int i) => i < d.Slots ? 0 : 1 + (i - d.Slots) / d.Columns;
        void Draw(string suffix, List<int> slots, List<(string Text, string Font)> line, List<string> first)
        {
            Fn("draw" + suffix, [
                .. first,
                .. slots.SelectMany<int, string>(i =>
                [
                    $"scoreboard players operation {x} = {T(i)}",
                    .. Enumerable.Repeat($"scoreboard players operation {x} += {x}", states / 2),
                    $"execute if score {sel} matches {i} run scoreboard players add {x} 1",
                    .. grid ? [$"execute if score {grab} matches {i} run scoreboard players add {x} 2"] : Array.Empty<string>(),
                    $"execute store result storage {InvStore} a.g{i} int 1 run scoreboard players get {x}",
                    $"scoreboard players operation {x} = {N(i)}",
                    $"scoreboard players operation {x} += {x}",
                    $"execute if score {sel} matches {i} run scoreboard players add {x} 1",
                    $"execute store result storage {InvStore} a.c{i} int 1 run scoreboard players get {x}",
                ]),
                .. messages ? [$"execute store result storage {InvStore} a.m int 1 run scoreboard players get {msg}"] : Array.Empty<string>(),
                $"function {F("lookup" + suffix)} with storage {InvStore} a",
                $"function {F("line" + suffix)} with storage {InvStore} h",
            ]);
            Fn("lookup" + suffix, [
                .. slots.SelectMany(i => new[]
                {
                    $"$data modify storage {InvStore} h.g{i} set from storage {InvStore} {table}.g[{RowOf(i)}][$(g{i})]",
                    $"$data modify storage {InvStore} h.c{i} set from storage {InvStore} {table}.c[{RowOf(i)}][$(c{i})]",
                }),
                .. messages ? [$"$data modify storage {InvStore} h.m set from storage {InvStore} {table}.m[$(m)]"] : Array.Empty<string>(),
            ]);
            string text = string.Join(",", line.Select(l => $"{{\"text\":{Json.Str(l.Text)},\"font\":\"{l.Font}\",\"color\":\"white\",\"shadow_color\":0}}"));
            Fn("line" + suffix, [$"$title @s actionbar {(messages ? $"[\"\",{text}$(m)]" : line.Count > 1 ? $"[\"\",{text}]" : text)}"]);
        }
        string again = $"scoreboard players set {draw} 20";       // the game fades the action bar out after 2 seconds
        Draw("", all.Take(d.Slots).ToList(), baked.Closed, grid ? [again, $"execute {isOpen} run return run function {F("draw_open")}"] : [again]);
        if (grid) Draw("_open", all, baked.Open, []);

        // ---- every tick, as a player who uses it
        var tick = new List<string>
        {
            $"execute if items entity @s weapon.mainhand {InvMark("f")} run function {F("f")}",
            $"execute store result score {x} if items entity @s container.* {InvMark("lock")}",
            $"execute unless score {x} matches 36 run function {InvFn("relock")}",
            $"execute unless items entity @s weapon.offhand {InvMark("f")} run function {InvFn("relock_f")}",
            $"execute store result score {step} run data get entity @s SelectedItemSlot",
            $"scoreboard players operation {step} -= {last}",
            $"execute unless score {step} matches 0 run function {F("scroll")}",
            $"execute if score {hold} matches 1.. run scoreboard players remove {hold} 1",
        };
        foreach (var k in held)
        {
            string was = $"@s {InvObj(d, "k_" + k.ToLowerInvariant())}";
            tick.Add($"execute store success score {x} if {InvDown(k)}");
            tick.Add($"execute if score {x} matches 0 run scoreboard players set {was} 0");
            tick.Add($"execute if score {x} matches 1 if score {was} matches 0 run function {F("key_" + k.ToLowerInvariant())}");
        }
        if (left)
        {
            tick.Add($"execute store result score {x} if items entity @s hotbar.* {InvClickMark}");
            tick.Add($"execute unless score {x} matches 9 run function {InvFn("arm")}");
        }
        if (messages)
        {
            tick.Add($"execute if score {msgt} matches 1.. run scoreboard players remove {msgt} 1");
            tick.Add($"execute if score {msg} matches 1.. if score {msgt} matches ..0 run function {F("message_end")}");
        }
        if (d.ShowFor > 0)
        {
            if (grid) tick.Add($"execute {isOpen} run scoreboard players set {show} 2");
            tick.Add($"execute if score {show} matches 0 run return 0");
            tick.Add($"scoreboard players remove {show} 1");
            tick.Add($"execute if score {show} matches 0 run return run title @s actionbar \"\"");
        }
        tick.Add($"scoreboard players remove {draw} 1");
        tick.Add($"execute if score {draw} matches ..0 run function {F("draw")}");
        Fn("player", tick);
        Fn("tick", [$"execute as @a[tag={tag}] at @s run function {F("player")}"]);
        pack.TickTag.Add(F("tick"));
    }
}
