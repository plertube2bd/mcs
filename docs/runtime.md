# MC# runtime (mcs.jar)

A server mod / plugin for MC# datapacks, for **Fabric, NeoForge and Paper**. Each jar works on **Minecraft 26.1 – 26.4.1**. Datapacks work without it; with it installed you get:

1. **Fast paths**: some operations are computed in one step instead of tens to hundreds of commands, with bit-identical results.
2. **Permission level 3–4 commands**: `Runtime.Sudo(...)` lets datapack functions run `ban`, `op`, `whitelist`, `stop` …
3. **Function shortcuts**: `/<namespace>:<function>` runs a function. Paths with a `__` segment are hidden.
4. **Runtime debugging**: view, change and watch MC# variables by name, trace function calls, profile.
5. **Interpreter**: `/mcsi` runs MC# code interactively (operators only), linked to the running datapack's variables and methods.

## Installing

Build with `runtime/build.sh` (Java 25, Gradle 9). The jars go to `runtime/dist/`.

| Server | File | Folder | Needs |
|---|---|---|---|
| Fabric | `mcs-fabric.jar` | `mods/` | Fabric API |
| NeoForge | `mcs-neoforge.jar` | `mods/` | — |
| Paper | `mcs-paper.jar` | `plugins/` | — |

The config file is created on first start: `config/mcs-runtime.properties` (Fabric, NeoForge) or `plugins/MCSRuntime/mcs-runtime.properties` (Paper).

| Key | Description | Default |
|---|---|---|
| `sudo.enabled` | Datapack functions may run permission level 3–4 commands | `true` |
| `sudo.log` | Log every sudo command | `true` |
| `shortcuts.enabled` | `/<ns>:<function>` shortcuts | `true` |
| `interpreter.permission` | Permission level for `/mcsi` | `2` |
| `debug.permission` | Permission level for the debugger (`/mcs vars`, `watch`, `trace`, `profile` …) | `2` |
| `interpreter.max-steps` | Interpreter: maximum loop iterations per input | `100000` |

## In the datapack: declaring the dependency

Set `"runtime"` in `mcs.json` (or `--runtime`):

| Value | With the jar | Without the jar |
|---|---|---|
| `optional` (default) | Fast paths | Runs as before; after each load the first player online (already there, or the first to join) sees a warning once: `[mcsRuntimeServices] Warn: There is not MC# Runtime Server Mod. Performance may be reduced, but there are no issues with the datapack.` |
| `required` | Fast paths + `Runtime.Sudo` | **The pack does not start**: the first player online sees an error (like the warning), `Main` / `[Load]` do not run, `[Tick]` methods return at once. |
| `off` | Not used | — |

- The jar exists for 26.1+, so fast paths and the probe are only added to 26.1+ layers. `required` needs a target range starting at 26.1 or later.
- Every mod command (`mcs …`) is on a macro line. Macro lines are parsed only when called, so the pack loads without errors on servers without the jar. On load, `<ns>:__rt/probe` asks the jar for its protocol version (`$__rt`).

### MC# API

```csharp
if (Runtime.IsAvailable) m.Console.WriteLine("mcs.jar is installed");   // always false below 26.1 or with "off"
Runtime.Sudo("whitelist on");                                            // needs "runtime": "required"
Runtime.Sudo($"ban {name} cheating");                                    // runtime values work too (macro)
```

`Runtime.Sudo` runs the command with permission level 4, right there in the function. It **only works in function files**: players, the console and command blocks cannot use `mcs sudo` (up to 26.3 the jar only allows it in the context functions are parsed in; on 26.4+ the command itself refuses to run outside a function). Anyone who can `/function` (level 2) can still run a function that uses it, so only use it in datapacks you trust.

- A **constant** command is written as is: level 2 can run exactly that command, nothing else.
- With a **run-time value** the line has to be a macro, so level 2 can call it with **any text** in place of the value (`Runtime.Sudo($"ban {name} …")` lets them ban anyone). The compiler warns, and rejects a value in the command name or in `execute` / `return` commands.
- The jar accepts `mcs sudo` on **any** macro line of **any** datapack. This includes hand-written lines such as `asm $"{command}"`, and macro lines **the compiler itself generates** with a value inside an `execute` command (e.g. run-time positions or dimensions), even in packs that never use `Runtime.Sudo`. So the points above protect the sudo functions only, not the server: if level 2 is not trusted with level 4, set `sudo.enabled=false`.
- Without the mod, each constant sudo function (`__rt/sudo/<n>`) logs `Failed to load function` once. This is expected; the rest of the pack loads and the "requires mcs.jar" message still appears.

### Operations with a fast path

| Operation | 26.1–26.2 | 26.3+ |
|---|---|---|
| `Q16` `*` `/`, `Milli` `*` `/`, C# `int` `/` `%` | fast path | mostly `/compute` (already one command) |
| `Math.Sin` / `Cos` / `Tan` | fast path (same table + interpolation) | `/compute` |
| `NString.IndexOf` / `Contains` | fast path | fast path |

### CutsceneLib actors (protocol 2)

`Actor.WalkTo` / `Stop` / `Swing` ([CutsceneLib](libraries.md#cutscenelib)) use `mcs actor walk <x> <y> <z> <speed>` / `stop` / `swing main|off`, run as the actor. The jar walks it along an A* path (around obstacles, one-block steps up, drops of up to three) and keeps the tag `mcs.walking` while it walks. These need protocol 2: with an older jar (protocol 1) the fast paths still work and actors use the datapack fallback (a straight-line walk; `Swing` does nothing). With `"runtime": "required"` a pack using actors probes for protocol 2.

The first line of each helper function (`<ns>:__math/*`, `<ns>:__str/indexof`) hands the work to the jar, which follows the helper command by command (scoreboard `/` is floor division, dividing by zero leaves the score, ints wrap). `runtime/test/realtest.py` checks on real servers that the results with and without the jar are the same.

## Native execution (jit)

With the runtime installed, the **computing functions** of MC# datapacks (namespaces with `mcs/symbols.json`) run in Java. Datapacks need no change and no recompiling.

- Covered: functions whose every line is a scoreboard command, `data … storage`, `execute if|unless score|data … store … score|storage`, `function` (macros too), `return`, `compute`, `say`, `tellraw`, `title`, `particle` or `playsound`, and whose callees all qualify. Functions touching entities or blocks, using `as`/`at` or `schedule`, stay vanilla.
- Results, failures, `return` values and the `max_command_sequence_length` limit follow vanilla.
- Measured (Fabric 26.3, `runtime/test/bench.py`, ms per call): loops 170.3 → 31.1 (5.5×), arrays 222.5 → 16.3 (13.6×), recursion 97.8 → 23.7 (4.1×), fixed point 22.5 → 8.6 (2.6×), NArray 32.8 → 6.7 (4.9×), strings 5.7 → 1.6 (3.5×). Geometric mean 4.9× (NeoForge 4.7×, Paper 5.1×). These are compute benchmarks: code that works with entities and blocks gains little or nothing
- Off during `/mcs trace` / `profile` (they measure the vanilla functions). `jit.enabled=false` in `config/mcs-runtime.properties` turns it off.
- Mods or tools that hook single command executions (command logging …) do not see the commands inside native functions; turn it off for `/debug function`.

## Removing a pack

`/mcs remove <ns>` (operator level 4, not from functions): stops the pack's tick functions, runs [`<ns>:__uninstall`](language.md#removing-ns__uninstall), empties its storage and **disables the datapack**. The files stay in `datapacks`, so `/datapack enable` brings it back (with fresh data). Packs built before this feature must be rebuilt and `/reload`ed first.

## Function shortcuts

```
/game:start                 # = /function game:start
/game:give {item:"apple"}   # macro arguments
```

- Same permission as `/function` (level 2), and runs in order (also inside functions).
- Hidden: paths with a segment starting with `__`, `minecraft:` functions, and in MC# packs the compiler's sub-functions (`main/_fn1`, `_wait0` …).
- Never replaces an existing command. Rebuilt on `/reload`.

## Debugger (`/mcs`)

The MC# compiler writes `data/<ns>/mcs/symbols.json`: where each variable and method lives (score holders, storage paths, function paths). The debugger and the interpreter use it to find MC# names.

| Command | Description |
|---|---|
| `/mcs version` | Jar version, loader, protocol |
| `/mcs packs` | Loaded MC# datapacks |
| `/mcs vars <pack> [method]` | Statics (or a method's parameters and locals) with their values |
| `/mcs get <pack> <name>` / `/mcs set <pack> <name> <value>` | Read / write one value. Names: `count`, `Cls.field`, `Main.n` (a local) |
| `/mcs watch <pack> <name>` | Report every change (`/mcs watch` alone lists them) |
| `/mcs unwatch [<pack> <name>]` | Stop watching |
| `/mcs trace start [pack]` / `stop` | Show function calls by depth (up to 300 lines) |
| `/mcs profile start [pack]` / `stop` / `show` | Calls, commands and self time (ms) per function |

Trace and profile wrap the functions only while active and put the originals back afterwards, so nothing is slower otherwise.

## Interpreter (`/mcsi`)

```
/mcsi                       # interactive mode: chat lines are MC# code; "exit" to leave
/mcsi run <code>            # run once (also from the console)
/mcsi use <pack>            # the datapack to link (automatic if only one MC# pack is loaded)
/mcsi vars | reset | exit
```

```csharp
int x = 6 * 7;
print($"x={x}");               // m.Console.WriteLine works too
count += 10;                   // a static of the linked pack (written to its score)
print(Add(2, 3));              // calls a method of the pack (parameter scores → function → return score)
for (int i = 0; i < 3; i++) Spawn(i);
/say commands work as is       // a line starting with "/" is a Minecraft command
int n = cmd("data get storage game:mcs v");   // a command's result
```

- **Supported:** `int` `bool` `Q16` `Milli` `string` `var` locals, operators, `if` `while` `for` `do` `break` `continue`, `?:`, casts, `$"…{expr}…"`, `Math.*`, `m.Random`.
- **Linked to the pack:** read and write statics (`int`/`bool`/`Milli`/`Q16`/`NString`), call static methods with `int`/`bool`/`Milli`/`Q16` parameters and results. A method runs to completion (as `@s` = you) before the next statement.
- **Not supported:** classes and objects, `new`, `foreach`, `switch`, `Wait()`, library objects (`Player`, `Entity` …). Use `/commands` or the pack's methods for those.
- `int` wraps; `/` and `%` round as in the linked pack (toward −∞ by default, toward zero with `"division": "csharp"`). Values written to pack variables are rounded to the variable's precision.
- Commands run with your own permissions; the interpreter never raises them.

## Tests

```sh
runtime/build.sh
python3 runtime/test/realtest.py                       # Fabric, NeoForge, Paper × 26.1.2, 26.2, 26.3, 26.4.1
python3 runtime/test/realtest.py --loaders paper --versions 26.3
python3 runtime/test/jitdiff.py                        # native execution vs vanilla: scores, storage, output
python3 runtime/test/bench.py [--no-mod]               # timing
```

Servers are downloaded once into `~/.cache/mcs/runtime-servers`. Each gets two test packs (`runtime/test/rtcheck.mcs`, `rtsudo.mcs`) and the console checks every feature. In the simulator (`tests/run.py`), cases with `// @runtime` run as if the jar were installed.

## Layout

| Folder | Contents |
|---|---|
| `runtime/common/` | Shared code (vanilla Minecraft classes only); compiled against 26.3. `Compat.java` holds what differs in 26.4+ (the split command trees, reached by reflection) |
| `runtime/fabric/`, `neoforge/`, `paper/` | Loader glue (command registration, ticks, chat, disconnects) |
| `runtime/test/` | Real-server tests |
