# MC# cookbook

Short programs to copy. `python3 tests/run.py` runs every one of them. New to MC#? Start with the [tutorial](../tutorial/README.md).

- [A countdown with a boss bar](#1)
- [A /trigger shop](#2)
- [Mob waves](#3)
- [A sidebar that updates itself](#4)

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
