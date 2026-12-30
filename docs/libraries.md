# MC# Library Reference

MC# ships with built-in libraries. All of them compile into the datapack itself, so the output pack never depends on other datapacks or mods.

> This page shows how to use them. Every type, member, parameter default and enum value is in the [API reference](api.md), generated from the compiler. The exact rules are in the [specification](ko/spec.md) (Korean).

| Library | How to load it | Contents |
|---|---|---|
| **Core** | Always available | `asm`, `m.Console`, `Position`, `GetWorldSpawn`, `SetWorldSpawn`, `SpawnEntity`, `m.SetBlock`/`FillBlock`/`IsBlock`, `[Load]`, `[Tick]`, `m.Mount`/`MountEntity`/`MountBlock`, `m.Call`, `NString`, `NArray<T>` |
| **EntityLib** | `use EntityLib;` | `Entity`, `EntityType`, `m.SpawnEntityObject`, interactions (`Damage`, `Ride`, `LookAt`, …), `Interaction` |
| **DisplayLib** | `use DisplayLib;` | `BlockDisplay`, `ItemDisplay`, `TextDisplay` (display entities: scale, rotation, animation, runtime text) |
| **BlockLib** | `use BlockLib;` | `Block` and one class per block (`OakStairs`, `Stone`, …), `m.SetBlockObject`/`FillBlockObject`/`IsBlockObject`, `Region` (`Clone`/`Move`/`Stack`/`Copy`/`Cut`/`Paste`) |
| **PlayerLib** | `use PlayerLib;` | `Player` (control, inventory slots, effects, …), `Slot`, `GameMode` |
| **TuiLib** | `use TuiLib;` | Clickable chat `Button`, styled `Text`, `Tui.Menu`/`Print`/`Title` |
| **MathLib** | `use MathLib;` | `Math.Sin`/`Cos`/`Tan`, `Math.FloorDiv`/`FloorMod`, `Math.PI`/`Tau`/`Deg2Rad`/`Rad2Deg` |
| **CoordLib** | `use CoordLib;` | `Spherical` (distance + yaw / pitch, θ / φ), `Position32` / `Position64` (int32 / int64 blocks + 1/1000: beyond the ±2147483 of `Milli`), `Vec3` |
| **ItemLib** | `use ItemLib;` | Item objects (`new Item(id) { Name = … }`), `m.GiveObject`, `[OnRightClickObject]` |
| **GuiLib** | `use GuiLib;` | `Gui.SetDisplay`/`ClearDisplay`, `Board` (sidebar / tab list / below name), `BossBar` |
| **WorldLib** | `use WorldLib;` | `World.Time()`/`SetTime`, `World.Weather`, `Difficulty`, `GameRule`, world border, `Dimension`, `World.Run(dimension, …)` |
| **ParticleLib** | `use ParticleLib;` | `Particle.Spawn`, `Dust`, `Line`, `Circle` |
| **SoundLib** | `use SoundLib;` | `Sound.Play`, `PlayTo`, `Stop` |
| **NbtLib** | `use NbtLib;` | `Storage.Get`/`Set`/`Has`/`Remove`/…, `Nbt.Get`/`Set`/`Merge` for entities and block entities |
| **TeamLib** | `use TeamLib;` | `Team` (colors, prefixes, members), `Objective` (`kills[player] += 1`) |
| **CutsceneLib** | `use CutsceneLib;` | `Camera` (fixed / moving cameras, first-person view of an entity), `Actor` (skinned player-like characters that walk; pathfinding with [mcs.jar](runtime.md)) |
| **ModelLib** | `use ModelLib;` | `Model` (a glTF model from Blender drawn as coloured plates on item displays, with its animations; Minecraft 1.21.11+) |
| **FontLib** | `use FontLib;` | `AnimatedFont.Load("x.gif")`: a GIF that plays in chat, titles, boss bars, text displays and item lore (Minecraft 26.3+) |
| **MPostLib** | `use MPostLib;` | `MPost.Start` / `Send` / `Stop`: numbers from the datapack to a post effect, through the separate resource pack M-POST (Minecraft 26.3 only) |
| **InteractLib** | `use InteractLib;` | `Interactable` (look rays, hover / unhover / press handlers, remembers who pressed), `Player.Id`, `Player.ById` |
| **ZoneLib** | `use ZoneLib;` | `Zone.Box` (named box zones with enter / leave handlers), `Contains`, `Count`, `Players` |
| **DialogLib** | `use DialogLib;` | `Dialog` (windows with buttons, check boxes, sliders, choices and text fields wired to MC# methods; Minecraft 1.21.6+) |
| **InventoryLib** | `use InventoryLib;` | `VirtualInventory`: a hotbar of your own, drawn from a CSS file, with the right button, F, Q and the wheel wired to MC# methods; Minecraft 1.21.5+ |
| **RayLib** | `use RayLib;` | `Ray.Cast` / `Ray.Block`: the first block or entity on a line of sight, with its position |
| **TimeLib** | `use TimeLib;` | `Timer.After` / `Every` / `Cancel`, `Cooldown` (per-player countdowns), `Tween` (a number over time) |
| **RecipeLib** | `use RecipeLib;` | `Recipe`: crafting, cooking, stonecutting and smithing recipes in code |
| **LootLib** | `use LootLib;` | `LootTable`: random items for players, chests and mobs |
| **AdvancementLib** | `use AdvancementLib;` | `Advancement` (conditions, rewards, `Grant`), `[OnAdvancement]` |
| **TestLib** | `use TestLib;` | `[Test]`, `Assert`, `Sim.Do` for `mcs test` |

### IDs are checked per version

Every block, item, entity, and effect ID is checked against the real data of each target version. That data was extracted from Mojang's data generator for every release from 1.20.1 to 26.4.1, and content behind experimental feature flags was excluded.

```
error MCS: [1.20.1, …, 1.21.2-1.21.3] The block 'pale_oak_log' does not exist in this version (exists in: 1.21.4 – 26.4.1). Use #if or change the target versions.
error MCS: Only vanilla (minecraft:) block IDs are allowed — the datapack must not depend on other packs or mods: 'create:cogwheel'
```

- The `minecraft:` prefix is optional (`"stone"` = `"minecraft:stone"`).
- **Renamed IDs are mapped automatically:** `grass` ↔ `short_grass`, `chain` ↔ `iron_chain`, `boat` ↔ `oak_boat`, `scute` ↔ `turtle_scute`, …

---

## Core

### `asm` — run commands directly

```csharp
asm say hello;                         // one command: no braces, trailing ; optional
asm {                                  // several commands: one command per line
    effect give @a minecraft:speed 10 1
    tellraw @a {"text":"Braces in JSON work too","color":"gold"}
}
```

- A leading `/` is stripped automatically.
- Lines starting with `#` are kept as mcfunction comments.
- **At the top level** (outside any method), `asm` runs on load, in source order, before `[Load]` methods and `Main` — handy for creating objectives that `m.Mount` uses.
- MC# variables can't be used inside `asm` (it is raw text).

### `m.Console.WriteLine(value)`

Shows a message to every player (`tellraw @a`).

```csharp
m.Console.WriteLine($"Score: {score}, speed: {speed}, alive: {alive}");
m.Console.WriteLine("Total " + count + " entities");
m.Console.WriteLine($"UUID: {string.Join("", x.uuid)}");
```

| Inserted value type | How it's shown |
|---|---|
| Constants | Calculated at compile time, shown as text |
| `int` | Score value |
| `Milli` | `-12.345` (3 decimal places) |
| `Q16` | `-12.34567` (5 decimal places) |
| `bool` | `True` / `False` |
| `Entity`, `Player` | Name (selector) |
| `Button`, `Text` | Clickable button / styled text |

### `Position`

A compile-time value: an execution context plus coordinates.

| Expression | Meaning |
|---|---|
| `GetWorldSpawn()` | World spawn point |
| `new Position(x, y, z)` | Absolute coordinates (constants). As in commands, whole `x` and `z` mean the middle of the block: `8` is 8.5, `8.0` is exactly 8. Run-time values follow their type: an `int` is the middle of the block, a `Milli` or `Q16` is exact |
| `Position.Here` | Current execution position |
| `entity.Position`, `player.Position` | Position of that entity/player |
| `pos.Offset(dx, dy, dz)` | `pos` moved by an offset (constants) |

```csharp
Position origin = GetWorldSpawn().Offset(3, 0, 3);
```

### `SpawnEntity(string id, Position pos, int count = 1)`

Summons `count` entities by ID. `count` can be a runtime value.

```csharp
SpawnEntity("minecraft:zombie", GetWorldSpawn(), 10);
SpawnEntity("cow", origin.Offset(0, 1, 0), herdSize);
```

### Blocks: `m.SetBlock`, `m.FillBlock`, `m.IsBlock`

| Method | Command | Returns |
|---|---|---|
| `m.SetBlock(string block, Position pos)` | `setblock` | `bool` success |
| `m.FillBlock(string block, Position from, Position to)` | `fill` | `bool` success |
| `m.IsBlock(string block, Position pos)` | `execute if block` | `bool` |

```csharp
m.SetBlock("minecraft:gold_block", origin);
m.SetBlock("oak_stairs[facing=east,half=top]", origin.Offset(0, 1, 0));   // states are validated
m.FillBlock("stone", origin, origin.Offset(4, 0, 4));
if (m.IsBlock("gold_block", origin)) { ... }
```

For `FillBlock`, both corners must be relative to the same position (e.g. `p` and `p.Offset(...)`) or be absolute.

### `SetWorldSpawn(Position pos)`

Sets the world spawn and **moves the marker that `GetWorldSpawn()` uses**. You don't need to run `/reload`.

```csharp
SetWorldSpawn(new Position(100, 70, -20));
```

- The marker moves after the target chunk has loaded, which takes at least one tick. Code later in the same tick still sees the old position.
- On 1.21.9+ the spawn chunk is force-loaded because spawn chunks no longer exist.

> **Why it doesn't run `/reload`:** reloading re-runs `Main` and `[Load]`. If `Main` calls `SetWorldSpawn`, that is an endless reload loop, and every reload also reloads every other datapack. Moving the marker directly has the same effect without those problems. If you really need a reload, call `m.Reload()`, but never from `Main` or `[Load]`.

### `[Load]`, `[Tick]`

```csharp
[Load] public static void Init() { ... }    // #minecraft:load
[Tick] public static void Update() { ... }  // #minecraft:tick
```

`Main()` is the entry point and runs automatically after the `[Load]` methods.

### `m.Mount` — bind variables to existing scores

```csharp
asm scoreboard objectives add test dummy      // an objective made by you or another datapack

static int hello;
m.Mount(hello, "test.hello");                 // hello ⇄ score of "hello" in objective "test"

public class test : dummy {}                  // a scoreboard class: one objective
m.Mount(test, "test");                        // test.<name> ⇄ score of "<name>" in "test"

public static void Main()
{
    hello += 10;                              // scoreboard players add hello test 10
    test.hello = 0;                           // same score as `hello`
    test.coins = test.coins + 5;              // fields are declared automatically on first use
}
```

| Form | Meaning |
|---|---|
| `m.Mount(field, "objective.holder")` | Binds a `static int` / `bool` field. The string is split at the **last** `.` |
| `m.Mount(field, "objective", "holder")` | Same, for holder names that contain a `.` |
| `public class X : dummy {}` | Scoreboard class. Every `static int`/`bool` field is a holder (the field name) in its objective. Writing `X.name` declares `public static int name` automatically (declare `bool` fields yourself) |
| `m.Mount(X, "objective")` | Sets the class's objective. Without it the objective is `<ns>.<x>` |

- **Compile-time and global:** a mount is a declaration — it applies to every use of the field in the whole program, wherever it is written (at the top level or inside a method). It emits no command.
- **Objectives:** scoreboard classes create their objective on load (`scoreboard objectives add <obj> dummy`; harmless if it exists). A field mount (`"test.hello"`) does not create anything — the objective must exist.
- **Initial values:** a mounted field is never reset. `static int x = 5;` sets the score only if it has no value yet.
- Only `static int` / `bool` fields (scores are integers).

### `m.MountEntity` / `m.MountBlock` — bind variables to existing entities and blocks

Like `m.Mount` for scores, these bind a variable to something that already exists in the world (compile-time, no command):

```csharp
use EntityLib;
use BlockLib;

static Entity boss;
m.MountEntity(boss, "boss");                           // the entity tagged "boss"
static OakDoor door;
m.MountBlock(door, new Position(5, 64, 5));            // the oak door at 5 64 5

public static void Main() {
    boss.Glowing = true;                               // data modify entity @e[tag=boss,limit=1] Glowing …
    door.Open = !door.Open;                            // reads the world, sets only `open`
    if (door.Facing == Facing.North) { … }
}
```

- **Entity targets:** a tag (`"boss"`), a selector (`"@e[type=minecraft:zombie,limit=1]"`) or a UUID. The variable can be an `Entity` or an entity class / `Player` reference. Locals can be mounted too (`Entity e; m.MountEntity(e, "x");`).
- **Blocks:** the variable needs a typed block class (`OakDoor`, not `Block`). Reading a state checks the world (`execute if block …`, one command per possible value). Setting a state reads the other states first and re-places the block with only that state changed (1.20.2+; on 1.20.1 the other states reset). `setblock` replaces block entity data (e.g. chest contents).

### `m.Call(string function)`

Runs any function or `#tag` by name and returns its result. See [calling other datapacks](language.md#calling-other-datapacks) for typed declarations.

### Runtime strings and arrays

`NString` and `NArray<T>` are always available — see the [language guide](language.md#runtime-strings-and-arrays-nstring-narrayt).

---

## EntityLib

```csharp
use EntityLib;

new Entity : Zombie x;                       // = Entity x = new Entity(EntityType.Zombie);
x.maxHealth = 100f;
x.Health = 100f;
if (!m.SpawnEntityObject(x, GetWorldSpawn())) return;
```

`EntityType` lists every vanilla entity type (`EntityType.CaveSpider` → `minecraft:cave_spider`). Types that don't exist in a target version are a compile error.

### `Entity` properties

| Property | Type | Read | Write | Minecraft mapping |
|---|---|:-:|:-:|---|
| `Health` | `Milli` | ✅ | ✅ | NBT `Health` |
| `maxHealth` / `MaxHealth` | `Milli` | ✅ | ✅ ¹ | Attribute `max_health` |
| `MovementSpeed` | `Milli` | ✅ | ✅ ¹ | Attribute `movement_speed` |
| `AttackDamage` | `Milli` | ✅ | ✅ ¹ | Attribute `attack_damage` |
| `Armor` | `Milli` | ✅ | ✅ ¹ | Attribute `armor` |
| `Fire`, `Air` | `int` | ✅ | ✅ | NBT |
| `NoAI`, `Silent`, `Glowing`, `Invulnerable`, `NoGravity`, `PersistenceRequired` | `bool` | ✅ | ✅ | NBT |
| `uuid` / `UUID` | `int[]` | Output only | ❌ | NBT `UUID` |
| `Position` | `Position` | ✅ | ❌ | Entity position |

- **Before spawning:** writes are applied right after the summon, in order. Set `maxHealth` before `Health`.
- **¹ Attributes:** constants work on every version. Runtime values need function macros, so they work on 1.20.2+ only (`#if MC_1_20_2_OR_GREATER`).

Methods: `Kill()`, `Teleport(Position pos)`. Entities can be passed to methods (`void Buff(Entity e)`).

### Interactions

These work on `Entity` objects and on entity class / `Player` references (`EntityObject`). An argument named `other` / `target` / `vehicle` / `attacker` takes either kind.

| Method | Command |
|---|---|
| `Damage(Milli amount, string type = "generic", object attacker = null)` | `damage <e> <amount> <type> [by <attacker>]` (runtime amounts: 1.20.2+) |
| `Ride(object vehicle)` / `Dismount()` | `ride <e> mount <vehicle>` / `ride <e> dismount` |
| `TeleportTo(object target)` | `tp <e> <target>` |
| `LookAt(Position pos)` / `LookAt(object target)` | turns to face a position or another entity's eyes |
| `SetMotion(x, y, z)` | sets `Motion` (runtime values allowed) |
| `IsNear(object other, Q16 distance)` | is `other` within `distance` blocks? |
| `IsIn(Dimension d)` | is the entity in this dimension (WorldLib)? |
| `Effect(id, seconds, amplifier = 0, hide = false)`, `ClearEffects()` | `effect give` / `effect clear` (Entity) |
| `AddTag`, `RemoveTag`, `HasTag` | tags (Entity; entity classes already had them) |
| `Exists` | is the entity still there? |

### `Interaction`

An interaction entity is an invisible hitbox that remembers clicks (1.19.4+):

```csharp
var box = new Interaction { Width = 2f, Height = 1f, Response = true };
m.SpawnEntityObject(box, pos);
...
if (box.Clicked()) box.Clicker.SendMessage("Hi!");    // right-click since the last check (clears it)
if (box.Attacked()) box.Attacker.SendMessage("Ouch"); // left-click
```

`Clicker` / `Attacker` are `Player` references (`execute on target` / `on attacker`): the last player who did it, also after `Clicked()` / `Attacked()` has cleared the click. Clearing sets the `timestamp` of the click to 0; the entity keeps its `interaction` / `attack` data.

---

## DisplayLib

Block, item and text **display entities** — models and floating text that don't move, collide or tick. They are entities, so everything from [EntityLib](#entitylib) works too (`m.SpawnEntityObject`, `Kill()`, `Teleport()`, `Glowing`, `Clone()`, the [single-use rule](language.md#objects-single-use)).

```csharp
use DisplayLib;
use BlockLib;

var label = new TextDisplay("Hello") { Billboard = Billboard.Center, Background = 0x40000000 };
m.SpawnEntityObject(label, Position.Here.Offset(0, 2, 0));
label.Text = $"Score: {score}";              // runtime values are written into the text (1.20.2+)

new Block : OakStairs stairs;
stairs.Facing = Facing.East;
var model = new BlockDisplay(stairs) { Scale = 0.5f, Brightness = 15 };
m.SpawnEntityObject(model, Position.Here);
model.RotationY = 90f;                       // degrees
model.Scale = 2f;
model.Animate(20);                           // the two changes above play over 20 ticks

var gem = new ItemDisplay("diamond") { Mode = ItemDisplayMode.Ground };
```

The constructor argument sets the content (`Text`, `Block`, `Item`); the `{ … }` initializer sets other properties. Both are applied right after the summon, like other pre-spawn writes.

**All displays**

| Property | Type | NBT | |
|---|---|---|---|
| `Billboard` | `Billboard` (`Fixed`, `Vertical`, `Horizontal`, `Center`) | `billboard` | Turn to face the player |
| `Scale` / `ScaleX`, `ScaleY`, `ScaleZ` | `Milli` | `transformation.scale` | Uniform / per axis |
| `OffsetX`, `OffsetY`, `OffsetZ` | `Milli` | `transformation.translation` | Model offset in blocks |
| `RotationY`, `RotationX` | `Milli` (degrees, write-only) | `transformation.left_rotation` / `right_rotation` | Around Y (counterclockwise seen from above), then X |
| `Brightness` | `int` 0–15 | `brightness` | Fixed light level (block and sky) |
| `GlowColor` | `int` (RGB) | `glow_color_override` | Outline color with `Glowing = true` |
| `ViewRange`, `ShadowRadius`, `ShadowStrength`, `Width`, `Height` | `Milli` | same names | |
| `InterpolationDuration`, `InterpolationDelay` | `int` ticks | `interpolation_duration`, `start_interpolation` | |
| `TeleportDuration` | `int` ticks | `teleport_duration` | Smooth teleports (1.20.2+) |

`Animate(int ticks)` animates this tick's transformation changes (`Scale`, `Offset…`, `Rotation…`) over `ticks` ticks.

**TextDisplay**: `Text` (string, write-only), `LineWidth` (`int`), `Background` (`int` ARGB, e.g. `0x40000000`), `TextOpacity` (`int` 0–255), `Shadow`, `SeeThrough`, `DefaultBackground` (`bool`), `Alignment` (`TextAlignment.Center/Left/Right`).
**BlockDisplay**: `Block` (a [block object](#blocklib), write-only; the constructor also takes an ID string such as `"oak_stairs[facing=east]"`).
**ItemDisplay**: `Item` (item ID, write-only; on 1.20.5+ with components as in /give (`item_model` needs 1.21.2+: older targets are a compile error), e.g. `"paper[item_model=\"mypack:dot\"]"` to show a resource pack model), `Mode` (`ItemDisplayMode`: `None`, `Head`, `Gui`, `Ground`, `Fixed`, `ThirdPersonLeftHand`, …).

**Display entity classes:** an `[Entity]` class can derive from `ItemDisplay`, `TextDisplay` or `BlockDisplay`, so per-entity `[Score]` fields and the display properties live in one class. The entity type comes from the base class; give the tag with `Tag`:

```csharp
[Entity(Tag = "my.inter")]
public partial class Inter : ItemDisplay
{
    [Score] public int Kind;
    public void Open() { this.Item = "paper[item_model=\"mypack:ring\"]"; this.Scale = 1.15f; this.Animate(6); }
}
var o = Entities.Spawn<Inter>(Position.Here);   // a reference, like every [Entity] class
o.Kind = 2;  o.Billboard = Billboard.Center;  o.Open();
```

Such a class is a reference to entities in the world (not a single-use object like `new ItemDisplay(...)`): set properties with `this.` inside methods. `item_model` needs 1.21.2+ (older targets: compile error).

- **Runtime text:** text displays don't resolve score components, so `$"…{x}…"` is turned into a function macro that writes the current values into the text (numbers formatted like `m.Console.WriteLine`). This needs 1.20.2+; constant text works everywhere. It shows the value at the time of the assignment — assign again to update it.
- **Runtime rotation** (`model.RotationY = angle;`) also uses a macro (1.20.2+). Other properties work with runtime values on every version.
- **Versions:** text is written as JSON (≤1.21.4) or SNBT (1.21.5+), items with `Count` (≤1.20.4) or `count`, and the block state as `{Name, Properties}` (≤26.2) or `{id, properties}` (26.3+) — handled per version.
- Reading works for number properties (`model.ScaleX`, `label.LineWidth`, …); `Text`, `Block`, `Item` and the rotations are write-only.

---

## BlockLib

Every block in Minecraft has its own class, generated from the game data, **with its block states as typed properties**.

```csharp
use BlockLib;

new Block : OakStairs stairs;                // = OakStairs stairs = new OakStairs();
stairs.Facing = Facing.East;                 // enum
stairs.Half = Half.Top;
stairs.Waterlogged = false;                  // bool
m.SetBlockObject(stairs, origin);

Wheat crop = new Wheat { Age = 7 };          // object initializer, int state
var lamp = new RedstoneLamp { Lit = true };

Block glass = new Block("minecraft:glass");  // generic block from an ID string
m.FillBlockObject(glass, origin, origin.Offset(2, 0, 2));
if (m.IsBlockObject(stairs, origin)) { ... }
```

| Method | Description |
|---|---|
| `m.SetBlockObject(Block b, Position pos)` | Place the block with its states |
| `m.FillBlockObject(Block b, Position from, Position to)` | Fill an area |
| `m.IsBlockObject(Block b, Position pos)` | Is this block (with these states) at `pos`? |

- **Class names:** IDs in PascalCase (`oak_stairs` → `OakStairs`, `redstone_lamp` → `RedstoneLamp`).
- **States:** `bool`, `int`, or an enum named after the state (`Facing`, `Half`, `Shape`, `Axis`, …). A state that doesn't exist on the block is a C# type error. An invalid value, or a state that doesn't exist in a target version, is an MC# error.
- **Compile-time values:** a block object is compiled into the command, so states must be constants.
- **Version checks:** blocks that only exist in some target versions (e.g. `PaleOakLog`, 1.21.4+) produce an error naming the versions. Use `#if`.

### Regions: `Region` and `Clipboard`

```csharp
var r = new Region(new Position(0, 64, 0), new Position(3, 66, 1));
r.Fill("minecraft:stone");
r.Replace("minecraft:stone", "minecraft:dirt");
r.Clone(new Position(10, 64, 0));            // copy (masked: true skips air)
r.Move(new Position(40, 64, 0));             // move; the region becomes air
r.Stack(Direction.Up, 3);                    // 3 copies on top (offset = region size)
r.Stack(0, 0, 5, 2);                         // 2 copies, 5 blocks apart along z
Clipboard snap = r.Copy(new Position(100, 0, 100));   // snapshot into a free buffer area
Clipboard cut = r.Cut(new Position(100, 0, 100));     // move into the buffer
snap.Paste(new Position(30, 64, 0));
bool same = r.Matches(new Position(10, 64, 0));        // execute if blocks
```

- Corners and destinations must be relative to the same position (`p`, `p.Offset(…)`) or absolute, with constant coordinates. Every method returns whether it succeeded.
- `r.Copy()` without a buffer pastes the region as it is **when pasted**; with a buffer it pastes the blocks as they were when copied. Minecraft has no block memory besides the world, so a snapshot needs a free area (in loaded chunks).
- `Stack(Direction, n)` and buffers need the region size at compile time: both corners relative (`~`) or both absolute.
- Minecraft limits `clone` / `fill` to 32768 blocks per command.

---

## PlayerLib

```csharp
use PlayerLib;
```

### Choosing players

| Expression | Selector |
|---|---|
| `Player.All` | `@a` |
| `Player.Self` | `@s` (the player running the code, e.g. inside a button callback) |
| `Player.Nearest` | `@p` |
| `Player.Random` | `@r` |
| `Player.Named("Steve")` | `@a[name=Steve]` |
| `Player.WithTag("vip")` | `@a[tag=vip]` |

`Player` values can be stored in variables and passed to methods (`void Reward(Player p)`).

### Properties

| Property | Type | Read | Write |
|---|---|:-:|:-:|
| `Count` | `int` | ✅ | |
| `Exists` | `bool` | ✅ | |
| `Health` | `Milli` | ✅ | |
| `Food` | `int` | ✅ | |
| `Level` | `int` | ✅ | ✅ |
| `SelectedSlot` | `int` | ✅ | |
| `GameMode` | `GameMode` | | ✅ |
| `Position` | `Position` | ✅ | |

Properties that read a value use the first matching player.

### Methods

| Method | Description |
|---|---|
| `SendMessage(text)`, `ActionBar(text)`, `Title(title, subtitle?)` | Messages (interpolation, `Button`, `Text` allowed). A title without a subtitle also clears a subtitle set before |
| `PlaySound(id, volume, pitch)` | Plays a sound at the player |
| `Teleport(pos)`, `Kill()`, `SetSpawn(pos)` | |
| `AddTag(tag)`, `RemoveTag(tag)`, `HasTag(tag)` | |
| `AddLevels(n)`, `AddXp(n)` | |
| `Effect(id, seconds, amplifier = 0, hideParticles = false)`, `ClearEffect(id)`, `ClearEffects()` | |
| `Run(Method)` | Runs `Method` once **as each player** (`void Method()` or `void Method(Player p)`) |

### Inventory

Slot numbers: **0–8 hotbar, 9–35 main inventory**, `Slot.Head`, `Slot.Chest`, `Slot.Legs`, `Slot.Feet`, `Slot.Offhand`, and `Slot.Mainhand` (the hotbar slot the player has selected).

| Method | Description |
|---|---|
| `Give(item, count = 1)` | Give items |
| `ClearInventory()` / `ClearItem(item, count = -1)` | Remove everything / one item type |
| `CountItem(item)` → `int`, `HasItem(item)` → `bool` | Count / check an item type |
| `SetSlot(slot, item, count = 1)` | **Put an item into a specific slot** |
| `ClearSlot(slot)` | Empty a slot |
| `GetSlotCount(slot)` → `int` | Stack size in a slot |
| `IsSlot(slot, item)` → `bool`, `IsSlotEmpty(slot)` → `bool` | Check a slot |
| `CopySlot(from, to)`, `MoveSlot(from, to)`, `SwapSlots(a, b)` | Copy / move / **swap** slots |

```csharp
Player p = Player.All;
p.SetSlot(0, "minecraft:diamond_sword");
p.SetSlot(Slot.Head, "minecraft:iron_helmet");
p.SwapSlots(0, 8);
if (p.IsSlotEmpty(Slot.Offhand)) p.SetSlot(Slot.Offhand, "shield");
```

- **Runtime values:** counts, seconds, levels and `SetSlot`/`ClearSlot` slots (0–35) can be runtime values on 1.20.2+ (macros).
- **Version-specific commands:** slot checks use `execute if items` on 1.20.5+ and NBT on older versions. The compiler picks automatically.

---

## TuiLib

Chat UI without writing `tellraw` JSON yourself.

```csharp
use PlayerLib;
use TuiLib;

static int votes = 0;

public static void Main() {
    Button yes = new Button("[Yes]", OnYes) { Color = Color.Green, Hover = "Vote yes" };
    Button no = new Button("[No]", OnNo) { Color = Color.Red };
    Tui.Menu(Player.All, new Text("Do you like MC#?") { Bold = true, Color = Color.Gold }, yes, no);
}

public static void OnYes(Player p) {        // runs as the player who clicked
    votes++;
    p.SendMessage($"Thanks! votes = {votes}");
}

public static void OnNo() {
    Player.Self.ActionBar("Maybe next time");
}
```

| API | Description |
|---|---|
| `new Button(label, Method)` | Clickable button. `Method` is `void M()` or `void M(Player clicker)` |
| `new Text(content)` | Styled text |
| `.Color`, `.Bold`, `.Italic`, `.Underlined`, `.Hover` | Style (object initializer or assignment) |
| `Tui.Print(parts...)` / `Tui.PrintTo(player, parts...)` | One chat line made of strings, values, buttons, text |
| `Tui.Menu(player, title, buttons...)` | Title line + a row of buttons |
| `Tui.Title(player, title, subtitle?)`, `Tui.ActionBar(player, text)` | Title / action bar. A title without a subtitle also clears a subtitle set before |
| `Tui.Clear(player)` | Clears the chat |

How it works:
- **Clicks:** buttons use `/trigger` (objective `mcs.<ns>.btn`), so **any player can click them without operator permission**. A tick function dispatches clicks to your method.
- **Version-specific components:** text component formats change between versions (`clickEvent` → `click_event` on 1.21.5+), and the compiler writes the right one.

---

## MathLib

```csharp
use MathLib;

Q16 a = 30 * Math.Deg2Rad;
Q16 s = Math.Sin(a);          // 0.5
Milli  c = Math.Cos(1.0f);       // Milli overload → Milli result
```

| Member | Description |
|---|---|
| `Math.Sin(x)`, `Math.Cos(x)`, `Math.Tan(x)` | Radians. `Q16` and `Milli` overloads |
| `Math.PI`, `Math.Tau`, `Math.Deg2Rad`, `Math.Rad2Deg` | Constants (folded at compile time) |
| `Math.FloorDiv(a, b)`, `Math.FloorMod(a, b)` | `int` division rounded down / remainder with the divisor's sign. One scoreboard command each (the same as the `/` and `%` operators by default, but unaffected by the division setting — see the [language guide](language.md#division-and-remainder)) |

How it works:
- **Number format:** `Q16` is Q15.16 fixed point (score = value × 65536, precision 1/65536, range about ±32768). `Milli` stays ×1000. Mixing them converts automatically; a `Q16` → `Milli` assignment needs a cast, as in C#.
- **Lookup table, not a Taylor series:** the angle is reduced modulo 2π, turned into a position on a 1024-step circle, and looked up in a 257-entry quarter-wave sine table (with symmetry for the other quadrants) plus linear interpolation between neighbours. The table is a binary tree of `execute if score … matches` functions, so it works on every version (no macros). Error is within about 2/65536 over the whole range.
- `Cos(x)` is the same table shifted by a quarter turn; `Tan(x)` is `Sin/Cos` with a Q15.16 division and saturates to ±32767.99 near ±π/2.
- Constant arguments are computed at compile time.
- `Q16 * Q16` and `Q16 / Q16` need more than 32 bits, so they call shared helpers (`<ns>:__math/dmul`, `__math/ddiv`) that split the operands into 16-bit halves (multiply) or do 16-step long division (divide). Multiplication is floored, division rounds toward zero (like C#), and both are exact; a division whose result does not fit saturates to ±2147483647/65536. Multiplying or dividing by a whole-number constant stays a single scoreboard operation.
- The helpers and the table are only emitted when used.
- **26.3+ (`/compute`):** the operations above become single commands that evaluate a number-provider expression — `Q16 *` (≈5× faster), `Q16 /` (≈11× faster when the divisor is below 128.0; larger divisors keep the long division), `int` `/` and `%` (≈2.7× faster) and `Sin`/`Cos`/`Tan` (≈13× faster). Results of `*`, `/` and `%` are bit-for-bit the same as on older versions. The trig functions read the game's own 65536-entry sine table and correct to first order, which is a bit more accurate (worst case about 1.6/65536 instead of 1.8/65536), so their last digit can differ from older versions. One difference: a `Q16` multiplication whose result does not fit (beyond ±32768) gives 0 on 26.3 instead of a wrapped value.

## CoordLib

Spherical coordinates, and positions stored in scores with more range than `Milli`.

```csharp
use CoordLib;
use PlayerLib;

static Position32 home = new Position32(29999999.125, 64, -5.5);        // int32 blocks + 1/1000
static Position64 star = new Position64(9000000000000L, 0, -40L);       // int64 blocks + 1/1000

[OnRightClick("carrot_on_a_stick")] static void Use(Player p) {
    var here = Position32.Of(p.Position);                 // read from the world, exact anywhere in it
    Spherical s = here.SphericalTo(home);                 // distance and direction
    m.Console.WriteLine($"{here} → {home}: {s.Radius} blocks, yaw {s.Yaw}, pitch {s.Pitch}");

    here.Add(new Spherical(5, s.Yaw, 0));                 // 5 blocks towards home
    m.SetBlock("glowstone", here.ToPosition());
    m.SetBlock("stone", p.Position.OffsetSpherical(3, 90, -45));   // straight in a command, no math
}
```

### Spherical coordinates

Angles are in **degrees** and are Minecraft's own: yaw 0 = south (+z), 90 = west, 180 = north, −90 = east; pitch −90 = up, 90 = down.

| Member | |
|---|---|
| `position.OffsetSpherical(radius, yaw, pitch)` / `(spherical)` | The point that far away in that direction, as a `Position`. The game computes it (`rotated … positioned ^ ^ ^r`): the cheapest way. Constants work on every version, run-time values need 1.20.2+. Code run there (`Exec.At`) also gets that rotation |
| `new Spherical(radius, yaw, pitch)` | Fields `Radius` (`Milli`), `Yaw`, `Pitch` (`Q16`) |
| `Spherical.FromPolar(radius, theta, phi)`, `Theta()`, `Phi()` | The angles of mathematics: θ from straight up (+y), φ around the y axis from +x towards +z (yaw = φ − 90, pitch = θ − 90) |
| `spherical.ToVec3()`, `vec3.ToSpherical()`, `vec3.Length()` | Conversions in scores, on every version |

- `ToSpherical` (CORDIC): angles within 0.0001°, the radius within 0.001 up to about 50,000 blocks and within 0.02 up to 1,000,000. A radius above 2147483.647 gives 2147483.647.
- `ToVec3` (the sine table of MathLib): within about 0.003 % of the radius — 0.03 blocks at 1000.
- Cost: one `ToSpherical` is a few hundred commands; avoid calling it for many entities every tick.

### Position32, Position64

Each axis is a `Coord32` (`Whole`: int32) or `Coord64` (`Hi`, `Lo`: int64) plus `Frac`, 0 to 0.999, which is **always added**: −0.25 is −1 + 0.75.

| | Range | Use |
|---|---|---|
| `Milli` × 3 | ±2,147,483.647 | `Vec3`, offsets |
| `Position32` | ±2,147,483,648 | anything in a Minecraft world (±30,000,000) |
| `Position64` | ±9.2 × 10¹⁸ | spaces larger than a world |

| Member | |
|---|---|
| `new Position32(x, y, z)`, `new Position64(x, y, z)` | Constants are exact, fractions and `long` included. Run-time values: `int`, `Milli`, `Q16` (a run-time `long` is 32 bits in MC#) |
| `Position32.Of(position)`, `Position64.Of(position)` | Reads any `Position`, rounded to 1/1000. The chunk must be loaded, otherwise the result is 0 |
| `ToPosition()` | For commands (1.20.2+). A `Position64` outside the int range makes the command fail; it never wraps to another place |
| `ToBlock()` | The block as absolute whole coordinates (1.20.2+), also for the two corners of `FillBlock` |
| `Add(x, y, z)`, `Add(vec3)`, `Add(spherical)` | Changes this position; `Position64` also has `Add` / `Sub` with another one. A constant that does not fit in the parameter is a compile error: add far distances with `p.X.Add(new Coord64(5000000000L))` |
| `a.Minus(b)`, `a.DistanceTo(b)`, `a.SphericalTo(b)`, `a.Same(b)` | `Minus` gives the `Vec3` from b to a. An axis further apart than `Milli` holds gives ±2147483.647 |
| `p.X.Add`, `Sub`, `Minus`, `CompareTo`, `ToText()` | One axis. Printing (`{p}`, `ToText`) needs 1.20.2+ |

To show part of a larger space, keep an origin and place things relative to it: `var d = star.Minus(origin); Position32 p = …; p.Add(d);`.

`new Position(x, y, z)` itself also takes constants and run-time `int`s beyond ±2147483; only run-time `Milli` values are limited to it. A `Position` variable keeps the coordinates of the moment it was assigned.

## ItemLib

```csharp
use ItemLib;
use PlayerLib;

static Item wand = new Item("carrot_on_a_stick") { Name = "Magic Wand", Lore = "Right-click me\nfor sparks", Glint = true };

[OnFirstJoin] static void Kit(Player p) { m.GiveObject(wand.Clone(), p); }   // every player gets a copy
[OnRightClickObject(nameof(wand))] static void Zap(Player p) { p.SendMessage("Zap!"); }
```

| Member | Description |
|---|---|
| `new Item(id)` | An item object. Properties (compile-time constants): `Name`, `Lore` (`\n` = new line), `Unbreakable`, `Glint` |
| `m.GiveObject(item, players, count = 1)` | `/give` — **consumes** the object (see [objects](language.md#objects-single-use)) |
| `item.Clone()` | A new object with the same contents **and the same identity** |
| `item.Dispose()` | Discards the object |
| `[OnRightClickObject(nameof(field))]` | Event: a player right-clicked while holding this item (or one of its clones) |

- **Identity:** every item object carries custom data `mcs_obj:"<ns>:<field>"`. Clones keep it, so `[OnRightClickObject]` reacts to all copies.
- **Versions:** 1.20.1–1.20.4 write NBT (`{display:{Name:…}}`), 1.20.5+ item components, and 1.21.5+ text components as SNBT. Detection uses `nbt={SelectedItem:…}` before 1.20.5 and `execute if items` after.
- **Right-click on `carrot_on_a_stick` / `warped_fungus_on_a_stick`** works on every version (use statistic). The used item is the main-hand one if it is that item type, otherwise the off-hand one — like the game.
- **Right-click on any other item** needs **1.20.5+** (with an older version in the range it is a compile error — build with `--mc 1.20.5-…`). The item gets a use action that never finishes (`food` component on 1.20.5–1.21.1, a silent `consumable` on 1.21.2+), and a `using_item` advancement runs the handler. Holding the button down counts as one click. Limits: on 1.20.5–1.21.1 the player shows the eating animation and sound while holding the button; items with their own right-click action (bow, shield, spawn eggs, …) keep it; block items still place blocks when aimed at a block.

```csharp
// @mc 1.20.5-26.4.1
static Item staff = new Item("stick") { Name = "Staff" };
[OnRightClickObject(nameof(staff))] static void Cast(Player p) { p.SendMessage("Cast!"); }
```
- Static items are recreated on every load (so `m.GiveObject(wand, …)` works once per load); local items each time their declaration runs.

---

## GuiLib

```csharp
use GuiLib;
use PlayerLib;

static Board stats = new Board("stats", "Stats");      // objective <ns>.board.stats
static BossBar timer = new BossBar("timer", "Time");   // boss bar <ns>:timer

public static void Main()
{
    stats.Set("Kills", 0);
    stats.Show();                                       // sidebar
    Gui.SetDisplay(DisplaySlot.BelowName, "my.objective");

    timer.Max = 60;
    timer.Color = BarColor.Red;
    timer.Show(Player.All);
    for (int t = 60; t > 0; t--)
    {
        timer.Value = t;
        timer.Title = $"Time: {t}";
        Wait(20);
    }
    timer.Hide();
}
```

### `Gui`

| Method | Command |
|---|---|
| `Gui.SetDisplay(DisplaySlot slot, string objective)` | `scoreboard objectives setdisplay <slot> <objective>` (any objective, e.g. a `[Score]` field's `<ns>.<field>`) |
| `Gui.SetDisplay(DisplaySlot slot, Board board)` | Shows a board in a slot |
| `Gui.ClearDisplay(DisplaySlot slot)` | Empties the slot |

`DisplaySlot`: `Sidebar`, `List` (tab list), `BelowName` (written as `belowName` on 1.20.1 and `below_name` on 1.20.2+).

### `Board`

A scoreboard display with its own dummy objective `<ns>.board.<id>`, created on load. Boards with the same id are the same board, so `new Board("stats")` in any method refers to it; a `static` field works too.

| Member | Description |
|---|---|
| `new Board(id, title = id)` | `id`: lowercase letters, digits, `_ . -`. `title`: string constant |
| `Title = "..."` | Changes the display name |
| `Show(slot = Sidebar)` / `Hide(slot = Sidebar)` | Show it in / clear a slot |
| `Set(string line, int value)` | Sets a sidebar line (a fake player name without spaces); the value may be a runtime value |
| `Set(Player players, int value)` | Sets players' scores (what `List` / `BelowName` show) |
| `Get(string line)` | Reads a line's value |
| `Remove(string line)` / `Clear()` | Removes one line / all lines |

### `BossBar`

A boss bar `<ns>:<id>`, created on load (the title is refreshed on every load). Same id → same bar.

| Member | Description |
|---|---|
| `new BossBar(id, title = id)` | `title`: string constant |
| `Value`, `Max` | Read/write. Runtime values are written with `execute store result bossbar` |
| `Title = ...` | Text; interpolated values (`$"Time: {t}"`) are filled in when set |
| `Color = BarColor.Red` | `Blue Green Pink Purple Red White Yellow` |
| `Style = BarStyle.Notched10` | `Progress Notched6 Notched10 Notched12 Notched20` |
| `Visible = ...` | Constant or runtime `bool` |
| `Show(Player players)` / `Hide()` | Sets who sees it / hides it from everyone |
| `Remove()` | Deletes the bar (it comes back on the next `/reload`) |

---

## WorldLib

```csharp
use WorldLib;

int t = World.Time();                 // time of day 0–23999 (also Day(), GameTime())
World.SetTime(6000); World.AddTime(100);
World.Weather = Weather.Rain;          // Clear / Rain / Thunder
World.SetWeather(Weather.Clear, 600);  // for 600 seconds
World.Difficulty = Difficulty.Hard;
World.GameRule("keepInventory", true);
World.SetBorder(500, 30); World.SetBorderCenter(0, 0);
World.Run(Dimension.Nether, () => m.Console.WriteLine("nether"));   // execute in minecraft:the_nether
if (World.IsIn(Dimension.End)) { … }
var p = new Position(0, 64, 0).In(Dimension.Nether);                 // a position in another dimension
```

`Dimension`: `Overworld`, `Nether`, `End`. Commands that differ between versions are adapted for you: `time query` on 26.1+, world border durations on 1.21.11+, and game rule names — `GameRule` takes the old (`keepInventory`) or new (`keep_inventory`) name and writes the right one for each version, including the 1.21.11 renames (`doDaylightCycle` ↔ `advance_time`, `disableRaids` ↔ `raids` with the value inverted).

---

## ParticleLib

```csharp
use ParticleLib;

Particle.Spawn("flame", pos, 5);                          // count, speed = 0, force = false
Particle.Spawn("end_rod", pos, 0.5, 0.5, 0.5, 20, 0.1);   // spread box dx dy dz, count, speed
Particle.Dust(0xFF8000, pos, 1.5f);                       // colored dust (syntax per version)
Particle.Line("crit", from, to, 0.25);                    // points along a line
Particle.Circle("happy_villager", pos, 2, 16);            // radius, points
```

`Line` and `Circle` are computed at compile time (one command per point, up to 512), so their positions need constant coordinates.

---

## SoundLib

```csharp
use SoundLib;

Sound.Play("entity.experience_orb.pickup", pos, 1, 2);          // volume, pitch, source = Master
Sound.PlayTo(Player.All, "block.note_block.bell", 0.5f, 1, SoundSource.Record);
Sound.PlayTo(p, "block.note_block.bit", 1, pitch);               // run-time volume and pitch: 1.20.2+
Sound.Stop(Player.All);                                          // or Stop(players, "sound.id")
```

| Call | Plays at | Heard by |
|---|---|---|
| `Play(id, pos, …)` | `pos` | every player in range of `pos` |
| `PlayTo(players, id, …)` | each player's own position (`execute as <players> at @s run playsound … @s ~ ~ ~`) | that player only |
| `Stop(players[, id])` | — | stops in every sound category |

`SoundSource`: `Master`, `Music`, `Record`, `Weather`, `Block`, `Hostile`, `Neutral`, `Player`, `Ambient`, `Voice`. Every parameter and default is in the [API reference](api.md#soundlib).

---

## NbtLib

```csharp
use NbtLib;

Storage.Set("cfg.level", 3);                  // <ns>:data cfg.level
Storage.Set("cfg.name", name);                // NString / string
Storage.SetNbt("cfg.list", "[1,2,3]");        // any SNBT
int lv = Storage.Get<int>("cfg.level");
NString n = Storage.Get<NString>("cfg.name");
bool has = Storage.Has("cfg.level");
int len = Storage.Count("cfg.list");          // list size / string length
Storage.Append("log", 5); Storage.Prepend("log", 1);        // lists; a missing one is created. SNBT: AppendNbt, PrependNbt
Storage.Set($"b.k{x}", 7);                    // paths and SNBT may have run-time values in them (1.20.2+)
Storage.Copy("cfg", "cfg", toStorage: "other:data");  // to another storage
Storage.Copy("cfg", "backup"); Storage.Remove("cfg.level"); Storage.Merge("{a:1}");
Storage.Get<int>("score", storage: "other:data");    // any storage id

Nbt.Set(e, "CustomName", "Boss");             // entities: an Entity or entity reference
int air = Nbt.Get<int>(e, "Air");
Nbt.Merge(new Position(1, 64, 2), "{Lock:\"key\"}");  // block entities: a Position
Nbt.Save(e, "Inventory", "saved.inv");        // copy NBT into storage
Nbt.Load(e, "data.saved", "saved.inv");       // copy from storage into an entity or block entity
Nbt.Copy(a, "data.x", b, "data.y");           // from entity or block a to b
```

`T` is `int`, `bool`, `Milli`, `Q16` or `NString`. Numbers are read with `data get … <scale>`, which rounds down at the type's precision. Players' NBT can be read but not changed (Minecraft). Storage ids are always constants.

---

## TeamLib

```csharp
use TeamLib;

static Team red = new Team("red", "Red Team") { Color = Color.Red, FriendlyFire = false };
static Objective kills = new Objective("kills", "playerKillCount", "Kills");

red.Join(Player.Self);  red.Leave(Player.Self);
if (red.Has(Player.Self)) { … }
int n = red.Count;  red.Players.SendMessage("go!");
kills[Player.Self] += 1;       // any score: an entity, a player or a fake name ("#total")
kills.Add("#total", 5);  kills.Reset("#total");
kills.Show();                  // sidebar
```

- Teams and objectives are created on load with the exact names given. `Team` properties: `Color` (TuiLib `Color`), `FriendlyFire`, `SeeFriendlyInvisibles`, `Prefix`, `Suffix`, `DisplayName`, `NameTags`, `DeathMessages` (`Visibility`), `Collision`.
- **Names made at run time** (1.20.2+): `Scores.Create($"kills_{map}")`, then `Scores.Get` / `Set` / `Add` / `Has($"kills_{map}", holder)`. Uninstalling the pack does not remove objectives created this way.
- Reading `kills[…]` needs a single target; writing with a selector such as `Player.All` changes every matching score.

---

## RenderLib

Post effects (26.3+): `[PostEffect]` methods define `assets/<ns>/post_effect/<id>.json` in the project's resource pack, `PostEffects.Add(players, effect)` / `Remove` / `Clear` compile to `/posteffect`. See [resource packs and post effects](resourcepack.md).

```csharp
[PostEffect] static void Tint(PostEffectBuilder fx) {
    fx.Pass("minecraft:post/blit").In("In", "minecraft:main").Uniforms("BlitConfig").Vec4("ColorModulate", 1, 0.6, 0.6, 1);
}
PostEffects.Add(Player.All, Tint);
```

## FontLib

A GIF as text. It plays wherever text is shown, and the client plays it: no command runs per frame. Needs **Minecraft 26.3+** and the project's [resource pack](resourcepack.md#animated-fonts), which players must have.

```csharp
use FontLib;
use PlayerLib;
use TuiLib;
use DisplayLib;
use EntityLib;

Text tux = AnimatedFont.Load("tux.gif", height: 64);     // path relative to this source file
Player.All.SendMessage(tux);                             // chat
Player.All.ActionBar(tux);                               // the action bar, titles, BossBar.Title: centred on the line
var d = new TextDisplay(AnimatedFont.Load("tux.gif", 120)) { Background = 0, Billboard = Billboard.Center };
m.SpawnEntityObject(d, GetWorldSpawn());
```

`new Item("paper") { Lore = AnimatedFont.Load("tux.gif", 48) }` puts it into an item's description, and dialogs take it as a `Text` too.

| Parameter | Meaning |
|---|---|
| `file` | the GIF, read when compiling |
| `height` | shown height in GUI pixels, 1–256 (a letter has 8). Without it: the GIF's own height, at most 64 |
| `seconds` | how long one loop takes, up to 255. Without it: as in the GIF |
| `detail` | texture pixels per GUI pixel (1–8, default 2) when the GIF is larger than it is shown |

- The compiler arranges the picture for the place where the `Text` is used. In chat, send it as a message of its own: chat is 320 pixels wide, and a wider picture gives a warning.
- A title is drawn 4 times as large as other text: `height: 32` covers 128 GUI pixels there, and a subtitle lies on top of the picture. In a boss bar, about 20 fits above the bar.
- A loop has at most 255 frames; from a longer GIF, 255 are picked. Many frames, a large height and a high `detail` make the resource pack larger (120 frames at 64 × 64 pixels: about 1 MB).
- All copies play in step, from the world's time: a loop cannot be started at a chosen moment.
- It replaces the game's text shader, so it does not work together with [M-POST](mpost.md) or another pack that does the same.

The technique is by JNNGL and mapdeveloper (MIT). The generated resource pack contains their licence (`LICENSE-animated-font.txt`): keep it when you share the pack. The rights to the GIF are your own matter.

## MPostLib

`MPost.Start(player, effect)` / `Send(lane, a, b, c)` / `Stop()` send numbers from the datapack to a `[PostEffect]`, through the separate resource pack M-POST (Minecraft 26.3 only, not included). See [numbers in post effects](mpost.md).

## CutsceneLib

Cutscenes: **cameras** that take over the players' view, and **actors** — player-like characters with skins that walk around.

```csharp
use CutsceneLib;
use PlayerLib;

public class Guide : Actor                       // your own character class: fields are per-actor scores,
{                                                // methods run as the actor
    public void Greet() { Swing(); Pose = ActorPose.Crouching; }
}

public static void Intro() {
    var bob = Actor.Spawn(new Position(10, 64, 10), "Notch", "Bob");                 // Notch's skin
    var guide = Actor.Spawn<Guide>(new Position(14, 64, 10), "skins/guide", "Guide"); // a resource pack texture

    Camera.At(Player.All, new Position(12, 67, 2), bob);          // a camera looking at Bob
    bob.WalkTo(new Position(20, 64, 10));
    Camera.MoveTo(Player.All, new Position(18, 67, 2), bob, 40);  // glides over 2 seconds
    while (bob.IsWalking) Wait(1);
    guide.Greet();
    Camera.FirstPerson(Player.All, guide);                        // look through the guide's eyes
    Wait(60);
    Camera.Reset(Player.All);                                     // back to their own view
}
```

### `Camera`

The view is put into a camera with spectator mode + `/spectate`. Every method takes a set of players (`Player.All`, `Player.Self`, …); each player gets their own camera. Needs 1.20.2+.

| Method | |
|---|---|
| `Camera.At(players, pos, yaw, pitch)` | A camera at `pos` looking toward `yaw` / `pitch` (degrees, like `/tp`; runtime values work) |
| `Camera.At(players, pos, lookAt)` | … looking at an entity (an `Actor`, `Entity` or entity reference) |
| `Camera.MoveTo(players, pos, yaw, pitch, ticks)` / `MoveTo(players, pos, lookAt, ticks)` | Moves the camera smoothly over `ticks` (0–59, the display interpolation limit; chain moves with `Wait` for longer ones) |
| `Camera.FirstPerson(players, target)` | **First-person view** of the target: the players see through its eyes and turn with it (an actor, a mob, another player) |
| `Camera.Play(players, file, origin, step = 2, camera = null)` | Plays a **camera animation** made in a 3D tool (glTF). [Below](#editing-cutscenes-in-blender-and-other-tools-gltf) |
| `Camera.Duration(file, camera = null)` | How long that takes, in ticks (the 2-tick start included; a compile-time constant): `Wait(Camera.Duration("intro.glb"))` |
| `Camera.Reset(players)` | Back to their own view: the **game mode, position, rotation and dimension** from before the first camera call are restored |
| `Camera.IsActive(player)` | Is the player in a camera? |

- The players stay locked in: sneaking out of the camera puts them back in the next tick. If the camera or the first-person target disappears (killed, unloaded), the cutscene ends as with `Reset`.
- Several `At` / `MoveTo` / `FirstPerson` calls in a row switch cameras; only `Reset` gives the player back.
- Minecraft cannot switch the player's own perspective (F5) from the server; the first-person view here is "seeing through another entity's eyes".
- The camera is an invisible item display. `MoveTo` sets its `teleport_duration` and moves it one tick later (the client must know the duration before the move), so the move starts one tick after the call.
- The game mode is restored only for the 4 vanilla modes; the position in the overworld, the nether and the end (in other dimensions: the same dimension the player is in).

### Editing cutscenes in Blender and other tools (glTF)

Instead of writing a camera move point by point, animate the camera on the timeline and graph editor of a 3D tool. Any tool that exports glTF 2.0 (`.glb` / `.gltf`) works: Blender, and Maya, Cinema 4D, 3ds Max … with a glTF exporter.

```csharp
use CutsceneLib;
use PlayerLib;

public static void Intro() {
    Camera.Play(Player.All, "intro.glb", new Position(100, 64, 200));
    Wait(Camera.Duration("intro.glb"));
    Camera.Reset(Player.All);
}
```

In Blender:

1. **Coordinates**: 1 Blender unit = 1 block, and Blender's origin is `origin`. Axes map Blender (X, Y, Z) → Minecraft (X, Z, −Y): Blender's up (Z) is up, Blender's +Y is north.
2. **Scenery (optional)**: export that part of the world as OBJ with Mineways or jMc2Obj, import it at 1 block = 1 unit with your chosen reference block at the origin, and place the camera against the real terrain.
3. Keyframe the camera. Motion without keys of its own (Follow Path, constraints) must be baked (*Bake Animation*) to be exported.
4. *File → Export → glTF 2.0*: enable **Include → Cameras** and **Animation**, keep **+Y Up**. Save it next to the `.mcs` file.

Behaviour and limits:

- The file is read **when compiling** (path relative to that `.mcs` file); rebuild after editing it. `origin` must be a constant absolute position.
- The camera is sampled and moved every `step` ticks (1–59); the client interpolates linearly in between. Lower it for tight curves, raise it to make long paths smaller. At most 4000 samples per file.
- At the end the view holds the last frame until `Reset`. The first move starts two ticks after the call.
- **Roll and animated field of view are ignored — Minecraft has neither** (a roll over 1° warns). Focal length too.
- With several cameras in the file, pick one with `camera: "Name"`. With several animations, the first one that moves a property wins. Sparse accessors are not supported.

### `Actor`

A **mannequin** (Minecraft 1.21.9+): it looks like a player, has a skin, and shows walking animations when it moves. `Actor` is an [entity class](language.md#entity-classes): subclass it (`class Guide : Actor { … }`) and the fields are per-actor scores, methods run as the actor, and `Entities.All<Guide>()` / `Count<Actor>()` work. A subclass without its own `[Entity(…)]` gets the tag `mcs.actor.<name>` (and `mcs.actor`).

| Member | |
|---|---|
| `Actor.Spawn(pos, skin, name)` / `Actor.Spawn<T>(pos, skin, name)` | A new actor. It cannot be pushed or hurt (`Immovable`, `Invulnerable`) and has no "NPC" label |
| `SetSkin(skin, slim = false)` | `slim`: the slim (Alex) arm model |
| `SetName(name)` | The name above the head (`null` hides it). Constant text |
| `Pose` | `ActorPose.Standing`, `Crouching`, `Swimming`, `FallFlying`, `Sleeping` |
| `Immovable`, `LeftHanded` | `bool` (write-only) |
| `WalkTo(pos, speed = 0.2f)` / `WalkTo(target, speed)` | Walks to the position, or to where the target is now (blocks per tick; a player walks ≈ 0.22). Returns at once |
| `IsWalking`, `Stop()` | Still on the way? / stop where it is |
| `Face(pos)` / `Face(target)` | Turns body and head toward a position (constant or an entity's) or an entity |
| `Swing(offHand = false)` | Swings an arm (**needs mcs.jar**; does nothing without it) |

Everything from `EntityObject` works too (`Teleport`, `Kill`, `AddTag`, `Ride`, `LookAt`, …).

**Skins** (a constant string):

| `skin` | Profile |
|---|---|
| `"Notch"` | A player's skin, by name (the client downloads it) |
| `"skins/guide"` | `assets/<ns>/textures/skins/guide.png` in the [project's resource pack](resourcepack.md); the build warns if the file is missing |
| `"other:path"` | A texture of another namespace (`minecraft:entity/player/wide/steve`) |
| `null` | The default skin |

**Walking with and without the runtime mod.** With [mcs.jar](runtime.md) (protocol 2) installed, `WalkTo` walks along an A* path: around walls, through doorways, up one-block steps, down drops of up to three blocks, turning smoothly. Without it (or with `"runtime": "off"`, or below 26.1) the datapack moves the actor in a **straight line** toward the goal every tick (a macro `tp`), through blocks, and snaps it onto the goal at the end. Both set the tag `mcs.walking` while walking. Put the camera so it does not matter, or require the mod (`"runtime": "required"`).

---

## ModelLib

A 3D model from a glTF 2.0 file (`.gltf` / `.glb`: Blender, Maya …), drawn without any mod: every triangle becomes two **flat, coloured plates** (resource-pack item model elements with a triangle-shaped alpha mask), the bones are item displays that ride on one invisible root, and the file's animations are played by updating the bones' transformations. Needs **Minecraft 1.21.11+** (elements that rotate on several axes) and a resource pack: the plates are written into the project's resource pack on every build (`"resourcepack"` in `mcs.json` is optional).

```csharp
use ModelLib;
use PlayerLib;

public static void Spawn() {
    var fox = Model.Spawn("fox.glb", Position.Here, 0.013f);   // scale: the file's units × 0.013 = blocks
    fox.Play("Run", loop: true);
}
public static void Clear() { foreach (var m in Entities.All<Model>()) m.Kill(); }
```

| Member | |
|---|---|
| `Model.Spawn(file, pos, scale = 1)` | A new model. `file` and `scale` are constants; the file is read when compiling (path relative to the source file). 1 unit = 1 block |
| `Play(animation = "", loop = false, step = 2)` | Plays the animation of that name (the first one without a name). Every `step` ticks (1–59) the bones get their next pose; the client moves them smoothly in between. A larger `step` is cheaper |
| `Stop()` / `IsPlaying` | Stops where it is / is it playing? |
| `Kill()` | Removes the model and all its bones. (`Teleport` moves the root and the bones with it) |
| `Model.Duration(file, animation = "", step = 2)` | Ticks until one play has finished (a constant, the 2-tick start included): `Wait(Model.Duration("fox.glb", "Run"))` |

**What gets drawn**

- Skinned meshes (the first skin's joints, one display per bone) and meshes attached to nodes (a rigid bone each). Triangles go to the bone with the most weight on their corners. Skinning is **rigid**: a triangle moves with one bone, so a bone's mesh does not stretch. Add bones where a joint has to bend.
- Colours are flat per triangle: the material's base colour, vertex colours and the base-colour **PNG** texture (sampled at the triangle's centre) are multiplied, then reduced to a palette of 64 colours per model. **JPEG** and 16-bit textures are not read (the base colour is used; the build warns): export PNG.
- Plates have two sides, so closed meshes also show from inside. The front side is the one where the triangle's winding is counter-clockwise (Blender's front).
- Blender: *File → Export → glTF 2.0*, enable **Skinning** and **Animation**, apply modifiers, **triangulate** the mesh. Skeleton and mesh must be in the same scene.
- A model with more than 8000 plates draws and loads slowly (the build warns); more than 40000 is an error. Reduce the mesh with the **Decimate** modifier.
- Not supported yet: shape keys, several skins, rotating the whole model with `Face` (the bones do not inherit the root's yaw), cubic interpolation tangents (the key values are used).

**Cost**: one `data merge` per bone every `step` ticks and per playing instance. Measured on a vanilla 26.3 server (24-bone fox): 1 instance 1.3 ms/tick, 10 instances 2.3 ms, 50 instances 8.6 ms (`step = 2`). Client drawing cost is not measured.

---

## InteractLib

Things players can **look at and press**: a floating button, a door, a prop. It replaces the usual hand-written look rays (`anchored eyes positioned ^ ^ ^k as @e[...]` repeated 12–16 times, hover bookkeeping, remembering who pressed).

```csharp
use InteractLib;
use PlayerLib;

var o = Interactable.Spawn(Position.Here, reach: 4, radius: 0.6f, data: 7,
    onHover:   () => { /* as the interactable: the first tick a player looks at it */ },
    onUnhover: () => { /* as the interactable: the tick nobody looks at it any more */ },
    onPress:   (Player p) => p.SendMessage($"Pressed!"));   // as the player who pressed

o.Hovered; o.Data; o.Presses;            // read the state
o.LastId; o.PrevId;                      // Player.Id of the last / the previous presser (0 = nobody)
o.LastPresser.SendMessage("you again");  // the players themselves (nobody if offline)
```

| Member | |
|---|---|
| `Interactable.Spawn(pos, reach, radius, data, onHover, onUnhover, onPress, input)` | Summons an invisible `marker` and makes it interactable |
| `Interactable.Attach(entity, …)` | Same for an existing entity (an `ItemDisplay`, an entity class object, …) |
| `Interactable.Press(Player p)` | **Hook:** `p` pressed — presses what `p` is looking at |
| `Interactable.IsLooking(Player p)` | **Hook:** is `p` looking at an interactable (as of the last tick)? |
| `Interactable.Pressed` | Inside `onPress`: the interactable that was pressed |
| `Hovered`, `Data`, `Presses`, `LastId`, `PrevId`, `LastPresser`, `PrevPresser` | State |
| `Player.Id`, `Player.ById(n)` | A stable number per player (PlayerLib), used to remember who pressed |

- **Input:** `input: InteractInput.Stick` (default) presses on a right-click with a `carrot_on_a_stick` or `warped_fungus_on_a_stick`. It shares the event with [`[OnRightClick]`](language.md) on the same item, so both run. `InteractInput.Hook` adds no input: your pack detects the press (a statistic, a trigger, …) and calls `Interactable.Press(player)`.
- **Overlapping looks:** each player has their own line of sight and target. An object counts as hovered while at least one player looks at it, and unhover happens when the last one looks away. Handlers run only on the tick the state changes.
- **Handlers** are fixed per `Spawn` call: objects made by the same call share them. They may use constants, `static` variables and what the handler can read of the interactable, but **not local variables** of the spawning method (a compile error: the handler is shared by every object of the call). `onHover`/`onUnhover` run **as the interactable** (`Entities.Self<Interactable>()`); `onPress` runs **as the player**, and `Interactable.Pressed` is the object (`Pressed.Presses`, `Pressed.PrevId`, …). Give per-object values with `data:`.
- **Reach and radius:** the line of sight is sampled every `0.8 × radius` blocks up to `reach`; an object is hit when a sample comes within `radius` of it. The sight is **not blocked by blocks**. Different `reach`/`radius` pairs get separate rays; when two objects with different pairs overlap, the first pair's hit wins.
- **Cost:** while no interactable exists the tick function is not scheduled: **0 commands per tick**. Otherwise, per tick with N interactables and P players (not in spectator mode): `1 + P × (2 + S) + 1` commands for the rays, with S = ceil(reach / (0.8 × radius)) (9 for reach 4 / radius 0.6; a player with nothing nearby only costs 2); plus `2N` for the hover check (only when you use `onHover`/`onUnhover`); plus the handlers for objects that changed. It does not grow with N for the rays.
- **`IsLooking` and no objects:** `IsLooking` is true only while at least one interactable exists. When the last one is gone the rays stop, so the stored target would otherwise stay on its last value; the check also looks for an interactable (one `@e` selector per call, still 0 commands per tick).
- **Versions:** 1.20.1 and above. No macros are needed.
- `Entities.All<Interactable>()` finds the interactables of the pack (also attached ones).

---

## ZoneLib

Named **box zones** with enter / leave handlers (a vault room, a safe zone, a trigger area).

```csharp
use ZoneLib;
use PlayerLib;

Zone.Box("vault", new Position(0, 60, 0), new Position(10, 70, 10),
    onEnter: (Player p) => p.SendMessage("You entered the vault."),
    onLeave: (Player p) => p.SendMessage("You left."));

if (Zone.Contains("vault", Player.Self)) { … }
int n = Zone.Count("vault");
Zone.Players("vault").Effect("slowness", 5);
Zone.Remove("vault");
```

| Member | |
|---|---|
| `Zone.Box(name, a, b, onEnter, onLeave, dimension)` | Declares and starts the zone. `a` and `b` are **absolute, constant** block positions, both corners included |
| `Zone.Contains(name, p)`, `Zone.Count(name)`, `Zone.Players(name)` | Who is inside |
| `Zone.Remove(name)` | Stops the zone (no `onLeave` calls) |

- **Inside** means the player's hitbox touches the box (like the `dx`/`dy`/`dz` selector arguments). Spectators are never inside. `dimension` defaults to the Overworld; a player in another dimension is outside.
- Handlers run **as the player**, only on the tick the state changes. A player who dies is still inside until they leave the box or change to spectator; a player who logs out is checked again when they come back.
- Names use `a-z`, `0-9` and `_`. A zone is active once `Zone.Box` has run (calling it again does nothing) and stays active after `/reload`. Handlers cannot use local variables of the method that declares the zone (a compile error: they are shared by the whole zone), only constants and static variables.
- **Cost:** while no zone is active the tick function is not scheduled: **0 commands per tick**. Otherwise **3 commands per active zone per tick**, however many players there are, plus the handlers when a player enters or leaves.
- **Versions:** 1.20.1 and above.

---

## DialogLib

Windows with texts, inputs and buttons (`/dialog`, **Minecraft 1.21.6+**). A button calls an MC# method, and the values of the inputs arrive as its parameters.

```csharp
use DialogLib;
use PlayerLib;

enum Mode { Easy, Normal, Hard }
static int volume = 50;
static Mode mode = Mode.Normal;

static Dialog settings = new Dialog("Settings")
    .Text("Changes apply at once.")
    .Slider("volume", "Volume", 0, 100, step: 5, initial: volume)
    .Choice("mode", "Mode", ["Easy", "Normal", "Hard"], initial: (int)mode)
    .Toggle("music", "Music", initial: true)
    .Button("Save", OnSave)
    .Button("Cancel");

static void OnSave(Player p, int volume, Mode mode, bool music) {
    p.SendMessage($"Volume {volume}, music {music}");
}

[OnJoin] static void Join(Player p) { settings.Show(p); }
```

| Member | Handler parameter |
|---|---|
| `new Dialog(title)`, `.Text(text, width)` | — |
| `.Toggle(key, label, initial)` | `bool` |
| `.Slider(key, label, min, max, step, initial, width)` | `int` |
| `.Choice(key, label, options, initial, width)` | `int` (0 = the first option) or an enum |
| `.Input(key, label, initial, maxLength, lines, width)` | `NString` (**operators only**, see below) |
| `.Button(label, onClick, hover, width, close: true)` | `onClick`: a static method or a lambda |
| `.Columns(n)` | buttons per row (2) |
| `.Show(player)`, `Dialog.Close(player)` | |

- **Parameters are matched by name:** `int volume` receives the input with the key `"volume"`. Take only the ones you need, in any order. A `Player` parameter is the player who pressed the button; the handler runs as that player.
- **A button closes the dialog**, and one without `onClick` does nothing else. With `close: false` the dialog stays open and the button can be pressed again (`.Button("Try", OnTry, close: false)`). In such a dialog the other buttons are closed by the pack, a moment after the click.
- **Texts** are constants, `$"…"` strings with numbers in them (`$"Buy for {price}?"`), or a `TuiLib.Text` without run-time values. Texts and `initial` values are read each time the dialog is shown. An `initial` that is not a constant is limited to the slider's range.
- **How much fits:** a player without permissions can send a datapack one number (`/trigger`), so a button packs all values into the digits of one 32-bit number: about 9 digits (1 per `Toggle`, 1 per `Choice` of up to 10 options, 2 or 3 for a `Slider` to 100). Only one `Slider` in a dialog can have a varying number of digits (0 to 100); others need a fixed number (10 to 99). Too much is a compile error.
- **`Input` (text)** does not fit into a number. A dialog with one works for **operators only**, and the game asks them to confirm the command. The compiler warns about it.
- **Do not trust the values as proof of anything:** they are always within the range of their input, but once a dialog has been shown, a player can also type the `/trigger` by hand with other values, and without pressing a button. Check money, permissions and so on in the handler.
- A handler runs later, so it cannot use run-time local variables or `this` of the method that shows the dialog (a compile error), only its own parameters, constants and static variables.
- The chat line "Triggered […]" appears for each button; `/gamerule sendCommandFeedback false` (`send_command_feedback` on newer versions) hides it.

---

## InventoryLib

A hotbar of your own instead of the game's (**Minecraft 1.21.5+**, needs the project's resource pack). It is drawn from a CSS file, its keys call MC# methods, and players walk, jump and look around as usual.

```csharp
use InventoryLib;
use PlayerLib;

static InvItem Battery = new InvItem("battery", "Battery") { Icon = "icons/battery.png", MaxStack = 16, OnUse = Charge };
static VirtualInventory bag = new VirtualInventory("bag").Style("bag.css").Hotbar(6, showFor: 60).On(Key.F, OnF);

static void Charge(Player p) { if (bag[p].TakeSelected()) p.SendMessage("Charged."); }
static void OnF(Player p, int slot) { p.SendMessage($"F at slot {slot}"); }

[OnFirstJoin] static void Join(Player p) { bag.Enable(p); bag[p].Add(Battery, 3); }
```

```css
:root          { --edge: #282624; }
#hotbar        { bottom: 40px; gap: 2px; }
.slot          { width: 18px; height: 18px; background: #050404a5; border: 1px solid var(--edge); border-radius: 3px; }
.slot:selected { border-color: gold; }
.slot:empty    { opacity: 0.6; }
.count         { color: white; }
```

| Member | |
|---|---|
| `.Style(file)`, `.Hotbar(slots, showFor)` | 1 to 9 slots; `showFor`: ticks until it is hidden (0: always shown) |
| `.Grid(id, columns, rows)` | more slots, shown while the inventory is open; `#id` in the style sheet |
| `.ShowNames()` | shows an item's name above the inventory when the wheel selects it |
| `.On(key, handler, with, when)` | `Key.RightClick`, `LeftClick`, `F`, `Q`, `ScrollUp`, `ScrollDown`, `Space`, `Shift`, `Ctrl`, `W`, `A`, `S`, `D`; the handler can take a `Player` and an `int` (the slot). `with: Key.Shift`: only while that key is held, and then instead of the plain handlers. `when: InvState.Open` / `Closed` |
| `Open(players)`, `Close`, `Toggle`, `bag[p].IsOpen` | unfold the grid; the player can still walk |
| `Message(players, text, ticks)` | a constant text above the hotbar |
| `bag[p].Grab()`, `bag[p].MoveSelected()` | what the right button does in the open inventory, for other keys |
| `Enable(players)`, `Disable(players)` | put the players' own items away, give them back |
| `bag[p].Add`, `Take`, `TakeSelected`, `Clear` | `Add` and `Take` change nothing and return `false` if not all fit or are there |
| `bag[p].Count`, `Has`, `IsSelected`, `SelectedSlot`, `IsEnabled`, `Show` | |

- **Open inventory:** the wheel goes through all slots, with Shift from row to row. A right click takes an item (`.slot:grabbed`), a second one puts it down, adds it to the same kind or swaps; Shift + right click moves it between hotbar and grid. Handlers for these keys replace that.
- **CSS:** `#hotbar` and the grid take `bottom` (the grid also `auto`: above the hotbar), `gap` and `padding`, `.slot` takes `width` and `height`, both take `background`, `border`, `border-radius` and `opacity`, and `.count` and `#message` take `color`. `#pack .slot` styles the slots of one part. Anything else is a compile error with its line.
- **While it is on**, the slots of the game hold invisible key items. Items picked up fall out again; armour stays. The action bar belongs to the inventory, and the game's hotbar is hidden for everyone who uses the resource pack.
- **Keys:** the wheel and the number keys look the same to a datapack. Holding the right button counts as one click, and so do clicks less than 6 ticks apart. E and Esc cannot be detected. Space, Shift, Ctrl and W/A/S/D mean the player's keys for jumping, sneaking, sprinting and walking, which still work as usual.
- **Left button:** Minecraft 1.21.11+. It needs an enchantment, and the game reads those only when the world is opened or the server started, not on `/reload`. Until then everything else works. Singleplayer shows its warning about experimental settings when such a world is opened. Players with the inventory on cannot hit or mine.
- **Messages** are always 63 to 72 pixels above the edge of the screen: a hotbar that ends just below them (`bottom: 40px`) fits best. The game draws the armour bar at 40 to 49 pixels, so it is covered there while a player wears armour. Messages keep the game's normal letters, also with the option "Force Unicode Font".
- **Icons of the game** (`"minecraft:item/…"`) cannot be drawn more than 65 pixels above the edge; PNGs of your own can.
- **Add new `InvItem`s at the end:** worlds save an item as its number in the order of declaration.

Example: `examples/inventory`.

## RayLib

What does a player look at? A ray starts at the **eyes** of an entity, in the direction it looks, and stops at the first block or entity: guns, spells, building tools.

```csharp
use RayLib;
use PlayerLib;

[OnRightClick("carrot_on_a_stick")] static void Wand(Player p) {
    RayHit hit = Ray.Cast(p, 40);
    if (hit.IsEntity) hit.Entity.Damage(6, "magic", p);
    if (hit.IsBlock) m.SetBlock("torch", hit.Front);
}
```

| Member | |
|---|---|
| `Ray.Cast(from, range, filter, through)` | The first block **or entity**. `filter`: a selector filter (`"type=zombie"`, `"tag=target"`) |
| `Ray.Block(from, range, through)` | The first block; entities are ignored |
| `hit.Hit`, `hit.IsBlock`, `hit.IsEntity` | What was hit |
| `hit.Position` | The exact point |
| `hit.Block`, `hit.Front` | The block that was hit, and the free block in front of it (bottom center) |
| `hit.Entity`, `hit.Player` | The entity that was hit; `Player` only if it is a player |

- **Range:** a constant from 1 to 256 blocks. `from` is an entity object or reference; the ray does not hit that entity or its vehicle.
- **The ray goes through** air, water, lava and blocks without collision (plants, torches, signs, rails, …; the list is the block tag `<ns>:mcs/ray_through`). `through:` adds one block or `"#block_tag"`, for example `"#minecraft:impermeable"` for glass.
- **Every other block counts as a full cube:** a ray over a slab, or between the bars of a fence, hits it. The ray is sampled every 0.1 blocks, so it can slip past an edge it cuts by less than that. The point of a block hit is exact to about 0.01 blocks.
- Without a `type=` filter, markers, items, experience orbs, area effect clouds and displays are not hit. Spectators never are.
- **A `RayHit` is valid only in the tick of the cast** (not after a `Wait()`, in a `Timer` lambda or after a recursive call: a compile error). After a miss, commands at its positions or on its entity do nothing. Keep it in a local variable. A `Position` taken from it is a reference too: it is gone in the next tick, and moves when the same line casts again.
- **Cost:** about 13 commands per block of distance, and about 23 in the blocks next to an entity; nothing between casts. A 40-block cast that hits nothing is about 520 commands, so cast on a click rather than every tick for every player.
- **Versions:** 1.20.1 and above. For objects a player looks at all the time (hover, press), use [InteractLib](#interactlib).

---

## TimeLib

Things that happen **later or over time**: timers, per-player cooldowns, and tweens.

```csharp
use TimeLib;
use PlayerLib;

Timer.After(100, () => m.Console.WriteLine("5 seconds later"));
Timer.Every(20, () => { beats++; }, name: "beat");   // first run after 20 ticks
Timer.Cancel("beat");

if (Cooldown.Ready(p, "dash")) { Cooldown.Start(p, "dash", 60); /* … */ }
int left = Cooldown.Left(p, "dash");

Tween.Start(o, 700, 1150, 6, Ease.Out,
    onUpdate: () => { o.Scale = Tween.Value / 1000f; },
    onDone:   () => { … });
```

| Member | |
|---|---|
| `Timer.After(ticks, action, name)` | Runs once after `ticks`; several can be pending. A runtime `ticks` needs 1.20.2+ (macro) |
| `Timer.Every(ticks, action, name)` | Repeats; `ticks` is a constant. Calling it again restarts it |
| `Timer.Cancel(name)` | Stops the pending runs of a named timer (one name per call site) |
| `Cooldown.Start(p, name, ticks)`, `Ready`, `Left`, `Clear` | A named countdown per player (`Player.All` works too) |
| `Tween.Start(target, from, to, ticks, ease, onUpdate, onDone)` | Moves a number from `from` to `to` over `ticks` ticks. `ease`: `Linear`, `In`, `Out`, `InOut` |
| `Tween.Value`, `Tween.Progress` | Inside the handlers: the current value, and 0–1000 progress before easing |

- **Who runs the action:** timer actions run from the server (no entity or player). Tween handlers run **as the target** (so `Entities.Self<…>()`, `this`-style member access and relative commands work). **Local variables** (`int`, `bool`, `Milli`, `Q16`) of the method that made the call can be used in `Timer.After` (constant delay), `Timer.Every` and `Tween` handlers: the values are **copied when the call runs** (later changes are not seen), so `Later(3); Later(5);` runs each with its own value. They also remember **entities** (a `Player` parameter, `this`, …) for each call; inside a tween handler, `Entities.Self<…>()` is cheaper than a captured variable for the target itself (about 3 commands per tick each). Cost: a call that captures costs 4 + (variables) commands when it is made and 3 + (variables) when it fires (`Timer.After` keeps its values in a queue in `storage <ns>:timer`). `Timer.After` with a runtime delay, and zone / interactable handlers, cannot use local variables (compile error). Two calls of the same `Timer.After` that fire on the same tick **without** captured variables run once, because Minecraft merges identical `schedule` entries; with captured variables each call runs.
- **Tween values are integers.** For decimals, scale them (the example uses thousandths: `700` is `0.7`). The difference between `from` and `to` may be up to ±2,000,000. For a display transformation, `Animate(ticks)` lets the client interpolate and costs nothing per tick; use `Tween` for scores and other values. Starting the same `Tween.Start` call again on the same target restarts it. `ticks` and `ease` must be constants.
- **Cost:** `Timer` uses `schedule`, so it costs nothing while waiting. `Cooldown` and `Tween` tick functions run **only while a cooldown or tween is active**: a cooldown costs 2 commands per tick for each name in use; a tween costs 2 commands per tick for each `Tween.Start` call site plus about 15 for each running tween step.
- **Versions:** 1.20.1 and above (runtime `Timer.After` ticks: 1.20.2+).

---

## RecipeLib, LootLib, AdvancementLib

Recipes, loot tables and advancements as **static fields**. The compiler writes the JSON file for every version you target (the format changed in 1.20.5, 1.21.2, 26.2 and 26.3, among others) and checks the IDs in it.

```csharp
use RecipeLib;
use LootLib;
use AdvancementLib;
use PlayerLib;

static Recipe hammer = Recipe.Shaped("iron_pickaxe", "III", " S ").Key('I', "iron_ingot", "gold_ingot").Key('S', "stick");
static Recipe torches = Recipe.Shapeless("torch", "coal", "#planks").Count(8);
static Recipe leather = Recipe.Smoke("leather", "rotten_flesh", xp: 0.35f);

static LootTable prize = new LootTable()
    .Add("diamond").Chance(0.5f)                          // in the draw only half of the time
    .Add("bread", weight: 5, min: 1, max: 3)
    .Pool(2).Add("stick").Nothing();                      // drawn twice more, on its own

static Advancement start = new Advancement("My pack", "Welcome", "map") { Background = "block/bricks", Toast = false, Announce = false }.Always();
static Advancement rich = new Advancement("Rich", "Get a diamond", "diamond") { Parent = start, Frame = Frame.Goal, Loot = prize }.Has("diamond");
static Advancement secret = new Advancement("Secret", "?", "ender_eye") { Parent = rich, Hidden = true };

[OnAdvancement(nameof(rich))] static void Rich(Player p) { p.SendMessage("Well done"); }

[OnTrigger("prize")] static void Prize(Player p)
{
    prize.Give(p);                                        // also Drop(position), Fill(chest position)
    if (!secret.IsDoneBy(p)) secret.Grant(p);
}
```

- **Names:** the file is `<namespace>:<field_name>` in snake case: `bladeRecipe` is `mypack:blade_recipe`. Everything about it stands in the field's initializer and is constant.
- **Recipes:** `Shaped`, `Shapeless`, `Smelt`, `Blast`, `Smoke`, `Campfire`, `Stonecut`, `Smith`. Ingredients are item IDs or tags (`"#planks"`), several of them mean "any of these"; from 1.21.2 on a tag has to stand alone. The game compares only the type of an ingredient, not its components. `Give` / `Take` change the recipe book.
- **Results, loot and icons** can also be [Item objects](#itemlib): `Recipe.Shapeless(wand, "stick", "diamond")`. As a recipe's result that needs 1.20.5+.
- **Loot tables:** every `Pool` is drawn on its own and picks one entry per roll. `Chance` and `KilledByPlayer` belong to the pool or entry before them. `AddTable` puts another table in. `new LootTable("entities/zombie")` **replaces** that vanilla table.
- **Advancements:** conditions are `Has`, `Kills`, `Crafts` and `Always`; all of them are needed, or one with `.Any()`. Without a condition only `Grant` gives it. Rewards: `Xp`, `Loot`, `Unlocks` (a recipe).
- **`[OnAdvancement(nameof(field))]`** runs when a player gets the advancement, as that player.
- **Simulator:** `Grant`, `Revoke`, `IsDoneBy` and `[OnAdvancement]` work. Conditions, crafting and drawing loot need the game.

---

## TestLib

Tests that `mcs test` runs in the simulator, without Minecraft.

```csharp
use TestLib;

static int deaths;
[OnDeath] static void Died() { deaths++; }
static int Cap(int v) => v > 20 ? 20 : v;

[Test] static void DamageIsCapped()
{
    Assert.Equal(20, Cap(35));
    Assert.Equal(5, Cap(5));
}

[Test] static void DeathsAreCounted()
{
    Sim.Do("join Steve");
    Wait(2);
    Sim.Do("die Steve");
    Wait(2);
    Assert.Equal(1, deaths);
}
```

If `Died` counted twice by mistake, it would say:

```
$ mcs test game.mcs
ok   DamageIsCapped
FAIL DeathsAreCounted  game.mcs(13)
     game.mcs(19): Assert.Equal(1, deaths) — expected 1, got 2 [tick 4]
     output:
       [t0] * join Steve
       [t2] * die Steve

1 passed, 1 failed
```

- **`[Test]`** goes on a static method without parameters. Each test starts in a **new world** with the datapack loaded (`Main` and `[Load]` have run). `Wait()` works. `[Test(Ticks = 40)]` goes on for 40 ticks, for timers whose lambda contains the check.
- **`Assert`**: `True`, `False`, `Equal(expected, actual)`, `NotEqual`, `Fail`, each with an optional message. A failed check does not stop the test. A test also fails when no check ran or when the game would refuse a command.
- **`Sim.Do("…")`** is a [scripted player action](compiling.md#9-tests-and-the-simulator) as in `--do`. Events see it in the next tick: `Wait()` before checking.
- **Other builds** leave `[Test]` methods out, and `Assert` / `Sim` calls in other code become no commands.
- A project runs its tests on **every version layer**. Files that contain only tests go into `"tests"` of [mcs.json](compiling.md#a-project-file-mcsjson). `--filter text` picks tests by name. The exit code is 1 when a test fails.
- What the simulator does not know (blocks, entity NBT, loot) cannot be tested this way.

---

## Adding to a library

The built-in declarations are in [`src/Mcs.Compiler/Prelude.cs`](../src/Mcs.Compiler/Prelude.cs). The block classes and `EntityType` are generated from the data file `src/Mcs.Compiler/Data/mcdata.json` by `PreludeGen` in [`McData.cs`](../src/Mcs.Compiler/McData.cs).

| Attribute | Meaning |
|---|---|
| `[Nbt(path, type)]` | Reads/writes an entity NBT path |
| `[McAttribute(id)]` | Entity attribute (written without `generic.`) |
| `[McId(id)]` | Minecraft ID of a block class / enum value |
| `[State(name, values)]` | Block state property |
| `[Intrinsic(name)]` | Handled by the compiler (`Codegen.cs` / `Codegen.Libs.cs`) |

### Updating the game data

When a new Minecraft version comes out:

1. Run the data generator for each version: `java -DbundlerMainClass=net.minecraft.data.Main -jar server.jar --reports --output <gen>/<ver>/out`.
2. Find feature-flagged IDs with `tools/probe_ids.sh`. It needs a server folder with an accepted EULA.
3. Run `python3 tools/gen_mcdata.py <gen>` (`--append` only adds the new groups, and only needs their reports).

## Raw components

For anything `Item` / `Text` have no property for, write the component yourself. The VS Code extension edits these strings with forms (Ctrl+Alt+C on an item, Ctrl+Alt+T on a text component).

```csharp
static Item wand = new Item("blaze_rod[max_stack_size=1]");   // 1.20.5+; also Player.Give / SetSlot
Tui.Print(Text.Raw("{\"text\":\"hi\",\"color\":\"red\"}"));   // written as the command takes it
```

The text is passed through as written (only the item ID is checked), so write it for your target versions.
