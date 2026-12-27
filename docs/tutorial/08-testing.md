# 8. Testing and debugging

How to avoid shipping "it builds, but I never checked it in game". MC# includes a simulator that runs datapacks without Minecraft.

## What the simulator does

| Computes exactly | Only logs (as `> command`) |
|---|---|
| scores (32-bit overflow, division rules), storage, macros | blocks, other dimensions |
| call order, `/schedule`, `#tick`, `#load`, `/reload` | sounds, particles, effects, entity NBT |
| `execute if/unless/as/store/at/positioned/rotated/facing`, selectors (including `distance`, `sort`, `gamemode`, `x y z dx dy dz`) | |
| entity positions and rotation (`@do move`, `@do look`, `tp`), `if dimension` (the Overworld) | |
| scripted players: joining, death, statistics, `/trigger`, right-click, inventory | |

So **score logic and execution order can be checked outside the game**, and for world commands, which commands ran in which order.

## Reading the output

| Line | Meaning |
|---|---|
| `[t3] text` | printed to everyone on tick 3 (`m.Console.WriteLine` …) |
| `[t3] to Steve: text` | sent to Steve only |
| `[t3] [Server] text` | `say` |
| `[t3] > command` | a command the simulator does not imitate; it did run |
| `[t3] ! error ← command` | a command Minecraft would refuse too |
| `[t3] * action` | a scripted action (`join`, `reload`, …) |

## Scripts

Add `--do "tick action"` to `mcs run`, or write `// @do tick action` at the top of the source. Actions of tick 0 happen before load.

| Action | Meaning |
|---|---|
| `reload` | `/reload` (scores and storage stay) |
| `join NAME`, `leave NAME` | join, leave |
| `die NAME`, `respawn NAME` | die, respawn |
| `kill NAME` | NAME kills something |
| `stat NAME criterion [N]` | a statistic grows (`minecraft.custom:minecraft.jump` …) |
| `trigger NAME objective [set\|add N]` | `/trigger` |
| `use NAME item`, `click NAME` | use an item, right-click with the held item |
| `hold NAME slot`, `offhand NAME slot` | select a hotbar slot, move to the off hand |
| `move NAME x y z`, `look NAME yaw pitch` | put the player somewhere, turn them (yaw 0 = south, -90 = east) |

Other options: `--ticks N` (ticks to run), `--format N` (the layer of a pack format).

## Tests in code

Methods with `[Test]` check your logic. `mcs test` runs them; the datapack you build does not contain them.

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

```sh
mcs test game.mcs                    # one file
mcs test                             # the project in this folder, on every version layer
mcs test --filter Capped             # only tests with this in their name
```

```
ok   DamageIsCapped
ok   DeathsAreCounted

2 passed, 0 failed
```

A failed check shows the line and both values: `game.mcs(9): Assert.Equal(20, Cap(35)) — expected 20, got 35`. Each test starts in a new world. In a project, put test files into their own folder and add `"tests": ["tests/*.mcs"]` to `mcs.json`. All details: [TestLib](../libraries.md#testlib).

A program that prints its results works too, without a library: [`examples/t08_testing.mcs`](examples/t08_testing.mcs).

## Regression tests

Save the expected output, and every change to the code shows whether results changed.

```sh
mcs run game.mcs --ticks 40 --do "0 join Steve" > expected.txt    # once: check it, then keep it
mcs run game.mcs --ticks 40 --do "0 join Steve" | diff expected.txt -   # from then on
```

The MC# repository is tested this way (`tests/run.py`, `tests/cases/*.mcs` + `.out`), this tutorial's examples included.

## Debugging checklist

1. **Does `mcs run` reproduce it?** Then fix it outside the game. If not, look at blocks, positions and entity NBT.
2. **Any `!` lines?** Commands Minecraft refused, usually a wrong ID or a missing score.
3. **Is the context right?** No `@s` outside events or after a static `Wait()` ([chapter 6](06-context.md)).
4. **Did you change a static's initial value?** Existing worlds keep the old one ([chapter 2](02-variables.md)).
5. **Suspect the optimizer?** Build with `-O0` and compare ([chapter 11](11-speed.md)).
6. **To see a value in game:** `/scoreboard players get $static.<path>.<field> mcs.<ns>`

## Summary

- Check score logic and order outside the game with `mcs run`.
- Reproduce player actions and `/reload` with scripts (`--do`).
- Write `[Test]` methods for your logic and run them with `mcs test`.
- Keep expected output as a regression test.
- Specification: [Annex C](../spec.md#annex-c-informative-what-the-simulator-can-check), [Annex E](../spec.md#annex-e-informative-rules-and-tests)

Next: [9. Waiting per entity](09-waiting.md)
