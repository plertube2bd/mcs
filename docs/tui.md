# mctui: 3D text-mode debugger

A Minecraft-like world in the terminal for running and debugging built MC# datapacks. Python 3 standard library only (no .NET needed to *run* it; the datapack itself has to be built with `./mcs` first).

```sh
./mcs tui out/mypack              # or: python3 tools/mctui out/mypack
./mcs tui                         # empty server, no datapack
./mcs tui out/mypack --runtime    # with the MC# runtime mod (mcs.jar) emulated
```

**Nobody is in the world when it starts.** Press `/` (or `T`) and type `/join Steve`. `/leave` goes back to the title view; the server (ticks, datapack) keeps running.

It is built on `tools/mcsim.py`, so everything that simulator does (scoreboards, storage, `execute`, `function`, `schedule`, selectors, scripted players, `#load` / `#tick`) works from the chat line. mctui adds blocks (`setblock`, `fill`, `execute if|unless block`), a 3D view and input.

## World

Perfectly flat (bedrock at y=-64, stone, dirt, grass at y=63; spawn 0.5 64 0.5). Only **changes** are stored, in one dict of packed integer coordinates → palette index; a block set back to what the terrain would be is deleted again. An idle process uses about 13 MB; 215,000 changed blocks add about 20 MB (`/world info`, F3). Block states and NBT are ignored (`oak_stairs[facing=north]` is stored as `oak_stairs`). `fill` is limited to 32,768 blocks like the game.

## Keys and mouse

| Input | Action |
|---|---|
| `W A S D` | walk (relative to where you look) |
| `Space` / `C` or `Shift` | jump · in creative / spectator: fly up / down (`Shift` needs a kitty-protocol terminal; `C` works everywhere) |
| mouse move | look (at the window edge the view keeps turning); arrow keys also look |
| left / right click, or `J` / `K` | break / attack, place / use (right click also runs the datapack's `using_item` advancements) |
| wheel, `1`-`9` | hotbar slot (the player's real inventory, filled by `/give`) |
| `F` | swap main hand and off hand |
| `[` `]` · `/block <id>` | block placed when the hand is empty |
| `R` | toggle sprint |
| `T`, `/` | chat / command line (Enter sends, Tab completes, Up/Down history, Esc closes) |
| `Esc` | pause (ticks stop, like Minecraft singleplayer); again to resume |
| `F1` `F3` `F4` | hide HUD · debug screen · minimap |
| `Ctrl+C` | quit |

Terminals send no key-up events, so a key counts as held for `--hold` seconds (default 0.2) after its last press or auto-repeat; the first auto-repeat comes after a delay, so `--hold 0.6` gives smoother walking. Terminals with the **kitty keyboard protocol** (kitty, WezTerm, foot, Ghostty, recent Alacritty) are detected automatically and then report real key releases (F3 shows `kitty keyboard: yes`). Mouse: SGR any-motion reporting. `--no-mouse`, `--no-kitty`, `--no-color` turn parts off.

## Commands

`/help` lists them. Built in: `/join` `/leave` `/tick rate|freeze|unfreeze|step|query` (default 20 tps) `/module` `/world info|reset` `/fov` `/distance` `/sensitivity` `/debug` `/runtime` `/stop`. Everything else goes to the simulator, run as the player: `/setblock` `/fill` `/summon` `/tp` `/give` `/gamemode` `/scoreboard` `/data` `/execute` `/function` `/schedule` `/tellraw`… Unsupported vanilla commands are logged as `> command` (like in `mcsim.py`); unknown ones are errors.

## Runtime mod emulation

`/runtime on` (or `--runtime`) behaves like installing `mcs.jar`: the datapack's `mcs fast / sudo / actor / probe` lines work, then `#load` runs again (a real server needs a restart). `/runtime off` removes it again. While it is on:

| Command | |
|---|---|
| `/mcs vars [filter]` · `get` · `set <holder> <objective> <value>` | view and change scores, list storage |
| `/mcs watch <holder> <objective>` · `unwatch` | watched values appear top right; changes are logged |
| `/mcs trace on|off` | function call tree in the chat |
| `/mcs profile start|stop|report` | calls and time per function |
| `/<namespace>:<function>` | function shortcut |

Not emulated: the `/mcsi` interpreter and native (jit) execution.

## Modules

Every feature is a module (`tools/mctui/modules/*.py`): `core_commands chat movement interact view3d hud pause runtime_mod minimap`. Choose with `--modules a,b`, `--without minimap`, `--with example_hello`, add folders with `--module-dir DIR` (or `MCTUI_MODULES`), and plug in or out while running:

```
/module list
/module load example_hello
/module unload minimap
/module reload mymod
```

A module is a file with `setup(api)`; everything it registers is removed again on unload. See `modules/example_hello.py`:

```python
def setup(api):
    api.command('hello', lambda g, args, raw: 'Hello!')        # /hello
    api.bind('g', lambda g, key: g.log('G pressed'))            # key binding
    api.on('block', lambda g, ev: g.log(f'block changed {ev}')) # events: key mouse join leave block chat resize
    api.tick(lambda g: None, every=20)                          # tick hook
    api.layer(70, lambda g, frame: frame.put(0, 5, 'hi'))       # drawing (view3d = 0, hud = 50, chat = 60)
    api.sim_command('boom', lambda cmd, ctx: 1)                 # a command datapack functions can use
```

## Headless mode (tests, CI)

```sh
python3 tools/mctui out/mypack --headless --size 100x30 --script "/join A; /fill 3 64 3 6 66 6 stone; tick 20; frame; log 5"
```

Script items (separated by `;` or newlines): `/command`, `chat TEXT`, `key NAME [up]`, `type TEXT`, `enter`, `mouse move X Y`, `mouse press left [X Y]`, `mouse wheel up`, `tick N`, `frame`, `log [N]`, `pos`, `block X Y Z`, `echo TEXT`. Time is virtual, so runs are deterministic. `python3 tests/mctui_test.py` runs the unit tests.

## Limits

First-person view only (no F5), no entity movement or physics beyond the player (as in `mcsim.py`), no block states, no sound. The view is one ray per terminal cell: bigger windows cost more per frame (about 8 ms empty and 25 ms with a large build at 160x50).
