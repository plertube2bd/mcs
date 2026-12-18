# 12. Later, over time, and in a place

So far everything ran **now** or **every tick**. This chapter is about three things that run when something *happens*: after a delay, over a stretch of time, or when a player walks into a place. They come from three libraries (`use TimeLib;`, `use ZoneLib;`), and they cost nothing while nothing is waiting.

| What you want | Write | Cost while idle |
|---|---|---|
| once, N ticks later | `Timer.After(20, () => …)` | 0 (it uses `/schedule`) |
| every N ticks | `Timer.Every(20, () => …, name: "clock")`, stop with `Timer.Cancel("clock")` | 0 between runs |
| a per-player countdown | `Cooldown.Start(p, "dash", 60)`, `Cooldown.Ready(p, "dash")` | 0 when no cooldown is running |
| a number moving from A to B | `Tween.Start(target, 0, 100, 5, Ease.Out, onUpdate: …)` | 0 when no tween is running |
| a place with enter / leave events | `Zone.Box("vault", a, b, onEnter: …, onLeave: …)` | 0 until a zone exists |

## Timers and the values they remember

[`examples/t12_later.mcs`](examples/t12_later.mcs):

```csharp
// Tutorial 12: later, and over time
// @do 0 join Steve
// @ticks 30
use TimeLib;
use PlayerLib;

static int total;
static int ticks;

static void Reward(int level)
{
    int coins = level * 10;                     // each call keeps its own copy
    Timer.After(10, () => { total += coins; m.Console.WriteLine($"level {level}: +{coins}"); });
}

public static void Main()
{
    Reward(1);
    Reward(3);
    Timer.Every(8, () => m.Console.WriteLine("tick-tock"), name: "clock");
    Timer.After(20, () => Timer.Cancel("clock"));
    Cooldown.Start(Player.Named("Steve"), "dash", 15);
}

[Tick] static void Check()
{
    ticks++;
    if (ticks == 5 || ticks == 18)
        m.Console.WriteLine($"t{ticks}: dash ready = {Cooldown.Ready(Player.Named("Steve"), "dash")}");
    if (ticks == 25) m.Console.WriteLine($"total = {total}");
}
```

Output (1.20.5+):

```
[t0] * join Steve
[t5] t5: dash ready = False
[t8] tick-tock
[t10] level 1: +10
[t10] level 3: +30
[t16] tick-tock
[t18] t18: dash ready = True
[t25] total = 40
```

- `Reward(1)` and `Reward(3)` run in the same tick, and **each timer remembers its own `level` and `coins`**: you get `+10` and `+30`, not `+30` twice. The values are **copied when the call runs** (see [Lambdas that run later](../language.md#lambdas-that-run-later)).
- Only `int`, `bool`, `Milli` and `Q16` locals can be remembered, and `Timer.After` needs a constant delay for it. A zone or interactable handler cannot use locals at all (every object shares it): that is a compile error, not a wrong value.
- The cooldown was started for 15 ticks: not ready at tick 5, ready at tick 18.

## A zone knows who is inside

[`examples/t12_zone.mcs`](examples/t12_zone.mcs):

```csharp
// Tutorial 12: a zone that knows who is inside
// @do 0 join Steve
// @do 0 join Alex
// @do 0 move Steve 50 64 50
// @do 0 move Alex 50 64 50
// @do 2 move Steve 5 64 5
// @do 4 move Alex 6 64 6
// @do 7 move Steve 50 64 50
// @ticks 10
use ZoneLib;
use PlayerLib;

static int ticks;

public static void Main()
{
    Zone.Box("vault", new Position(0, 60, 0), new Position(10, 70, 10),
        onEnter: (Player p) => p.SendMessage("Welcome to the vault"),
        onLeave: (Player p) => p.SendMessage("Goodbye"));
}

[Tick] static void Count()
{
    ticks++;
    if (ticks == 5 || ticks == 9) m.Console.WriteLine($"t{ticks}: {Zone.Count("vault")} inside");
}
```

Output (1.20.5+):

```
[t0] * join Alex
[t0] * join Steve
[t0] * move Alex 50 64 50
[t0] * move Steve 50 64 50
[t2] * move Steve 5 64 5
[t2] to Steve: Welcome to the vault
[t4] * move Alex 6 64 6
[t4] to Alex: Welcome to the vault
[t5] t5: 2 inside
[t7] * move Steve 50 64 50
[t7] to Steve: Goodbye
[t9] t9: 1 inside
```

- `onEnter` and `onLeave` run **as the player**, only on the tick the state changes, so `p` is the player who crossed the border.
- A zone costs 3 commands per tick however many players there are, and nothing when no zone has been made.
- Inside means the player's hitbox touches the box; spectators are never inside.
- The simulator understands the selector `x y z dx dy dz`, `gamemode` and positions set with `@do move`, so zone tests need no game.

- Library reference: [TimeLib](../libraries.md#timelib), [ZoneLib](../libraries.md#zonelib), [InteractLib](../libraries.md#interactlib)
- Specification: [9.4.12 Lambdas that run later](../spec.md)

[Back to the start](README.md)
