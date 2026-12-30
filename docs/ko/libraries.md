# MC# 라이브러리 레퍼런스

MC#에는 여러 내장 라이브러리가 있습니다. 모두 데이터팩 안에 함께 컴파일되므로, 출력된 팩은 다른 데이터팩이나 모드에 의존하지 않습니다.

> 이 문서는 사용 예를 보여 줍니다. 모든 타입, 멤버, 매개변수 기본값, 열거형 값은 컴파일러에서 자동 생성되는 [API 레퍼런스](../api.md)에 있습니다. 동작의 정확한 규칙은 [언어 명세](spec.md)를 보세요.

| 라이브러리 | 불러오는 방법 | 내용 |
|---|---|---|
| **Core** | 항상 사용 가능 | `asm`, `m.Console`, `Position`, `GetWorldSpawn`, `SetWorldSpawn`, `SpawnEntity`, `m.SetBlock`/`FillBlock`/`IsBlock`, `[Load]`, `[Tick]`, `m.Mount`/`MountEntity`/`MountBlock`, `m.Call`, `NString`, `NArray<T>` |
| **EntityLib** | `use EntityLib;` | `Entity`, `EntityType`, `m.SpawnEntityObject`, 상호작용(`Damage`, `Ride`, `LookAt`, …), `Interaction` |
| **DisplayLib** | `use DisplayLib;` | `BlockDisplay`, `ItemDisplay`, `TextDisplay` (디스플레이 엔티티: 크기, 회전, 애니메이션, 실행 중 텍스트) |
| **BlockLib** | `use BlockLib;` | `Block`과 블록마다 하나씩 있는 클래스(`OakStairs`, `Stone`, …), `m.SetBlockObject`/`FillBlockObject`/`IsBlockObject`, `Region`(`Clone`/`Move`/`Stack`/`Copy`/`Cut`/`Paste`) |
| **PlayerLib** | `use PlayerLib;` | `Player` (제어, 인벤토리 칸, 효과 등), `Slot`, `GameMode` |
| **TuiLib** | `use TuiLib;` | 클릭할 수 있는 채팅 `Button`, 스타일 `Text`, `Tui.Menu`/`Print`/`Title` |
| **MathLib** | `use MathLib;` | `Math.Sin`/`Cos`/`Tan`, `Math.FloorDiv`/`FloorMod`, `Math.PI`/`Tau`/`Deg2Rad`/`Rad2Deg` |
| **CoordLib** | `use CoordLib;` | `Spherical` (거리 + yaw / pitch, θ / φ), `Position32` / `Position64` (int32 / int64 블록 + 1/1000: `Milli`의 ±2147483을 넘는 좌표), `Vec3` |
| **ItemLib** | `use ItemLib;` | 아이템 오브젝트(`new Item(id) { Name = … }`), `m.GiveObject`, `[OnRightClickObject]` |
| **GuiLib** | `use GuiLib;` | `Gui.SetDisplay`/`ClearDisplay`, `Board`(사이드바 / 탭 목록 / 이름 아래), `BossBar` |
| **WorldLib** | `use WorldLib;` | `World.Time()`/`SetTime`, `World.Weather`, `Difficulty`, `GameRule`, 월드 보더, `Dimension`, `World.Run(차원, …)` |
| **ParticleLib** | `use ParticleLib;` | `Particle.Spawn`, `Dust`, `Line`, `Circle` |
| **SoundLib** | `use SoundLib;` | `Sound.Play`, `PlayTo`, `Stop` |
| **NbtLib** | `use NbtLib;` | `Storage.Get`/`Set`/`Has`/`Remove`/…, 엔티티·블록 엔티티용 `Nbt.Get`/`Set`/`Merge` |
| **TeamLib** | `use TeamLib;` | `Team`(색, 접두사, 팀원), `Objective`(`kills[player] += 1`) |
| **CutsceneLib** | `use CutsceneLib;` | `Camera`(고정·이동 카메라, 엔티티 1인칭 시점), `Actor`(스킨을 입은 플레이어 모양 캐릭터, 걷기; [mcs.jar](runtime.md)가 있으면 길찾기) |
| **ModelLib** | `use ModelLib;` | `Model`(Blender 등의 glTF 모델을 아이템 디스플레이 위 색 판으로 그리고 애니메이션 재생, Minecraft 1.21.11+) |
| **FontLib** | `use FontLib;` | `AnimatedFont.Load("x.gif")`: 채팅, 타이틀, 보스바, 텍스트 디스플레이, 아이템 설명에서 재생되는 GIF (Minecraft 26.3+) |
| **MPostLib** | `use MPostLib;` | `MPost.Start` / `Send` / `Stop`: 별도 리소스팩 M-POST를 통해 데이터팩의 숫자를 후처리 효과로 전달 (Minecraft 26.3 전용) |
| **InteractLib** | `use InteractLib;` | `Interactable` (시선 레이, hover / unhover / press 핸들러, 누른 사람 기억), `Player.Id`, `Player.ById` |
| **ZoneLib** | `use ZoneLib;` | `Zone.Box`(들어옴/나감 핸들러가 있는 이름 붙은 상자 구역), `Contains`, `Count`, `Players` |
| **DialogLib** | `use DialogLib;` | `Dialog`(버튼, 체크 상자, 슬라이더, 선택지, 글 입력칸을 MC# 메서드에 연결한 창, Minecraft 1.21.6+) |
| **InventoryLib** | `use InventoryLib;` | `VirtualInventory`: CSS 파일로 꾸미고 우클릭, F, Q, 휠을 MC# 메서드에 연결하는 나만의 핫바, Minecraft 1.21.5+ |
| **RayLib** | `use RayLib;` | `Ray.Cast` / `Ray.Block`: 시선에 처음 닿는 블록이나 엔티티와 그 위치 |
| **TimeLib** | `use TimeLib;` | `Timer.After` / `Every` / `Cancel`, `Cooldown`(플레이어별 카운트다운), `Tween`(시간에 따라 변하는 숫자) |
| **RecipeLib** | `use RecipeLib;` | `Recipe`: 조합, 굽기, 석재 절단, 대장장이 작업대 레시피 |
| **LootLib** | `use LootLib;` | `LootTable`: 플레이어, 상자, 몹에게 주는 무작위 아이템 |
| **AdvancementLib** | `use AdvancementLib;` | `Advancement`(조건, 보상, `Grant`), `[OnAdvancement]` |
| **TestLib** | `use TestLib;` | `mcs test`용 `[Test]`, `Assert`, `Sim.Do` |

### ID는 버전별로 검사됩니다

블록·아이템·엔티티·효과 ID는 모두 대상 버전별 실제 데이터와 대조해 검사합니다. 이 데이터는 1.20.1부터 26.4.1까지 모든 릴리스에서 Mojang 데이터 생성기로 추출했고, 실험적 기능 플래그 뒤에 있는 콘텐츠는 제외했습니다.

```
error MCS: [1.20.1, …, 1.21.2-1.21.3] The block 'pale_oak_log' does not exist in this version (exists in: 1.21.4 – 26.4.1). Use #if or change the target versions.
error MCS: Only vanilla (minecraft:) block IDs are allowed — the datapack must not depend on other packs or mods: 'create:cogwheel'
```

- `minecraft:` 접두사는 생략할 수 있습니다 (`"stone"` = `"minecraft:stone"`).
- **이름이 바뀐 ID는 자동으로 대응됩니다:** `grass` ↔ `short_grass`, `chain` ↔ `iron_chain`, `boat` ↔ `oak_boat`, `scute` ↔ `turtle_scute` 등

---

## Core

### `asm` — 명령어 직접 실행

```csharp
asm say hello;                         // 명령어 하나: 중괄호 없이, 끝의 ;는 생략 가능
asm {                                  // 명령어 여러 개: 한 줄에 하나씩
    effect give @a minecraft:speed 10 1
    tellraw @a {"text":"JSON 안의 중괄호도 괜찮습니다","color":"gold"}
}
```

- 맨 앞의 `/`는 자동으로 제거됩니다.
- `#`으로 시작하는 줄은 mcfunction 주석으로 남습니다.
- **최상위**(메서드 밖)에 쓴 `asm`은 load 시 소스 순서대로, `[Load]` 메서드와 `Main`보다 먼저 실행됩니다. `m.Mount`가 쓸 objective를 만들 때 유용합니다.
- `asm` 안에서는 MC# 변수를 쓸 수 없습니다 (그대로 텍스트로 들어갑니다).

### `m.Console.WriteLine(value)`

모든 플레이어에게 메시지를 보여 줍니다 (`tellraw @a`).

```csharp
m.Console.WriteLine($"점수: {score}, 속도: {speed}, 생존: {alive}");
m.Console.WriteLine("총 " + count + "마리");
m.Console.WriteLine($"UUID: {string.Join("", x.uuid)}");
```

| 넣는 값의 타입 | 표시 방식 |
|---|---|
| 상수 | 컴파일할 때 계산해서 텍스트로 표시 |
| `int` | 스코어 값 |
| `Milli` | `-12.345` (소수점 3자리) |
| `Q16` | `-12.34567` (소수점 5자리) |
| `bool` | `True` / `False` |
| `Entity`, `Player` | 이름 (셀렉터) |
| `Button`, `Text` | 클릭 가능한 버튼 / 스타일 텍스트 |

### `Position`

컴파일 타임 값입니다. 실행 위치(컨텍스트)와 좌표로 이루어집니다.

| 표현식 | 의미 |
|---|---|
| `GetWorldSpawn()` | 월드 스폰 지점 |
| `new Position(x, y, z)` | 절대 좌표 (상수). 명령어와 같이 정수 `x`, `z`는 블록 가운데를 뜻합니다: `8`은 8.5, `8.0`은 정확히 8. 실행 중 값은 타입을 따릅니다: `int`는 블록 가운데, `Milli`와 `Q16`은 정확한 값 |
| `Position.Here` | 현재 실행 위치 |
| `entity.Position`, `player.Position` | 해당 엔티티/플레이어의 위치 |
| `pos.Offset(dx, dy, dz)` | `pos`에서 오프셋만큼 이동한 위치 (상수) |

```csharp
Position origin = GetWorldSpawn().Offset(3, 0, 3);
```

### `SpawnEntity(string id, Position pos, int count = 1)`

ID로 엔티티를 `count`마리 소환합니다. `count`에는 실행 중의 값도 쓸 수 있습니다.

```csharp
SpawnEntity("minecraft:zombie", GetWorldSpawn(), 10);
SpawnEntity("cow", origin.Offset(0, 1, 0), herdSize);
```

### 블록: `m.SetBlock`, `m.FillBlock`, `m.IsBlock`

| 메서드 | 명령어 | 반환값 |
|---|---|---|
| `m.SetBlock(string block, Position pos)` | `setblock` | `bool` 성공 여부 |
| `m.FillBlock(string block, Position from, Position to)` | `fill` | `bool` 성공 여부 |
| `m.IsBlock(string block, Position pos)` | `execute if block` | `bool` |

```csharp
m.SetBlock("minecraft:gold_block", origin);
m.SetBlock("oak_stairs[facing=east,half=top]", origin.Offset(0, 1, 0));   // 상태도 검사됩니다
m.FillBlock("stone", origin, origin.Offset(4, 0, 4));
if (m.IsBlock("gold_block", origin)) { ... }
```

`FillBlock`의 두 모서리는 같은 위치 기준이거나(예: `p`와 `p.Offset(...)`) 절대 좌표여야 합니다.

### `SetWorldSpawn(Position pos)`

월드 스폰을 설정하고, **`GetWorldSpawn()`이 쓰는 마커도 함께 옮깁니다.** `/reload`를 실행할 필요가 없습니다.

```csharp
SetWorldSpawn(new Position(100, 70, -20));
```

- 마커는 대상 청크가 로드된 뒤에 옮겨지므로 최소 한 틱이 걸립니다. 같은 틱의 뒤쪽 코드는 아직 이전 위치를 봅니다.
- 1.21.9 이상에서는 스폰 청크가 없어졌기 때문에 스폰 청크를 forceload합니다.

> **`/reload`를 실행하지 않는 이유:** 리로드하면 `Main`과 `[Load]`가 다시 실행됩니다. `Main`에서 `SetWorldSpawn`을 호출하면 리로드가 끝없이 반복되고, 리로드할 때마다 다른 데이터팩도 전부 다시 로드됩니다. 마커를 직접 옮기면 이런 문제 없이 같은 효과를 얻습니다. 꼭 리로드해야 한다면 `m.Reload()`를 쓰되, `Main`이나 `[Load]`에서는 절대 호출하지 마세요.

### `[Load]`, `[Tick]`

```csharp
[Load] public static void Init() { ... }    // #minecraft:load
[Tick] public static void Update() { ... }  // #minecraft:tick
```

`Main()`은 진입점이며, `[Load]` 메서드들이 실행된 다음 자동으로 실행됩니다.

### `m.Mount` — 변수를 기존 스코어에 연결

```csharp
asm scoreboard objectives add test dummy      // 직접 또는 다른 데이터팩이 만든 objective

static int hello;
m.Mount(hello, "test.hello");                 // hello ⇄ objective "test"의 "hello" 점수

public class test : dummy {}                  // 스코어보드 클래스: objective 하나
m.Mount(test, "test");                        // test.<이름> ⇄ "test"의 "<이름>" 점수

public static void Main()
{
    hello += 10;                              // scoreboard players add hello test 10
    test.hello = 0;                           // `hello`와 같은 점수
    test.coins = test.coins + 5;              // 처음 쓸 때 필드가 자동으로 선언됨
}
```

| 형태 | 의미 |
|---|---|
| `m.Mount(필드, "objective.holder")` | `static int` / `bool` 필드를 연결. 문자열은 **마지막** `.`에서 나눔 |
| `m.Mount(필드, "objective", "holder")` | 같음. holder 이름에 `.`이 들어갈 때 사용 |
| `public class X : dummy {}` | 스코어보드 클래스. `static int`/`bool` 필드 하나가 objective 안의 holder(필드 이름) 하나. `X.이름`을 쓰면 `public static int 이름`이 자동 선언됨 (`bool` 필드는 직접 선언) |
| `m.Mount(X, "objective")` | 클래스의 objective 지정. 없으면 `<ns>.<x>` |

- **컴파일 타임 + 전역:** Mount는 선언입니다. 최상위든 메서드 안이든 어디에 쓰든 프로그램 전체의 해당 필드 사용에 적용되고, 명령어는 생성하지 않습니다.
- **objective 생성:** 스코어보드 클래스는 load 시 objective를 만듭니다 (`scoreboard objectives add <obj> dummy`, 이미 있으면 무해). 필드 Mount(`"test.hello"`)는 아무것도 만들지 않으므로 objective가 있어야 합니다.
- **초깃값:** 연결된 필드는 초기화되지 않습니다. `static int x = 5;`는 점수가 아직 없을 때만 설정합니다.
- `static int` / `bool` 필드만 가능합니다 (스코어는 정수).

### `m.MountEntity` / `m.MountBlock` — 변수를 기존 엔티티·블록에 연결

스코어용 `m.Mount`처럼, 변수를 월드에 이미 있는 것에 연결합니다(컴파일 타임, 명령어 없음):

```csharp
use EntityLib;
use BlockLib;

static Entity boss;
m.MountEntity(boss, "boss");                           // "boss" 태그가 붙은 엔티티
static OakDoor door;
m.MountBlock(door, new Position(5, 64, 5));            // 5 64 5에 있는 참나무 문

public static void Main() {
    boss.Glowing = true;                               // data modify entity @e[tag=boss,limit=1] Glowing …
    door.Open = !door.Open;                            // 월드를 읽고, open만 바꿈
    if (door.Facing == Facing.North) { … }
}
```

- **엔티티 대상:** 태그(`"boss"`), 선택자(`"@e[type=minecraft:zombie,limit=1]"`), UUID. 변수는 `Entity`나 엔티티 클래스 / `Player` 참조일 수 있습니다. 지역 변수도 연결할 수 있습니다(`Entity e; m.MountEntity(e, "x");`).
- **블록:** 변수는 타입이 정해진 블록 클래스여야 합니다(`Block`이 아니라 `OakDoor`). 상태를 읽으면 월드를 확인합니다(`execute if block …`, 가능한 값마다 명령어 하나). 상태를 쓰면 다른 상태를 먼저 읽고, 그 상태만 바꿔서 블록을 다시 놓습니다(1.20.2+; 1.20.1에서는 다른 상태가 기본값이 됩니다). `setblock`은 블록 엔티티 데이터(예: 상자 내용물)를 지웁니다.

### `m.Call(string function)`

아무 함수나 `#태그`를 이름으로 실행하고 결과를 돌려줍니다. 타입이 있는 선언은 [다른 데이터팩 호출](language.md#다른-데이터팩-호출)을 보세요.

### 런타임 문자열과 배열

`NString`과 `NArray<T>`는 항상 쓸 수 있습니다 — [언어 가이드](language.md#런타임-문자열과-배열-nstring-narrayt)를 보세요.

---

## EntityLib

```csharp
use EntityLib;

new Entity : Zombie x;                       // = Entity x = new Entity(EntityType.Zombie);
x.maxHealth = 100f;
x.Health = 100f;
if (!m.SpawnEntityObject(x, GetWorldSpawn())) return;
```

`EntityType`에는 바닐라 엔티티 타입이 모두 들어 있습니다 (`EntityType.CaveSpider` → `minecraft:cave_spider`). 대상 버전에 없는 타입은 컴파일 오류입니다.

### `Entity` 속성

| 속성 | 타입 | 읽기 | 쓰기 | 마인크래프트 대응 |
|---|---|:-:|:-:|---|
| `Health` | `Milli` | ✅ | ✅ | NBT `Health` |
| `maxHealth` / `MaxHealth` | `Milli` | ✅ | ✅ ¹ | 속성 `max_health` |
| `MovementSpeed` | `Milli` | ✅ | ✅ ¹ | 속성 `movement_speed` |
| `AttackDamage` | `Milli` | ✅ | ✅ ¹ | 속성 `attack_damage` |
| `Armor` | `Milli` | ✅ | ✅ ¹ | 속성 `armor` |
| `Fire`, `Air` | `int` | ✅ | ✅ | NBT |
| `NoAI`, `Silent`, `Glowing`, `Invulnerable`, `NoGravity`, `PersistenceRequired` | `bool` | ✅ | ✅ | NBT |
| `uuid` / `UUID` | `int[]` | 출력만 | ❌ | NBT `UUID` |
| `Position` | `Position` | ✅ | ❌ | 엔티티 위치 |

- **소환 전 설정:** 소환 전에 쓴 값은 summon 직후 순서대로 적용됩니다. `maxHealth`를 `Health`보다 먼저 설정하세요.
- **¹ 속성(attribute):** 상수는 모든 버전에서 됩니다. 실행 중의 값은 함수 매크로가 필요해서 1.20.2 이상에서만 됩니다 (`#if MC_1_20_2_OR_GREATER`).

메서드는 `Kill()`, `Teleport(Position pos)`가 있습니다. 엔티티를 메서드에 넘길 수도 있습니다 (`void Buff(Entity e)`).

### 상호작용

아래 메서드는 `Entity` 오브젝트와 엔티티 클래스 / `Player` 참조(`EntityObject`) 모두에서 쓸 수 있습니다. `other` / `target` / `vehicle` / `attacker` 인자에는 둘 중 아무거나 넘길 수 있습니다.

| 메서드 | 명령어 |
|---|---|
| `Damage(Milli amount, string type = "generic", object attacker = null)` | `damage <e> <amount> <type> [by <attacker>]` (실행 중 값: 1.20.2+) |
| `Ride(object vehicle)` / `Dismount()` | `ride <e> mount <vehicle>` / `ride <e> dismount` |
| `TeleportTo(object target)` | `tp <e> <target>` |
| `LookAt(Position pos)` / `LookAt(object target)` | 위치나 다른 엔티티의 눈을 바라봄 |
| `SetMotion(x, y, z)` | `Motion` 설정 (실행 중 값 가능) |
| `IsNear(object other, Q16 distance)` | `other`가 `distance` 블록 안에 있는가? |
| `IsIn(Dimension d)` | 이 차원에 있는가? (WorldLib) |
| `Effect(id, seconds, amplifier = 0, hide = false)`, `ClearEffects()` | `effect give` / `effect clear` (Entity) |
| `AddTag`, `RemoveTag`, `HasTag` | 태그 (Entity; 엔티티 클래스에는 원래 있음) |
| `Exists` | 엔티티가 아직 있는가? |

### `Interaction`

상호작용 엔티티는 클릭을 기억하는 보이지 않는 히트박스입니다(1.19.4+):

```csharp
var box = new Interaction { Width = 2f, Height = 1f, Response = true };
m.SpawnEntityObject(box, pos);
...
if (box.Clicked()) box.Clicker.SendMessage("Hi!");    // 마지막 확인 이후 우클릭 (확인하면 지워짐)
if (box.Attacked()) box.Attacker.SendMessage("Ouch"); // 좌클릭
```

`Clicker` / `Attacker`는 `Player` 참조입니다(`execute on target` / `on attacker`). 마지막으로 클릭한 플레이어이며, `Clicked()` / `Attacked()`가 클릭을 지운 뒤에도 읽을 수 있습니다. 지울 때는 클릭의 `timestamp`를 0으로 바꾸고, 엔티티의 `interaction` / `attack` 데이터는 남겨 둡니다.

---

## DisplayLib

블록·아이템·텍스트 **디스플레이 엔티티**입니다. 움직이거나 충돌하거나 틱마다 동작하지 않는 모델과 떠 있는 글자입니다. 엔티티이므로 [EntityLib](#entitylib)의 기능(`m.SpawnEntityObject`, `Kill()`, `Teleport()`, `Glowing`, `Clone()`, [한 번만 사용 규칙](language.md#오브젝트-한-번만-사용))도 그대로 됩니다.

```csharp
use DisplayLib;
use BlockLib;

var label = new TextDisplay("Hello") { Billboard = Billboard.Center, Background = 0x40000000 };
m.SpawnEntityObject(label, Position.Here.Offset(0, 2, 0));
label.Text = $"Score: {score}";              // 실행 중 값이 글자에 들어감 (1.20.2+)

new Block : OakStairs stairs;
stairs.Facing = Facing.East;
var model = new BlockDisplay(stairs) { Scale = 0.5f, Brightness = 15 };
m.SpawnEntityObject(model, Position.Here);
model.RotationY = 90f;                       // 도 단위
model.Scale = 2f;
model.Animate(20);                           // 위의 두 변경이 20틱 동안 애니메이션됨

var gem = new ItemDisplay("diamond") { Mode = ItemDisplayMode.Ground };
```

생성자 인자는 내용(`Text`, `Block`, `Item`)을, `{ … }` 초기화는 다른 속성을 정합니다. 둘 다 다른 소환 전 설정처럼 소환 직후에 적용됩니다.

**모든 디스플레이**

| 속성 | 타입 | NBT | |
|---|---|---|---|
| `Billboard` | `Billboard` (`Fixed`, `Vertical`, `Horizontal`, `Center`) | `billboard` | 플레이어 쪽으로 회전 |
| `Scale` / `ScaleX`, `ScaleY`, `ScaleZ` | `Milli` | `transformation.scale` | 균일 / 축별 |
| `OffsetX`, `OffsetY`, `OffsetZ` | `Milli` | `transformation.translation` | 모델 위치 이동 (블록 단위) |
| `RotationY`, `RotationX` | `Milli` (도, 쓰기 전용) | `transformation.left_rotation` / `right_rotation` | Y축(위에서 볼 때 반시계), 그다음 X축 회전 |
| `Brightness` | `int` 0–15 | `brightness` | 고정 밝기 (블록·하늘 빛) |
| `GlowColor` | `int` (RGB) | `glow_color_override` | `Glowing = true`일 때 테두리 색 |
| `ViewRange`, `ShadowRadius`, `ShadowStrength`, `Width`, `Height` | `Milli` | 같은 이름 | |
| `InterpolationDuration`, `InterpolationDelay` | `int` 틱 | `interpolation_duration`, `start_interpolation` | |
| `TeleportDuration` | `int` 틱 | `teleport_duration` | 부드러운 순간이동 (1.20.2+) |

`Animate(int ticks)`는 이번 틱에 바꾼 변환(`Scale`, `Offset…`, `Rotation…`)을 `ticks`틱 동안 애니메이션합니다.

**TextDisplay**: `Text`(문자열, 쓰기 전용), `LineWidth`(`int`), `Background`(`int` ARGB, 예: `0x40000000`), `TextOpacity`(`int` 0–255), `Shadow`, `SeeThrough`, `DefaultBackground`(`bool`), `Alignment`(`TextAlignment.Center/Left/Right`).
**BlockDisplay**: `Block`([블록 오브젝트](#blocklib), 쓰기 전용. 생성자는 `"oak_stairs[facing=east]"` 같은 ID 문자열도 받음).
**ItemDisplay**: `Item`(아이템 ID, 쓰기 전용. 1.20.5+에서는 /give처럼 컴포넌트를 붙일 수 있음(`item_model`은 1.21.2+, 낮은 대상은 컴파일 오류), 예: `"paper[item_model=\"mypack:dot\"]"`로 리소스팩 모델 표시), `Mode`(`ItemDisplayMode`: `None`, `Head`, `Gui`, `Ground`, `Fixed`, `ThirdPersonLeftHand`, …).

- **실행 중 텍스트:** 텍스트 디스플레이는 점수 컴포넌트를 계산하지 않으므로, `$"…{x}…"`를 현재 값을 글자에 직접 넣는 함수 매크로로 바꿉니다 (숫자 형식은 `m.Console.WriteLine`과 같음). 1.20.2+가 필요하고, 상수 텍스트는 모든 버전에서 됩니다. 대입한 시점의 값이 표시되니, 갱신하려면 다시 대입하세요.
- **실행 중 회전값**(`model.RotationY = angle;`)도 매크로를 씁니다 (1.20.2+). 다른 속성은 모든 버전에서 실행 중 값을 쓸 수 있습니다.
- **버전:** 텍스트는 JSON(≤1.21.4) / SNBT(1.21.5+), 아이템은 `Count`(≤1.20.4) / `count`, 블록 상태는 `{Name, Properties}`(≤26.2) / `{id, properties}`(26.3+)로 버전마다 알맞게 씁니다.
- 숫자 속성은 읽을 수도 있습니다 (`model.ScaleX`, `label.LineWidth` 등). `Text`, `Block`, `Item`, 회전은 쓰기 전용입니다.
**디스플레이를 상속하는 엔티티 클래스:** `[Entity]` 클래스가 `ItemDisplay`, `TextDisplay`, `BlockDisplay`를 상속할 수 있어서, 엔티티별 `[Score]` 필드와 디스플레이 속성을 한 클래스에 둘 수 있습니다. 엔티티 종류는 부모 클래스에서 정해지고 태그는 `Tag`로 줍니다.

```csharp
[Entity(Tag = "my.inter")]
public partial class Inter : ItemDisplay
{
    [Score] public int Kind;
    public void Open() { this.Item = "paper[item_model=\"mypack:ring\"]"; this.Scale = 1.15f; this.Animate(6); }
}
var o = Entities.Spawn<Inter>(Position.Here);   // 다른 [Entity] 클래스처럼 참조
o.Kind = 2;  o.Billboard = Billboard.Center;  o.Open();
```

이 클래스는 월드의 엔티티를 가리키는 참조입니다(`new ItemDisplay(...)`처럼 한 번 쓰는 오브젝트가 아닙니다). 메서드 안에서는 `this.`를 붙여 속성을 씁니다. `item_model`은 1.21.2+이고 낮은 대상은 컴파일 오류입니다.


---

## BlockLib

마인크래프트의 모든 블록에 대해 게임 데이터로부터 생성된 전용 클래스가 있고, **블록 상태가 타입이 있는 속성으로 들어 있습니다.**

```csharp
use BlockLib;

new Block : OakStairs stairs;                // = OakStairs stairs = new OakStairs();
stairs.Facing = Facing.East;                 // 열거형
stairs.Half = Half.Top;
stairs.Waterlogged = false;                  // bool
m.SetBlockObject(stairs, origin);

Wheat crop = new Wheat { Age = 7 };          // 객체 이니셜라이저, int 상태
var lamp = new RedstoneLamp { Lit = true };

Block glass = new Block("minecraft:glass");  // ID 문자열로 만드는 일반 블록
m.FillBlockObject(glass, origin, origin.Offset(2, 0, 2));
if (m.IsBlockObject(stairs, origin)) { ... }
```

| 메서드 | 설명 |
|---|---|
| `m.SetBlockObject(Block b, Position pos)` | 상태를 포함해 블록 설치 |
| `m.FillBlockObject(Block b, Position from, Position to)` | 영역 채우기 |
| `m.IsBlockObject(Block b, Position pos)` | `pos`에 이 블록(이 상태)이 있는지 확인 |

- **클래스 이름:** ID를 PascalCase로 바꾼 이름입니다 (`oak_stairs` → `OakStairs`, `redstone_lamp` → `RedstoneLamp`).
- **상태:** 타입은 `bool`, `int`, 또는 상태 이름을 딴 열거형(`Facing`, `Half`, `Shape`, `Axis`, …)입니다. 블록에 없는 상태는 C# 타입 오류입니다. 잘못된 값이나 대상 버전에 없는 상태는 MC# 오류입니다.
- **컴파일 타임 값:** 블록 객체는 명령어 안에 그대로 컴파일되므로, 상태는 상수여야 합니다.
- **버전 검사:** 일부 대상 버전에만 있는 블록(예: `PaleOakLog`, 1.21.4+)은 해당 버전을 표시한 오류를 냅니다. `#if`를 쓰세요.

### 영역: `Region`과 `Clipboard`

```csharp
var r = new Region(new Position(0, 64, 0), new Position(3, 66, 1));
r.Fill("minecraft:stone");
r.Replace("minecraft:stone", "minecraft:dirt");
r.Clone(new Position(10, 64, 0));            // 복사 (masked: true면 공기는 건너뜀)
r.Move(new Position(40, 64, 0));             // 이동, 원래 영역은 공기가 됨
r.Stack(Direction.Up, 3);                    // 위로 3개 쌓기 (간격 = 영역 크기)
r.Stack(0, 0, 5, 2);                         // z 방향으로 5블록 간격, 2개
Clipboard snap = r.Copy(new Position(100, 0, 100));   // 비어 있는 버퍼 영역에 지금 상태를 저장
Clipboard cut = r.Cut(new Position(100, 0, 100));     // 버퍼로 옮기기 (잘라내기)
snap.Paste(new Position(30, 64, 0));
bool same = r.Matches(new Position(10, 64, 0));        // execute if blocks
```

- 모서리와 목적지는 같은 위치 기준(`p`, `p.Offset(…)`)이거나 절대 좌표여야 하고, 좌표는 상수여야 합니다. 모든 메서드는 성공 여부를 돌려줍니다.
- 버퍼 없는 `r.Copy()`는 **붙여 넣는 시점의** 영역을 붙여 넣습니다. 버퍼를 주면 복사한 시점의 블록을 붙여 넣습니다. 마인크래프트에는 월드 말고는 블록을 기억할 곳이 없으므로, 스냅샷에는 (로드된 청크 안의) 빈 영역이 필요합니다.
- `Stack(Direction, n)`과 버퍼는 컴파일 타임에 영역 크기를 알아야 합니다: 두 모서리가 모두 상대(`~`) 좌표이거나 모두 절대 좌표.
- 마인크래프트는 `clone` / `fill` 한 번에 32768블록까지만 허용합니다.

---

## PlayerLib

```csharp
use PlayerLib;
```

### 플레이어 선택

| 표현식 | 셀렉터 |
|---|---|
| `Player.All` | `@a` |
| `Player.Self` | `@s` (코드를 실행하는 플레이어, 예: 버튼 콜백 안) |
| `Player.Nearest` | `@p` |
| `Player.Random` | `@r` |
| `Player.Named("Steve")` | `@a[name=Steve]` |
| `Player.WithTag("vip")` | `@a[tag=vip]` |

`Player` 값은 변수에 담거나 메서드에 넘길 수 있습니다 (`void Reward(Player p)`).

### 속성

| 속성 | 타입 | 읽기 | 쓰기 |
|---|---|:-:|:-:|
| `Count` | `int` | ✅ | |
| `Exists` | `bool` | ✅ | |
| `Health` | `Milli` | ✅ | |
| `Food` | `int` | ✅ | |
| `Level` | `int` | ✅ | ✅ |
| `SelectedSlot` | `int` | ✅ | |
| `GameMode` | `GameMode` | | ✅ |
| `Position` | `Position` | ✅ | |

값을 읽는 속성은 조건에 맞는 첫 번째 플레이어의 값을 사용합니다.

### 메서드

| 메서드 | 설명 |
|---|---|
| `SendMessage(text)`, `ActionBar(text)`, `Title(title, subtitle?)` | 메시지 (보간 문자열, `Button`, `Text` 사용 가능). 자막 없이 부르면 앞서 설정된 자막도 지웁니다 |
| `PlaySound(id, volume, pitch)` | 플레이어 위치에서 소리 재생 |
| `Teleport(pos)`, `Kill()`, `SetSpawn(pos)` | |
| `AddTag(tag)`, `RemoveTag(tag)`, `HasTag(tag)` | |
| `AddLevels(n)`, `AddXp(n)` | |
| `Effect(id, seconds, amplifier = 0, hideParticles = false)`, `ClearEffect(id)`, `ClearEffects()` | |
| `Run(Method)` | **각 플레이어로서** `Method`를 한 번씩 실행 (`void Method()` 또는 `void Method(Player p)`) |

### 인벤토리

칸 번호: **0–8 핫바, 9–35 주 인벤토리**, 그리고 `Slot.Head`, `Slot.Chest`, `Slot.Legs`, `Slot.Feet`, `Slot.Offhand`, `Slot.Mainhand`(플레이어가 지금 고른 핫바 칸).

| 메서드 | 설명 |
|---|---|
| `Give(item, count = 1)` | 아이템 지급 |
| `ClearInventory()` / `ClearItem(item, count = -1)` | 전부 비우기 / 특정 아이템만 제거 |
| `CountItem(item)` → `int`, `HasItem(item)` → `bool` | 아이템 개수 세기 / 보유 확인 |
| `SetSlot(slot, item, count = 1)` | **특정 칸에 아이템 넣기** |
| `ClearSlot(slot)` | 칸 비우기 |
| `GetSlotCount(slot)` → `int` | 칸의 아이템 개수 |
| `IsSlot(slot, item)` → `bool`, `IsSlotEmpty(slot)` → `bool` | 칸 확인 |
| `CopySlot(from, to)`, `MoveSlot(from, to)`, `SwapSlots(a, b)` | 칸 복사 / 이동 / **맞바꾸기** |

```csharp
Player p = Player.All;
p.SetSlot(0, "minecraft:diamond_sword");
p.SetSlot(Slot.Head, "minecraft:iron_helmet");
p.SwapSlots(0, 8);
if (p.IsSlotEmpty(Slot.Offhand)) p.SetSlot(Slot.Offhand, "shield");
```

- **실행 중 값:** 개수, 초, 레벨, `SetSlot`/`ClearSlot`의 칸 번호(0–35)는 1.20.2 이상에서 실행 중 값도 쓸 수 있습니다 (매크로).
- **버전별 명령어:** 칸 검사는 1.20.5 이상에서는 `execute if items`, 이전 버전에서는 NBT를 사용합니다. 컴파일러가 자동으로 고릅니다.

---

## TuiLib

`tellraw` JSON을 직접 쓰지 않고 채팅 UI를 만듭니다.

```csharp
use PlayerLib;
use TuiLib;

static int votes = 0;

public static void Main() {
    Button yes = new Button("[예]", OnYes) { Color = Color.Green, Hover = "찬성" };
    Button no = new Button("[아니오]", OnNo) { Color = Color.Red };
    Tui.Menu(Player.All, new Text("MC#이 마음에 드나요?") { Bold = true, Color = Color.Gold }, yes, no);
}

public static void OnYes(Player p) {        // 클릭한 플레이어로서 실행됩니다
    votes++;
    p.SendMessage($"감사합니다! 득표 = {votes}");
}

public static void OnNo() {
    Player.Self.ActionBar("다음에 다시 물어볼게요");
}
```

| API | 설명 |
|---|---|
| `new Button(label, Method)` | 클릭할 수 있는 버튼. `Method`는 `void M()` 또는 `void M(Player clicker)` |
| `new Text(content)` | 스타일 텍스트 |
| `.Color`, `.Bold`, `.Italic`, `.Underlined`, `.Hover` | 스타일 (객체 이니셜라이저 또는 대입) |
| `Tui.Print(parts...)` / `Tui.PrintTo(player, parts...)` | 문자열·값·버튼·텍스트로 이루어진 채팅 한 줄 |
| `Tui.Menu(player, title, buttons...)` | 제목 줄 + 버튼 한 줄 |
| `Tui.Title(player, title, subtitle?)`, `Tui.ActionBar(player, text)` | 타이틀 / 액션바. 자막 없이 부르면 앞서 설정된 자막도 지웁니다 |
| `Tui.Clear(player)` | 채팅 지우기 |

동작 방식:
- **클릭:** 버튼은 `/trigger`(objective `mcs.<ns>.btn`)를 사용하므로 **OP 권한이 없는 플레이어도 클릭할 수 있습니다.** 틱 함수가 클릭을 감지해 지정한 메서드를 호출합니다.
- **버전별 컴포넌트:** 텍스트 컴포넌트 형식은 버전마다 다르지만(1.21.5 이상에서 `clickEvent` → `click_event`) 컴파일러가 알맞은 형식으로 출력합니다.

---

## MathLib

```csharp
use MathLib;

Q16 a = 30 * Math.Deg2Rad;
Q16 s = Math.Sin(a);          // 0.5
Milli  c = Math.Cos(1.0f);       // Milli 오버로드 → Milli 결과
```

| 멤버 | 설명 |
|---|---|
| `Math.Sin(x)`, `Math.Cos(x)`, `Math.Tan(x)` | 라디안 단위. `Q16`, `Milli` 오버로드 |
| `Math.PI`, `Math.Tau`, `Math.Deg2Rad`, `Math.Rad2Deg` | 상수 (컴파일 타임에 계산) |
| `Math.FloorDiv(a, b)`, `Math.FloorMod(a, b)` | `int` 내림 나눗셈 / 제수 부호를 따르는 나머지. 각각 스코어보드 명령어 하나 (기본 `/`, `%` 연산자와 같지만 나눗셈 설정의 영향을 받지 않습니다 — [언어 가이드](language.md#나눗셈과-나머지) 참고) |

동작 방식:
- **수 형식:** `Q16`은 Q15.16 고정소수점입니다 (스코어 = 값 × 65536, 정밀도 1/65536, 범위 약 ±32768). `Milli`은 그대로 ×1000입니다. 섞어 쓰면 자동 변환되고, `Q16` → `Milli` 대입은 C#처럼 캐스트가 필요합니다.
- **테일러 급수가 아닌 룩업 테이블:** 각도를 2π로 나눈 나머지로 줄인 뒤 1024등분 원 위의 위치로 바꾸고, 257칸짜리 1/4 주기 사인 테이블(나머지 사분면은 대칭)에서 찾은 다음 이웃 칸 사이를 선형 보간합니다. 테이블은 `execute if score … matches` 함수의 이진 트리라서 모든 버전에서 동작합니다 (매크로 불필요). 전체 범위에서 오차는 약 2/65536 이내입니다.
- **26.3+ (`/compute`):** 아래 연산들이 숫자 제공자(number provider) 식을 계산하는 명령 하나로 바뀝니다. `Q16 *`(약 5배 빠름), `Q16 /`(나누는 수가 128.0 미만이면 약 11배, 더 크면 기존 긴 나눗셈), `int` `/`·`%`(약 2.7배), `Sin`/`Cos`/`Tan`(약 13배). `*`, `/`, `%` 결과는 이전 버전과 비트 단위로 같습니다. 삼각함수는 게임 내장 65536칸 사인 표에 1차 보정을 더해 조금 더 정확하고(최대 오차 약 1.8/65536 → 1.6/65536), 그래서 마지막 자리가 이전 버전과 다를 수 있습니다. 차이 하나: 결과가 범위(±32768)를 넘는 `Q16` 곱셈은 26.3에서 순환값 대신 0이 됩니다.
- `Cos(x)`는 같은 테이블을 1/4 바퀴 민 것이고, `Tan(x)`는 Q15.16 나눗셈으로 구한 `Sin/Cos`이며 ±π/2 근처에서는 ±32767.99로 포화됩니다.
- 인자가 상수면 컴파일 타임에 계산합니다.
- `Q16 * Q16`, `Q16 / Q16`은 32비트를 넘는 중간값이 필요해서 공용 헬퍼(`<ns>:__math/dmul`, `__math/ddiv`)를 호출합니다. 곱셈은 피연산자를 16비트씩 나눠 계산하고, 나눗셈은 16단계 긴 나눗셈을 합니다. 곱셈은 내림, 나눗셈은 C#처럼 0 방향 버림이며 둘 다 정확합니다. 결과가 범위를 넘는 나눗셈은 ±2147483647/65536으로 포화됩니다. 정수 상수로 곱하거나 나누면 스코어보드 연산 한 번으로 끝납니다.
- 헬퍼와 테이블은 실제로 쓸 때만 생성됩니다.

## CoordLib

구면좌표와, `Milli`보다 넓은 범위를 스코어에 저장하는 좌표입니다.

```csharp
use CoordLib;
use PlayerLib;

static Position32 home = new Position32(29999999.125, 64, -5.5);        // int32 블록 + 1/1000
static Position64 star = new Position64(9000000000000L, 0, -40L);       // int64 블록 + 1/1000

[OnRightClick("carrot_on_a_stick")] static void Use(Player p) {
    var here = Position32.Of(p.Position);                 // 월드에서 읽기 (월드 어디서나 정확)
    Spherical s = here.SphericalTo(home);                 // 거리와 방향
    m.Console.WriteLine($"{here} → {home}: {s.Radius} blocks, yaw {s.Yaw}, pitch {s.Pitch}");

    here.Add(new Spherical(5, s.Yaw, 0));                 // home 쪽으로 5칸
    m.SetBlock("glowstone", here.ToPosition());
    m.SetBlock("stone", p.Position.OffsetSpherical(3, 90, -45));   // 계산 없이 명령에서 바로
}
```

### 구면좌표

각도는 **도(degree)** 단위이고 마인크래프트의 각도 그대로입니다: yaw 0 = 남쪽(+z), 90 = 서쪽, 180 = 북쪽, −90 = 동쪽. pitch −90 = 위, 90 = 아래.

| 멤버 | |
|---|---|
| `position.OffsetSpherical(radius, yaw, pitch)` / `(spherical)` | 그 방향으로 그만큼 떨어진 지점(`Position`). 게임이 직접 계산하므로(`rotated … positioned ^ ^ ^r`) 가장 쌉니다. 상수는 모든 버전, 실행 중 값은 1.20.2+. 그 위치에서 실행하는 코드(`Exec.At`)의 회전도 그 방향이 됩니다 |
| `new Spherical(radius, yaw, pitch)` | 필드 `Radius`(`Milli`), `Yaw`, `Pitch`(`Q16`) |
| `Spherical.FromPolar(radius, theta, phi)`, `Theta()`, `Phi()` | 수학식 각도: θ는 바로 위(+y)에서 잰 각, φ는 y축 둘레로 +x에서 +z 쪽으로 잰 각 (yaw = φ − 90, pitch = θ − 90) |
| `spherical.ToVec3()`, `vec3.ToSpherical()`, `vec3.Length()` | 스코어로 하는 변환, 모든 버전 |

- `ToSpherical`(CORDIC): 각도 오차 0.0001° 이내, 반지름 오차는 약 5만 칸까지 0.001 이내, 100만 칸까지 0.02 이내입니다. 반지름이 2147483.647을 넘으면 2147483.647이 됩니다.
- `ToVec3`(MathLib의 사인 표): 오차는 반지름의 약 0.003 % 이내입니다 (1000칸에서 0.03칸).
- 비용: `ToSpherical` 한 번에 명령 수백 개가 실행됩니다. 많은 엔티티에 매 틱 쓰지 마세요.

### Position32, Position64

축마다 `Coord32`(`Whole`: int32) 또는 `Coord64`(`Hi`, `Lo`: int64)에 `Frac`(0 ~ 0.999)을 더한 값입니다. `Frac`은 **항상 더합니다**: −0.25는 −1 + 0.75입니다.

| | 범위 | 용도 |
|---|---|---|
| `Milli` × 3 | ±2,147,483.647 | `Vec3`, 변위 |
| `Position32` | ±2,147,483,648 | 마인크래프트 월드 안의 모든 위치 (±30,000,000) |
| `Position64` | ±9.2 × 10¹⁸ | 월드보다 큰 공간 |

| 멤버 | |
|---|---|
| `new Position32(x, y, z)`, `new Position64(x, y, z)` | 상수는 소수와 `long`까지 정확합니다. 실행 중 값은 `int`, `Milli`, `Q16` (실행 중 `long`은 MC#에서 32비트입니다) |
| `Position32.Of(position)`, `Position64.Of(position)` | 아무 `Position`이나 1/1000로 반올림해 읽습니다. 청크가 로드돼 있어야 하고, 아니면 결과가 0입니다 |
| `ToPosition()` | 명령에 쓸 위치 (1.20.2+). int 범위를 넘는 `Position64`는 명령이 실패할 뿐, 엉뚱한 곳으로 순환하지 않습니다 |
| `ToBlock()` | 그 블록의 정수 절대 좌표 (1.20.2+). `FillBlock`의 두 모서리에도 쓸 수 있습니다 |
| `Add(x, y, z)`, `Add(vec3)`, `Add(spherical)` | 이 위치를 옮깁니다. `Position64`는 다른 `Position64`와의 `Add` / `Sub`도 있습니다. 매개변수에 들어가지 않는 상수는 컴파일 오류이니, 먼 거리는 `p.X.Add(new Coord64(5000000000L))`처럼 더하세요 |
| `a.Minus(b)`, `a.DistanceTo(b)`, `a.SphericalTo(b)`, `a.Same(b)` | `Minus`는 b에서 a로 가는 `Vec3`입니다. 한 축의 차이가 `Milli` 범위를 넘으면 ±2147483.647이 됩니다 |
| `p.X.Add`, `Sub`, `Minus`, `CompareTo`, `ToText()` | 축 하나. 출력(`{p}`, `ToText`)은 1.20.2+ |

더 큰 공간의 일부를 월드에 보여 주려면 원점을 두고 그 기준으로 배치합니다: `var d = star.Minus(origin); Position32 p = …; p.Add(d);`

`new Position(x, y, z)`에도 이제 ±2147483을 넘는 상수와 실행 중 `int`를 쓸 수 있습니다. 실행 중 `Milli` 값만 그 범위로 제한됩니다. `Position` 변수는 대입한 순간의 좌표를 유지합니다.

## ItemLib

```csharp
use ItemLib;
use PlayerLib;

static Item wand = new Item("carrot_on_a_stick") { Name = "Magic Wand", Lore = "Right-click me\nfor sparks", Glint = true };

[OnFirstJoin] static void Kit(Player p) { m.GiveObject(wand.Clone(), p); }   // 플레이어마다 복사본 지급
[OnRightClickObject(nameof(wand))] static void Zap(Player p) { p.SendMessage("Zap!"); }
```

| 멤버 | 설명 |
|---|---|
| `new Item(id)` | 아이템 오브젝트. 속성(컴파일 타임 상수): `Name`, `Lore`(`\n` = 줄바꿈), `Unbreakable`, `Glint` |
| `m.GiveObject(item, players, count = 1)` | `/give` — 오브젝트를 **소비**합니다 ([오브젝트](language.md#오브젝트-한-번만-사용) 참고) |
| `item.Clone()` | 내용과 **정체성(id)이 같은** 새 오브젝트 |
| `item.Dispose()` | 오브젝트 폐기 |
| `[OnRightClickObject(nameof(field))]` | 이벤트: 이 아이템(또는 그 복사본)을 들고 우클릭 |

- **정체성:** 아이템 오브젝트마다 custom data `mcs_obj:"<ns>:<필드>"`가 들어갑니다. 복사본도 같은 값이라 `[OnRightClickObject]`는 모든 복사본에 반응합니다.
- **버전:** 1.20.1–1.20.4는 NBT(`{display:{Name:…}}`), 1.20.5+는 아이템 컴포넌트, 1.21.5+는 텍스트 컴포넌트를 SNBT로 씁니다. 감지는 1.20.5 이전 `nbt={SelectedItem:…}`, 이후 `execute if items`입니다.
- **`carrot_on_a_stick` / `warped_fungus_on_a_stick` 우클릭**은 모든 버전에서 됩니다 (사용 통계). 사용된 아이템은 게임처럼, 주 손이 그 아이템 종류면 주 손, 아니면 보조 손입니다.
- **다른 아이템 우클릭**은 **1.20.5+**가 필요합니다 (빌드 범위에 이전 버전이 있으면 컴파일 에러 — `--mc 1.20.5-…`로 빌드). 아이템에 끝나지 않는 사용 동작(1.20.5–1.21.1은 `food` 컴포넌트, 1.21.2+는 소리 없는 `consumable`)을 붙이고, `using_item` 발전과제로 핸들러를 실행합니다. 버튼을 누르고 있으면 한 번으로 셉니다. 한계: 1.20.5–1.21.1에서는 누르는 동안 먹는 동작과 소리가 납니다. 자체 우클릭 동작이 있는 아이템(활, 방패, 스폰 알 등)은 그 동작이 우선이고, 블록 아이템은 블록을 겨누면 설치됩니다.

```csharp
// @mc 1.20.5-26.4.1
static Item staff = new Item("stick") { Name = "Staff" };
[OnRightClickObject(nameof(staff))] static void Cast(Player p) { p.SendMessage("Cast!"); }
```
- 정적 아이템은 load마다 새로 만들어집니다 (`m.GiveObject(wand, …)`는 load당 한 번). 지역 아이템은 선언문이 실행될 때마다 만들어집니다.

---

## GuiLib

```csharp
use GuiLib;
use PlayerLib;

static Board stats = new Board("stats", "Stats");      // objective <ns>.board.stats
static BossBar timer = new BossBar("timer", "Time");   // 보스바 <ns>:timer

public static void Main()
{
    stats.Set("Kills", 0);
    stats.Show();                                       // 사이드바
    Gui.SetDisplay(DisplaySlot.BelowName, "my.objective");

    timer.Max = 60;
    timer.Color = BarColor.Red;
    timer.Show(Player.All);
    for (int t = 60; t > 0; t--)
    {
        timer.Value = t;
        timer.Title = $"Time: {t}";
        Wait(20);
    }
    timer.Hide();
}
```

### `Gui`

| 메서드 | 명령어 |
|---|---|
| `Gui.SetDisplay(DisplaySlot slot, string objective)` | `scoreboard objectives setdisplay <slot> <objective>` (아무 objective나 가능. 예: `[Score]` 필드의 `<ns>.<필드>`) |
| `Gui.SetDisplay(DisplaySlot slot, Board board)` | 보드를 슬롯에 표시 |
| `Gui.ClearDisplay(DisplaySlot slot)` | 슬롯 비우기 |

`DisplaySlot`: `Sidebar`, `List`(탭 목록), `BelowName`(1.20.1에서는 `belowName`, 1.20.2 이상에서는 `below_name`으로 출력).

### `Board`

자체 dummy objective `<ns>.board.<id>`를 가진 스코어보드 표시판이며 load 시 생성됩니다. id가 같으면 같은 보드이므로 어느 메서드에서든 `new Board("stats")`로 같은 보드를 가리킵니다. `static` 필드로 둬도 됩니다.

| 멤버 | 설명 |
|---|---|
| `new Board(id, title = id)` | `id`: 소문자, 숫자, `_ . -`. `title`: 문자열 상수 |
| `Title = "..."` | 표시 이름 변경 |
| `Show(slot = Sidebar)` / `Hide(slot = Sidebar)` | 슬롯에 표시 / 슬롯 비우기 |
| `Set(string line, int value)` | 사이드바 줄 설정 (공백 없는 가짜 플레이어 이름). 값은 런타임 값도 가능 |
| `Set(Player players, int value)` | 플레이어 점수 설정 (`List` / `BelowName`에 표시되는 값) |
| `Get(string line)` | 줄의 값 읽기 |
| `Remove(string line)` / `Clear()` | 줄 하나 / 모든 줄 삭제 |

### `BossBar`

보스바 `<ns>:<id>`이며 load 시 생성됩니다 (제목은 load마다 갱신). id가 같으면 같은 보스바입니다.

| 멤버 | 설명 |
|---|---|
| `new BossBar(id, title = id)` | `title`: 문자열 상수 |
| `Value`, `Max` | 읽기/쓰기. 런타임 값은 `execute store result bossbar`로 기록 |
| `Title = ...` | 텍스트. 보간 값(`$"Time: {t}"`)은 설정하는 시점의 값으로 채워짐 |
| `Color = BarColor.Red` | `Blue Green Pink Purple Red White Yellow` |
| `Style = BarStyle.Notched10` | `Progress Notched6 Notched10 Notched12 Notched20` |
| `Visible = ...` | 상수 또는 런타임 `bool` |
| `Show(Player players)` / `Hide()` | 보이는 플레이어 지정 / 모두에게서 숨김 |
| `Remove()` | 보스바 삭제 (다음 `/reload`에서 다시 생성) |

---

## WorldLib

```csharp
use WorldLib;

int t = World.Time();                 // 하루 중 시간 0–23999 (Day(), GameTime()도 있음)
World.SetTime(6000); World.AddTime(100);
World.Weather = Weather.Rain;          // Clear / Rain / Thunder
World.SetWeather(Weather.Clear, 600);  // 600초 동안
World.Difficulty = Difficulty.Hard;
World.GameRule("keepInventory", true);
World.SetBorder(500, 30); World.SetBorderCenter(0, 0);
World.Run(Dimension.Nether, () => m.Console.WriteLine("nether"));   // execute in minecraft:the_nether
if (World.IsIn(Dimension.End)) { … }
var p = new Position(0, 64, 0).In(Dimension.Nether);                 // 다른 차원의 위치
```

`Dimension`: `Overworld`, `Nether`, `End`. 버전마다 다른 명령어(26.1+의 `time query`, 1.21.11+의 월드 보더 시간 단위, 게임 규칙 이름)는 컴파일러가 맞춥니다. `GameRule`은 옛 이름(`keepInventory`)이나 새 이름(`keep_inventory`)을 받아 버전마다 맞는 이름을 씁니다. 1.21.11의 이름 변경(`doDaylightCycle` ↔ `advance_time`, 값이 뒤집힌 `disableRaids` ↔ `raids`)도 포함합니다.

---

## ParticleLib

```csharp
use ParticleLib;

Particle.Spawn("flame", pos, 5);                          // count, speed = 0, force = false
Particle.Spawn("end_rod", pos, 0.5, 0.5, 0.5, 20, 0.1);   // 퍼짐 dx dy dz, count, speed
Particle.Dust(0xFF8000, pos, 1.5f);                       // 색 먼지 (버전별 문법)
Particle.Line("crit", from, to, 0.25);                    // 선을 따라 찍기
Particle.Circle("happy_villager", pos, 2, 16);            // 반지름, 점 개수
```

`Line`과 `Circle`은 컴파일 타임에 계산되므로(점 하나당 명령어 하나, 최대 512개) 위치 좌표가 상수여야 합니다.

---

## SoundLib

```csharp
use SoundLib;

Sound.Play("entity.experience_orb.pickup", pos, 1, 2);          // volume, pitch, source = Master
Sound.PlayTo(Player.All, "block.note_block.bell", 0.5f, 1, SoundSource.Record);
Sound.PlayTo(p, "block.note_block.bit", 1, pitch);               // 실행 중 값인 음량과 음높이: 1.20.2+
Sound.Stop(Player.All);                                          // 또는 Stop(players, "sound.id")
```

| 호출 | 어디서 재생 | 누가 듣나 |
|---|---|---|
| `Play(id, pos, …)` | `pos` | `pos` 근처의 모든 플레이어 |
| `PlayTo(players, id, …)` | 각 플레이어 자신의 위치 (`execute as <players> at @s run playsound … @s ~ ~ ~`) | 그 플레이어만 |
| `Stop(players[, id])` | — | 모든 소리 범주에서 정지 |

`SoundSource`: `Master`, `Music`, `Record`, `Weather`, `Block`, `Hostile`, `Neutral`, `Player`, `Ambient`, `Voice`. 모든 매개변수와 기본값은 [API 레퍼런스](../api.md#soundlib)에 있습니다.

---

## NbtLib

```csharp
use NbtLib;

Storage.Set("cfg.level", 3);                  // <ns>:data cfg.level
Storage.Set("cfg.name", name);                // NString / string
Storage.SetNbt("cfg.list", "[1,2,3]");        // 아무 SNBT
int lv = Storage.Get<int>("cfg.level");
NString n = Storage.Get<NString>("cfg.name");
bool has = Storage.Has("cfg.level");
int len = Storage.Count("cfg.list");          // 리스트 크기 / 문자열 길이
Storage.Append("log", 5); Storage.Prepend("log", 1);        // 리스트. 없으면 만듭니다. SNBT는 AppendNbt, PrependNbt
Storage.Set($"b.k{x}", 7);                    // 경로와 SNBT에 실행 중 값을 넣을 수 있습니다 (1.20.2+)
Storage.Copy("cfg", "cfg", toStorage: "other:data");  // 다른 storage로
Storage.Copy("cfg", "backup"); Storage.Remove("cfg.level"); Storage.Merge("{a:1}");
Storage.Get<int>("score", storage: "other:data");    // 아무 storage id

Nbt.Set(e, "CustomName", "Boss");             // 엔티티: Entity 또는 엔티티 참조
int air = Nbt.Get<int>(e, "Air");
Nbt.Merge(new Position(1, 64, 2), "{Lock:\"key\"}");  // 블록 엔티티: Position
Nbt.Save(e, "Inventory", "saved.inv");        // NBT를 storage로 복사
Nbt.Load(e, "data.saved", "saved.inv");       // storage에서 엔티티나 블록 엔티티로 복사
Nbt.Copy(a, "data.x", b, "data.y");           // 엔티티나 블록 a에서 b로 복사
```

`T`는 `int`, `bool`, `Milli`, `Q16`, `NString`입니다. 숫자는 `data get … <배율>`로 읽으므로 그 타입의 정밀도에서 내림됩니다. 플레이어의 NBT는 읽을 수만 있습니다(마인크래프트 제한). storage id는 항상 상수여야 합니다.

---

## TeamLib

```csharp
use TeamLib;

static Team red = new Team("red", "Red Team") { Color = Color.Red, FriendlyFire = false };
static Objective kills = new Objective("kills", "playerKillCount", "Kills");

red.Join(Player.Self);  red.Leave(Player.Self);
if (red.Has(Player.Self)) { … }
int n = red.Count;  red.Players.SendMessage("go!");
kills[Player.Self] += 1;       // 아무 점수: 엔티티, 플레이어, 가짜 이름("#total")
kills.Add("#total", 5);  kills.Reset("#total");
kills.Show();                  // 사이드바
```

- 팀과 objective는 주어진 이름 그대로 load 때 만들어집니다. `Team` 속성: `Color`(TuiLib `Color`), `FriendlyFire`, `SeeFriendlyInvisibles`, `Prefix`, `Suffix`, `DisplayName`, `NameTags`, `DeathMessages`(`Visibility`), `Collision`.
- **실행 중에 정해지는 이름**(1.20.2+): `Scores.Create($"kills_{map}")`로 만들고 `Scores.Get` / `Set` / `Add` / `Has($"kills_{map}", 대상)`으로 씁니다. 이렇게 만든 objective는 팩을 제거해도 지워지지 않습니다.
- `kills[…]`를 읽을 때는 대상이 하나여야 합니다. `Player.All` 같은 선택자로 쓰면 해당하는 점수가 모두 바뀝니다.

---

## RenderLib

후처리 효과 (26.3+): `[PostEffect]` 메서드가 프로젝트 리소스팩의 `assets/<ns>/post_effect/<id>.json`이 되고, `PostEffects.Add(players, effect)` / `Remove` / `Clear`는 `/posteffect`가 됩니다. [리소스팩과 후처리 효과](resourcepack.md) 참고.

```csharp
[PostEffect] static void Tint(PostEffectBuilder fx) {
    fx.Pass("minecraft:post/blit").In("In", "minecraft:main").Uniforms("BlitConfig").Vec4("ColorModulate", 1, 0.6, 0.6, 1);
}
PostEffects.Add(Player.All, Tint);
```

## FontLib

GIF를 텍스트로 씁니다. 글자가 나오는 곳이면 어디서나 재생되고, 재생은 클라이언트가 하므로 프레임마다 실행되는 명령이 없습니다. **Minecraft 26.3 이상**과 프로젝트의 [리소스팩](resourcepack.md#애니메이션-폰트)이 필요하고, 플레이어도 그 리소스팩을 적용해야 합니다.

```csharp
use FontLib;
use PlayerLib;
use TuiLib;
use DisplayLib;
use EntityLib;

Text tux = AnimatedFont.Load("tux.gif", height: 64);     // 이 소스 파일 기준 경로
Player.All.SendMessage(tux);                             // 채팅
Player.All.ActionBar(tux);                               // 액션바, 타이틀, BossBar.Title: 줄 가운데에 맞춤
var d = new TextDisplay(AnimatedFont.Load("tux.gif", 120)) { Background = 0, Billboard = Billboard.Center };
m.SpawnEntityObject(d, GetWorldSpawn());
```

`new Item("paper") { Lore = AnimatedFont.Load("tux.gif", 48) }`로 아이템 설명에 넣을 수 있고, 다이얼로그에도 `Text`로 넣을 수 있습니다.

| 매개변수 | 뜻 |
|---|---|
| `file` | GIF 파일. 컴파일할 때 읽습니다 |
| `height` | 보이는 높이(GUI 픽셀), 1–256. 글자 하나가 8입니다. 생략하면 GIF의 높이(최대 64) |
| `seconds` | 한 번 반복하는 시간, 최대 255초. 생략하면 GIF 그대로 |
| `detail` | GIF가 보이는 크기보다 클 때 GUI 픽셀당 텍스처 픽셀 수(1–8, 기본 2) |

- `Text`를 쓴 곳에 맞는 배치는 컴파일러가 정합니다. 채팅에서는 메시지 하나로 따로 보내세요. 채팅 폭은 320픽셀이고, 그림이 더 넓으면 경고가 나옵니다.
- 타이틀은 다른 글자보다 4배 크게 그려집니다. `height: 32`가 GUI 픽셀 128칸을 차지하고, 부제목은 그림 위에 겹칩니다. 보스바에는 20 정도가 맞습니다.
- 한 번 반복에 최대 255프레임입니다. 더 긴 GIF에서는 255개를 골라 씁니다. 프레임 수, 높이, `detail`이 클수록 리소스팩이 커집니다(120프레임, 64×64픽셀이면 약 1MB).
- 월드 시간에 맞춰 모두 같은 장면을 재생합니다. 원하는 순간에 처음부터 시작할 수는 없습니다.
- 게임의 텍스트 셰이더를 교체하므로 [M-POST](mpost.md)처럼 같은 셰이더를 바꾸는 팩과는 함께 쓸 수 없습니다.

이 기법은 JNNGL과 mapdeveloper가 만들었습니다(MIT). 생성된 리소스팩에 라이선스(`LICENSE-animated-font.txt`)가 들어 있으니 팩을 배포할 때 지우지 마세요. GIF 자체의 저작권은 직접 확인해야 합니다.

## MPostLib

`MPost.Start(player, effect)` / `Send(lane, a, b, c)` / `Stop()`은 데이터팩의 숫자를 `[PostEffect]`로 보냅니다. 별도 리소스팩 M-POST가 필요합니다(Minecraft 26.3 전용, 포함되어 있지 않음). [후처리 효과에 숫자 보내기](mpost.md) 참고.

## CutsceneLib

컷신용 라이브러리입니다. 플레이어의 시점을 가져가는 **카메라**와, 스킨을 입고 돌아다니는 플레이어 모양 캐릭터 **액터**가 있습니다.

```csharp
use CutsceneLib;
use PlayerLib;

public class Guide : Actor                       // 나만의 캐릭터 클래스: 필드는 액터마다의 스코어,
{                                                // 메서드는 그 액터로 실행
    public void Greet() { Swing(); Pose = ActorPose.Crouching; }
}

public static void Intro() {
    var bob = Actor.Spawn(new Position(10, 64, 10), "Notch", "Bob");                 // Notch의 스킨
    var guide = Actor.Spawn<Guide>(new Position(14, 64, 10), "skins/guide", "Guide"); // 리소스팩 텍스처

    Camera.At(Player.All, new Position(12, 67, 2), bob);          // Bob을 바라보는 카메라
    bob.WalkTo(new Position(20, 64, 10));
    Camera.MoveTo(Player.All, new Position(18, 67, 2), bob, 40);  // 2초 동안 부드럽게 이동
    while (bob.IsWalking) Wait(1);
    guide.Greet();
    Camera.FirstPerson(Player.All, guide);                        // 가이드의 눈으로 보기
    Wait(60);
    Camera.Reset(Player.All);                                     // 원래 시점으로
}
```

### `Camera`

관전 모드 + `/spectate`로 시점을 카메라에 넣습니다. 모든 메서드는 플레이어 집합(`Player.All`, `Player.Self`, …)을 받고, 플레이어마다 자기 카메라가 생깁니다. 1.20.2+ 필요.

| 메서드 | |
|---|---|
| `Camera.At(players, pos, yaw, pitch)` | `pos`에서 `yaw` / `pitch`(도, `/tp`와 같음; 실행 중 값 가능) 방향을 보는 카메라 |
| `Camera.At(players, pos, lookAt)` | … 엔티티(`Actor`, `Entity`, 엔티티 참조)를 바라봄 |
| `Camera.MoveTo(players, pos, yaw, pitch, ticks)` / `MoveTo(players, pos, lookAt, ticks)` | `ticks` 동안 카메라를 부드럽게 이동 (0–59, 디스플레이 보간의 한계; 더 길게는 `Wait`로 이어서) |
| `Camera.FirstPerson(players, target)` | 대상의 **1인칭 시점**: 대상의 눈으로 보고, 대상이 돌면 같이 돔 (액터, 몹, 다른 플레이어) |
| `Camera.Play(players, file, origin, step = 2, camera = null)` | 3D 도구에서 만든 **카메라 애니메이션**(glTF) 재생. [아래](#blender-등에서-컷신-편집하기-gltf) |
| `Camera.Duration(file, camera = null)` | 그 재생 시간(틱, 시작 지연 2틱 포함, 컴파일 시간 상수): `Wait(Camera.Duration("intro.glb"))` |
| `Camera.Reset(players)` | 원래 시점으로: 처음 카메라를 쓰기 전의 **게임 모드, 위치, 방향, 차원**을 되돌림 |
| `Camera.IsActive(player)` | 카메라 안에 있는가? |

- 플레이어는 고정됩니다: 웅크려서 카메라에서 나가도 다음 틱에 다시 들어갑니다. 카메라나 1인칭 대상이 사라지면(죽음, 언로드) `Reset`처럼 컷신이 끝납니다.
- `At` / `MoveTo` / `FirstPerson`을 연달아 부르면 카메라가 바뀌고, `Reset`만 플레이어를 돌려 줍니다.
- 플레이어 자신의 시점(F5)은 서버에서 바꿀 수 없습니다. 여기서 1인칭 시점은 "다른 엔티티의 눈으로 보기"입니다.
- 카메라는 보이지 않는 아이템 디스플레이입니다. `MoveTo`는 `teleport_duration`을 정하고 한 틱 뒤에 옮깁니다(클라이언트가 이동 전에 시간을 알아야 함). 그래서 이동은 호출 한 틱 뒤에 시작합니다.
- 게임 모드는 바닐라 4가지, 위치는 오버월드·네더·엔드에서 복원됩니다(다른 차원에서는 플레이어가 있는 차원 그대로).

### Blender 등에서 컷신 편집하기 (glTF)

카메라의 움직임은 코드로 한 점씩 적는 대신 3D 도구의 타임라인·그래프 편집기에서 만들 수 있습니다. glTF 2.0(`.glb` / `.gltf`)을 내보내는 도구면 됩니다(Blender, 그리고 glTF 내보내기를 지원하는 Maya·Cinema 4D·3ds Max 등).

```csharp
use CutsceneLib;
use PlayerLib;

public static void Intro() {
    Camera.Play(Player.All, "intro.glb", new Position(100, 64, 200));
    Wait(Camera.Duration("intro.glb"));
    Camera.Reset(Player.All);
}
```

Blender에서:

1. **좌표**: Blender의 1 단위 = 1 블록. Blender의 원점이 `origin`입니다. 축은 Blender (X, Y, Z) → Minecraft (X, Z, −Y)이므로, Blender에서 위(Z)가 Minecraft의 위(Y), Blender의 +Y가 북쪽입니다.
2. **배경 맞추기(선택)**: 월드의 해당 구역을 Mineways나 jMc2Obj로 OBJ로 뽑아 1블록 = 1단위로 불러온 뒤, 뽑은 구역의 기준점을 원점에 두면 지형을 보면서 카메라를 놓을 수 있습니다.
3. 카메라에 키프레임을 잡습니다. 경로 구속(Follow Path), 부모 리그처럼 키가 직접 없는 움직임은 *Bake Animation*으로 구워야 내보내집니다.
4. *File → Export → glTF 2.0*: **Include → Cameras**, **Animation**을 켜고 **+Y Up**은 그대로 둡니다. `.mcs` 파일 옆에 저장합니다.

동작과 한계:

- 파일은 **컴파일할 때** 읽습니다(경로는 그 `.mcs` 파일 기준). 고친 뒤에는 다시 빌드하세요. `origin`은 상수 절대 좌표여야 합니다.
- `step` 틱마다(1–59) 표본을 뽑아 카메라를 옮기고, 그 사이는 클라이언트가 직선으로 보간합니다. 곡선이 급하면 줄이고, 긴 경로의 함수 수를 줄이려면 늘립니다. 파일당 최대 4000 표본.
- 재생이 끝나면 `Reset`할 때까지 마지막 화면에 머뭅니다. 첫 움직임은 호출 두 틱 뒤에 시작합니다.
- **롤(기울임)과 화각(FOV) 애니메이션은 Minecraft가 지원하지 않아 무시합니다**(1°가 넘는 롤은 경고). 초점 거리도 마찬가지입니다.
- 파일에 카메라가 여럿이면 `camera: "이름"`으로 고릅니다. 애니메이션이 여러 개면 각 속성을 처음 움직이는 것이 쓰입니다. sparse accessor는 지원하지 않습니다.

### `Actor`

**마네킹**(Minecraft 1.21.9+)입니다. 플레이어처럼 생겼고, 스킨이 있고, 움직이면 걷는 애니메이션이 나옵니다. `Actor`는 [엔티티 클래스](language.md#엔티티-클래스)라서 상속할 수 있습니다(`class Guide : Actor { … }`). 필드는 액터마다의 스코어, 메서드는 그 액터로 실행되고, `Entities.All<Guide>()` / `Count<Actor>()`도 됩니다. 자기 `[Entity(…)]`가 없는 하위 클래스는 태그 `mcs.actor.<이름>`(과 `mcs.actor`)을 받습니다.

| 멤버 | |
|---|---|
| `Actor.Spawn(pos, skin, name)` / `Actor.Spawn<T>(pos, skin, name)` | 새 액터. 밀리지도 다치지도 않고(`Immovable`, `Invulnerable`) "NPC" 표시가 없음 |
| `SetSkin(skin, slim = false)` | `slim`: 얇은 팔(Alex) 모델 |
| `SetName(name)` | 머리 위 이름 (`null`이면 숨김). 상수 텍스트 |
| `Pose` | `ActorPose.Standing`, `Crouching`, `Swimming`, `FallFlying`, `Sleeping` |
| `Immovable`, `LeftHanded` | `bool` (쓰기 전용) |
| `WalkTo(pos, speed = 0.2f)` / `WalkTo(target, speed)` | 위치로, 또는 대상이 지금 있는 곳으로 걸어감 (틱당 블록; 플레이어 걸음 ≈ 0.22). 바로 반환 |
| `IsWalking`, `Stop()` | 아직 가는 중인가? / 그 자리에서 멈춤 |
| `Face(pos)` / `Face(target)` | 위치(상수 또는 엔티티의 위치)나 엔티티 쪽으로 몸과 머리를 돌림 |
| `Swing(offHand = false)` | 팔 휘두르기 (**mcs.jar 필요**; 없으면 아무 일도 없음) |

`EntityObject`의 기능도 모두 됩니다(`Teleport`, `Kill`, `AddTag`, `Ride`, `LookAt`, …).

**스킨** (상수 문자열):

| `skin` | 프로필 |
|---|---|
| `"Notch"` | 플레이어 이름으로 그 스킨 (클라이언트가 받아 옴) |
| `"skins/guide"` | [프로젝트 리소스팩](resourcepack.md)의 `assets/<ns>/textures/skins/guide.png`. 파일이 없으면 빌드가 경고 |
| `"other:path"` | 다른 네임스페이스의 텍스처 (`minecraft:entity/player/wide/steve`) |
| `null` | 기본 스킨 |

**런타임 모드가 있을 때와 없을 때의 걷기.** [mcs.jar](runtime.md)(프로토콜 2)가 설치되어 있으면 `WalkTo`는 A* 경로를 따라 걷습니다: 벽을 돌아가고, 문을 지나고, 한 칸 계단을 오르고, 세 칸까지 내려가며, 부드럽게 방향을 돕니다. 없으면(또는 `"runtime": "off"`, 26.1 미만) 데이터팩이 매 틱 목표를 향해 **직선으로** 옮기고(매크로 `tp`), 블록도 통과하며, 끝에서 목표 위치에 맞춥니다. 둘 다 걷는 동안 태그 `mcs.walking`을 붙입니다. 상관없도록 카메라를 배치하거나, 모드를 필수로 하세요(`"runtime": "required"`).

---

## ModelLib

glTF 2.0 파일(`.gltf` / `.glb`: Blender, Maya …)의 3D 모델을 **모드 없이** 보여 줍니다. 삼각형 하나가 **납작한 색 판** 두 장(리소스팩 아이템 모델 요소 + 삼각형 알파 마스크)이 되고, 뼈는 보이지 않는 루트에 타고 있는 아이템 디스플레이이며, 파일의 애니메이션은 뼈의 변환(transformation)을 갱신해 재생합니다. **Minecraft 1.21.11+**(여러 축으로 도는 요소)이 필요하고, 판은 빌드할 때마다 프로젝트의 리소스팩에 만들어집니다(`mcs.json`의 `"resourcepack"`은 없어도 됩니다).

```csharp
use ModelLib;
use PlayerLib;

public static void Spawn() {
    var fox = Model.Spawn("fox.glb", Position.Here, 0.013f);   // scale: 파일의 단위 × 0.013 = 블록
    fox.Play("Run", loop: true);
}
public static void Clear() { foreach (var m in Entities.All<Model>()) m.Kill(); }
```

| 멤버 | |
|---|---|
| `Model.Spawn(file, pos, scale = 1)` | 새 모델. `file`과 `scale`은 상수이고 파일은 컴파일할 때 읽습니다(소스 파일 기준 상대 경로). 1단위 = 1블록 |
| `Play(animation = "", loop = false, step = 2)` | 그 이름의 애니메이션 재생(이름이 없으면 첫 번째). `step`틱(1–59)마다 뼈가 다음 자세를 받고 그 사이는 클라이언트가 부드럽게 잇습니다. `step`이 클수록 가볍습니다 |
| `Stop()` / `IsPlaying` | 그 자리에서 멈춤 / 재생 중인가? |
| `Kill()` | 모델과 모든 뼈를 지웁니다. (`Teleport`는 루트와 함께 뼈도 옮깁니다) |
| `Model.Duration(file, animation = "", step = 2)` | 한 번 재생이 끝날 때까지의 틱 수(상수, 시작 지연 2틱 포함): `Wait(Model.Duration("fox.glb", "Run"))` |

**무엇이 그려지나**

- 스킨 메시(첫 스킨의 관절마다 디스플레이 하나)와 노드에 붙은 메시(각각 고정 뼈 하나). 삼각형은 꼭짓점 가중치가 가장 큰 뼈에 붙습니다. 스키닝은 **뻣뻣합니다**: 삼각형은 뼈 하나와 같이 움직여서 뼈 안의 메시는 늘어나지 않으니, 구부러져야 할 관절에는 뼈를 더 넣으세요.
- 색은 삼각형마다 한 가지입니다. 재질의 기본 색, 꼭짓점 색, 기본 색 **PNG** 텍스처(삼각형 중심에서 샘플)를 곱한 뒤 모델당 64색 팔레트로 줄입니다. **JPEG**와 16비트 텍스처는 읽지 못해 기본 색을 쓰고 빌드가 경고합니다. PNG로 내보내세요.
- 판은 양면이 보이므로 닫힌 메시도 안쪽에서 보입니다. 앞면은 삼각형이 반시계 방향으로 감기는 쪽(Blender의 앞면)입니다.
- Blender: *File → Export → glTF 2.0*에서 **Skinning**과 **Animation**을 켜고, 모디파이어를 적용하고, 메시를 **삼각화**하세요. 뼈대와 메시는 같은 씬에 있어야 합니다.
- 판이 8000개를 넘으면 로딩과 그리기가 느려지고(빌드가 경고), 40000개를 넘으면 오류입니다. **Decimate** 모디파이어로 줄이세요.
- 아직 안 되는 것: 셰이프 키, 스킨이 여럿인 파일, `Face`로 모델 전체 돌리기(뼈는 루트의 yaw를 따라 돌지 않습니다), 큐빅 보간 접선(키 값만 씁니다).

**비용**: 재생 중인 인스턴스마다 `step`틱에 뼈 하나당 `data merge` 한 번. 순정 26.3 서버에서 잰 값(뼈 24개 여우, `step = 2`): 1마리 1.3 ms/tick, 10마리 2.3 ms, 50마리 8.6 ms. 클라이언트가 그리는 비용은 재지 않았습니다.

---

## InteractLib

플레이어가 **바라보고 누를 수 있는** 것(공중에 뜬 버튼, 문, 소품)을 만듭니다. 손으로 쓰던 시선 레이(`anchored eyes positioned ^ ^ ^k as @e[...]`을 12~16번 반복), hover 상태 관리, 누른 사람 기억을 대신합니다.

```csharp
use InteractLib;
use PlayerLib;

var o = Interactable.Spawn(Position.Here, reach: 4, radius: 0.6f, data: 7,
    onHover:   () => { /* 오브젝트로서 실행: 누군가 처음 바라본 틱 */ },
    onUnhover: () => { /* 오브젝트로서 실행: 아무도 안 보게 된 틱 */ },
    onPress:   (Player p) => p.SendMessage($"눌림!"));   // 누른 플레이어로서 실행

o.Hovered; o.Data; o.Presses;            // 상태 읽기
o.LastId; o.PrevId;                      // 마지막 / 그 전에 누른 사람의 Player.Id (0 = 아무도 없음)
o.LastPresser.SendMessage("또 너구나");   // 그 플레이어(접속 중이 아니면 없음)
```

| 멤버 | |
|---|---|
| `Interactable.Spawn(pos, reach, radius, data, onHover, onUnhover, onPress, input)` | 보이지 않는 `marker`를 소환해 상호 작용 대상으로 만듦 |
| `Interactable.Attach(entity, …)` | 이미 있는 엔티티(`ItemDisplay`, 엔티티 클래스 오브젝트 등)에 같은 기능을 붙임 |
| `Interactable.Press(Player p)` | **훅:** `p`가 눌렀다 — `p`가 보고 있는 것을 누름 |
| `Interactable.IsLooking(Player p)` | **훅:** `p`가 상호 작용 오브젝트를 보고 있는가(지난 틱 기준) |
| `Interactable.Pressed` | `onPress` 안에서: 눌린 오브젝트 |
| `Hovered`, `Data`, `Presses`, `LastId`, `PrevId`, `LastPresser`, `PrevPresser` | 상태 |
| `Player.Id`, `Player.ById(n)` | 플레이어마다 바뀌지 않는 번호(PlayerLib). 누른 사람을 기억하는 데 씀 |

- **입력:** `input: InteractInput.Stick`(기본)은 `carrot_on_a_stick`이나 `warped_fungus_on_a_stick`을 들고 우클릭하면 눌립니다. 같은 아이템의 [`[OnRightClick]`](language.md)과 이벤트를 공유하므로 둘 다 실행됩니다. `InteractInput.Hook`은 입력을 붙이지 않습니다. 팩이 직접 누름을 감지하고(통계, 트리거 등) `Interactable.Press(player)`를 부릅니다.
- **시선이 겹칠 때:** 플레이어마다 자기 시선과 목표를 따로 가집니다. 한 명이라도 보고 있으면 hover 상태이고, 마지막 사람이 눈을 떼면 unhover입니다. 핸들러는 상태가 바뀐 틱에만 실행됩니다.
- **핸들러**는 `Spawn` 호출마다 하나이고, 같은 호출로 만든 오브젝트가 공유합니다. 상수, `static` 변수는 쓸 수 있지만 만든 메서드의 **지역 변수는 쓸 수 없습니다**(호출로 만든 모든 오브젝트가 공유하므로 컴파일 오류). `onHover`/`onUnhover`는 **오브젝트로서**(`Entities.Self<Interactable>()`), `onPress`는 **누른 플레이어로서** 실행되고 눌린 오브젝트는 `Interactable.Pressed`(`Pressed.Presses`, `Pressed.PrevId` …)입니다. 오브젝트마다 다른 값은 `data:`로 줍니다.
- **reach와 radius:** 시선을 `0.8 × radius`칸마다 `reach`까지 훑고, 어느 지점이든 오브젝트에서 `radius` 안이면 닿은 것입니다. 시선은 **블록에 가려지지 않습니다**. `reach`/`radius` 조합이 다르면 레이를 따로 쏘고, 서로 다른 조합의 오브젝트가 겹치면 먼저 등록된 조합이 이깁니다.
- **비용:** 상호 작용 오브젝트가 없으면 틱 함수가 예약되지 않아 **틱당 0 명령**입니다. 있으면 오브젝트 N개, 플레이어(관전 제외) P명일 때 레이에 `1 + P × (2 + S) + 1`개(S = ceil(reach / (0.8 × radius)), reach 4 / radius 0.6이면 9, 근처에 아무것도 없는 플레이어는 2개), hover 검사에 `2N`개(`onHover`/`onUnhover`를 쓸 때만), 그리고 상태가 바뀐 오브젝트의 핸들러입니다. 레이 비용은 N에 비례하지 않습니다.
- **`IsLooking`과 오브젝트가 없을 때:** `IsLooking`은 상호 작용 오브젝트가 하나라도 있을 때만 참입니다. 마지막 오브젝트가 사라지면 시선 계산이 멈춰 저장된 목표가 마지막 값으로 남기 때문에, 오브젝트가 있는지도 함께 검사합니다(호출마다 `@e` 선택자 한 번, 틱당 0 명령은 그대로).
- **버전:** 1.20.1 이상. 매크로는 필요 없습니다.
- `Entities.All<Interactable>()`로 이 팩의 상호 작용 오브젝트(붙인 것 포함)를 찾을 수 있습니다.

---

## ZoneLib

이름 붙인 **상자 구역**과 들어옴/나감 핸들러(금고방, 안전 구역, 트리거 영역)를 만듭니다.

```csharp
use ZoneLib;
use PlayerLib;

Zone.Box("vault", new Position(0, 60, 0), new Position(10, 70, 10),
    onEnter: (Player p) => p.SendMessage("금고에 들어왔다."),
    onLeave: (Player p) => p.SendMessage("나갔다."));

if (Zone.Contains("vault", Player.Self)) { … }
int n = Zone.Count("vault");
Zone.Players("vault").Effect("slowness", 5);
Zone.Remove("vault");
```

| 멤버 | |
|---|---|
| `Zone.Box(name, a, b, onEnter, onLeave, dimension)` | 구역을 선언하고 시작합니다. `a`, `b`는 **절대 좌표 상수**인 블록 위치이고 두 모서리를 모두 포함합니다 |
| `Zone.Contains(name, p)`, `Zone.Count(name)`, `Zone.Players(name)` | 안에 있는 사람 |
| `Zone.Remove(name)` | 구역을 멈춥니다(`onLeave`는 부르지 않음) |

- **안**은 플레이어의 히트박스가 상자에 닿는 것입니다(`dx`/`dy`/`dz` 선택자 인자와 같음). 관전 모드는 안에 있지 않은 것으로 봅니다. `dimension` 기본값은 오버월드이고, 다른 차원에 있는 플레이어는 밖입니다.
- 핸들러는 **그 플레이어로서** 상태가 바뀐 틱에만 실행됩니다. 죽은 플레이어는 상자를 벗어나거나 관전 모드가 되기 전까지 안에 있는 것으로 봅니다. 접속을 끊은 플레이어는 돌아왔을 때 다시 검사합니다.
- 이름은 `a-z`, `0-9`, `_`만 씁니다. `Zone.Box`가 실행되면 구역이 켜지고(다시 불러도 아무 일 없음) `/reload` 뒤에도 유지됩니다. 핸들러는 구역을 선언한 메서드의 지역 변수를 쓸 수 없고(구역 전체가 공유하므로 컴파일 오류) 상수와 static 변수만 씁니다.
- **비용:** 켜진 구역이 없으면 틱 함수가 예약되지 않아 **틱당 0 명령**입니다. 있으면 플레이어 수와 관계없이 **켜진 구역마다 틱당 3 명령**이고, 들어오고 나갈 때 핸들러가 더해집니다.
- **버전:** 1.20.1 이상.

---

## DialogLib

글, 입력칸, 버튼이 있는 창입니다(`/dialog`, **Minecraft 1.21.6+**). 버튼은 MC# 메서드를 부르고, 입력칸의 값은 그 메서드의 매개변수로 들어옵니다.

```csharp
use DialogLib;
use PlayerLib;

enum Mode { Easy, Normal, Hard }
static int volume = 50;
static Mode mode = Mode.Normal;

static Dialog settings = new Dialog("설정")
    .Text("바로 적용됩니다.")
    .Slider("volume", "음량", 0, 100, step: 5, initial: volume)
    .Choice("mode", "난이도", ["쉬움", "보통", "어려움"], initial: (int)mode)
    .Toggle("music", "음악", initial: true)
    .Button("저장", OnSave)
    .Button("취소");

static void OnSave(Player p, int volume, Mode mode, bool music) {
    p.SendMessage($"음량 {volume}, 음악 {music}");
}

[OnJoin] static void Join(Player p) { settings.Show(p); }
```

| 멤버 | 핸들러 매개변수 |
|---|---|
| `new Dialog(title)`, `.Text(text, width)` | — |
| `.Toggle(key, label, initial)` | `bool` |
| `.Slider(key, label, min, max, step, initial, width)` | `int` |
| `.Choice(key, label, options, initial, width)` | `int`(0 = 첫 번째) 또는 열거형 |
| `.Input(key, label, initial, maxLength, lines, width)` | `NString`(**관리자 전용**, 아래 참고) |
| `.Button(label, onClick, hover, width, close: true)` | `onClick`: 정적 메서드나 람다 |
| `.Columns(n)` | 한 줄의 버튼 수(2) |
| `.Show(player)`, `Dialog.Close(player)` | |

- **매개변수는 이름으로 연결됩니다.** `int volume`은 키가 `"volume"`인 입력칸의 값을 받습니다. 필요한 것만, 원하는 순서로 받으면 됩니다. `Player` 매개변수는 버튼을 누른 플레이어이고, 핸들러는 그 플레이어로서 실행됩니다.
- **버튼은 창을 닫습니다.** `onClick`이 없는 버튼은 닫기만 합니다. `close: false`를 주면 창이 열린 채로 남고 버튼을 다시 누를 수 있습니다(`.Button("시험", OnTry, close: false)`). 그런 창의 나머지 버튼은 누른 직후 팩이 창을 닫습니다.
- **글**은 상수, 숫자가 든 `$"…"` 문자열(`$"{price}원에 살까요?"`), 실행 중 값이 없는 `TuiLib.Text`입니다. 글과 `initial`은 창을 띄울 때마다 읽습니다. 상수가 아닌 `initial`은 슬라이더 범위 안으로 제한됩니다.
- **담을 수 있는 양:** 권한이 없는 플레이어가 데이터팩에 보낼 수 있는 것은 숫자 하나(`/trigger`)뿐입니다. 그래서 버튼은 모든 값을 32비트 숫자 하나의 자릿수에 나누어 담습니다. 약 9자리입니다(`Toggle` 1자리, 선택지 10개까지의 `Choice` 1자리, 100까지의 `Slider` 2~3자리). 자릿수가 변하는 `Slider`(0~100)는 창마다 하나만 됩니다. 나머지는 자릿수가 일정해야 합니다(10~99). 넘치면 컴파일 오류입니다.
- **`Input`(글 입력)**은 숫자에 담을 수 없습니다. 이 입력칸이 있는 창은 **관리자(op)에게만** 동작하고, 게임이 명령 실행을 확인받습니다. 컴파일러가 경고로 알려 줍니다.
- **값을 증거로 믿지 마세요.** 값은 항상 입력칸의 범위 안이지만, 창을 한 번 띄운 뒤에는 플레이어가 버튼을 누르지 않고 `/trigger`를 직접 입력해 다른 값을 보낼 수도 있습니다. 돈이나 권한은 핸들러에서 검사하세요.
- 핸들러는 나중에 실행되므로 창을 띄우는 메서드의 실행 중 지역 변수나 `this`를 쓸 수 없고(컴파일 오류) 자기 매개변수, 상수, static 변수만 씁니다.
- 버튼을 누를 때마다 채팅에 "Triggered […]" 줄이 나옵니다. `/gamerule sendCommandFeedback false`(새 버전은 `send_command_feedback`)로 숨길 수 있습니다.

---

## InventoryLib

게임의 핫바 대신 쓰는 나만의 핫바입니다(**Minecraft 1.21.5+**, 프로젝트의 리소스팩 필요). CSS 파일로 모양을 정하고 키에 MC# 메서드를 연결합니다. 켜 둔 채로 평소처럼 걷고 뛰고 둘러볼 수 있습니다.

```csharp
use InventoryLib;
use PlayerLib;

static InvItem Battery = new InvItem("battery", "Battery") { Icon = "icons/battery.png", MaxStack = 16, OnUse = Charge };
static VirtualInventory bag = new VirtualInventory("bag").Style("bag.css").Hotbar(6, showFor: 60).On(Key.F, OnF);

static void Charge(Player p) { if (bag[p].TakeSelected()) p.SendMessage("Charged."); }
static void OnF(Player p, int slot) { p.SendMessage($"F at slot {slot}"); }

[OnFirstJoin] static void Join(Player p) { bag.Enable(p); bag[p].Add(Battery, 3); }
```

```css
:root          { --edge: #282624; }
#hotbar        { bottom: 40px; gap: 2px; }
.slot          { width: 18px; height: 18px; background: #050404a5; border: 1px solid var(--edge); border-radius: 3px; }
.slot:selected { border-color: gold; }
.slot:empty    { opacity: 0.6; }
.count         { color: white; }
```

| 멤버 | |
|---|---|
| `.Style(file)`, `.Hotbar(slots, showFor)` | 1~9칸, `showFor`: 숨길 때까지의 틱(0이면 항상 표시) |
| `.Grid(id, columns, rows)` | 인벤토리를 펼친 동안 보이는 칸, 스타일시트에서는 `#id` |
| `.ShowNames()` | 휠로 고른 아이템의 이름을 인벤토리 위에 표시 |
| `.On(key, handler, with, when)` | `Key.RightClick`, `LeftClick`, `F`, `Q`, `ScrollUp`, `ScrollDown`, `Space`, `Shift`, `Ctrl`, `W`, `A`, `S`, `D`. 핸들러는 `Player`와 `int`(칸 번호)를 받을 수 있음. `with: Key.Shift`는 그 키를 누르고 있을 때만, 일반 핸들러 대신 실행. `when: InvState.Open` / `Closed` |
| `Open(players)`, `Close`, `Toggle`, `bag[p].IsOpen` | 칸을 펼치고 접음. 펼친 채로 걸을 수 있음 |
| `Message(players, text, ticks)` | 핫바 위에 상수 문구 표시 |
| `bag[p].Grab()`, `bag[p].MoveSelected()` | 펼쳤을 때 우클릭이 하는 일을 다른 키에 연결할 때 |
| `Enable(players)`, `Disable(players)` | 플레이어의 원래 아이템을 보관, 돌려줌 |
| `bag[p].Add`, `Take`, `TakeSelected`, `Clear` | `Add`와 `Take`는 전부 들어가지 않거나 모자라면 아무것도 바꾸지 않고 `false` |
| `bag[p].Count`, `Has`, `IsSelected`, `SelectedSlot`, `IsEnabled`, `Show` | |

- **펼친 인벤토리:** 휠은 모든 칸을 차례로 고르고, Shift를 누르면 한 줄씩 움직입니다. 우클릭하면 아이템을 집고(`.slot:grabbed`), 다시 우클릭하면 놓거나 같은 종류에 합치거나 서로 바꿉니다. Shift+우클릭은 핫바와 펼친 칸 사이로 옮깁니다. 이 키에 핸들러를 연결하면 핸들러가 대신합니다.
- **CSS:** `#hotbar`와 펼친 칸은 `bottom`(펼친 칸은 `auto`도 가능, 핫바 위), `gap`, `padding`을, `.slot`은 `width`, `height`를, 둘 다 `background`, `border`, `border-radius`, `opacity`를, `.count`와 `#message`는 `color`를 받습니다. `#pack .slot`처럼 한쪽 칸만 꾸밀 수도 있습니다. 그 밖의 것은 줄 번호와 함께 컴파일 오류가 됩니다.
- **켜져 있는 동안** 게임의 칸에는 보이지 않는 키 아이템이 들어 있습니다. 주운 아이템은 다시 떨어지고, 갑옷은 그대로입니다. 액션바는 인벤토리가 쓰고, 게임의 핫바는 리소스팩을 쓰는 모든 플레이어에게 숨겨집니다.
- **키:** 휠과 숫자 키는 데이터팩에서 구분되지 않습니다. 오른쪽 버튼을 누르고 있으면 한 번으로 치며, 6틱보다 촘촘한 클릭도 한 번이 됩니다. E와 Esc는 감지할 수 없습니다. Space, Shift, Ctrl, W/A/S/D는 플레이어가 점프, 웅크리기, 달리기, 걷기에 쓰는 키를 뜻하며, 원래 동작도 그대로 됩니다.
- **왼쪽 버튼:** Minecraft 1.21.11+. 인챈트가 필요한데, 게임은 인챈트를 `/reload`가 아니라 월드를 열거나 서버를 켤 때만 읽습니다. 그 전에도 나머지 기능은 됩니다. 싱글플레이에서는 이런 월드를 열 때 실험적 설정 경고가 나옵니다. 인벤토리를 켠 플레이어는 때리거나 캘 수 없습니다.
- **문구**는 항상 화면 아래에서 63~72픽셀 높이에 나옵니다. 바로 그 아래에서 끝나는 핫바(`bottom: 40px`)가 가장 잘 맞습니다. 게임의 방어구 줄은 40~49픽셀 높이에 나오므로, 방어구를 입으면 이 위치의 핫바에 가려집니다. "유니코드 글꼴 강제 사용" 옵션을 켜도 문구는 게임의 기본 글꼴로 나옵니다.
- **게임의 아이콘**(`"minecraft:item/…"`)은 화면 아래에서 65픽셀보다 높이 그릴 수 없습니다. 직접 만든 PNG는 됩니다.
- **새 `InvItem`은 맨 뒤에 추가하세요.** 월드에는 아이템이 선언 순서의 번호로 저장됩니다.

예제: `examples/inventory`.

## RayLib

플레이어가 무엇을 보고 있는지 알아냅니다. 광선은 엔티티의 **눈**에서 보는 방향으로 나가 처음 만난 블록이나 엔티티에서 멈춥니다. 총, 마법, 건축 도구에 씁니다.

```csharp
use RayLib;
use PlayerLib;

[OnRightClick("carrot_on_a_stick")] static void Wand(Player p) {
    RayHit hit = Ray.Cast(p, 40);
    if (hit.IsEntity) hit.Entity.Damage(6, "magic", p);
    if (hit.IsBlock) m.SetBlock("torch", hit.Front);
}
```

| 멤버 | |
|---|---|
| `Ray.Cast(from, range, filter, through)` | 처음 만난 블록 **또는 엔티티**. `filter`: 선택자 필터(`"type=zombie"`, `"tag=target"`) |
| `Ray.Block(from, range, through)` | 처음 만난 블록. 엔티티는 무시합니다 |
| `hit.Hit`, `hit.IsBlock`, `hit.IsEntity` | 무엇에 닿았는지 |
| `hit.Position` | 정확한 지점 |
| `hit.Block`, `hit.Front` | 닿은 블록과 그 앞의 빈 블록(바닥 가운데) |
| `hit.Entity`, `hit.Player` | 닿은 엔티티. `Player`는 플레이어일 때만 |

- **거리:** 1~256블록의 상수입니다. `from`은 엔티티 오브젝트나 참조이고, 광선은 그 엔티티와 탈것에는 닿지 않습니다.
- **통과하는 것:** 공기, 물, 용암과 충돌이 없는 블록(식물, 횃불, 표지판, 레일 등. 목록은 블록 태그 `<ns>:mcs/ray_through`). `through:`로 블록 하나나 `"#블록_태그"`를 더할 수 있습니다. 예를 들어 유리는 `"#minecraft:impermeable"`입니다.
- **나머지 블록은 모두 꽉 찬 정육면체로 봅니다.** 반 블록 위나 울타리 사이로 지나가는 광선도 닿은 것이 됩니다. 0.1블록마다 검사하므로, 그보다 얇게 스치는 모서리는 지나칠 수 있습니다. 블록에 닿은 지점의 오차는 약 0.01블록입니다.
- `type=` 필터가 없으면 마커, 아이템, 경험치 구슬, 효과 구름, 디스플레이에는 닿지 않습니다. 관전자에게는 항상 닿지 않습니다.
- **`RayHit`은 광선을 쏜 틱에만 유효합니다**(`Wait()` 뒤, `Timer` 람다 안, 재귀 호출 뒤에 쓰면 컴파일 오류). 아무것도 닿지 않았으면 그 위치나 엔티티를 쓰는 명령은 아무 일도 하지 않습니다. 지역 변수에 담아 쓰세요. 여기서 꺼낸 `Position`도 참조입니다. 다음 틱에는 사라지고, 같은 줄에서 광선을 다시 쏘면 따라 바뀝니다.
- **비용:** 거리 1블록에 약 13 명령, 엔티티 옆 블록에서는 약 23 명령입니다. 쏘지 않을 때는 0입니다. 아무것도 닿지 않는 40블록은 약 520 명령이므로, 모든 플레이어가 매 틱 쏘기보다 클릭할 때 쏘세요.
- **버전:** 1.20.1 이상. 계속 바라보는 대상(hover, press)에는 [InteractLib](#interactlib)을 쓰세요.

---

## TimeLib

**나중에 또는 시간에 걸쳐** 일어나는 일: 타이머, 플레이어별 쿨다운, 트윈.

```csharp
use TimeLib;
use PlayerLib;

Timer.After(100, () => m.Console.WriteLine("5초 뒤"));
Timer.Every(20, () => { beats++; }, name: "beat");   // 20틱 뒤에 처음 실행
Timer.Cancel("beat");

if (Cooldown.Ready(p, "dash")) { Cooldown.Start(p, "dash", 60); /* … */ }
int left = Cooldown.Left(p, "dash");

Tween.Start(o, 700, 1150, 6, Ease.Out,
    onUpdate: () => { o.Scale = Tween.Value / 1000f; },
    onDone:   () => { … });
```

| 멤버 | |
|---|---|
| `Timer.After(ticks, action, name)` | `ticks` 뒤에 한 번 실행. 여러 개가 동시에 대기할 수 있음. `ticks`가 런타임 값이면 1.20.2+(매크로) |
| `Timer.Every(ticks, action, name)` | 반복. `ticks`는 상수. 다시 부르면 처음부터 다시 시작 |
| `Timer.Cancel(name)` | 이름 붙인 타이머의 대기 중인 실행을 멈춤(호출 지점마다 이름 하나) |
| `Cooldown.Start(p, name, ticks)`, `Ready`, `Left`, `Clear` | 플레이어별 이름 붙은 카운트다운(`Player.All`도 됨) |
| `Tween.Start(target, from, to, ticks, ease, onUpdate, onDone)` | `ticks`틱에 걸쳐 숫자를 `from`에서 `to`로 움직임. `ease`: `Linear`, `In`, `Out`, `InOut` |
| `Tween.Value`, `Tween.Progress` | 핸들러 안에서 현재 값, 보간 전 0~1000 진행도 |

- **실행 주체:** 타이머 동작은 서버에서(엔티티도 플레이어도 없이) 실행됩니다. 트윈 핸들러는 **대상으로서** 실행되어 `Entities.Self<…>()`와 상대 좌표 명령을 쓸 수 있습니다. 호출한 메서드의 **지역 변수**(`int`, `bool`, `Milli`, `Q16`)는 `Timer.After`(상수 지연), `Timer.Every`, `Tween` 핸들러에서 쓸 수 있고, 값은 **호출이 실행되는 시점에 복사**됩니다(이후에 바뀐 값은 보이지 않음). 그래서 `Later(3); Later(5);`는 각자의 값으로 실행됩니다. **엔티티**(`Player` 매개변수, `this` 등)도 호출마다 기억합니다. 트윈 핸들러에서 대상 자신은 캡처한 변수(하나에 틱당 약 3 명령)보다 `Entities.Self<…>()`가 저렴합니다. 비용: 캡처하는 호출은 만들 때 4 + (변수 수), 실행될 때 3 + (변수 수) 명령이 듭니다(`Timer.After`는 값을 `storage <ns>:timer`의 큐에 둡니다). 런타임 지연의 `Timer.After`와 구역·인터랙터블 핸들러는 지역 변수를 쓸 수 없습니다(컴파일 오류). 같은 `Timer.After` 호출이 같은 틱에 끝나면 지역 변수를 **캡처하지 않을 때**는 마인크래프트가 같은 `schedule`을 합쳐 한 번만 실행되고, 캡처할 때는 호출마다 실행됩니다.
- **트윈 값은 정수입니다.** 소수는 배율을 곱해서 쓰세요(예제는 천분율: `700`이 `0.7`). `from`과 `to`의 차이는 ±2,000,000까지입니다. 디스플레이 변환은 `Animate(ticks)`가 클라이언트에서 보간해 틱당 비용이 없으니 그쪽을 쓰고, `Tween`은 점수 같은 값에 씁니다. 같은 `Tween.Start` 호출을 같은 대상에 다시 부르면 처음부터 다시 시작합니다. `ticks`와 `ease`는 상수입니다.
- **비용:** `Timer`는 `schedule`을 써서 기다리는 동안 비용이 없습니다. `Cooldown`과 `Tween` 틱 함수는 **쿨다운이나 트윈이 진행 중일 때만** 돕니다. 쿨다운은 쓰는 이름마다 틱당 2 명령, 트윈은 `Tween.Start` 호출 지점마다 틱당 2 명령에 진행 중인 트윈 하나당 약 15 명령입니다.
- **버전:** 1.20.1 이상(`Timer.After`의 런타임 틱 값은 1.20.2+).

---

## RecipeLib, LootLib, AdvancementLib

레시피, 전리품 테이블, 발전 과제를 **정적 필드**로 씁니다. 컴파일러가 대상 버전마다 알맞은 JSON 파일을 만들고(형식은 1.20.5, 1.21.2, 26.2, 26.3 등에서 바뀌었습니다) 안에 쓰인 ID를 검사합니다.

```csharp
use RecipeLib;
use LootLib;
use AdvancementLib;
use PlayerLib;

static Recipe hammer = Recipe.Shaped("iron_pickaxe", "III", " S ").Key('I', "iron_ingot", "gold_ingot").Key('S', "stick");
static Recipe torches = Recipe.Shapeless("torch", "coal", "#planks").Count(8);
static Recipe leather = Recipe.Smoke("leather", "rotten_flesh", xp: 0.35f);

static LootTable prize = new LootTable()
    .Add("diamond").Chance(0.5f)                          // 절반의 확률로만 추첨에 들어감
    .Add("bread", weight: 5, min: 1, max: 3)
    .Pool(2).Add("stick").Nothing();                      // 따로 두 번 더 뽑음

static Advancement start = new Advancement("My pack", "Welcome", "map") { Background = "block/bricks", Toast = false, Announce = false }.Always();
static Advancement rich = new Advancement("Rich", "Get a diamond", "diamond") { Parent = start, Frame = Frame.Goal, Loot = prize }.Has("diamond");
static Advancement secret = new Advancement("Secret", "?", "ender_eye") { Parent = rich, Hidden = true };

[OnAdvancement(nameof(rich))] static void Rich(Player p) { p.SendMessage("부자네요"); }

[OnTrigger("prize")] static void Prize(Player p)
{
    prize.Give(p);                                        // Drop(위치), Fill(상자 위치)도 있음
    if (!secret.IsDoneBy(p)) secret.Grant(p);
}
```

- **이름:** 파일은 snake_case로 바꾼 `<네임스페이스>:<필드_이름>`입니다. `bladeRecipe`는 `mypack:blade_recipe`가 됩니다. 내용은 모두 필드의 초기값에 상수로 씁니다.
- **레시피:** `Shaped`, `Shapeless`, `Smelt`, `Blast`, `Smoke`, `Campfire`, `Stonecut`, `Smith`. 재료는 아이템 ID나 태그(`"#planks"`)이고, 여러 개를 쓰면 "이 중 아무거나"입니다. 1.21.2부터 태그는 혼자 써야 합니다. 게임은 재료의 종류만 비교하고 컴포넌트는 보지 않습니다. `Give` / `Take`는 레시피 북을 바꿉니다.
- **결과물, 전리품, 아이콘**에는 [아이템 오브젝트](#itemlib)도 쓸 수 있습니다: `Recipe.Shapeless(wand, "stick", "diamond")`. 레시피의 결과물로 쓰려면 1.20.5 이상이어야 합니다.
- **전리품 테이블:** `Pool`마다 따로 추첨하고, 한 번 굴릴 때 항목 하나를 고릅니다. `Chance`와 `KilledByPlayer`는 바로 앞의 풀이나 항목에 붙습니다. `AddTable`은 다른 테이블을 넣습니다. `new LootTable("entities/zombie")`는 그 바닐라 테이블을 **대신합니다**.
- **발전 과제:** 조건은 `Has`, `Kills`, `Crafts`, `Always`이고 모두 만족해야 합니다. `.Any()`를 붙이면 하나로 충분합니다. 조건이 없으면 `Grant`로만 줄 수 있습니다. 보상은 `Xp`, `Loot`, `Unlocks`(레시피)입니다.
- **`[OnAdvancement(nameof(필드))]`**는 플레이어가 그 발전 과제를 달성하면 그 플레이어로서 실행됩니다.
- **시뮬레이터:** `Grant`, `Revoke`, `IsDoneBy`, `[OnAdvancement]`는 동작합니다. 달성 조건, 조합, 전리품 추첨은 게임에서만 확인할 수 있습니다.

---

## TestLib

`mcs test`가 마인크래프트 없이 시뮬레이터에서 실행하는 테스트입니다.

```csharp
use TestLib;

static int deaths;
[OnDeath] static void Died() { deaths++; }
static int Cap(int v) => v > 20 ? 20 : v;

[Test] static void DamageIsCapped()
{
    Assert.Equal(20, Cap(35));
    Assert.Equal(5, Cap(5));
}

[Test] static void DeathsAreCounted()
{
    Sim.Do("join Steve");
    Wait(2);
    Sim.Do("die Steve");
    Wait(2);
    Assert.Equal(1, deaths);
}
```

`Died`가 실수로 두 번씩 센다면 이렇게 나옵니다:

```
$ mcs test game.mcs
ok   DamageIsCapped
FAIL DeathsAreCounted  game.mcs(13)
     game.mcs(19): Assert.Equal(1, deaths) — expected 1, got 2 [tick 4]
     output:
       [t0] * join Steve
       [t2] * die Steve

1 passed, 1 failed
```

- **`[Test]`**는 매개변수 없는 static 메서드에 붙입니다. 테스트마다 데이터팩을 불러온 **새 월드**에서 시작합니다(`Main`과 `[Load]`는 이미 실행됨). `Wait()`를 쓸 수 있습니다. `[Test(Ticks = 40)]`은 40틱 동안 더 진행하므로, 검사가 타이머 람다 안에 있을 때 씁니다.
- **`Assert`**: `True`, `False`, `Equal(기대값, 실제값)`, `NotEqual`, `Fail`. 모두 설명 문구를 덧붙일 수 있습니다. 검사가 실패해도 테스트는 계속됩니다. 검사가 한 번도 실행되지 않았거나 게임이 거부할 명령이 있어도 실패입니다.
- **`Sim.Do("…")`**는 `--do`와 같은 [플레이어 행동](compiling.md#9-테스트와-시뮬레이터)입니다. 이벤트는 다음 틱에 알아차리므로 검사하기 전에 `Wait()`하세요.
- **다른 빌드**에는 `[Test]` 메서드가 들어가지 않고, 다른 코드에 있는 `Assert` / `Sim` 호출도 명령을 만들지 않습니다.
- 프로젝트의 테스트는 **모든 버전 층에서** 실행됩니다. 테스트만 있는 파일은 [mcs.json](compiling.md#a-프로젝트-파일-mcsjson)의 `"tests"`에 적습니다. `--filter 글자`는 이름으로 테스트를 고릅니다. 실패한 테스트가 있으면 종료 코드는 1입니다.
- 시뮬레이터가 모르는 것(블록, 엔티티 NBT, 전리품)은 이 방법으로 검사할 수 없습니다.

---

## 라이브러리 확장하기

내장 선언은 [`src/Mcs.Compiler/Prelude.cs`](../../src/Mcs.Compiler/Prelude.cs)에 있습니다. 블록 클래스와 `EntityType`은 [`McData.cs`](../../src/Mcs.Compiler/McData.cs)의 `PreludeGen`이 데이터 파일 `src/Mcs.Compiler/Data/mcdata.json`으로 생성합니다.

| 어트리뷰트 | 의미 |
|---|---|
| `[Nbt(path, type)]` | 엔티티 NBT 경로 읽기/쓰기 |
| `[McAttribute(id)]` | 엔티티 속성(attribute) (`generic.` 없이 작성) |
| `[McId(id)]` | 블록 클래스 / 열거형 값의 마인크래프트 ID |
| `[State(name, values)]` | 블록 상태 속성 |
| `[Intrinsic(name)]` | 컴파일러가 직접 처리 (`Codegen.cs` / `Codegen.Libs.cs`) |

### 게임 데이터 갱신

새 마인크래프트 버전이 나오면:

1. 버전마다 데이터 생성기를 실행합니다: `java -DbundlerMainClass=net.minecraft.data.Main -jar server.jar --reports --output <gen>/<ver>/out`
2. `tools/probe_ids.sh`로 기능 플래그가 걸린 ID를 찾습니다. EULA에 동의한 서버 폴더가 필요합니다.
3. `python3 tools/gen_mcdata.py <gen>`을 실행합니다 (`--append`는 새 그룹만 추가하며, 그 버전의 보고서만 있으면 됩니다).

## 원시 컴포넌트

`Item` / `Text`에 속성이 없는 것은 컴포넌트를 직접 씁니다. VS Code 확장은 이 문자열을 전용 편집기로 고칩니다 (아이템 위에서 Ctrl+Alt+C, 텍스트 컴포넌트 위에서 Ctrl+Alt+T).

```csharp
static Item wand = new Item("blaze_rod[max_stack_size=1]");   // 1.20.5+; Player.Give / SetSlot에도 사용 가능
Tui.Print(Text.Raw("{\"text\":\"hi\",\"color\":\"red\"}"));   // 명령에 쓰는 그대로
```

문자열은 쓴 그대로 전달됩니다 (아이템 ID만 검사). 대상 버전에 맞게 쓰세요.
