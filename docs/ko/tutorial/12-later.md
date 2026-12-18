# 12. 나중에, 시간에 걸쳐, 어떤 장소에서

지금까지는 모든 것이 **지금** 또는 **매 틱** 실행됐습니다. 이 장은 무언가 *일어났을 때* 실행되는 세 가지를 다룹니다. 시간이 지난 뒤, 시간에 걸쳐, 또는 플레이어가 어떤 장소에 들어왔을 때입니다. `use TimeLib;`와 `use ZoneLib;`가 제공하고, 기다리는 것이 없으면 비용이 들지 않습니다.

| 원하는 것 | 쓰는 법 | 쉬는 동안의 비용 |
|---|---|---|
| N틱 뒤에 한 번 | `Timer.After(20, () => …)` | 0 (`/schedule` 사용) |
| N틱마다 | `Timer.Every(20, () => …, name: "clock")`, 멈추기는 `Timer.Cancel("clock")` | 실행 사이 0 |
| 플레이어별 카운트다운 | `Cooldown.Start(p, "dash", 60)`, `Cooldown.Ready(p, "dash")` | 진행 중인 쿨다운이 없으면 0 |
| 숫자를 A에서 B로 움직이기 | `Tween.Start(target, 0, 100, 5, Ease.Out, onUpdate: …)` | 진행 중인 트윈이 없으면 0 |
| 들어옴/나감 이벤트가 있는 장소 | `Zone.Box("vault", a, b, onEnter: …, onLeave: …)` | 구역이 만들어지기 전까지 0 |

## 타이머와 타이머가 기억하는 값

[`examples/t12_later.mcs`](examples/t12_later.mcs):

```csharp
// 튜토리얼 12: 나중에, 그리고 시간에 걸쳐
// @do 0 join Steve
// @ticks 30
use TimeLib;
use PlayerLib;

static int total;
static int ticks;

static void Reward(int level)
{
    int coins = level * 10;                     // 호출마다 자기 값을 따로 간직한다
    Timer.After(10, () => { total += coins; m.Console.WriteLine($"레벨 {level}: +{coins}"); });
}

public static void Main()
{
    Reward(1);
    Reward(3);
    Timer.Every(8, () => m.Console.WriteLine("똑딱"), name: "clock");
    Timer.After(20, () => Timer.Cancel("clock"));
    Cooldown.Start(Player.Named("Steve"), "dash", 15);
}

[Tick] static void Check()
{
    ticks++;
    if (ticks == 5 || ticks == 18)
        m.Console.WriteLine($"t{ticks}: 대시 준비 = {Cooldown.Ready(Player.Named("Steve"), "dash")}");
    if (ticks == 25) m.Console.WriteLine($"합계 = {total}");
}
```

출력 (1.20.5+):

```
[t0] * join Steve
[t5] t5: 대시 준비 = False
[t8] 똑딱
[t10] 레벨 1: +10
[t10] 레벨 3: +30
[t16] 똑딱
[t18] t18: 대시 준비 = True
[t25] 합계 = 40
```

- `Reward(1)`과 `Reward(3)`은 같은 틱에 실행되지만 **타이머마다 자기 `level`과 `coins`를 기억해서** `+30`이 두 번이 아니라 `+10`과 `+30`이 나옵니다. 값은 **호출이 실행되는 시점에 복사**됩니다([나중에 실행되는 람다](../language.md#나중에-실행되는-람다) 참고).
- 기억할 수 있는 것은 `int`, `bool`, `Milli`, `Q16` 지역 변수뿐이고, `Timer.After`는 상수 지연이어야 합니다. 구역이나 인터랙터블 핸들러는 지역 변수를 전혀 쓸 수 없습니다(모든 오브젝트가 공유하므로). 틀린 값이 나오는 대신 컴파일 오류가 납니다.
- 쿨다운은 15틱으로 시작했습니다. 5틱에는 준비 안 됨, 18틱에는 준비됨입니다.

## 구역은 누가 안에 있는지 압니다

[`examples/t12_zone.mcs`](examples/t12_zone.mcs):

```csharp
// 튜토리얼 12: 누가 안에 있는지 아는 구역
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
        onEnter: (Player p) => p.SendMessage("금고에 어서 오세요"),
        onLeave: (Player p) => p.SendMessage("안녕히 가세요"));
}

[Tick] static void Count()
{
    ticks++;
    if (ticks == 5 || ticks == 9) m.Console.WriteLine($"t{ticks}: 안에 {Zone.Count("vault")}명");
}
```

출력 (1.20.5+):

```
[t0] * join Alex
[t0] * join Steve
[t0] * move Alex 50 64 50
[t0] * move Steve 50 64 50
[t2] * move Steve 5 64 5
[t2] to Steve: 금고에 어서 오세요
[t4] * move Alex 6 64 6
[t4] to Alex: 금고에 어서 오세요
[t5] t5: 안에 2명
[t7] * move Steve 50 64 50
[t7] to Steve: 안녕히 가세요
[t9] t9: 안에 1명
```

- `onEnter`와 `onLeave`는 **그 플레이어로서**, 상태가 바뀐 틱에만 실행되므로 `p`는 경계를 넘은 플레이어입니다.
- 구역은 플레이어 수와 상관없이 틱당 3 명령이 들고, 구역이 하나도 없으면 비용이 없습니다.
- 안이란 플레이어의 히트박스가 상자에 닿는 것입니다. 관전 모드는 안에 있지 않은 것으로 봅니다.
- 시뮬레이터가 셀렉터 `x y z dx dy dz`, `gamemode`, `@do move`로 정한 위치를 알아서 구역 테스트에 게임이 필요 없습니다.

- 라이브러리 레퍼런스: [TimeLib](../libraries.md#timelib), [ZoneLib](../libraries.md#zonelib), [InteractLib](../libraries.md#interactlib)
- 관련 명세: [9.4.12 나중에 실행되는 람다](../spec.md)

[튜토리얼 처음으로](README.md)
