# MC# cookbook

Short programs to copy. `python3 tests/run.py` runs every one of them. New to MC#? Start with the [tutorial](../tutorial/README.md).

- [Gravity, bounces and walls](#8)
- [A turret that aims and shoots](#9)
- [A cutscene camera](#10)
- [A hitscan weapon](#11)
- [A countdown with a boss bar](#1)
- [A /trigger shop](#2)
- [Mob waves](#3)
- [A sidebar that updates itself](#4)
- [Greet once per visit](#5)
- [A button you look at and press](#6)
- [Move a number smoothly, then act](#7)

<a id="1"></a>
## 1. A countdown with a boss bar

A `Wait` in a static method (or `Main`) continues as the server, which suits state that belongs to nobody, such as a boss bar.

[`examples/r01_countdown.mcs`](examples/r01_countdown.mcs):

```csharp
// @ticks 80
use GuiLib;
use PlayerLib;

static BossBar bar = new BossBar("countdown", "Get ready");

public static void Main()
{
    bar.Max = 3;
    bar.Show(Player.All);
    for (int left = 3; left > 0; left--)
    {
        bar.Value = left;
        m.Console.WriteLine($"{left}...");
        Wait(20);
    }
    bar.Hide();
    m.Console.WriteLine("Go!");
}
```

Output:

```
[t0] 3...
[t20] 2...
[t40] 1...
[t60] Go!
```

<a id="2"></a>
## 2. A /trigger shop

Players who are not operators can use `/trigger`. Check the balance before you take the money.

[`examples/r02_shop.mcs`](examples/r02_shop.mcs):

```csharp
// @do 0 join Steve
// @do 2 trigger Steve shop set 1
// @do 4 trigger Steve shop set 1
// @do 6 trigger Steve shop set 2
// @ticks 10
use PlayerLib;
use TeamLib;

static Objective money = new Objective("shop.money");
const int ApplePrice = 30;

[OnFirstJoin] static void Start(Player p)
{
    money[p] = 50;
    p.SendMessage("You have 50 coins. /trigger shop set 1 buys an apple.");
}

[OnTrigger("shop")] static void Buy(Player p, int choice)
{
    if (choice != 1) { p.SendMessage("No such item"); return; }
    int have = money[p];
    if (have < ApplePrice) { p.SendMessage($"Not enough coins ({have})"); return; }
    money[p] = have - ApplePrice;
    asm give @s minecraft:apple;
    p.SendMessage("Enjoy your apple");
}

public static void Main() { }
```

Output:

```
[t0] * join Steve
[t1] to Steve: You have 50 coins. /trigger shop set 1 buys an apple.
[t2] * trigger Steve shop set 1
[t2] > give @s minecraft:apple
[t2] to Steve: Enjoy your apple
[t4] * trigger Steve shop set 1
[t4] to Steve: Not enough coins (20)
[t6] * trigger Steve shop set 2
[t6] to Steve: No such item
```

<a id="3"></a>
## 3. Mob waves

Every mob has its own timer. The rest of the code of a mob that dies early does not run.

[`examples/r03_waves.mcs`](examples/r03_waves.mcs):

```csharp
// @ticks 120
use EntityLib;

[Entity("minecraft:zombie", "waves.mob")]
public partial class Mob : EntityObject
{
    public int Wave;
    public void Live()
    {
        Wait(40);                              // this mob's own two seconds
        m.Console.WriteLine($"a mob of wave {Wave} runs out of time");
        Kill();
    }
}

public static void Main()
{
    for (int wave = 1; wave <= 3; wave++)
    {
        var mob = Entities.Spawn<Mob>(Position.Here);
        mob.Wave = wave;
        mob.Live();                            // returns at once
        m.Console.WriteLine($"wave {wave}, alive: {Entities.Count<Mob>()}");
        Wait(30);
    }
}
```

Output:

```
[t0] > summon minecraft:zombie ~ ~ ~ {Tags:["waves.mob"]}
[t0] wave 1, alive: 1
[t30] > summon minecraft:zombie ~ ~ ~ {Tags:["waves.mob"]}
[t30] wave 2, alive: 2
[t40] a mob of wave 1 runs out of time
[t40] > kill @s
[t60] > summon minecraft:zombie ~ ~ ~ {Tags:["waves.mob"]}
[t60] wave 3, alive: 2
[t70] a mob of wave 2 runs out of time
[t70] > kill @s
[t100] a mob of wave 3 runs out of time
[t100] > kill @s
```

<a id="4"></a>
## 4. A sidebar that updates itself

Working once every 20 ticks in `[Tick]` costs next to nothing.

[`examples/r04_scoreboard.mcs`](examples/r04_scoreboard.mcs):

```csharp
// @ticks 45
use GuiLib;

static Board board = new Board("info", "Server");
static int seconds, ticks;

public static void Main()
{
    board.Show();
    board.Set("Seconds", 0);
}

[Tick] static void Clock()
{
    ticks++;
    if (ticks % 20 != 0) return;
    seconds++;
    board.Set("Seconds", seconds);
    m.Console.WriteLine($"seconds = {seconds}");
}
```

Output:

```
[t20] seconds = 1
[t40] seconds = 2
```

<a id="5"></a>
## 5. Greet once per visit

A zone tells you who walked in; a cooldown stops the greeting from repeating when someone steps in and out.

[`examples/r05_greeter.mcs`](examples/r05_greeter.mcs):

```csharp
// Cookbook 5: greet once per visit, at most every 10 seconds
// @do 0 join Steve
// @do 0 move Steve 50 64 50
// @do 2 move Steve 5 64 5
// @do 4 move Steve 50 64 50
// @do 6 move Steve 5 64 5
// @do 30 move Steve 50 64 50
// @do 32 move Steve 5 64 5
// @ticks 40
use ZoneLib;
use TimeLib;
use PlayerLib;

public static void Main()
{
    Zone.Box("shop", new Position(0, 60, 0), new Position(10, 70, 10),
        onEnter: (Player p) =>
        {
            if (Cooldown.Ready(p, "greet")) { p.SendMessage("Welcome to the shop!"); Cooldown.Start(p, "greet", 20); }
            else p.SendMessage("(already greeted)");
        });
}
```

Output:

```
[t0] * join Steve
[t0] * move Steve 50 64 50
[t2] * move Steve 5 64 5
[t2] to Steve: Welcome to the shop!
[t4] * move Steve 50 64 50
[t6] * move Steve 5 64 5
[t6] to Steve: (already greeted)
[t30] * move Steve 50 64 50
[t32] * move Steve 5 64 5
[t32] to Steve: Welcome to the shop!
```

<a id="6"></a>
## 6. A button you look at and press

`Interactable.Spawn` makes an invisible object. `onHover` and `onUnhover` run only on the tick the look changes; `onPress` runs as the player who pressed (right-click with a carrot on a stick by default). One ray per player per tick, however many objects exist.

[`examples/r06_button.mcs`](examples/r06_button.mcs):

```csharp
// Cookbook 6: a button you look at and right-click with a carrot on a stick
// @do 0 join Steve
// @do 0 move Steve 0 64 0
// @do 1 look Steve 0 0
// @do 3 use Steve carrot_on_a_stick
// @do 5 look Steve 90 0
// @ticks 8
use InteractLib;
use PlayerLib;

public static void Main()
{
    Interactable.Spawn(new Position(0, 65.62, 3), reach: 4, radius: 0.6f,
        onHover: () => m.Console.WriteLine("hover"),
        onUnhover: () => m.Console.WriteLine("unhover"),
        onPress: (Player p) => p.SendMessage($"pressed {Interactable.Pressed.Presses} time(s)"));
}
```

Output:

```
[t0] * join Steve
[t0] * move Steve 0 64 0
[t0] > summon minecraft:marker 0 65.62 3 {Tags:["mcs.r06_button.r0","mcs.r06_button.ia","mcs.r06_button.ia.c0","mcs.r06_button.owned"]}
[t1] * look Steve 0 0
[t1] hover
[t3] * use Steve carrot_on_a_stick
[t3] to Steve: pressed 1 time(s)
[t5] * look Steve 90 0
[t5] unhover
```

<a id="7"></a>
## 7. Move a number smoothly, then act

`Tween.Start` moves a number from one value to another over a fixed number of ticks, with an easing. The handlers run as the target and can read the locals of the method that started it: the values are copied when the call runs.

[`examples/r07_fade.mcs`](examples/r07_fade.mcs):

```csharp
// Cookbook 7: change a number smoothly over 5 ticks, then do something
// @do 0 join Steve
// @ticks 12
use TimeLib;
use PlayerLib;

static int level;

public static void Main()
{
    int target = 100;
    Tween.Start(Player.Named("Steve"), 0, target, 5, Ease.Out,
        onUpdate: () => { level = Tween.Value; m.Console.WriteLine($"level {level}"); },
        onDone: () => m.Console.WriteLine($"done at {level} (target {target})"));
}
```

Output:

```
[t0] * join Steve
[t1] level 36
[t2] level 64
[t3] level 84
[t4] level 96
[t5] level 100
[t5] done at 100 (target 100)
```

<a id="8"></a>
## 8. Gravity, bounces and walls

Every block is an entity with its own position and speed in scores. Each tick adds gravity to the speed and the speed to the position; `TeleportDuration = 1` lets the client draw the movement between ticks. The arena is at the world origin, with its floor at y = 120.

![24 blocks bounce in an arena](../media/physics.gif)

[`examples/r08_physics.mcs`](examples/r08_physics.mcs):

```csharp
// Cookbook 8: gravity, bounces and walls for 24 blocks, one step per tick
// @mc 1.20.2-26.4.1
// @ticks 3
use DisplayLib;
use EntityLib;
use BlockLib;

const int Count = 24;
const Milli Floor = 120.35f;      // the top of the floor + half a body
const Milli Wall = 5.65f;

[Entity(Tag = "physics.body")]
public partial class Body : BlockDisplay
{
    [Score] public Milli X, Y, Z;
    [Score] public Milli VX, VY, VZ;      // blocks per tick

    public void Step()
    {
        VY -= 0.04f;                      // gravity
        X += VX; Y += VY; Z += VZ;
        if (Y < Floor) { Y = Floor; VY = VY * -0.85f; }
        if (X < -Wall || X > Wall) { VX = -VX; X += VX; }
        if (Z < -Wall || Z > Wall) { VZ = -VZ; Z += VZ; }
        this.Teleport(new Position(X, Y, Z));
    }
}

public static void Main()
{
    foreach (var old in Entities.All<Body>()) old.Kill();
    for (int i = 0; i < Count; i++)
    {
        var b = Entities.Spawn<Body>(new Position(0, 124, 0));
        if (i % 3 == 0) b.Block = new MagmaBlock();
        if (i % 3 == 1) b.Block = new SlimeBlock();
        if (i % 3 == 2) b.Block = new SeaLantern();
        b.Scale = 0.7f;
        b.OffsetX = -0.35f; b.OffsetY = -0.35f; b.OffsetZ = -0.35f;
        b.TeleportDuration = 1;           // the client draws the way between two ticks
        b.X = 0; b.Y = 124; b.Z = 0;
        b.VX = (i * 7 % 24 - 12) * 0.017f;
        b.VY = 0.2f + i * 0.02f;
        b.VZ = (i * 11 % 24 - 12) * 0.017f;
    }
}

[Tick] static void Simulate()
{
    foreach (var b in Entities.All<Body>()) b.Step();
}
```

<a id="9"></a>
## 9. A turret that aims and shoots

`Entities.Nearest` picks the target, `LookAt` turns the turret, and a ray checks that the shot hits. Husks walk toward the villager by themselves, because it is their natural target.

![Two turrets shoot at husks](../media/turret.gif)

[`examples/r09_turret.mcs`](examples/r09_turret.mcs):

```csharp
// Cookbook 9: a turret that picks a target, turns to it and shoots
// @mc 1.20.2-26.4.1
// @ticks 50
use DisplayLib;
use EntityLib;
use BlockLib;
use RayLib;
use ParticleLib;
use SoundLib;
use TimeLib;

const int Range = 14;
const int ReloadTime = 8;         // ticks

[Entity("minecraft:husk", "td.raider")] public partial class Raider : EntityObject { }
[Entity("minecraft:villager", "td.goal")] public partial class Goal : EntityObject { }

[Entity(Tag = "td.turret")]
public partial class Turret : BlockDisplay
{
    [Score] public int Reload;

    public void Think()
    {
        if (Reload > 0) Reload--;
        if (!Entities.Any<Raider>($"distance=..{Range}")) return;
        LookAt(Entities.Nearest<Raider>(Position.Here, Range));
        if (Reload > 0) return;
        Reload = ReloadTime;
        Shoot();
    }

    void Shoot()
    {
        RayHit hit = Ray.Cast(Entities.Self<Turret>(), Range, "tag=td.raider");
        if (!hit.IsEntity) return;
        hit.Entity.Damage(6);
        Particle.Spawn("crit", hit.Position, 0.2, 0.3, 0.2, 12, 0.2, true);
        Sound.Play("entity.firework_rocket.blast", Position.Here, 1, 1.4f);
        Execute.Positioned(hit.Position).Sub("facing entity @s feet").Run(() => { Beam(); });
    }
}

// From the hit back to the turret, a particle every 0.4 blocks
static void Beam()
{
    if (m.Check("entity @s[distance=..0.9]")) return;
    Particle.Spawn("end_rod", Position.Here, 1, 0, true);
    Exec.Run("positioned ^ ^ ^0.4", () => { Beam(); });
}

static int lane;

public static void Main()
{
    foreach (var old in Entities.All<Turret>()) old.Kill();
    foreach (var old in Entities.All<Goal>()) old.Kill();
    m.FillBlock("minecraft:stone_bricks", new Position(-4, 120, -4), new Position(-4, 121, -4));
    m.FillBlock("minecraft:stone_bricks", new Position(4, 120, -4), new Position(4, 121, -4));
    Place(-3.5f);
    Place(4.5f);
    Entities.Spawn<Goal>(new Position(0, 120, -9), "{NoAI:1b,Silent:1b}");
    Timer.Every(25, () =>
    {
        lane = (lane + 5) % 9;
        Entities.Spawn<Raider>(new Position(lane - 4, 120, 10));
    });
}

static void Place(Milli x)
{
    var t = Entities.Spawn<Turret>(new Position(x, 122.5, -3.5));
    t.Block = new Dispenser { Facing = Facing.South };
    t.OffsetX = -0.5f; t.OffsetY = -0.5f; t.OffsetZ = -0.5f;      // turns around its middle
    t.TeleportDuration = 2;
    t.Reload = 0;
}

[Tick] static void Update()
{
    foreach (var t in Entities.All<Turret>("", at: true)) t.Think();
}
```

<a id="10"></a>
## 10. A cutscene camera

`/trigger intro` starts it. `Camera.MoveTo` takes at most 59 ticks per move, so longer shots are chained with `Wait`. After a `Wait`, look entities up again. Needs Minecraft 1.21.9 or newer for the character.

![The camera follows a character to a gate](../media/camera.gif)

[`examples/r10_camera.mcs`](examples/r10_camera.mcs):

```csharp
// Cookbook 10: a cutscene camera that follows a character, then gives the view back
// @mc 1.21.9-26.4.1
// @args --runtime off
// @do 0 join Steve
// @do 2 trigger Steve intro
// @ticks 150
use CutsceneLib;
use PlayerLib;

[OnTrigger("intro")] static void Intro(Player p)
{
    foreach (var old in Entities.All<Actor>()) old.Kill();
    var guide = Actor.Spawn(new Position(0, 120, 9), null, "Guide");
    guide.WalkTo(new Position(0, 120, -5), 0.12f);

    Camera.At(p, new Position(7, 122, 8), guide);
    Camera.MoveTo(p, new Position(5, 124, -2), Entities.First<Actor>(), 55);
    Wait(55);
    Camera.MoveTo(p, new Position(-4, 121.5, -9), Entities.First<Actor>(), 55);
    Wait(55);
    p.Title("Welcome", "The gate is open");
    Wait(30);
    Camera.Reset(p);
}

public static void Main() { }
```

<a id="11"></a>
## 11. A hitscan weapon

Right-click with a carrot on a stick. One ray gives the entity, the block and the exact point of the hit.

![A player shoots a row of husks](../media/hitscan.gif)

[`examples/r11_hitscan.mcs`](examples/r11_hitscan.mcs):

```csharp
// Cookbook 11: a hitscan weapon: one ray, damage, an impact and a cooldown
// @do 0 join Steve
// @do 2 use Steve carrot_on_a_stick
// @do 4 use Steve carrot_on_a_stick
// @ticks 8
use PlayerLib;
use EntityLib;
use RayLib;
use ParticleLib;
use SoundLib;
use TimeLib;

[OnRightClick("carrot_on_a_stick")] static void Fire(Player p)
{
    if (!Cooldown.Ready(p, "gun")) return;
    Cooldown.Start(p, "gun", 5);
    Sound.Play("entity.firework_rocket.blast", Position.Here, 1, 0.8f);

    RayHit hit = Ray.Cast(p, 64);
    if (hit.IsEntity)
    {
        hit.Entity.Damage(8, "player_attack", p);
        Particle.Spawn("damage_indicator", hit.Position, 0.2, 0.2, 0.2, 8, 0.2, true);
        p.ActionBar("Hit");
    }
    if (hit.IsBlock) Particle.Spawn("large_smoke", hit.Position, 0.1, 0.1, 0.1, 6, 0.02, true);
    if (!hit.Hit) return;
    Execute.Positioned(hit.Position).Sub("facing entity @s eyes").Run(() => { Tracer(); });
}

static void Tracer()
{
    if (m.Check("entity @s[distance=..2.5]")) return;
    Particle.Spawn("crit", Position.Here, 1, 0, true);
    Exec.Run("positioned ^ ^ ^1", () => { Tracer(); });
}

public static void Main() { }
```
