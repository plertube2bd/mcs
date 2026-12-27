---
name: mcs
description: Write, change, review and debug MC# (.mcs) code, the C#-like language that compiles to Minecraft datapacks, with its own libraries instead of raw asm commands. Use before writing or editing any .mcs file, in projects with an mcs.json, when converting mcfunction or asm to MC#, and when the user mentions MC# or mcs.
argument-hint: "[task] | check [files]"
---

# MC# (MCS)

Task: $ARGUMENTS

- **A task:** do it by the rules below.
- **`check [files]`, or nothing and no task in the conversation:** run `python3 "${CLAUDE_SKILL_DIR}/scripts/asm_check.py" [files]`, read the code around the findings, and report which asm can become MC#, grouped by kind, and which should stay. Change code only when asked to.

## The rule: asm is the last resort

MC# is not "C# syntax around commands". It has typed APIs for most of what a datapack does. They check IDs for each target version, write the right syntax for each version (text components, NBT and item formats differ), take run-time values, and are removed cleanly on uninstall. asm loses all of that.

Before each `asm`:

1. Look the command up in the table below.
2. Not there, or unsure of a signature: search the API of the installed compiler. Do not guess names.
   ```sh
   mcs --api-docs | grep -n -i -A3 "cooldown"          # by word
   mcs --api-docs | sed -n '/^## RayLib/,/^## /p'      # one library
   ```
   The table is for MC# 3.6. If `mcs --version` is older, `[Macro]`, `Scores`, `Storage.Append`, run-time paths, `Slot.Mainhand` and `close: false` do not exist there: say that an update would replace that asm.
   Parameters marked `const` there, and strings not marked `runtime`, take only compile-time constants.
3. Only if there is no API, write asm and say what is missing: `asm title @s times 0 40 10;  // asm: no API for title times`. The comment may also stand above a run of asm lines, or above the method when it holds for all asm in it.

Existing asm in a file is not a style to copy. Do not rewrite it unasked either.

## Command → MC#

`p` is a `Player` (`Player.All`, `Self`, `Nearest`, `Random`, `Named("x")`, `WithTag("t")`: a set, so one call reaches all of them). `e` is an entity. `use X;` loads a library; no entry means always available.

| Command | MC# | `use` |
|---|---|---|
| `tellraw @a`, `say` | `m.Console.WriteLine($"Score: {score}")` | |
| `tellraw`, `title`, `title … actionbar` | `p.SendMessage(new Text("Hi") { Color = Color.Red, Bold = true }, x)`, `p.Title(title, subtitle)`, `p.ActionBar(…)`; fonts and other fields: `Text.Raw("{…}")` | PlayerLib, TuiLib |
| `click_event` | `new Button("[OK]", Method) { Hover = "…" }`, `Tui.Menu(p, title, buttons)` | TuiLib |
| `dialog` | `new Dialog("Shop").Slider(…).Button("Buy", OnBuy)`, `d.Show(p)` (1.21.6+); a button that keeps it open: `close: false` | DialogLib |
| `scoreboard players` | variables: `static int`, `Milli`, `bool`, arrays; per entity or player: a `[Score]` field of an `[Entity]` class | |
| scores with a fixed name or criteria | `new Objective("kills", "playerKillCount")`, `kills[p] += 1`; existing ones: `m.Mount`; names made at run time: `Scores.Create($"kills_{x}")`, `Get`, `Set`, `Add`, `Has` | TeamLib |
| a `trigger` objective | `[OnTrigger("shop")] static void Shop(Player p, int value)` | PlayerLib |
| statistics, death, join, right-click | `[OnStat("…")]`, `[OnDeath]`, `[OnRespawn]`, `[OnKill]`, `[OnJoin]`, `[OnFirstJoin]`, `[OnRightClick]` | PlayerLib |
| `setdisplay`, `bossbar` | `new Board("id", "Title")`, `new BossBar("id", "Title")` | GuiLib |
| `execute as … at @s run` | `foreach (var e in Entities.All<T>("tag=x", at: true)) { … }`, an instance method, `Execute.As(…).At(…).Run(() => { … })` | |
| other `execute` subcommands | `Execute`: `In`, `Rotated`, `Facing`, `AnchoredEyes`, `Align`, `IfBlock`, `IfEntity`, `Sub("raw")`; `Exec.Run("raw", () => { … })`. Only the subcommands are raw then | |
| `if score`, `if entity`, `if block` | `if (x > 3)`, `Entities.Any<T>("…")`, `p.HasTag("t")`, `m.IsBlock(id, pos)`; anything else: `m.Check("…")` | |
| `execute store` | `m.Result("…")`, `m.Success("…")` | |
| ray loops, `^ ^ ^1` | `RayHit hit = Ray.Cast(p, 40)` → `hit.Entity`, `hit.Block`, `hit.Front` | RayLib |
| looking at / pressing objects | `Interactable.Spawn(pos, onHover: …, onPress: …)` | InteractLib |
| "is a player in this area" | `Zone.Box("vault", a, b, onEnter: …, onLeave: …)` | ZoneLib |
| recipe, loot table and advancement files | static fields: `Recipe.Shaped("torch", "C", "S").Key('C', "coal").Key('S', "stick")`, `new LootTable().Add("diamond").Chance(0.5f)`, `new Advancement(title, text, icon) { Parent = root }.Has("diamond")`; `prize.Give(p)`, `adv.Grant(p)`, `[OnAdvancement(nameof(adv))]` | RecipeLib, LootLib, AdvancementLib |
| `schedule`, tick counters | `Wait(20)`, `Timer.After` / `Every` / `Cancel`, `Cooldown.Ready` / `Start`, `Tween.Start` | TimeLib |
| `function`, `function … with storage` | a method call with parameters; other packs: `[External("ns:f")]`, `m.Call("ns:f")` | |
| `$(macro)` lines | `/function ns:line {text:"a",n:1}` from outside: `[Macro] static void Line(NString text, int n)`; inside, run-time values work in most APIs, `new Position(x, y, z)` and `asm $"… {x} …"` | |
| `data … storage` | `NString`, `NArray<T>`, else `Storage.Get<int>("path")`, `Set`, `SetNbt`, `Append`, `Prepend`, `Copy` (own pack: `<ns>:data`; others: `storage: "ns:id"`, `Copy(…, toStorage:)`); run-time paths: `$"b.k{x}"` | NbtLib |
| `data … entity`, `data … block` | properties (`e.NoAI = true`, `p.Health`), else `Nbt.Get<T>(e, "path")`, `Set`, `Merge`, `Has`, `Save` / `Load` (to / from storage), `Copy` (between entities and blocks) | NbtLib |
| `summon` | `SpawnEntity(id, pos, n)`; `new Entity : Zombie z; m.SpawnEntityObject(z, pos)`; `Entities.Spawn<T>(pos, nbt)` | EntityLib |
| display entities | `new TextDisplay("…") { Billboard = … }`, `ItemDisplay`, `BlockDisplay`, `.Animate(ticks)` | DisplayLib |
| `tag`, `kill`, `tp`, `damage`, `ride`, `rotate … facing` | `e.AddTag` / `RemoveTag` / `HasTag`, `Kill`, `Teleport(pos)` / `TeleportTo(target)`, `Damage(n, type, by)`, `Ride`, `LookAt` | |
| `attribute` | `e.maxHealth`, `MovementSpeed`, `AttackDamage`, `Armor` of an `Entity`; others and players: asm | EntityLib |
| `effect`, `xp`, `gamemode`, `spawnpoint` | `p.Effect(id, seconds, amplifier, hide)`, `ClearEffect`, `AddXp`, `AddLevels`, `GameMode = …`, `SetSpawn` | PlayerLib |
| `give`, `clear`, `item replace` | `p.Give`, `ClearItem`, `HasItem`, `CountItem`, `SetSlot(slot, "id[components]")` (`Slot.Mainhand` too), `SwapSlots`, `IsSlot`; named or clickable items: `new Item(…)`, `m.GiveObject`, `[OnRightClickObject]` | PlayerLib, ItemLib |
| `setblock`, `fill` | `m.SetBlock("oak_stairs[facing=east]", pos)`, `m.FillBlock(id, a, b)` | |
| `fill … replace`, `clone` | `new Region(a, b).Replace(old, new)`, `Clone`, `Move`, `Stack`, `Copy().Paste` | BlockLib |
| `playsound`, `stopsound` | `Sound.PlayTo(p, id, volume, pitch, SoundSource.X)` (at each player), `Sound.Play(id, pos, …)`, `Sound.Stop(p, id)` | SoundLib |
| `particle` | `Particle.Spawn`, `Dust`, `Line`, `Circle` | ParticleLib |
| `team` | `new Team("red") { Color = Color.Red, FriendlyFire = false }`, `red.Join(p)` | TeamLib |
| `time`, `weather`, `difficulty`, `gamerule`, `worldborder`, `execute in` | `World.SetTime`, `World.Weather = …`, `World.GameRule("keepInventory", true)`, `World.SetBorder`, `World.Run(Dimension.Nether, …)` | WorldLib |
| `random`, `setworldspawn`, `reload` | `m.Random(1, 6)`, `SetWorldSpawn(pos)`, `m.Reload()` | |
| `spectate` cameras, walking characters, 3D models | `Camera`, `Actor`, `Model` | CutsceneLib, ModelLib |
| animated pictures in text (custom fonts) | `AnimatedFont.Load("x.gif", height)` is a `Text`: `SendMessage`, `Title`, `BossBar.Title`, `TextDisplay`, `Item.Lore` (26.3+) | FontLib |
| `posteffect` | `PostEffects.Add(p, Effect)` with a `[PostEffect]` method | RenderLib |
| sine tables, spherical coordinates | `Math.Sin` …, `pos.OffsetSpherical(r, yaw, pitch)` | MathLib, CoordLib |

**asm is right for** what has no API: `title … times`, `rotate @s ~5 ~`, `spreadplayers`, `loot` with a table of the game, `forceload`, `fill … replace #tag` and `fill … keep` / `hollow`, `setblock … destroy`, other attributes, `enchant`, `advancement` and `recipe` for files that are not fields of the pack, container and ender chest slots, item filters with components (`*[custom_data~…]`). Several such commands in a row go into one `asm { … }` block. Wrap only the command itself: selection, conditions, loops and numbers stay MC# around it.

## Example

```csharp
// No:
asm scoreboard objectives add mana dummy
[Tick] static void Regen() {
    asm execute as @a[scores={mana=..99}] run scoreboard players add @s mana 1
    asm execute as @a at @s if entity @s[tag=caster] run playsound minecraft:block.note_block.bit master @s ~ ~ ~ 1 1.2
}

// Yes:
use PlayerLib;
use SoundLib;

[Entity("minecraft:player")] public partial class Hero : Player { [Score] public int Mana; }

[Tick] static void Regen() {
    foreach (var h in Entities.All<Hero>()) if (h.Mana < 100) h.Mana++;
    Sound.PlayTo(Player.WithTag("caster"), "block.note_block.bit", 1, 1.2f);
}
```

Complete programs, all compiled by the project's tests, are in `${CLAUDE_SKILL_DIR}/examples/`. Read the ones close to the task:

- `players.mcs`: messages, sounds, items, inventory, events, cooldown, ray
- `entities.mcs`: entity classes, queries, spawning, displays, Execute chains
- `world.mcs`: blocks, regions, teams, boards, boss bar, storage, NBT, zones, timers

## Where MC# differs from C#

- Numbers are scores: `int`, `bool`, `Milli` (1/1000) and `Q16` (1/65536, ±32768). `float` / `double` are deprecated names. `/` and `%` on `int` round down (`-7 / 2` is -4); C# division is `#/`.
- `string` is a compile-time constant; run-time text is `NString`. `T[]` has a constant length; `NArray<T>` grows. Methods with `string` or `Position` parameters must be `[Inline]`.
- No `ref` / `out`, no `null` for plain objects, no choosing an object with `if`, no exceptions, no LINQ.
- Entity, block and item objects (`new Entity : Zombie z;`, `new Item(…)`) are **single use**: `z.Clone()` for another one. `[Entity]` class references are not.
- `Main()` and `[Load]` run on every `/reload`. Static fields keep their value; they are initialized once.
- `Wait()` in a static method loses `@s` and the position. In an instance method of an `[Entity]` class, a `foreach` over entities or an event with a `Player` parameter, each entity waits on its own.
- Handlers of `Zone`, `Interactable` and `Dialog` cannot use local variables of the method around them; `Timer` and `Tween` lambdas copy numbers and entities.
- `foreach` over entities: `continue` works, `break` does not.
- If asm changes a variable's score, declare the variable `volatile`.

Details: https://plertube2bd.github.io/mcs/ ([language](https://raw.githubusercontent.com/plertube2bd/mcs/main/docs/language.md), [libraries](https://raw.githubusercontent.com/plertube2bd/mcs/main/docs/libraries.md)). In a checkout of the mcs repository, read `docs/` instead.

## Before you say it is done

```sh
mcs build mcs.json --check             # or: mcs file.mcs --check   errors only, writes nothing
mcs run file.mcs --do "0 join Steve" --ticks 100   # runs it in a simulator
# more actions: "5 use Steve carrot_on_a_stick", "5 trigger Steve shop set 2", "5 die Steve", "8 respawn Steve"
```

- Errors name the line and often the fix. A version error (`[1.20.1, …]`) means that a target version lacks something: use `#if MC_1_21_OR_GREATER` or ask whether the range in `mcs.json` may shrink. Do not switch to asm to silence it.
- Tests that stay: `use TestLib;`, `[Test] static void Caps() { Assert.Equal(20, Cap(35)); }`, `Sim.Do("join Steve"); Wait(2);`, run with `mcs test`. Other builds leave them out.
- The simulator checks scores, storage, tags, order and timing. It prints world commands (blocks, sounds, effects) but does not check them: say so when that part is untested.
