# MC# 레시피

바로 가져다 쓰는 짧은 예제입니다. 모두 `python3 tests/run.py`가 실행해 확인합니다. 처음이라면 [튜토리얼](../tutorial/README.md)부터 보세요.

- [보스바 카운트다운](#1)
- [/trigger 상점](#2)
- [몹 웨이브](#3)
- [스스로 갱신되는 사이드바](#4)
- [방문마다 한 번만 인사하기](#5)
- [바라보고 누르는 버튼](#6)
- [숫자를 부드럽게 움직이고 끝나면 실행하기](#7)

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

<a id="5"></a>
## 5. 방문마다 한 번만 인사하기

구역이 누가 들어왔는지 알려 주고, 쿨다운이 들락날락할 때 인사가 반복되지 않게 막습니다.

[`examples/r05_greeter.mcs`](examples/r05_greeter.mcs):

```csharp
// 레시피 5: 방문마다 한 번만, 10초에 한 번 이내로 인사하기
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
            if (Cooldown.Ready(p, "greet")) { p.SendMessage("어서 오세요!"); Cooldown.Start(p, "greet", 20); }
            else p.SendMessage("(이미 인사함)");
        });
}
```

출력:

```
[t0] * join Steve
[t0] * move Steve 50 64 50
[t2] * move Steve 5 64 5
[t2] to Steve: 어서 오세요!
[t4] * move Steve 50 64 50
[t6] * move Steve 5 64 5
[t6] to Steve: (이미 인사함)
[t30] * move Steve 50 64 50
[t32] * move Steve 5 64 5
[t32] to Steve: 어서 오세요!
```

<a id="6"></a>
## 6. 바라보고 누르는 버튼

`Interactable.Spawn`은 보이지 않는 오브젝트를 만듭니다. `onHover`와 `onUnhover`는 바라보는 상태가 바뀐 틱에만 실행되고, `onPress`는 누른 플레이어로서 실행됩니다(기본은 당근 낚싯대 우클릭). 오브젝트가 몇 개든 플레이어마다 틱당 레이는 한 번입니다.

[`examples/r06_button.mcs`](examples/r06_button.mcs):

```csharp
// 레시피 6: 바라보고 당근 낚싯대로 우클릭하는 버튼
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
        onHover: () => m.Console.WriteLine("바라봄"),
        onUnhover: () => m.Console.WriteLine("눈을 뗌"),
        onPress: (Player p) => p.SendMessage($"{Interactable.Pressed.Presses}번째 눌림"));
}
```

출력:

```
[t0] * join Steve
[t0] * move Steve 0 64 0
[t0] > summon minecraft:marker 0 65.62 3 {Tags:["mcs.r06_button.r0","mcs.r06_button.ia","mcs.r06_button.ia.c0","mcs.r06_button.owned"]}
[t1] * look Steve 0 0
[t1] 바라봄
[t3] * use Steve carrot_on_a_stick
[t3] to Steve: 1번째 눌림
[t5] * look Steve 90 0
[t5] 눈을 뗌
```

<a id="7"></a>
## 7. 숫자를 부드럽게 움직이고 끝나면 실행하기

`Tween.Start`는 숫자를 정해진 틱 동안 한 값에서 다른 값으로 이징을 주며 움직입니다. 핸들러는 대상으로서 실행되고, 시작한 메서드의 지역 변수를 읽을 수 있습니다(값은 호출이 실행되는 시점에 복사).

[`examples/r07_fade.mcs`](examples/r07_fade.mcs):

```csharp
// 레시피 7: 숫자를 5틱에 걸쳐 부드럽게 바꾸고 끝나면 무언가 하기
// @do 0 join Steve
// @ticks 12
use TimeLib;
use PlayerLib;

static int level;

public static void Main()
{
    int target = 100;
    Tween.Start(Player.Named("Steve"), 0, target, 5, Ease.Out,
        onUpdate: () => { level = Tween.Value; m.Console.WriteLine($"수준 {level}"); },
        onDone: () => m.Console.WriteLine($"끝: {level} (목표 {target})"));
}
```

출력:

```
[t0] * join Steve
[t1] 수준 36
[t2] 수준 64
[t3] 수준 84
[t4] 수준 96
[t5] 수준 100
[t5] 끝: 100 (목표 100)
```
