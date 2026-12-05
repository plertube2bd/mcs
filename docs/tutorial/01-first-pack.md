# 1. Your first datapack

## What you need

| Need | Note |
|---|---|
| .NET SDK 8 or later | installed in `~/.dotnet`, it needs no further setup |
| Python 3 | for `mcs run` (the simulator); not needed just to build |
| Minecraft Java 1.20.1 – 26.3 | to check in the real game |

Install the compiler as the command `mcs`:

```sh
./install.sh              # Linux
./install.zsh             # macOS
install.cmd               # Windows
```

The installer explains each step, offers to install .NET if it is missing and sets up `PATH` ([all options](../compiling.md#3-compiling)). Open a new terminal afterwards.

Without installing, `./mcs` in the repository works the same.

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
Build succeeded: out/hello (Minecraft 1.20.1 – 26.3)
  base           1.20.1-1.20.6      5 functions
  mcs_1_21       1.21-1.21.11       5 functions
  mcs_26_1       26.1-26.3          7 functions
Simulating out/hello (scores, storage, functions, schedule; blocks and positions are not simulated)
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
  "minecraft": "1.20.1-26.3"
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
