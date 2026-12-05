# 10. Updating and removing

A datapack on a server keeps changing, and one day it has to go.

## Example

[`examples/t10_update.mcs`](examples/t10_update.mcs):

```csharp
// @ticks 5
static int coins = 10;

[Upgrade(2)] static void ToVersion2() { coins *= 100; }      // runs once, only in older worlds
[OnUninstall] static void Goodbye() { m.Console.WriteLine($"Goodbye, you had {coins} coins"); }

public static void Main()
{
    m.Console.WriteLine($"coins = {coins}");   // a new install starts at the newest version
    Wait(2);
    asm function t10_update:__uninstall;       // what /mcs remove runs
}
```

Output (a new world):

```
[t0] coins = 10
[t2] Goodbye, you had 10 coins
```

This is a new install, so `[Upgrade(2)]` does not run and `coins` is 10.

## Moving saved data: `[Upgrade(n)]`

As in [chapter 2](02-variables.md), static values stay in the world. When an update changes what a value **means** (say coins now count in hundredths), the stored value has to be converted.

| State of the world | What runs |
|---|---|
| Installed for the first time | nothing (recorded as the newest version) |
| Installed before the pack had `[Upgrade]` | `Upgrade(2)`, `Upgrade(3)`, … all of them |
| Already at version 2 | from `Upgrade(3)` |

Each upgrade runs once per world, before `[Load]` and `Main()`. **Keep the namespace**: a new namespace is a different pack and does not find the data.

## Removing

- With mcs.jar: `/mcs remove <namespace>` (operator level 4). Removes the data and disables the datapack.
- Vanilla: `/function <namespace>:__uninstall`, then `/datapack disable "file/<folder>"`.

Scoreboards, storage, boss bars, teams and summoned entities of the pack disappear. MC# cannot know about blocks or what `asm` changed: undo those in an `[OnUninstall]` method.

- Specification: [10.8 Upgrading and removing](../spec.md#108-upgrading-and-removing)

Next: [11. Fast datapacks](11-speed.md)
