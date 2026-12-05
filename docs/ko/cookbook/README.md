# MC# 레시피

바로 가져다 쓰는 짧은 예제입니다. 모두 `python3 tests/run.py`가 실행해 확인합니다. 처음이라면 [튜토리얼](../tutorial/README.md)부터 보세요.

- [보스바 카운트다운](#1)
- [/trigger 상점](#2)
- [몹 웨이브](#3)
- [스스로 갱신되는 사이드바](#4)

<a id="1"></a>
## 1. 보스바 카운트다운

static 메서드(또는 `Main`)의 `Wait`는 서버 맥락에서 이어집니다. 보스바처럼 누구의 것도 아닌 상태에 알맞습니다.

[`examples/r01_countdown.mcs`](examples/r01_countdown.mcs):

```csharp
// @ticks 80
use GuiLib;
use PlayerLib;

static BossBar bar = new BossBar("countdown", "준비하세요");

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
    m.Console.WriteLine("시작!");
}
```

결과:

```
[t0] 3...
[t20] 2...
[t40] 1...
[t60] 시작!
```

<a id="2"></a>
## 2. /trigger 상점

OP가 아닌 플레이어도 `/trigger`는 쓸 수 있습니다. 잔액을 먼저 검사하고 빼는 순서를 지키세요.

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
    p.SendMessage("50코인이 있습니다. /trigger shop set 1 로 사과를 삽니다.");
}

[OnTrigger("shop")] static void Buy(Player p, int choice)
{
    if (choice != 1) { p.SendMessage("그런 물건은 없습니다"); return; }
    int have = money[p];
    if (have < ApplePrice) { p.SendMessage($"코인이 부족합니다 ({have})"); return; }
    money[p] = have - ApplePrice;
    asm give @s minecraft:apple;
    p.SendMessage("사과를 드렸습니다");
}

public static void Main() { }
```

결과:

```
[t0] * join Steve
[t1] to Steve: 50코인이 있습니다. /trigger shop set 1 로 사과를 삽니다.
[t2] * trigger Steve shop set 1
[t2] > give @s minecraft:apple
[t2] to Steve: 사과를 드렸습니다
[t4] * trigger Steve shop set 1
[t4] to Steve: 코인이 부족합니다 (20)
[t6] * trigger Steve shop set 2
[t6] to Steve: 그런 물건은 없습니다
```

<a id="3"></a>
## 3. 몹 웨이브

몹마다 타이머가 따로 흐릅니다. 시간이 되기 전에 죽은 몹의 나머지 코드는 실행되지 않습니다.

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
        Wait(40);                              // 이 몹만의 2초
        m.Console.WriteLine($"{Wave}웨이브 몹의 시간이 끝남");
        Kill();
    }
}

public static void Main()
{
    for (int wave = 1; wave <= 3; wave++)
    {
        var mob = Entities.Spawn<Mob>(Position.Here);
        mob.Wave = wave;
        mob.Live();                            // 바로 돌아온다
        m.Console.WriteLine($"웨이브 {wave}, 남은 몹: {Entities.Count<Mob>()}");
        Wait(30);
    }
}
```

결과:

```
[t0] > summon minecraft:zombie ~ ~ ~ {Tags:["waves.mob"]}
[t0] 웨이브 1, 남은 몹: 1
[t30] > summon minecraft:zombie ~ ~ ~ {Tags:["waves.mob"]}
[t30] 웨이브 2, 남은 몹: 2
[t40] 1웨이브 몹의 시간이 끝남
[t40] > kill @s
[t60] > summon minecraft:zombie ~ ~ ~ {Tags:["waves.mob"]}
[t60] 웨이브 3, 남은 몹: 2
[t70] 2웨이브 몹의 시간이 끝남
[t70] > kill @s
[t100] 3웨이브 몹의 시간이 끝남
[t100] > kill @s
```

<a id="4"></a>
## 4. 스스로 갱신되는 사이드바

`[Tick]`에서 20틱마다 한 번만 일하면 비용이 거의 없습니다.

[`examples/r04_scoreboard.mcs`](examples/r04_scoreboard.mcs):

```csharp
// @ticks 45
use GuiLib;

static Board board = new Board("info", "서버");
static int seconds, ticks;

public static void Main()
{
    board.Show();
    board.Set("초", 0);
}

[Tick] static void Clock()
{
    ticks++;
    if (ticks % 20 != 0) return;
    seconds++;
    board.Set("초", seconds);
    m.Console.WriteLine($"초 = {seconds}");
}
```

결과:

```
[t20] 초 = 1
[t40] 초 = 2
```
