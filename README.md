# MC# (MCS)

English · [한국어](README.ko.md)

A C#-like language that compiles to a Minecraft datapack (`.mcfunction`). Current language version: **MC# 3.9** ([specification](docs/spec.md), `mcs --version`).

- **Front end:** Roslyn (the C# compiler) handles parsing, type checking, and constant folding.
- **Target:** Minecraft **1.20.1 – 26.4.1**. The build branches per version (`--mc` / `mcs.json`), and code can branch with `#if MC_1_21_OR_GREATER`. Other versions are a build error.
- **Dependencies:** none. The output uses only vanilla commands. Optionally, the [MC# runtime](docs/runtime.md) (`mcs.jar` for Fabric / NeoForge / Paper, 26.1+) adds fast paths, permission level 3–4 commands, `/<ns>:<function>` shortcuts, a debugger and an interpreter.

## Documentation

| | English | 한국어 |
|---|---|---|
| Introduction | [overview](docs/intro.md) · [for developers](docs/intro-advanced.md) | [소개](docs/ko/intro.md) · [전문가용](docs/ko/intro-advanced.md) |
| Learn | **[tutorial](docs/tutorial/README.md)** · [cookbook](docs/cookbook/README.md) | **[튜토리얼](docs/ko/tutorial/README.md)** · [레시피](docs/ko/cookbook/README.md) |
| Rules | [language specification](docs/spec.md) | [언어 명세](docs/ko/spec.md) |
| Guides | [language](docs/language.md) · [libraries](docs/libraries.md) · [compiling](docs/compiling.md) | [언어](docs/ko/language.md) · [라이브러리](docs/ko/libraries.md) · [컴파일](docs/ko/compiling.md) |
| Extras | [runtime (mcs.jar)](docs/runtime.md) · [resource packs](docs/resourcepack.md) · [M-POST](docs/mpost.md) | [런타임](docs/ko/runtime.md) · [리소스팩](docs/ko/resourcepack.md) · [M-POST](docs/ko/mpost.md) |
| Reference | [API reference](docs/api.md) (generated from the compiler, English) | |

**Debugging in a terminal:** `./mcs tui out/mypack` opens a Minecraft-like 3D text-mode world around the simulator ([mctui](docs/tui.md); Python only).

**Development:** `python3 tests/run.py` runs the test suite in a simulator, `--real` also on real Minecraft servers ([details](docs/compiling.md#9-tests-and-the-simulator)). `python3 editors/vscode/install.py` installs the VS Code extension.

**Recommended tools:**

- **MC# for Claude Code** (this project's plugin): `/plugin install mcs --marketplace plertube2bd/mcs` teaches Claude MC#, so that it uses the libraries instead of `asm` ([details](docs/compiling.md#11-claude-code)).
- [MC# Library Support](https://marketplace.visualstudio.com/items?itemName=commandberry.mcsharpsupport) by commandberry, a VS Code extension with Core API completion and documentation on hover (made by a community member; see [editor support](docs/compiling.md#10-editor-support-vs-code)).

## Install

| System | |
|---|---|
| Linux | `curl -fsSL https://raw.githubusercontent.com/plertube2bd/mcs/main/install.sh \| bash` |
| macOS | `curl -fsSL https://raw.githubusercontent.com/plertube2bd/mcs/main/install.zsh \| zsh` |
| Windows | download [install.cmd](https://github.com/plertube2bd/mcs/releases/latest/download/install.cmd) and double-click it |

This installs the ready-made release (about 60 MB) without questions and sets up `PATH`. Nothing else is needed: .NET and Python are included. In a git checkout, `./install.sh`, `./install.zsh` or `install.cmd` builds its source instead (.NET 8 SDK). [Options and update check](docs/compiling.md#3-compiling)

## Usage

```sh
./mcs examples/hello.mcs -o out/hello        # copy out/hello into the world's datapacks folder
./mcs build examples/mcs.json                # build from a project file
./mcs hello.mcs --mc 1.21.4                  # single target version
./mcs a.mcs b.mcs -n mypack --emit-csharp    # print the preprocessed C#
./mcs hello.mcs -o out/hello -O0             # without the command optimizer
./mcs run hello.mcs --do "0 join Steve"      # build, then run it in the simulator (no Minecraft)
```

`./mcs` works from the repository without installing. Needs the .NET 8 SDK; `mcs run` also needs Python 3.

## Syntax

```csharp
use EntityLib;                       // = using EntityLib;

static int counter = 0;              // static field → scoreboard (set once; keeps its value across reloads)

[Tick] public static void OnTick() { counter++; }   // #minecraft:tick
[Load] public static void Init() { }                // #minecraft:load

public static void Main() {          // entry point: runs automatically on load
    new Entity : Zombie x;           // = Entity x = new Entity(EntityType.Zombie);
    x.maxHealth = 100f;              // set before spawning → applied right after summon
    x.Health = 100f;
    if (m.SpawnEntityObject(x, GetWorldSpawn())) return;
    m.Console.WriteLine($"UUID : {string.join("", x.uuid)}");

    asm say hello;                   // one raw command (no braces needed)
    asm {                            // several commands
        say a
        tellraw @a {"text":"b"}
    }
}
```

Methods and fields can be written at the top level without a class. They are wrapped in `__Global` automatically.

### Type mapping

| MC# | Minecraft |
|---|---|
| `int`, `bool` | scoreboard (`mcs.<ns>` objective), or any score via `m.Mount` |
| `Milli` | scoreboard, fixed-point ×1000 (1/1000 precision) — `float` still works but is deprecated |
| `Q16` | scoreboard, Q15.16 fixed-point ×65536 (1/65536 precision, range ±32768) — `double` is deprecated |
| `int[]`, `bool[]`, `Milli[]`, `Q16[]` | one score per element; runtime indexes via a lookup tree (a function macro for long arrays on 1.20.2+) |
| `NArray<T>` | runtime-length array in NBT storage (`Add`, `Insert`, `RemoveAt`, `foreach`, …) |
| `string` | compile-time constants |
| `NString` | runtime string in NBT storage (`+`, `$"…"`, `==`, `Substring`, `IndexOf`, …) |
| classes, structs, generics | fields flattened into scores; methods are functions; generics compiled per type argument |
| `Entity` | tag (`@e[tag=…,limit=1]`) |
| `Position` | execute prefix (`at …` / `positioned …`) |

### Supported constructs
`if/else`, `while`, `for`, `do-while`, `break`, `continue`, `return` (with a value), `?:`, `&&`/`||` (short-circuit), `+ - * / %` (`/` and `%` on `int` are Minecraft's floor division; C# division with `#/`, `[CSharpDivision]` or `"division": "csharp"`), compound assignment, `++/--`, `volatile` (static fields and locals), static method calls, string interpolation (`Console.WriteLine`), `Wait()` (also per entity and per player), `[Upgrade(n)]` / `[OnUninstall]`, arrays (`int[] a = new int[10]; a[i] += 1;`), classes with constructors / methods / inheritance / virtual calls, generic methods and classes, calls into other datapacks (`[External("ns:fn")] static extern void F();`).

### Built-in libraries
| Library | Contents |
|---|---|
| Core | `asm`, `Wait()`, player events (`[OnJoin]`, `[OnDeath]`, `[OnRightClick]`, `[OnTrigger]`, …), `m.Mount` (bind fields / `class X : dummy` to existing scores), `m.Console.WriteLine`, `Position` (`GetWorldSpawn()`, `.Offset()`), `SpawnEntity(id, pos, count)`, `SetWorldSpawn(pos)`, `m.SetBlock` / `m.FillBlock` / `m.IsBlock`, `[Load]`, `[Tick]`, `NString`, `NArray<T>`, `m.Call` |
| `use EntityLib;` | `new Entity : Zombie x;`, entity properties, `m.SpawnEntityObject`, interactions (`Damage`, `Ride`, `TeleportTo`, `LookAt`, `IsNear`), `Interaction` hitboxes, `m.MountEntity` |
| `use BlockLib;` | A class for every block with typed states (`new Block : OakStairs s; s.Facing = Facing.East;`), `m.SetBlockObject` / `m.FillBlockObject`, `Region` (`Fill`, `Clone`, `Move`, `Stack`, `Copy`/`Cut` → `Paste`), `m.MountBlock` |
| `use PlayerLib;` | `Player.All` / `Self` / `Named(...)`: messages, effects, xp, gamemode, **per-slot inventory control** (`SetSlot`, `SwapSlots`, `IsSlot`, …) |
| `use TuiLib;` | Clickable chat buttons wired to MC# methods (`new Button("[OK]", OnOk)`), styled text, menus |
| `use ModelLib;` | `Model`: a glTF model from Blender drawn on item displays, with its animations (Minecraft 1.21.11+) |
| `use FontLib;` | `AnimatedFont.Load("x.gif")`: a GIF that plays in chat, titles, boss bars, text displays and item lore, without commands (Minecraft 26.3+) |
| `use MPostLib;` | Numbers from the datapack to a post effect, through the separate resource pack [M-POST](https://github.com/HO-RIZON/M-POST) (not included; Minecraft 26.3 only) |
| `use CoordLib;` | `Spherical` coordinates, `Position32` / `Position64` (int32 / int64 blocks + 1/1000) |
| `use MathLib;` | `Math.Sin` / `Cos` / `Tan` (lookup table, Q15.16), `Math.FloorDiv` / `FloorMod`, `Math.PI`, `Deg2Rad` |
| `use DisplayLib;` | Block / item / text display entities: scale, rotation, animation, live text |
| `use CutsceneLib;` | Cutscene cameras (fixed, moving, first-person view of an entity) and skinned actors that walk (pathfinding with mcs.jar) |
| `use ItemLib;` | Item objects with names/lore, `m.GiveObject`, `[OnRightClickObject(nameof(item))]` |
| `use GuiLib;` | `Gui.SetDisplay` / `ClearDisplay`, sidebar/tab-list `Board`, `BossBar` |
| `use WorldLib;` | `World.Time()`, `World.Weather`, difficulty, game rules, world border, dimensions (`World.Run(Dimension.Nether, …)`) |
| `use ParticleLib;` / `use SoundLib;` | `Particle.Spawn` / `Dust` / `Line` / `Circle`, `Sound.Play` / `PlayTo` / `Stop` |
| `use NbtLib;` | `Storage.Get<int>("path")` / `Set` / `Has` / …, entity and block NBT (`Nbt.Get` / `Set` / `Merge`) |
| `use TeamLib;` | `Team` (color, prefix, members), `Objective` (`kills[player] += 1`) |
| `use InteractLib;` | `Interactable.Spawn(pos, reach, radius, onHover, onUnhover, onPress)`: objects you look at and right-click, one look ray per player per tick |
| `use ZoneLib;` | `Zone.Box(name, a, b, onEnter, onLeave)`, `Contains`, `Count`, `Players`: 3 commands per zone per tick, 0 with no zone |
| `use DialogLib;` | `Dialog`: windows with buttons, check boxes, sliders and choices; the values arrive as parameters of your method (Minecraft 1.21.6+) |
| `use InventoryLib;` | `VirtualInventory`: a hotbar of your own, styled with CSS, with its keys wired to your methods (Minecraft 1.21.5+) |
| `use RayLib;` | `Ray.Cast(player, 40)`: the first block or entity on a line of sight, with its position |
| `use TimeLib;` | `Timer.After` / `Every` / `Cancel`, per-player `Cooldown`, `Tween` with easing; lambdas remember the locals they read |

Block/item/entity/effect IDs are validated per target version. See the [library reference](docs/libraries.md).

## Updating, removing, optimizing

- `[Upgrade(n)]` methods convert saved data once when an older world loads a new version.
- Every pack has `<ns>:__uninstall`; with the runtime mod, `/mcs remove <ns>` runs it and disables the datapack.
- The compiler removes redundant commands by default (temporary copies, `if` flags, a function call per loop iteration); results are unchanged. `-O0` turns it off.

## Limitations (current version)
- Arguments are copied: `ref` and `out` are compile errors (objects, `NArray` and entities still behave like references).
- Recursion works through a storage stack, but every recursive call costs a few commands per variable; deep recursion can hit `maxCommandChainLength`.
- Class references are fixed at compile time (no `null`, no choosing an object with `if`), and objects in fields are embedded (a class cannot contain itself). `T[]` arrays have a compile-time length; use `NArray<T>` for a runtime length.
- Joining `NString`s and runtime indexes into `NArray`s use function macros (1.20.2+).
- Runtime attribute values (`x.maxHealth = hp;`) need 1.20.2+ (macros).
- Objects (entity / block / item) are single use: spawning, placing or giving one twice is a compile error (or skipped at run time in loops); use `.Clone()`.
- `Wait()` in a static method loses the execution context (`@s`, position): the rest runs from `/schedule`. In entity methods, entity loops and player events each entity waits on its own, keeping only its number locals.
- `GetWorldSpawn()` uses a marker placed at load time. If `/setworldspawn` changes the spawn, run `/reload`.

## License

[MIT](LICENSE)
