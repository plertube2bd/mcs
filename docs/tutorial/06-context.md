# 6. Who runs it, and where

A Minecraft command always runs with **someone (the executor, `@s`)** and **somewhere (a position)**. `~ ~ ~`, `@s` and where a sound is heard depend on them.

## Context table

| Where code runs | `@s` (who) | Position (where) |
|---|---|---|
| `Main()`, `[Load]`, `[Tick]` | none (server) | world spawn |
| event methods (`[OnJoin]`, `[OnDeath]`, …) | the player | the player's position |
| body of `foreach (var e in Entities.All<T>())` | the entity | as outside (with `at: true`, the entity's) |
| instance methods of entity classes | the entity | the entity's position |
| after `Wait()` in a static method | none (server) | world spawn |
| after `Wait()` of an entity or player ([chapter 9](09-waiting.md)) | that entity | its position when it resumes |
| lambda of `Execute.As(…).At(…).Run(…)` | what `As` chose | what `At`/`Positioned` chose (else as outside) |

`Player.Self` and `Position.Here` are the "who" and "where" of this table.

## Where is a sound heard?

| Call | Plays at | Who hears |
|---|---|---|
| `Sound.Play(id, pos)` | `pos` | every player near `pos` |
| `Sound.PlayTo(players, id)` | **each player's own position** | that player only (same volume however far) |
| `Sound.Stop(players)` | — | stops all sounds of those players |

`source` takes `SoundSource.Master`, `Music`, `Record`, `Weather`, `Block`, `Hostile`, `Neutral`, `Player`, `Ambient`, `Voice`. All enum values and defaults are in the [API reference](../api.md#soundlib).

## Example

[`examples/t06_context.mcs`](examples/t06_context.mcs):

```csharp
// @do 1 join Steve
use PlayerLib;
use SoundLib;

[OnJoin] static void Hello(Player p)
{
    p.SendMessage("Welcome!");                              // only to this player (@s)
    Sound.PlayTo(Player.Self, "entity.player.levelup");     // at this player's position, heard by this player only
    Sound.Play("block.bell.use", GetWorldSpawn());          // at world spawn, heard by everyone nearby
    Later();
}

static void Later()
{
    Wait(20);                                               // one second later: run by the server at world spawn
    Sound.PlayTo(Player.All, "block.note_block.bell");      // Player.Self means nothing here
}
```

Output (1.21.9+, excerpt):

```
[t1] * join Steve
[t1] to Steve: Welcome!
[t1] > playsound minecraft:entity.player.levelup master @s ~ ~ ~ 1 1
[t1] > playsound minecraft:block.bell.use master @a ~ ~ ~ 1 1
```

- `PlayTo` is `@s ~ ~ ~`: to the player, at the player.
- `Play` runs `@a ~ ~ ~` at world spawn.
- The bell of tick 21 is not shown because the simulation ended before it (`// @ticks 25` shows it).

## After `Wait()` in a static method there is no `@s`

`Wait()` in a static method defers the rest with `/schedule`, which the server runs at world spawn.

```csharp
static void Later()
{
    Wait(20);
    Player.Self.SendMessage("…");     // ✘ there is no @s: nothing happens
}
```

In an **event method with a `Player` parameter**, though, the code after `Wait()` **continues as that player** ([chapter 9](09-waiting.md)), unless the player is dead or offline when the time comes.

```csharp
[OnRespawn] static void Back(Player p)
{
    Wait(60);
    p.Effect("minecraft:regeneration", 5);   // ✔ this player
}
```

## Changing the context: `Execute`

Where there is no context (`Main()`, `[Tick]`, after a static `Wait()`), use `Execute` to make a player `@s` or run at another position. It is `/execute` written as a method chain; one chain is one `execute … run …` command.

```csharp
Execute.AsPlayerObject(Player.All)                       // as @a
    .At(Player.Self)                                     // at @s
    .UnlessBlock("air", Position.Here.Offset(0, -1, 0))  // unless block ~ ~-1 ~ minecraft:air
    .Run(() => { Player.Self.SendMessage("standing on the ground"); });
```

Three rules:

- **One statement ending in `.Run(...)`.** A `;` after each step, or keeping the chain in a variable, is a compile error.
- **After `As`, `Player.Self` (`@s`) is that target.** After `At` or `Positioned`, `Position.Here` is that place.
- **A condition is checked where it stands in the chain**: an `If` before `As` once, after `As` per target.

| Step | `/execute` subcommand |
|---|---|
| `As(target)`, `AsPlayerObject(players)` | `as` |
| `At(target)`, `At(pos)`, `Positioned(pos)` | `at`, `positioned` |
| `In(Dimension.Nether)`, `Rotated(yaw, pitch)`, `RotatedAs(target)`, `Facing(…)`, `AnchoredEyes()`, `Align("xz")` | the subcommand of the same name |
| `IfBlock(id, pos)`, `UnlessBlock(id, pos)` | `if/unless block` |
| `IfEntity(target)`, `UnlessEntity(target)` | `if/unless entity` |
| `If(condition)`, `Unless(condition)` | any MC# bool expression |
| `Sub("subcommand")` | written as is |

### Example

[`examples/t06_execute.mcs`](examples/t06_execute.mcs):

```csharp
// @do 0 join Steve
// @do 0 join Alex
use PlayerLib;

static int greeted;

public static void Main()
{
    Wait(1);                                                  // after the players have joined
    Player.Named("Steve").AddTag("vip");

    // from the server context (no @s), run as each player
    Execute.AsPlayerObject(Player.All).Run(() =>
    {
        greeted++;
        Player.Self.SendMessage("Hi!");                     // now there is an @s
    });
    m.Console.WriteLine($"Greeted: {greeted}");

    // a condition after As is checked per player
    Execute.AsPlayerObject(Player.All)
        .If(Player.Self.HasTag("vip"))
        .Run(() => { Player.Self.SendMessage("VIP only message"); });

    // the position can change too: if the block under each player is not air
    Execute.AsPlayerObject(Player.All)
        .At(Player.Self)
        .UnlessBlock("air", Position.Here.Offset(0, -1, 0))
        .Run(() => { Player.Self.SendMessage("standing on the ground"); });
}
```

Output:

```
[t0] * join Alex
[t0] * join Steve
[t1] to Alex: Hi!
[t1] to Steve: Hi!
[t1] Greeted: 2
[t1] to Steve: VIP only message
[t1] > execute as @a at @s unless block ~ ~-1 ~ minecraft:air run tellraw @s ["",{"text":"standing on the ground"}]
```

- The lambda runs once per player, so `greeted` becomes 2.
- Only Steve, who has the tag, gets the VIP message. The condition does not fit in one command, so the compiler moves the rest of the chain into a sub-function and checks it per player.
- The simulator has no blocks, so the last command with a block condition is printed instead of run.

## Summary

- The default context is "server, world spawn". Only events and entity loops have an `@s`.
- `Sound.PlayTo` plays at each player, for that player only.
- After a static `Wait()` there is no `@s`; waits of events and entities keep it ([chapter 9](09-waiting.md)).
- To change the context, use `Execute.As(…).At(…).Run(…)`.
- Specification: [10.2](../spec.md#102-default-execution-context), [10.4 Events](../spec.md#104-events), [10.5 Wait](../spec.md#105-wait), [Annex B](../spec.md#annex-b-informative-execution-context-of-library-calls)

Next: [7. Compile-time code](07-compile-time.md)
