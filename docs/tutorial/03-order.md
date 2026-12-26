# 3. Execution order

Many datapack bugs come from "what runs first?". This chapter gives MC#'s order rules and shows how to check them **without reading generated commands**.

## Three rules

1. **Within a method, top to bottom.** A statement finishes before the next starts (`Wait()` is the exception, [chapter 6](06-context.md)).
2. **At load:** objectives → static initial values → `[Load]` methods (source order) → `Main()`
3. **Every tick:** player events (`[OnJoin]` …) → `[Tick]` methods (source order) → due `/schedule`s (including the rest of `Wait()`)

With several files, "source order" follows file order (name order within folders of `mcs.json`).

## Example: check first, then reset

Every tick, look at how far a player sprinted; once it has added up to 2 m, send a message and reset the distance. The point: **the check must come before the reset**, and the reset must happen **only when the check was true**.

[`examples/t03_order.mcs`](examples/t03_order.mcs):

```csharp
// @do 1 join Steve
// @do 2 stat Steve minecraft.custom:minecraft.sprint_one_cm 150
// @do 4 stat Steve minecraft.custom:minecraft.sprint_one_cm 80
// @do 6 stat Steve minecraft.custom:minecraft.sprint_one_cm 40
// @ticks 8
use PlayerLib;
use TeamLib;

static Objective sprint = new Objective("tut.sprint", "minecraft.custom:minecraft.sprint_one_cm");

[Tick] static void Check()
{
    foreach (var p in Entities.All<Player>())
    {
        int cm = sprint[p];
        if (cm >= 200)
        {
            p.SendMessage($"Sprint: {cm}cm");
            sprint[p] = 0;   // after the check, and only when it was true
        }
    }
}
```

`foreach` runs its body once for each player, **as that player**: inside it, `p` and `Player.Self` are the same player. A `[Tick]` method is run by the server, not by a player, so `Player.Self` without the `foreach` would stand for nobody ([chapter 6](06-context.md)).

The `// @...` lines are the simulator's script.

| Line | Meaning |
|---|---|
| `// @do 1 join Steve` | Steve joins on tick 1 |
| `// @do 2 stat Steve <stat> 150` | Steve's sprint statistic grows by 150 cm on tick 2 |
| `// @ticks 8` | run 8 ticks |

Output:

```
[t1] * join Steve
[t1] ! No score for @s in tut.sprint  ← scoreboard players get @s tut.sprint
[t2] * stat Steve minecraft.custom:minecraft.sprint_one_cm 150
[t4] * stat Steve minecraft.custom:minecraft.sprint_one_cm 80
[t4] to Steve: Sprint: 230cm
[t6] * stat Steve minecraft.custom:minecraft.sprint_one_cm 40
```

What it shows:

- Tick 2: only 150 cm, so no message. There is no reset either, so the distance stays.
- Tick 4: 80 cm more make 230 cm. It was checked and the message sent.
- Tick 6: only 40 cm had built up, so no message. Had the 230 cm remained, the check would have seen 270. The reset works.
- The `!` line on tick 1: Steve has just joined and has no `tut.sprint` score yet. MC# **reads it as 0**, so the check is false. The line only shows Minecraft's "no score" answer.

> **Unset score rule:** a score an entity or player does not have yet is always 0 when read, compared or computed with. `e.Hp == 0` is true and `e.Hp != 0` false. ([Specification 7.4](../spec.md#74-unset-scores))

## Try another order

Move `sprint[p] = 0;` out of the `if` block, to the end of the `foreach` body, and run again:

```sh
mcs run docs/tutorial/examples/t03_order.mcs
```

The message of tick 4 disappears: with a reset every tick the distance never adds up, and tick 4 sees only 80 cm.

> **This matters in the real game.** A sprinting player adds about 28 cm per tick to this statistic, so with a reset every tick it never reaches 200. A script with one large value such as `250` would look fine in the simulator: write what really happens in the game.

**Changing the order and comparing results** is the surest way to check it.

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
