# 9. Waiting, one entity at a time

[Chapter 6](06-context.md) said that `Wait()` in a static method loses `@s`. **Where `@s` is an entity, though, each entity waits on its own.**

| Where | Example |
|---|---|
| Instance method of an entity class | `boss.Attack(10);` |
| `foreach` over entities | `foreach (var p in Entities.All<Player>()) { … Wait(20); … }` |
| `Execute.As(…).Run(…)` | `Execute.As(target).Run(() => { Wait(5); … });` |
| Event method with a `Player` parameter | `[OnJoin] static void Hello(Player p)` |

## Example: a welcome and a cooldown

[`examples/t09_waiting.mcs`](examples/t09_waiting.mcs):

```csharp
// @do 0 join Steve
// @do 2 join Alex
// @do 4 use Steve carrot_on_a_stick
// @do 6 use Steve carrot_on_a_stick
// @do 30 use Steve carrot_on_a_stick
// @ticks 50
use PlayerLib;

static int joined;

[OnFirstJoin] static void Welcome(Player p)
{
    joined++;
    int number = joined;                       // kept for this player
    p.SendMessage($"You are number {number}");
    Wait(10);
    p.SendMessage($"Still number {number}");
}

[OnRightClick("carrot_on_a_stick")] static void Skill(Player p)
{
    if (p.HasTag("cooldown")) { p.SendMessage("Not ready"); return; }
    p.AddTag("cooldown");
    p.SendMessage("Skill!");
    Wait(20);                                  // only this player waits
    p.RemoveTag("cooldown");
    p.SendMessage("Ready");
}

public static void Main() { }
```

Output (1.20.5+):

```
[t0] * join Steve
[t1] to Steve: You are number 1
[t2] * join Alex
[t2] to Alex: You are number 2
[t4] * use Steve carrot_on_a_stick
[t4] to Steve: Skill!
[t6] * use Steve carrot_on_a_stick
[t6] to Steve: Not ready
[t11] to Steve: Still number 1
[t12] to Alex: Still number 2
[t24] to Steve: Ready
[t30] * use Steve carrot_on_a_stick
[t30] to Steve: Skill!
[t50] to Steve: Ready
```

How to read it:

- Steve's `number` stays 1 although Alex joins in between: local numbers are stored **per entity**.
- The second right-click at tick 6 ends at `return`. It never reaches a `Wait`, so the cooldown already running continues and ends at tick 24.
- The last `Ready` belongs to the skill used again at tick 30.

## Rules

- **The caller does not wait.** In `boss.Attack(10); Next();`, `Next()` runs right away.
- **Kept:** `@s` and the `int` / `bool` / `Milli` / `Q16` locals and parameters. Using a string, array or other entity after a `Wait` is a compile error.
- **A new `Wait` replaces the old one.** When the same entity reaches a `Wait` of the same method again, the earlier wait is dropped.
- **No entity, no continuation.** If it is dead, unloaded or offline when its time comes, the rest does not run. So also clean up state that must be undone (such as a tag) in `[OnJoin]` or `[Tick]`.

If the player above leaves within 20 ticks, the `cooldown` tag stays. Cover that like this:

```csharp
[OnJoin] static void Reset(Player p) { p.RemoveTag("cooldown"); }
```

- Specification: [10.5 Wait](../spec.md#105-wait)

Next: [10. Updating and removing](10-update.md)
