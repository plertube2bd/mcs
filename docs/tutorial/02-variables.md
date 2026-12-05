# 2. Variables and lifetimes

Every number variable in MC# is a **scoreboard score**. So "when is a variable created and when does it go away?" differs from ordinary C#.

## Three kinds of variables

| Kind | Example | Stored as | Keeps its value |
|---|---|---|---|
| local | `int local = 0;` | `$<method>.<name>` | initialized each time the declaration runs |
| static field | `static int loads = 0;` | `$static.<name>` | **as long as the world exists**, across `/reload` and restarts |
| constant | `const int Max = 10;` | not stored | replaced by its value at compile time |

## A static's initial value is not written again on `/reload`

[`examples/t02_lifetime.mcs`](examples/t02_lifetime.mcs):

```csharp
// @do 1 reload
// @do 2 reload

static int loads = 0;              // set to 0 once, when first installed in the world
static int energy;                 // set again by [Load] every time

[Load] static void Init()
{
    energy = 100;
}

public static void Main()
{
    loads++;
    energy -= 10;
    int local = 0;                 // local: 0 every time the declaration runs
    local++;
    m.Console.WriteLine($"loads={loads} energy={energy} local={local}");
}
```

`// @do 1 reload` tells the simulator to run `/reload` on tick 1. Output:

```
[t0] loads=1 energy=90 local=1
[t1] * reload
[t1] ! An objective already exists by the name mcs.t02_lifetime  ← scoreboard objectives add mcs.t02_lifetime dummy
[t1] loads=2 energy=90 local=1
[t2] * reload
[t2] ! An objective already exists by the name mcs.t02_lifetime  ← scoreboard objectives add mcs.t02_lifetime dummy
[t2] loads=3 energy=90 local=1
```

How to read it:

- `loads` grows 1 → 2 → 3. The initial value `= 0` is written **only when the score does not exist yet**.
- `energy` is 90 every time: the `[Load]` method sets 100 at every load.
- `local` is 1 every time: locals are initialized when the declaration runs.
- `Main()` and `[Load]` run again on every `/reload`.
- The `!` line means Minecraft refused to create an objective that exists. It fails quietly in game too, and does no harm.

### Remember: changing an initial value does not affect an existing world

Change `static int maxHp = 20;` to `= 40;` and `/reload`: a world that already has the `maxHp` score keeps 20.

| If the value… | write |
|---|---|
| changes during play and must be saved (score, progress) | `static int score = 0;` |
| is a setting that must follow the source on every load | assign in `[Load]`, or declare `const` |
| never changes | `const int MaxHp = 40;` |

(To convert saved values in an update, see [chapter 10](10-update.md).) To reset a world's MC# state completely:

```
/scoreboard objectives remove mcs.<namespace>
/data remove storage <namespace>:mcs
/reload
```

## Grouping static names

Top-level `static` fields of all files share **one space**. `static bool lit;` in two files gives this error (they are never merged silently):

```
f2.mcs(1,13): error MCS: CS0102: The type '__Global' already contains a definition for 'lit'
```

As features grow, group them in static classes: each class has its own score names.

[`examples/t02_names.mcs`](examples/t02_names.mcs):

```csharp
static class Lights
{
    public static bool lit = true;
    public static int level = 15;
}

static class Clock
{
    public static bool isNight = false;
    public static int level = 3;   // a different score from Lights.level
}

public static void Main()
{
    Clock.isNight = true;
    Lights.lit = !Clock.isNight;
    m.Console.WriteLine($"lit={Lights.lit} night={Clock.isNight} {Lights.level} {Clock.level}");
}
```

```
[t0] lit=False night=True 15 3
```

The scores are `$static.lights.level` and `$static.clock.level`. Nesting (`Lamps.State.lit`) puts the whole path into the name (`$static.lamps.state.lit`), so different fields never share a score.

> **Suggested layout:** one file per feature, one static class per file.

## Looking at values in game

The score names of static fields do not change, so you can read them directly:

```
/scoreboard players get $static.lights.level mcs.<namespace>
```

## Summary

- Static fields are saved in the world; their initial value is written once.
- To set a value on every load, assign it in `[Load]`.
- Static classes prevent name collisions; top-level collisions are compile errors.
- Specification: [9.2 Names](../spec.md#92-names), [9.3 Lifetimes](../spec.md#93-lifetimes), [10.1 Load order](../spec.md#101-load-order)

Next: [3. Execution order](03-order.md)
