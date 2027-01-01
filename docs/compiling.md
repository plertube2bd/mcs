# Compiling MC#

This guide covers turning an MC# source file (`.mcs`) into a Minecraft datapack and applying it to a world.

## 1. Requirements

| Item | Version | Notes |
|---|---|---|
| MC# | | [Install it](#3-compiling); nothing else is needed |
| .NET SDK | 8.0 or later | Only for `./mcs` in a checkout and for building the compiler. Install it under your home directory with `dotnet-install.sh --channel 8.0 --install-dir ~/.dotnet` |
| Minecraft | Java Edition **1.20.1 – 26.4.1** | Works on servers and in single player. Other versions are a build error. |

The `./mcs` script looks in `~/.dotnet` automatically, so you don't need to change `PATH`.

## 2. Writing a source file

```csharp
// hello.mcs
use EntityLib;

public static void Main() {
    new Entity : Zombie x;
    x.maxHealth = 100f;
    x.Health = 100f;
    if (!m.SpawnEntityObject(x, GetWorldSpawn())) return;
    m.Console.WriteLine($"Spawned. UUID : {string.join("", x.uuid)}");
}
```

## 3. Compiling

There are two ways to build. Both produce the same result. `run` instead of `build` builds and then runs the pack in the simulator ([section 9](#9-tests-and-the-simulator)).

```sh
./mcs run hello.mcs                       # build + run without Minecraft
./mcs run --ticks 40 --do "0 join Steve"  # the mcs.json project, 40 ticks, a scripted player
```

### a) Project file (`mcs.json`)

```json
{
  "namespace": "hello",
  "sources": ["src/*.mcs"],
  "output": "out/hello",
  "minecraft": "1.20.1-26.4.1"
}
```

```sh
./mcs build                 # uses ./mcs.json
./mcs build path/mcs.json   # uses another project file
./mcs build --mc 1.21.4     # command-line options override the project file
```

| Field | Description | Default |
|---|---|---|
| `namespace` | Datapack namespace (`a-z 0-9 _ . -`) | First source file name |
| `sources` | Files, folders (all `.mcs` inside), or `dir/*.mcs` patterns. Relative to `mcs.json`. | `*.mcs` |
| `tests` | Files for `mcs test` only ([TestLib](libraries.md#testlib)), written like `sources`. They are left out of the datapack, also when `sources` includes them. `--check` checks them too. | — |
| `output` | Output folder. Relative to `mcs.json`. | `out/<namespace>` |
| `minecraft` | Target version or range (see below) | `1.20.1-26.4.1` |
| `resources` | Folder copied into the datapack unchanged (worldgen, tags, …) | — |
| `description` | `pack.mcmeta` description | `MC# datapack: <ns> (...)` |
| `division` | `csharp`: `/` and `%` like C# (toward zero). `minecraft`: one scoreboard operation, toward −∞ (the default; see [division](language.md#division-and-remainder)) | `minecraft` |
| `runtime` | MC# runtime mod (mcs.jar, 26.1+): `optional` (fast paths when installed; without it, a warning to the first player once), `required` (the pack only starts with it; enables `Runtime.Sudo`), `off`. See [runtime](runtime.md) | `optional` |
| `language` | MC# language version the project needs (`"3.0"`; `"1.0"` still compiles, and below 3.0 `division` defaults to `csharp`). A newer version than the compiler is an error | — |
| `resourcepack` | Resource pack source folder (`assets/…`), built next to the datapack with the `[PostEffect]` effects; see [resource packs](resourcepack.md) | — |
| `resourcepackOutput` / `resourcepackZip` | Resource pack output folder / also write a `.zip` | `<output>_rp` / `false` |
| `deploy` / `world` | Copy the packs into a Prism Launcher instance (or game folder) and world after each build | — |

### b) Command line

```sh
./mcs hello.mcs -o out/hello --mc 1.20.1-26.4.1
```

| Option | Description | Default |
|---|---|---|
| `<file.mcs ...>` | Source files. If you pass several files, they compile into one datapack. | (required) |
| `--mc <version>` / `--mc <min>-<max>` | Target Minecraft version or range | `1.20.1-26.4.1` |
| `--division csharp\|minecraft` | How `/` and `%` round (same as `division` in `mcs.json`) | `minecraft` |
| `-O0`, `--no-optimize` | Turns the command optimizer off: to find out whether it changed what a datapack does | optimizer on |
| `--runtime optional\|required\|off` | MC# runtime mod dependency (same as `runtime` in `mcs.json`, see [runtime](runtime.md)) | `optional` |
| `--language <x.y>` | MC# language version the project needs (same as `language` in `mcs.json`) | — |
| `--version` | Prints the MC# language version and the compiler version | — |
| `--resourcepack <dir>`, `--rp-out <dir>`, `--rp-zip` | Resource pack (same as in `mcs.json`) | — |
| `--deploy <instance>`, `--world <name>` | Copy the packs into a Prism Launcher instance / game folder | — |
| `-o`, `--out <dir>` | Output datapack folder | `out/<namespace>` |
| `-n`, `--namespace <ns>` | Datapack namespace | First file name |
| `--versions` | Lists supported versions, pack formats, and `#if` symbols | — |
| `--emit-csharp` | Prints the C# that MC# syntax is converted into (for debugging) | — |
| `--check` | Only reports errors; writes nothing (used by the editor) | — |
| `--stdin <file>` | Reads the text of `<file>` from standard input instead of the disk (unsaved editor buffers) | — |
| `--api-docs` | Prints the built-in API reference ([docs/api.md](api.md)) | — |

Only for `mcs run`: `--ticks <n>` (ticks to simulate), `--do "<tick> <action>"` (scripted action, repeatable), `--format <n>` (pack format layer to run). `// @do` and `// @ticks` comments in the sources do the same; `--do` and `--ticks` on the command line replace them. `mcs run file.mcs` (single files, no `mcs.json`) builds for the newest release only unless you pass `--mc`, so runtime values (function macros) work without extra flags; `mcs build` and projects keep the default range 1.20.1 – 26.4.1.

## Optimization

By default the compiler runs fewer commands (this matters on vanilla, without the mod).

- Temporary scores that one function uses are removed, and the flag of an `if`/`else` becomes the condition itself.
- A call of a one-command function becomes that command (a loop does one function call less per iteration).
- A recursive call saves only the temporaries still needed after it.
- Array index lookup stops once it has found the element (1.20.3+).
- `+`, `-` and `*` on `int`s are rewritten into the form that takes the fewest commands (`a * b + a * c` becomes `a * (b + c)`), also across statements. The compiler collects equal forms in an e-graph and picks the cheapest one. `/` and `%` are not rewritten, because that would change the result when a value wraps around or is rounded.
- The same `Milli` or `Q16` multiplication, division, sine, cosine or tangent is computed only once as long as its values have not changed. These are never reordered, since every one of them rounds.
- Local variables that nothing reads (left over from debugging, say) are not written at all. Calls in their initial values still run, static fields are always kept, and a `volatile` variable is too.
- Zero terms of 26.3+ `Q16` multiplication are left out.

Results are the same. What differs is the number of commands (`maxCommandChainLength` is hit later) and the shape of unnamed temporary scores and function files; do not depend on temporaries or generated `_if` / `_loop` functions. `-O0` turns it off.

## 4. Target versions and branching

The build is **branched by version**. The compiler doesn't restrict itself to features every version shares. Instead, it compiles your code once per version group in the target range, using the best commands each group supports. Groups that produce identical output are merged into one.

```
$ ./mcs build
Build succeeded: out/versions (Minecraft 1.20.1 – 26.4.1)
  base           1.20.1             3 functions
  mcs_1_20_2     1.20.2-1.20.6      4 functions
  mcs_1_21       1.21-1.21.1        4 functions
  mcs_1_21_2     1.21.2-1.21.8      4 functions
  mcs_1_21_9     1.21.9-26.4.1        6 functions
```

- **A range (`1.20.1-26.4.1`)** produces one datapack. Each branch is stored in a version-specific overlay folder, and Minecraft picks the right branch automatically.
- **A single version (`1.21.4`)** produces a datapack for that version only, without overlays.
- **Versions outside 1.20.1 – 26.4.1** (e.g. `1.19.4`, `26.5`) are a build error.

### What the compiler branches on automatically

| Version | Difference | How MC# handles it |
|---|---|---|
| 1.20.2+ | Function macros | Runtime attribute values (`x.maxHealth = hp;`) become possible |
| 1.21+ | `functions/` folder renamed `function/` | Writes the right folder |
| 1.21.2+ | Attribute IDs lose `generic.`; `boat` → `oak_boat` | Writes the right IDs |
| 1.21.9+ | `pack.mcmeta` uses `min_format`/`max_format` | Writes the right fields |
| 1.21.9+ | Spawn chunks removed (nothing is loaded when `#load` runs) | If `GetWorldSpawn()` is used or the pack summons entities / places blocks, force-loads the spawn chunk and starts `Main` once it's loaded |
| 26.3+ | `/compute` (number-provider expressions) | `Q16` `*` `/`, C# `int` `/` `%` and `Math.Sin/Cos/Tan` become single commands instead of helper functions |
| 26.4+ | Vanilla vertex shader `core/screenquad` renamed `core/screentriangle` | Generated post effects name the right one; a range across both gets a resource pack overlay |
| 26.4+ | Sound `intentionally_empty` removed; sine table read at the nearest entry | Silent right-click items and `Math.Sin/Cos/Tan` are written for each version |

### Branching in your code (`#if`)

Each version group defines a symbol of the form `MC_<version>_OR_GREATER`, similar to .NET's `NET6_0_OR_GREATER`. Use it with C#'s `#if`:

```csharp
Milli hp = 30f;
#if MC_1_20_2_OR_GREATER
    hp = hp + 20f;
    h.maxHealth = hp;        // runtime value → uses a macro (1.20.2+)
#else
    h.maxHealth = 30f;       // 1.20.1 has no macros, so only constants work
#endif
```

If code uses a feature that some versions in the range don't have, the error message names those versions:

```
macro.mcs(5,19): error MCS: [1.20.1] Setting maxHealth from a runtime value needs function macros (1.20.2+). Use '#if MC_1_20_2_OR_GREATER' or raise the minimum target version.
```

There are two ways to fix it: wrap the code in `#if`, or raise the minimum version (`--mc 1.20.2-26.4.1`).

Symbols exist only for the **first version of each pack-format group**. Run `./mcs --versions` to list them:

```
MC_1_20_1_OR_GREATER  MC_1_20_2_OR_GREATER  MC_1_20_3_OR_GREATER  MC_1_20_5_OR_GREATER
MC_1_21_OR_GREATER    MC_1_21_2_OR_GREATER  MC_1_21_4_OR_GREATER  MC_1_21_5_OR_GREATER
MC_1_21_6_OR_GREATER  MC_1_21_7_OR_GREATER  MC_1_21_9_OR_GREATER  MC_1_21_11_OR_GREATER
MC_26_1_OR_GREATER    MC_26_2_OR_GREATER    MC_26_3_OR_GREATER
```

## 5. Errors

If the build fails, the compiler prints errors as `file(line,column): error MCS: message` and exits with code 1. No datapack is created.

- Errors starting with `CSxxxx` are C# type and syntax errors from Roslyn.
- All other errors mean you used a feature MC# can't express in Minecraft (or in some of the target versions).
- An error prefixed with `[1.20.1]` or similar applies only to the listed versions.
- Wrong command lines, file names and `mcs.json` settings give one line: `error: File not found: helo.mcs. Did you mean hello.mcs?`
- "This is a bug in MC#" means the compiler itself failed at that place. Please [report it](https://github.com/plertube2bd/mcs/issues) with the code. With the environment variable `MCS_DEBUG=1` the compiler and the simulator print the full technical details.
- **Warnings** (`file(line,column): warning MCS: …`) don't stop the build. Today they mark deprecated names: `float` / `double` still work but should become `Milli` / `Q16`.

## 6. Applying the pack to a world

1. Copy the output folder (e.g. `out/hello`) into `<world>/datapacks/`.
2. In game, run `/reload`. On a new world, the pack loads automatically.
3. Check that it's enabled with `/datapack list enabled`. It shows up as `file/hello`.

When the pack loads:
- `Main()` runs automatically (on every `/reload` as well).
- Methods marked `[Load]` run at load time, and methods marked `[Tick]` run every tick.
- Every method can also be called by hand with `/function <ns>:<method name>`. Names are converted to snake_case: `SpawnBoss` → `/function hello:spawn_boss`.

## 7. Output structure

```
out/hello/
├── pack.mcmeta                    # Supported range + overlay list
├── data/                          # Base layer (lowest version group)
│   ├── hello/functions/
│   │   ├── __load.mcfunction      # Initialization (scoreboard, constants, static fields) + calls Main
│   │   ├── main.mcfunction
│   │   └── main/_if0.mcfunction   # Sub-functions generated for control flow
│   └── minecraft/tags/functions/load.json, tick.json
├── mcs_1_21/data/...              # Overlay for 1.21+ (function/ folder)
├── mcs_1_21_2/data/...            # Overlay for 1.21.2+
└── mcs_1_21_9/data/...            # Overlay for 1.21.9+
```

Which overlays appear depends on your code. Branches with identical output are merged.

### Name rules

| Item | Name |
|---|---|
| Scoreboard objective | `mcs.<ns>` |
| Local variable | `$<method>.<variable>` (e.g. `$main.sum`) |
| Static field | top level: `$static.<field>`; in a class: `$static.<namespace, outer classes, class>.<field>` (e.g. `$static.lamps.state.lit`) |
| Return value / temporary | `$<method>#ret`, `$<method>#t0` |
| Entity variable tag | `mcs.<ns>.<method>.<variable>` |
| Storage | `<ns>:mcs` |

To debug, check values in game with `/scoreboard players get $main.sum mcs.hello`.

## 8. Building the compiler yourself

```sh
cd src/Mcs.Compiler
dotnet build -c Release
dotnet bin/Release/net8.0/mcs.dll ../../examples/hello.mcs -o ../../out/hello
```

**Install as the `mcs` command.** The installers download the ready-made release (about 60 MB, checked against its SHA-256 checksum), test it, set up `PATH` and add the VS Code extension if VS Code is there. They ask nothing and need nothing: .NET and Python are included. Ready-made are Linux (x64, ARM64; glibc), macOS (Apple silicon, Intel) and Windows (x64, also used on ARM). Elsewhere, or when the download fails, the installer builds from source.

Windows may warn about a downloaded script: choose "More info", then "Run anyway".

**Build from source instead:** run `./install.sh`, `./install.zsh` or `install.cmd` in a git checkout, or use `--build`. This needs the .NET 8 SDK (the installer offers to install it) and asks before changing anything.

| System | |
|---|---|
| Linux | `curl -fsSL https://raw.githubusercontent.com/plertube2bd/mcs/main/install.sh \| bash` |
| macOS | `curl -fsSL https://raw.githubusercontent.com/plertube2bd/mcs/main/install.zsh \| zsh` |
| Windows | download [install.cmd](https://github.com/plertube2bd/mcs/releases/latest/download/install.cmd) and double-click it |

| Option | Meaning |
|---|---|
| `--yes` | no questions |
| `--prefix <folder>` | install somewhere else (default `~/.local`; Windows `%LOCALAPPDATA%\mcs`) |
| `--uninstall` | remove (use the same `--prefix`) |
| `--no-path` | leave `PATH` and shell files alone |
| `--no-vscode` | do not install the VS Code extension |
| `--no-update-check` | no daily update check |
| `--prebuilt` | install the release, also inside a git checkout |
| `--build` | build from source |
| `--from-github` | download the source of GitHub `main` and build it |

**VS Code extension:** if VS Code (or Insiders, VSCodium) is found, the installer adds the [extension](../editors/vscode/README.md). A build from source asks first and builds the extension too, which needs Python 3 and Node.js.

Run the installer again to update. **Update check:** `mcs update-check` says whether there is a newer release or, for a build from source, whether GitHub `main` has commits your build lacks. If you allow it (the question of a build from source, or `--yes`), the installed `mcs` also looks once a day after a build in a terminal. Only the commit ID is sent; without internet it does nothing. It never runs for `--check` (editors), redirected output or CI, and `MCS_NO_UPDATE_CHECK=1` turns it off.

| File | Role |
|---|---|
| `Versions.cs` | Version table and per-version features. **All version branching is decided here.** |
| `Preprocessor.cs` | Converts MC#-only syntax (`use`, `new T : K x;`, `asm`, top-level `asm` / `m.Mount`) to C# |
| `Prelude.cs` | C# declarations of the built-in libraries (see the [library reference](libraries.md)) |
| `Codegen.cs` | Syntax tree → mcfunction (core language) |
| `Codegen.Libs.cs` | BlockLib / PlayerLib / TuiLib / SpawnEntity / SetWorldSpawn |
| `Codegen.Math.cs` | `Q16` (Q15.16) multiply/divide helpers, C# integer division helpers, MathLib (sin/cos/tan lookup table) |
| `Codegen.Gui.cs` | GuiLib (display slots, `Board`, `BossBar`) |
| `Codegen.Array.cs` | Writable arrays (element scores, runtime-index lookup trees and macros) |
| `Codegen.ByReference.cs` | Rejects `ref` / `out` (values are copied) |
| `Codegen.Volatile.cs` | `volatile` variables |
| `ConstDivision.cs` | Folds constant divisions that C# would round differently |
| `Optimizer.Macro.cs` | Merges consecutive function-macro score reads |
| `Codegen.Objects.cs` | ItemLib, object single-use rule (`Clone`, `Dispose`, run-time guard) |
| `Codegen.Events.cs` | Player events (`[OnJoin]`, `[OnDeath]`, …) |
| `Codegen.Mount.cs`, `Mount.cs` | `m.Mount` bindings; scoreboard classes (`class X : dummy`, auto-declared fields) |
| `McData.cs`, `Data/mcdata.json` | Per-version block/item/entity/effect data; generates the block classes |
| `Datapack.cs` | Branch merging, overlays, pack.mcmeta, file output |
| `Program.cs` | CLI, `mcs.json` |
| `tools/mcsim.py`, `tools/mcreal.py`, `tests/run.py` | Simulator, real-server runner and test runner (section 9) |
| `editors/vscode/` | VS Code extension (section 10) |

To support a new Minecraft version, add a line to `Versions.Releases`. If the new version changes behavior, add a property to `TargetProfile`.

## 9. Tests and the simulator

**Your own project:** `mcs test` runs the [`[Test]` methods](libraries.md#testlib) of `mcs.json` (or `mcs test file.mcs`) in the simulator, on every version layer. `--only Name,Other` runs exactly these tests, and `--json` prints one line of JSON for each (for editors). The rest of this section is about the tests of MC# itself.

```sh
python3 tests/run.py              # everything (builds the compiler first)
python3 tests/run.py arrays wait  # only cases whose name contains "arrays" or "wait"
python3 tests/run.py -u           # rewrite the expected outputs — review the git diff afterwards
```

| Folder | What is checked |
|---|---|
| `tests/cases/*.mcs` | Compiled for the whole version range, then **run in the simulator on every version layer** the build produced. The output must equal `<name>.out`. If layers behave differently (e.g. `belowName` vs `below_name`), the `.out` file has one `=== format N ===` section per layer. |
| `tests/errors/*.mcs` | Must fail to compile, and every `// @error <text>` line must appear in the errors. |
| `examples/*.mcs` | Must compile. |

Directives in a case: `// @mc 1.20.2-26.4.1` (version range), `// @ticks 100` (how long to simulate; the default is until nothing is scheduled, or 20 ticks when there are `[Tick]` methods), `// @do 5 die Steve` (a scripted player action, repeatable — see below), `// @warning <text>` (the build must print this warning) and `// @real load` (on real servers only check that the pack loads — for cases that depend on blocks or entity NBT, which the simulator doesn't have).

**Simulator** (`tools/mcsim.py`) runs a built datapack without Minecraft:

```sh
python3 tools/mcsim.py out/hello               # newest version layer
python3 tools/mcsim.py out/hello --format 15   # as 1.20.1
python3 tools/mcsim.py out/hello --ticks 100
```

- **Simulated:** scoreboards (32-bit wraparound, floor division), data storage and function macros, `compute` (26.3: 32-bit float math and the game's sine table, bit-for-bit), `function` / `schedule` / `#tick` / `#load`, `execute` (`if`/`unless score|entity|data`, `as`, `store …`), `tellraw` / `say`, a small entity model (`summon`, `tag`, `kill`, selectors with `type=`, `tag=`, `name=`, `scores=`, `limit=`), and scripted players. `maxCommandChainLength` is enforced, so endless loops show up.
- **Not simulated:** blocks, positions, entity NBT (players exist only when scripted). Such commands are printed as `> <command>`, so the output doubles as a trace. Commands that Minecraft would reject print as `! <error>`.
- Tick order follows the game: `#tick` functions first, then scheduled functions.
- **Scripted players** (`--do "TICK ACTION"` or `// @do` in tests; tick 0 = before load): `reload` (runs `#load` again, keeping scores, storage and schedules), `join NAME`, `leave NAME`, `die NAME`, `respawn NAME`, `kill NAME` (NAME killed something), `use NAME ITEM`, `stat NAME CRITERION [N]`, `trigger NAME OBJECTIVE [set|add N]`, `click NAME` (right-click with the held item), `hold NAME SLOT`, `offhand NAME SLOT`, `interact NAME TAG` / `attack NAME TAG` (right-click / hit the interaction entities with this tag), `move NAME X Y Z`, `look NAME YAW PITCH` (yaw 0 faces south, -90 east; pitch -90 looks up). Entities and players have a position and rotation: `positioned`, `rotated`, `facing`, `anchored eyes`, `align`, `~`/`^` coordinates, `tp`, `distance=` and `sort=` work (a player's eyes are 1.62 above its feet); there are no blocks, collision or movement of their own. Players have inventories (`/give` fills them; `if items` and `nbt={SelectedItem:…}` read them). Statistics update every objective with that criterion, `/trigger` needs `enable`, `@e` skips dead players, and messages to specific players print as `to Steve: …`.

### Real Minecraft servers

The simulator was written from the same understanding of the commands as the compiler, so a command the
compiler gets wrong can also pass in the simulator. `--real` also runs every case and example on **real
vanilla servers** (headless; `tools/mcreal.py`):

```sh
python3 tests/run.py --real                              # newest release of every pack format (15 servers)
python3 tests/run.py --real --versions=1.20.1,1.21.11    # just these
python3 tests/run.py --real --servers=2 arrays           # 2 servers at a time, only "arrays"
```

- Needs Java (21+, 25 for 26.x) and internet access the first time a version is used. Server jars are downloaded from Mojang once and kept in `~/.cache/mcs/servers`.
- Each pack is enabled alone, run, and disabled again. On 1.20.3+ the server is frozen and advanced with `tick step`, so it runs exactly as many ticks as the simulator; 1.20.1/1.20.2 run in real time.
- **Fails on** any ERROR/WARN line the server logs for the pack (a function that does not parse, a bad tag, advancement or overlay), and on **scores that differ from the simulator** (fake players such as `$x` / `#x`, read back with `scoreboard players list`).
- Cases with scripted players (`// @do`) or `// @real load` are only load-checked (there are no players on the server). The same goes for `[Tick]` cases on 1.20.1/1.20.2.

## 10. Editor support (VS Code)

```sh
python3 editors/vscode/install.py              # packages a .vsix and installs it with `code`
```

**Completion, hovers, Go to Definition and Find All References** for your code and the MC# API, and an **API search** in the side bar (by name, Minecraft command or description). They use `mcs lsp`, a language server (LSP on standard input and output) that other editors can start too.

**Tests** in the Testing view (a failed `[Test]` shows its reason at the line), buttons to **run** a file in the simulator and to **deploy** the project into a world, and an **asm converter**: *MC#: Convert asm to MC#* rewrites simple commands with the API, shows the file before and after, and only converts what compiles to the same commands on every version of the project. **Editors** for text, items, recipes, loot tables and other data pack files are built in (Datapack EditER by ddavid050a, without its usage statistics).

**Errors while you type** (the extension runs the compiler with `--check` on the unsaved text; with an `mcs.json` the whole project is checked), highlighting for C# plus MC# syntax (`asm` contents as mcfunction, `use`, `new T : K x;`, `Wait`), snippets, `mcs.json` validation, and a `$mcs` problem matcher for build tasks. See [editors/vscode](../editors/vscode/README.md).

**Recommended community extension:** [MC# Library Support](https://marketplace.visualstudio.com/items?itemName=commandberry.mcsharpsupport) by commandberry adds syntax highlighting, completion for the Core API and documentation on hover. It is made by a community member, not by this project, and needs Microsoft's VS Code 1.150 or newer (it is not on Open VSX, so VSCodium and "Code - OSS" builds cannot install it). The installers offer it after the MC# extension (default: no; `--yes` accepts). Both extensions register `.mcs` files, and they have **not been tested together**: if the editor picks the wrong one, set `"files.associations": { "*.mcs": "mcs" }` (this project's extension) or `"*.mcs": "mcsharp"` (commandberry's). `--uninstall` does not remove it.

## 11. Claude Code

```
/plugin install mcs --marketplace plertube2bd/mcs
```

The plugin teaches Claude MC#, so that it uses the libraries instead of writing `asm` for everything. `/mcs <task>` writes code, `/mcs check` lists the `asm` in a project that has an MC# API, and after each edit Claude is told which `asm` lines it just wrote have one. `// asm: <reason>` on the line, or above the lines or the method, keeps `asm` that is needed out of the check. Needs `mcs` on PATH and Python 3. See [editors/claude-code](../editors/claude-code/README.md).
