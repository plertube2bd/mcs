# MC# cookbook

Short programs to copy. `python3 tests/run.py` runs every one of them. New to MC#? Start with the [tutorial](../tutorial/README.md).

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
