# MC# 레시피

바로 가져다 쓰는 짧은 예제입니다. 모두 `python3 tests/run.py`가 실행해 확인합니다. 처음이라면 [튜토리얼](../tutorial/README.md)부터 보세요.

- [중력, 튕김, 벽](#8)
- [조준하고 쏘는 포탑](#9)
- [컷신 카메라](#10)
- [히트스캔 무기](#11)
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

<a id="8"></a>
## 8. 중력, 튕김, 벽

블록 하나하나가 자기 위치와 속도를 점수로 가진 엔티티입니다. 틱마다 속도에 중력을 더하고, 위치에 속도를 더합니다. `TeleportDuration = 1`이면 틱 사이의 움직임은 클라이언트가 그립니다. 경기장은 월드 원점에 있고 바닥 높이는 y = 120입니다.

![블록 24개가 경기장에서 튕깁니다](../../media/physics.gif)

[`examples/r08_physics.mcs`](examples/r08_physics.mcs):

```csharp
// 레시피 8: 블록 24개의 중력, 튕김, 벽. 틱마다 한 걸음씩
// @mc 1.20.2-26.4.1
// @ticks 3
use DisplayLib;
use EntityLib;
use BlockLib;

const int Count = 24;
const Milli Floor = 120.35f;      // 바닥 윗면 + 물체 절반
const Milli Wall = 5.65f;

[Entity(Tag = "physics.body")]
public partial class Body : BlockDisplay
{
    [Score] public Milli X, Y, Z;
    [Score] public Milli VX, VY, VZ;      // 틱당 블록

    public void Step()
    {
        VY -= 0.04f;                      // 중력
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
        b.TeleportDuration = 1;           // 틱 사이의 움직임은 클라이언트가 그린다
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
## 9. 조준하고 쏘는 포탑

`Entities.Nearest`로 목표를 고르고, `LookAt`으로 포탑을 돌리고, 광선으로 맞았는지 확인합니다. 허스크는 원래 주민을 노리므로 알아서 걸어옵니다.

![포탑 두 개가 허스크를 쏩니다](../../media/turret.gif)

[`examples/r09_turret.mcs`](examples/r09_turret.mcs):

```csharp
// 레시피 9: 목표를 골라 몸을 돌리고 쏘는 포탑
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
const int ReloadTime = 8;         // 틱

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

// 맞은 곳에서 포탑까지 0.4블록마다 파티클 하나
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
    t.OffsetX = -0.5f; t.OffsetY = -0.5f; t.OffsetZ = -0.5f;      // 가운데를 축으로 돈다
    t.TeleportDuration = 2;
    t.Reload = 0;
}

[Tick] static void Update()
{
    foreach (var t in Entities.All<Turret>("", at: true)) t.Think();
}
```

<a id="10"></a>
## 10. 컷신 카메라

`/trigger intro`로 시작합니다. `Camera.MoveTo`는 한 번에 최대 59틱이므로, 긴 장면은 `Wait`로 이어 붙입니다. `Wait` 뒤에는 엔티티를 다시 찾아야 합니다. 캐릭터 때문에 Minecraft 1.21.9 이상이 필요합니다.

![카메라가 문으로 걸어가는 캐릭터를 따라갑니다](../../media/camera.gif)

[`examples/r10_camera.mcs`](examples/r10_camera.mcs):

```csharp
// 레시피 10: 캐릭터를 따라가다가 시점을 돌려주는 컷신 카메라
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
    var guide = Actor.Spawn(new Position(0, 120, 9), null, "안내인");
    guide.WalkTo(new Position(0, 120, -5), 0.12f);

    Camera.At(p, new Position(7, 122, 8), guide);
    Camera.MoveTo(p, new Position(5, 124, -2), Entities.First<Actor>(), 55);
    Wait(55);
    Camera.MoveTo(p, new Position(-4, 121.5, -9), Entities.First<Actor>(), 55);
    Wait(55);
    p.Title("환영합니다", "문이 열렸습니다");
    Wait(30);
    Camera.Reset(p);
}

public static void Main() { }
```

<a id="11"></a>
## 11. 히트스캔 무기

당근 낚싯대를 들고 우클릭합니다. 광선 하나로 맞은 엔티티, 블록, 정확한 지점을 모두 알 수 있습니다.

![플레이어가 줄지어 선 허스크를 쏩니다](../../media/hitscan.gif)

[`examples/r11_hitscan.mcs`](examples/r11_hitscan.mcs):

```csharp
// 레시피 11: 히트스캔 무기. 광선 하나, 피해, 착탄 효과, 쿨다운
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
        p.ActionBar("명중");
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
