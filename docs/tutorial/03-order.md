# 3. Execution order

Many datapack bugs come from "what runs first?". This chapter gives MC#'s order rules and shows how to check them **without reading generated commands**.

## Three rules

1. **Within a method, top to bottom.** A statement finishes before the next starts (`Wait()` is the exception, [chapter 6](06-context.md)).
2. **At load:** objectives → static initial values → `[Load]` methods (source order) → `Main()`
3. **Every tick:** player events (`[OnJoin]` …) → `[Tick]` methods (source order) → due `/schedule`s (including the rest of `Wait()`)

With several files, "source order" follows file order (name order within folders of `mcs.json`).

## Example: check first, then reset

Every tick, look at how far a player sprinted; if 2 m or more, send a message; then reset the distance. The point: **the check must come before the reset**.

[`examples/t03_order.mcs`](examples/t03_order.mcs):

```csharp
// @do 1 join Steve
// @do 3 stat Steve minecraft.custom:minecraft.sprint_one_cm 250
// @do 6 stat Steve minecraft.custom:minecraft.sprint_one_cm 40
// @ticks 8
use PlayerLib;
use TeamLib;

static Objective sprint = new Objective("tut.sprint", "minecraft.custom:minecraft.sprint_one_cm");

[Tick] static void Check()
{
    foreach (var p in Entities.All<Player>())
    {
        int cm = sprint[Player.Self];
        if (cm >= 200) Player.Self.SendMessage($"Sprint: {cm}cm");
        sprint[Player.Self] = 0;   // reset to 0 after the check
    }
}
```

The `// @...` lines are the simulator's script.

| Line | Meaning |
|---|---|
| `// @do 1 join Steve` | Steve joins on tick 1 |
| `// @do 3 stat Steve <stat> 250` | Steve's sprint statistic grows by 250 cm on tick 3 |
| `// @ticks 8` | run 8 ticks |

Output:

```
[t1] * join Steve
[t1] ! No score for @s in tut.sprint  ← scoreboard players get @s tut.sprint
[t3] * stat Steve minecraft.custom:minecraft.sprint_one_cm 250
[t3] to Steve: Sprint: 250cm
[t6] * stat Steve minecraft.custom:minecraft.sprint_one_cm 40
```

What it shows:

- Tick 3: 250 cm was checked and the message sent. Had the reset come first, it would have read 0 cm.
- Tick 6: only 40 cm had built up, so no message. Had the 250 cm remained, the check would have seen 290. The reset works.
- The `!` line on tick 1: Steve has just joined and has no `tut.sprint` score yet. MC# **reads it as 0**, so the check is false. The line only shows Minecraft's "no score" answer.

> **Unset score rule:** a score an entity or player does not have yet is always 0 when read, compared or computed with. `e.Hp == 0` is true and `e.Hp != 0` false. ([Specification 7.4](../spec.md#74-unset-scores))

## Try another order

Move `sprint[Player.Self] = 0;` above the `if` and run again:

```sh
mcs run docs/tutorial/examples/t03_order.mcs
```

The message of tick 3 disappears. **Changing the order and comparing results** is the surest way to check it.

## Several `[Tick]` methods

```csharp
[Tick] static void Move() { … }     // first
[Tick] static void Judge() { … }    // then
```

Within a tick, `Move` always runs before `Judge`. If order matters, the clearest way is one `[Tick]` that calls them in turn:

```csharp
[Tick] static void Tick() { Move(); Judge(); Reset(); }
```

## Summary

- In a method: top to bottom. In a tick: events → `[Tick]` (source order) → `/schedule`.
- Check order with `mcs run` and a script (`// @do`).
- A missing score reads as 0.
- Specification: [10.1](../spec.md#101-load-order), [10.3 Tick order](../spec.md#103-tick-order), [10.4 Events](../spec.md#104-events), [7.4](../spec.md#74-unset-scores)

Next: [4. Fractions](04-decimals.md)
