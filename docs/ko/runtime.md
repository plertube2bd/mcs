# MC# 런타임 (mcs.jar)

MC# 데이터팩을 위한 서버 모드/플러그인입니다. **Fabric, NeoForge, Paper**용이 있고, 각 jar 하나가 **Minecraft 26.1 – 26.4.1**에서 동작합니다. 데이터팩은 이 jar 없이도 동작하며, 설치하면 다음 기능이 생깁니다.

1. **빠른 경로**: 일부 연산을 명령어 수십~수백 개 대신 한 단계로 계산합니다. 결과는 바닐라와 비트 단위로 같습니다.
2. **권한 3·4 명령어**: `Runtime.Sudo(...)`로 데이터팩 함수에서 `ban`, `op`, `whitelist`, `stop` 같은 명령을 실행합니다.
3. **함수 숏컷**: `/<네임스페이스>:<함수>`로 함수를 바로 실행합니다. `__`로 시작하는 경로는 숨깁니다.
4. **런타임 디버깅**: MC# 변수 이름으로 값 보기·바꾸기·감시, 함수 호출 추적, 프로파일
5. **인터프리터**: `/mcsi`로 MC# 코드를 대화형으로 실행합니다(OP 전용). 실행 중인 데이터팩의 변수와 메서드에 연결됩니다.

## 설치

`runtime/build.sh`로 빌드합니다(Java 25, Gradle 9 필요). 결과는 `runtime/dist/`에 생깁니다.

| 서버 | 파일 | 넣을 곳 | 필요한 것 |
|---|---|---|---|
| Fabric | `mcs-fabric.jar` | `mods/` | Fabric API |
| NeoForge | `mcs-neoforge.jar` | `mods/` | — |
| Paper | `mcs-paper.jar` | `plugins/` | — |

설정 파일은 처음 시작할 때 만들어집니다. Fabric·NeoForge는 `config/mcs-runtime.properties`, Paper는 `plugins/MCSRuntime/mcs-runtime.properties`입니다.

| 키 | 설명 | 기본값 |
|---|---|---|
| `sudo.enabled` | 데이터팩 함수의 권한 3·4 명령 허용 | `true` |
| `sudo.log` | sudo 명령을 서버 로그에 기록 | `true` |
| `shortcuts.enabled` | `/<ns>:<함수>` 숏컷 | `true` |
| `interpreter.permission` | `/mcsi`에 필요한 권한 레벨 | `2` |
| `debug.permission` | 디버거(`/mcs vars`, `watch`, `trace`, `profile` …)에 필요한 권한 레벨 | `2` |
| `interpreter.max-steps` | 인터프리터 입력 하나당 최대 반복 횟수 | `100000` |

## 데이터팩 쪽: 의존성 선언

`mcs.json`의 `"runtime"`(또는 `--runtime`)으로 정합니다.

| 값 | jar가 있을 때 | jar가 없을 때 |
|---|---|---|
| `optional` (기본) | 빠른 경로 사용 | 원래 명령어로 동작. 로드할 때마다 처음 접속한 플레이어(이미 접속해 있거나 가장 먼저 들어온 플레이어)에게 경고를 한 번 보여 줍니다: `[mcsRuntimeServices] Warn: There is not MC# Runtime Server Mod. Performance may be reduced, but there are no issues with the datapack.` |
| `required` | 빠른 경로 + `Runtime.Sudo` | **팩이 시작되지 않습니다.** 처음 접속한 플레이어에게 오류 메시지를 보여 주고(경고와 같은 방식), `Main`/`[Load]`를 실행하지 않으며, `[Tick]` 메서드는 바로 반환합니다. |
| `off` | 사용하지 않음 | — |

```json
{ "namespace": "game", "minecraft": "26.1-26.4.1", "runtime": "required" }
```

- jar는 26.1 이상에만 있으므로, 빠른 경로와 감지 코드는 26.1 이상 레이어에만 들어갑니다. `required`는 대상 범위가 26.1 이상이어야 합니다.
- jar 전용 명령(`mcs …`)은 모두 매크로 줄에 들어갑니다. 매크로 줄은 호출될 때만 파싱되므로, jar가 없는 서버에서도 함수 로드 오류가 나지 않습니다. 로드할 때 `<ns>:__rt/probe`가 jar의 프로토콜 버전을 묻고 결과를 `$__rt`에 둡니다.

### MC# API

```csharp
if (Runtime.IsAvailable) m.Console.WriteLine("mcs.jar 있음");   // 26.1 미만이나 "off"에서는 항상 false
Runtime.Sudo("whitelist on");                                   // "runtime": "required" 필요
Runtime.Sudo($"ban {name} 규칙 위반");                           // 실행 중 값도 가능 (매크로)
```

`Runtime.Sudo`는 권한 레벨 4로, 함수 안의 그 위치에서 바로 실행됩니다. **함수 파일 안에서만** 쓸 수 있고, 플레이어·콘솔·커맨드 블록은 `mcs sudo`를 쓸 수 없습니다. 26.3까지는 jar가 함수가 파싱되는 컴파일 컨텍스트에서만 이 명령을 허용하고, 26.4부터는 명령이 함수 밖에서 실행되기를 거부합니다. 단, 권한 2로 `/function`을 실행할 수 있는 사람은 그 함수 안의 sudo도 실행시킬 수 있습니다. 신뢰하는 데이터팩에만 쓰세요.

- **상수** 명령은 그대로 기록됩니다. 권한 2는 그 명령만 실행시킬 수 있습니다.
- **실행 중 값**이 있으면 매크로 줄이 되므로, 권한 2가 값 자리에 **아무 문자열이나** 넣어 호출할 수 있습니다 (`Runtime.Sudo($"ban {name} …")`이면 누구든 밴할 수 있습니다). 컴파일러는 경고하며, 명령 이름이나 `execute` / `return` 명령에 들어가는 값은 오류로 막습니다.
- jar는 **모든** 데이터팩의 **모든** 매크로 줄에 있는 `mcs sudo`를 받아들입니다. 직접 쓴 `asm $"{command}"` 같은 줄뿐 아니라, **컴파일러가 직접 만드는** `execute` 매크로 줄(실행 중 좌표·차원 등)도 해당하며, `Runtime.Sudo`를 쓰지 않는 팩도 마찬가지입니다. 따라서 위의 보호는 sudo 함수에만 적용되고 서버 전체를 지켜 주지는 않습니다. 권한 2에게 권한 4를 맡길 수 없다면 `sudo.enabled=false`로 두세요.
- 모드가 없으면 상수 sudo 함수(`__rt/sudo/<n>`)마다 `Failed to load function` 로그가 한 번 남습니다. 정상이며, 나머지 팩은 로드되고 "mcs.jar가 필요합니다" 안내도 표시됩니다.

### 빠른 경로가 적용되는 연산

| 연산 | 26.1–26.2 | 26.3+ |
|---|---|---|
| `Q16` `*` `/`, `Milli` `*` `/`, C# `int` `/` `%` | 빠른 경로 | `/compute`가 이미 한 명령이라 대부분 그대로 |
| `Math.Sin` / `Cos` / `Tan` | 빠른 경로 (표 + 보간과 같은 결과) | `/compute` |
| `NString.IndexOf` / `Contains` | 빠른 경로 | 빠른 경로 |

### CutsceneLib 액터 (프로토콜 2)

`Actor.WalkTo` / `Stop` / `Swing`([CutsceneLib](libraries.md#cutscenelib))은 액터로 실행되는 `mcs actor walk <x> <y> <z> <speed>` / `stop` / `swing main|off`를 씁니다. jar는 A* 경로(장애물 우회, 한 칸 오르기, 세 칸까지 내려가기)를 따라 걷게 하고, 걷는 동안 태그 `mcs.walking`을 유지합니다. 프로토콜 2가 필요합니다. 구버전 jar(프로토콜 1)에서는 빠른 경로는 그대로 되고 액터는 데이터팩 대체 동작(직선 걷기, `Swing`은 아무 일도 없음)을 씁니다. `"runtime": "required"`에서 액터를 쓰는 팩은 프로토콜 2를 확인합니다.

헬퍼 함수(`<ns>:__math/*`, `<ns>:__str/indexof`)의 첫 줄이 jar로 넘기고, jar는 그 헬퍼를 명령 하나하나 그대로 따라 계산합니다(스코어보드 `/`는 내림 나눗셈, 0으로 나누면 값 유지, 정수 오버플로 포함). `runtime/test/realtest.py`가 jar가 있을 때와 없을 때의 결과가 같은지 실제 서버에서 확인합니다.

## 네이티브 실행 (jit)

런타임이 있으면 MC# 데이터팩(`mcs/symbols.json`이 있는 네임스페이스)의 **계산만 하는 함수**를 Java로 실행합니다. 데이터팩을 바꾸거나 다시 컴파일할 필요가 없습니다.

- 대상: 모든 줄이 스코어, `data … storage`, `execute if|unless score|data … store … score|storage`, `function`(매크로 포함), `return`, `compute`·`say`·`tellraw`·`title`·`particle`·`playsound`로만 되어 있고, 부르는 함수도 모두 그런 함수. 엔티티·블록·`as`/`at`·`schedule`이 있는 함수는 바닐라 그대로입니다.
- 결과, 실패 처리, `return` 값, `max_command_sequence_length` 제한은 바닐라와 같게 맞췄습니다.
- 측정(Fabric 26.3, `runtime/test/bench.py`, 호출당 ms): 반복문 170.3 → 31.1 (5.5배), 배열 222.5 → 16.3 (13.6배), 재귀 97.8 → 23.7 (4.1배), 고정소수점 22.5 → 8.6 (2.6배), NArray 32.8 → 6.7 (4.9배), 문자열 5.7 → 1.6 (3.5배). 기하평균 4.9배 (NeoForge 4.7배, Paper 5.1배). 계산 위주의 벤치마크이며, 엔티티·블록을 다루는 코드는 거의 빨라지지 않습니다
- `/mcs trace`·`profile` 중에는 꺼집니다(바닐라 함수를 그대로 측정). `config/mcs-runtime.properties`의 `jit.enabled=false`로 완전히 끌 수 있습니다.
- 다른 모드나 도구가 개별 명령 실행을 가로채는 경우(명령 로깅 등), 네이티브 함수 안의 명령은 보이지 않습니다. `/debug function`도 끈 상태에서 쓰세요.

## 팩 제거

`/mcs remove <ns>` (OP 레벨 4, 함수에서는 실행 불가): 팩의 tick을 멈추고 [`<ns>:__uninstall`](language.md#제거-ns__uninstall)을 실행한 뒤 storage를 비우고 **데이터팩을 비활성화**합니다. 파일은 `datapacks` 폴더에 남으므로 `/datapack enable`로 다시 켤 수 있습니다(데이터는 새로 시작). 지원 이전에 빌드한 팩은 다시 빌드해 `/reload`한 뒤 제거하세요.

## 함수 숏컷

```
/game:start                 # = /function game:start
/game:give {item:"apple"}   # 매크로 인자
```

- `function`과 같은 권한(레벨 2)이 필요하고, 같은 순서로 실행됩니다(함수 안에서 써도 됩니다).
- 숨기는 것: 경로에 `__`로 시작하는 부분이 있는 함수, `minecraft:` 함수, MC# 팩에서 컴파일러가 만든 하위 함수(`main/_fn1`, `_wait0` …)
- 기존 명령과 이름이 겹치면 만들지 않습니다. `/reload`하면 다시 만듭니다.

## 디버거 (`/mcs`)

MC# 컴파일러가 `data/<ns>/mcs/symbols.json`에 변수와 메서드의 위치(스코어 홀더, 스토리지 경로, 함수 경로)를 적어 둡니다. 디버거와 인터프리터는 이 파일로 MC# 이름을 찾습니다.

| 명령 | 설명 |
|---|---|
| `/mcs version` | jar 버전, 로더, 프로토콜 |
| `/mcs packs` | 로드된 MC# 데이터팩 |
| `/mcs vars <팩> [메서드]` | 정적 변수(또는 그 메서드의 매개변수·지역 변수)와 값 |
| `/mcs get <팩> <이름>` / `/mcs set <팩> <이름> <값>` | 값 하나 읽기 / 쓰기. 이름은 `count`, `Cls.field`, `Main.n`(지역 변수) |
| `/mcs watch <팩> <이름>` | 값이 바뀔 때마다 알림 (`/mcs watch`만 쓰면 목록) |
| `/mcs unwatch [<팩> <이름>]` | 감시 중지 |
| `/mcs trace start [팩]` / `stop` | 함수 호출을 깊이별로 표시 (최대 300줄) |
| `/mcs profile start [팩]` / `stop` / `show` | 함수별 호출 수, 명령 수, 자체 시간(ms) |

추적과 프로파일은 켜져 있는 동안에만 함수를 감싸고, 끄면 원래 함수로 돌려놓습니다. 평소에는 속도에 영향이 없습니다.

## 인터프리터 (`/mcsi`)

```
/mcsi                       # 대화형 모드: 채팅이 MC# 코드가 됩니다. "exit"로 나가기
/mcsi run <코드>            # 한 번 실행 (콘솔에서도 가능)
/mcsi use <팩>              # 연결할 데이터팩 (로드된 MC# 팩이 하나면 자동)
/mcsi vars | reset | exit
```

```csharp
int x = 6 * 7;
print($"x={x}");               // m.Console.WriteLine도 가능
count += 10;                   // 연결된 팩의 정적 변수 (스코어에 바로 씁니다)
print(Add(2, 3));              // 팩의 메서드 호출 (매개변수 스코어 → 함수 실행 → 반환 스코어)
for (int i = 0; i < 3; i++) Spawn(i);
/say 명령어도 그대로          // "/"로 시작하는 줄은 마인크래프트 명령
int n = cmd("data get storage game:mcs v");   // 명령 결과
```

- **지원**: `int` `bool` `Q16` `Milli` `string` `var` 지역 변수, 연산자, `if` `while` `for` `do` `break` `continue`, 삼항 연산자, 캐스트, `$"…{식}…"`, `Math.*`, `m.Random`
- **팩과 연결**: 정적 변수(`int`/`bool`/`Milli`/`Q16`/`NString`)를 읽고 쓰고, `int`/`bool`/`Milli`/`Q16` 매개변수와 반환값을 가진 static 메서드를 호출합니다. 메서드는 실행하는 사람을 `@s`로 해서 끝까지 실행된 뒤 다음 문장으로 넘어갑니다.
- **지원하지 않음**: 클래스와 객체, `new`, `foreach`, `switch`, `Wait()`, 라이브러리 객체(`Player`, `Entity` …)는 쓸 수 없습니다. 이런 것은 `/명령어`나 팩의 메서드로 실행하세요.
- `int`는 32비트 오버플로이고, `/`·`%`는 연결된 팩의 설정을 따릅니다(기본은 내림, `"division": "csharp"`면 0 방향). 팩 변수에 쓸 때는 그 타입의 정밀도로 반올림됩니다.
- 명령은 실행한 사람의 권한으로 실행됩니다. 인터프리터를 써도 권한이 올라가지 않습니다.

## 테스트

```sh
runtime/build.sh
python3 runtime/test/realtest.py                       # Fabric·NeoForge·Paper × 26.1.2·26.2·26.3·26.4.1
python3 runtime/test/realtest.py --loaders paper --versions 26.3
python3 runtime/test/jitdiff.py                        # 네이티브 실행 대 바닐라: 스코어·storage·출력 비교
python3 runtime/test/bench.py [--no-mod]               # 속도 측정
```

서버는 `~/.cache/mcs/runtime-servers`에 한 번 내려받습니다. 각 서버에 테스트 팩 두 개(`runtime/test/rtcheck.mcs`, `rtsudo.mcs`)를 넣고 콘솔로 모든 기능을 확인합니다. 시뮬레이터(`tests/run.py`)에서는 `// @runtime`을 적은 테스트가 jar가 설치된 서버처럼 실행됩니다.

## 구조

| 폴더 | 내용 |
|---|---|
| `runtime/common/` | 공통 코드 (바닐라 Minecraft 클래스만 사용). 26.3 기준으로 컴파일하며, 26.4+에서 달라진 부분(나뉜 명령 트리, 리플렉션으로 접근)은 `Compat.java`에 있습니다. |
| `runtime/fabric/`, `neoforge/`, `paper/` | 로더별 연결 코드 (명령 등록, 틱, 채팅, 접속 종료) |
| `runtime/test/` | 실서버 테스트 |
