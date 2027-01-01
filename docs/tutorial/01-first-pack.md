# 1. Your first datapack

## What you need

| Need | Note |
|---|---|
| Minecraft Java 1.20.1 – 26.4.1 | to check in the real game |

Install the compiler as the command `mcs`:

| System | |
|---|---|
| Linux | `curl -fsSL https://raw.githubusercontent.com/plertube2bd/mcs/main/install.sh \| bash` |
| macOS | `curl -fsSL https://raw.githubusercontent.com/plertube2bd/mcs/main/install.zsh \| zsh` |
| Windows | download [install.cmd](https://github.com/plertube2bd/mcs/releases/latest/download/install.cmd) and double-click it |

Nothing else is needed: .NET and Python (for `mcs run`, the simulator) are included, and `PATH` is set up ([all options](../compiling.md#3-compiling)). Open a new terminal afterwards.

In a checkout of the repository, `./mcs` works the same without installing. It needs the .NET 8 SDK, and Python 3 for `mcs run`.

## The first program

`hello.mcs`:

```csharp
public static void Main()
{
    int sum = 0;
    for (int i = 1; i <= 10; i++)
        sum += i;
    m.Console.WriteLine($"Sum of 1 to 10: {sum}");
}
```

- `Main()` runs automatically when the datapack loads.
- `m.Console.WriteLine` prints to every player's chat (`tellraw @a`).
- No class is needed: top-level methods and fields are put into one class for you.

## Running without the game

```sh
mcs run hello.mcs
```

```
Build succeeded: out/hello (Minecraft 26.4.1 – 26.4.1)
  base           26.4.1             7 functions
Simulating out/hello (scores, storage, functions, schedule, entity positions and rotation; blocks are not simulated)
[t0] Sum of 1 to 10: 55
```

`mcs run` builds the datapack and runs it in a **simulator**, which computes scoreboards, storage, function calls and `/schedule` as Minecraft does. `[t0]` means tick 0.

Commands the simulator does not imitate (blocks, sounds) are printed as `> command`, so the output is also a **log of the commands that ran**. See [chapter 8](08-testing.md).

## Into the game

```sh
mcs hello.mcs -o out/hello
```

1. Copy the folder `out/hello` into `<world>/datapacks/`.
2. Type `/reload` in game.
3. The sum appears in chat.

`/datapack list enabled` showing `file/hello` means the pack is on.

## Project file

With several files, write `mcs.json`:

```json
{
  "namespace": "hello",
  "sources": ["src"],
  "output": "out/hello",
  "minecraft": "1.20.1-26.4.1"
}
```

```sh
mcs build        # build only
mcs run          # build and simulate
```

The `.mcs` files in `src` are joined in name order into one datapack.

## Summary

- `mcs run file.mcs` shows the result without the game.
- `mcs file.mcs -o folder` makes a datapack to put in a world.
- Specification: [6 Program structure](../spec.md#6-program-structure-and-translation), [Annex C](../spec.md#annex-c-informative-what-the-simulator-can-check)

Next: [2. Variables and lifetimes](02-variables.md)
