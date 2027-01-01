# Minecraft# — datapacks written as code

[한국어](ko/intro.md) · For developers: [technical overview](intro-advanced.md)

## In one line

**Minecraft# (MC#)** lets you write in a syntax almost identical to C# and turns it into a **vanilla datapack**.
No mods, no Fabric or Forge: put the result into the world folder and it works.

## Why was it made?

> **Q.** Why not just write a mod? It has variables, plenty of libraries and optimization.
> **A.** With a mod every player has to install Fabric or Forge, and it is hard to ship it with a map.
>
> **Q.** ...Then make a language that wraps datapacks.
> **A.** So we did.

## Compare

**Summon a zombie with 100 health and print its health to chat.**

```csharp
use EntityLib;

public static void Main() {
    new Entity : Zombie z;
    z.maxHealth = 100f;
    z.Health = 100f;
    if (!m.SpawnEntityObject(z, GetWorldSpawn())) return;
    m.Console.WriteLine($"Spawned {z} with health {z.Health}");
}
```

Written as raw datapack commands, the same takes three files and about 25 lines.

## What you can do

- **Handle entities, blocks and players as objects:** `z.Health = 100f;`, `s.Facing = Facing.East;`
- **Variables, arithmetic, `if`, `for`, `while`, `switch`** without writing scoreboard commands
- **Per-player timers and cooldowns** with `Wait()`
- **Inventories, effects, experience, game modes**, clickable chat menus
- **One datapack for 1.20.1 through 26.4.1**; the compiler handles command differences
- **Catch mistakes before starting the game:** typos, missing block names and entities that a version lacks are reported with line numbers
- **Run without the game:** `mcs run` simulates scores and execution order
- **Free:** MIT license

## What you need

| Who | Needs |
|---|---|
| the author | MC# (the installer brings everything it needs), Minecraft Java Edition 1.20.1 – 26.4.1 |
| players | Minecraft Java Edition 1.20.1 – 26.4.1 **only** |

## Start in three steps

1. Install: `curl -fsSL https://raw.githubusercontent.com/plertube2bd/mcs/main/install.sh | bash` (Linux), the same with `install.zsh | zsh` (macOS), or download [install.cmd](https://github.com/plertube2bd/mcs/releases/latest/download/install.cmd) and double-click it (Windows).
2. Paste the example into `hello.mcs` and compile it: `mcs hello.mcs -o out/hello`
3. Copy `out/hello` into `<world>/datapacks/` and type `/reload`.

See [compiling](compiling.md).

## What does not work (yet)

It runs on datapacks, so not everything in C# is possible.

- Run-time strings (`NString`) can be compared and cut on every version, but joined only on 1.20.2+.
- `Milli` is exact to 3 decimals, `Q16` to 1/65536 with a range of about ±32768.
- After `Wait()` in a static method there is no `@s` (entity methods and player events keep it).
- **Recursion** works, but very deep recursion can hit the command limit.
- Versions below 1.20.1 and above 26.4.1 are not supported yet.

## More

- [Tutorial](tutorial/README.md) · [Cookbook](cookbook/README.md)
- [Specification](spec.md) · [Language guide](language.md)
- [Library reference](libraries.md) · [API reference](api.md)
- Source: https://github.com/plertube2bd/mcs (MIT)
