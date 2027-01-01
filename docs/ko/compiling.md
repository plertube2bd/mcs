# MC# 컴파일하기

MC# 소스 파일(`.mcs`)을 마인크래프트 데이터팩으로 컴파일하고 월드에 적용하는 방법을 설명합니다.

## 1. 준비물

| 항목 | 버전 | 비고 |
|---|---|---|
| MC# | | [설치](#3-컴파일)하면 따로 준비할 것이 없습니다 |
| .NET SDK | 8.0 이상 | 저장소의 `./mcs`를 쓰거나 컴파일러를 직접 빌드할 때만 필요합니다. `dotnet-install.sh --channel 8.0 --install-dir ~/.dotnet`으로 홈 디렉터리에 설치할 수 있습니다 |
| 마인크래프트 | Java Edition **1.20.1 – 26.4.1** | 서버와 싱글플레이 모두 지원합니다. 그 밖의 버전은 빌드 오류입니다. |

`./mcs` 스크립트는 `~/.dotnet`을 자동으로 찾으므로 `PATH`를 바꿀 필요가 없습니다.

## 2. 소스 작성

```csharp
// hello.mcs
use EntityLib;

public static void Main() {
    new Entity : Zombie x;
    x.maxHealth = 100f;
    x.Health = 100f;
    if (!m.SpawnEntityObject(x, GetWorldSpawn())) return;
    m.Console.WriteLine($"소환 완료. UUID : {string.join("", x.uuid)}");
}
```

## 3. 컴파일

빌드 방법은 두 가지이고, 결과는 같습니다. `build` 대신 `run`을 쓰면 빌드한 뒤 바로 시뮬레이터로 실행합니다 ([9절](#9-테스트와-시뮬레이터), [튜토리얼 8](tutorial/08-testing.md)).

```sh
./mcs run hello.mcs                       # 빌드 + 게임 없이 실행
./mcs run --ticks 40 --do "0 join Steve"  # mcs.json 프로젝트, 40틱, 대본 플레이어
```

### a) 프로젝트 파일 (`mcs.json`)

```json
{
  "namespace": "hello",
  "sources": ["src/*.mcs"],
  "output": "out/hello",
  "minecraft": "1.20.1-26.4.1"
}
```

```sh
./mcs build                 # ./mcs.json 사용
./mcs build path/mcs.json   # 다른 프로젝트 파일 사용
./mcs build --mc 1.21.4     # 명령줄 옵션이 프로젝트 파일보다 우선합니다
```

| 필드 | 설명 | 기본값 |
|---|---|---|
| `namespace` | 데이터팩 네임스페이스 (`a-z 0-9 _ . -`) | 첫 번째 소스 파일 이름 |
| `sources` | 파일, 폴더(안의 `.mcs` 전부), 또는 `dir/*.mcs` 패턴. `mcs.json` 기준 상대 경로 | `*.mcs` |
| `tests` | `mcs test`에만 쓰는 파일([TestLib](libraries.md#testlib)). 쓰는 법은 `sources`와 같습니다. `sources`에 포함되어 있어도 데이터팩에는 들어가지 않습니다. `--check`는 이 파일도 검사합니다. | — |
| `output` | 출력 폴더. `mcs.json` 기준 상대 경로 | `out/<네임스페이스>` |
| `minecraft` | 대상 버전 또는 범위 (아래 참고) | `1.20.1-26.4.1` |
| `resources` | 데이터팩에 그대로 복사할 폴더 (월드 생성, 태그 등) | — |
| `description` | `pack.mcmeta` 설명 | `MC# datapack: <ns> (...)` |
| `division` | `csharp`: `/`와 `%`가 C#과 같음(0 방향). `minecraft`: 스코어보드 연산 하나, 음의 무한대 방향(기본값, [나눗셈](language.md#나눗셈과-나머지) 참고) | `minecraft` |
| `runtime` | MC# 런타임 모드(mcs.jar, 26.1+): `optional`(설치되어 있으면 빠른 경로, 없으면 처음 접속한 플레이어에게 경고 한 번), `required`(모드가 있어야 팩이 시작됨, `Runtime.Sudo` 사용 가능), `off`. [런타임](runtime.md) 참고 | `optional` |
| `language` | 프로젝트가 요구하는 MC# 언어 버전 (`"3.0"`, `"1.0"`도 컴파일됨. 3.0 미만이면 `division` 기본값이 `csharp`). 컴파일러보다 높으면 오류 | — |
| `resourcepack` | 리소스팩 원본 폴더(`assets/…`). 데이터팩과 함께 `[PostEffect]` 효과까지 넣어 빌드. [리소스팩](resourcepack.md) 참고 | — |
| `resourcepackOutput` / `resourcepackZip` | 리소스팩 출력 폴더 / `.zip`도 만들기 | `<출력>_rp` / `false` |
| `deploy` / `world` | 빌드할 때마다 Prism Launcher 인스턴스(또는 게임 폴더)와 월드에 복사 | — |

### b) 명령줄

```sh
./mcs hello.mcs -o out/hello --mc 1.20.1-26.4.1
```

| 옵션 | 설명 | 기본값 |
|---|---|---|
| `<file.mcs ...>` | 소스 파일. 여러 개를 넘기면 하나의 데이터팩으로 묶입니다. | (필수) |
| `--mc <버전>` / `--mc <최소>-<최대>` | 대상 마인크래프트 버전 또는 범위 | `1.20.1-26.4.1` |
| `--division csharp\|minecraft` | `/`와 `%`의 반올림 방식 (`mcs.json`의 `division`과 같음) | `minecraft` |
| `-O0`, `--no-optimize` | 명령 최적화를 끕니다. 데이터팩 동작이 이상할 때 최적화 때문인지 확인하는 용도 | 최적화 켬 |
| `--runtime optional\|required\|off` | MC# 런타임 모드 의존성 (`mcs.json`의 `runtime`과 같음, [런타임](runtime.md) 참고) | `optional` |
| `--language <x.y>` | 프로젝트가 요구하는 MC# 언어 버전 (`mcs.json`의 `language`와 같음) | — |
| `--version` | MC# 언어 버전과 컴파일러 버전 출력 | — |
| `--resourcepack <dir>`, `--rp-out <dir>`, `--rp-zip` | 리소스팩 (`mcs.json`과 같음) | — |
| `--deploy <인스턴스>`, `--world <이름>` | Prism Launcher 인스턴스·게임 폴더에 복사 | — |
| `-o`, `--out <dir>` | 출력할 데이터팩 폴더 | `out/<네임스페이스>` |
| `-n`, `--namespace <ns>` | 데이터팩 네임스페이스 | 첫 번째 파일 이름 |
| `--versions` | 지원 버전, 팩 포맷, `#if` 심볼 목록 출력 | — |
| `--emit-csharp` | MC# 문법이 변환된 C# 코드 출력 (디버깅용) | — |
| `--check` | 에러만 확인하고 아무것도 쓰지 않음 (에디터용) | — |
| `--stdin <file>` | `<file>`의 내용을 디스크 대신 표준입력에서 읽음 (저장 안 한 에디터 내용) | — |
| `--api-docs` | 내장 API 레퍼런스([docs/api.md](../api.md))를 출력 | — |

`mcs run`에서만 쓰는 옵션: `--ticks <n>` (실행할 틱 수), `--do "<틱> <행동>"` (대본 행동, 여러 번 가능), `--format <n>` (실행할 팩 포맷 층). 소스의 `// @do`, `// @ticks` 주석도 같은 일을 하며, 명령줄에 `--do`, `--ticks`를 쓰면 그쪽이 대신합니다. `mcs run 파일.mcs`(mcs.json 없이 파일만)는 `--mc`를 주지 않으면 최신 버전 하나만 대상으로 빌드하므로 실행 중 값(함수 매크로)이 따로 옵션 없이 동작합니다. `mcs build`와 프로젝트는 기본 범위 1.20.1 – 26.4.1 그대로입니다.

## 최적화

컴파일러는 기본으로 생성한 명령을 줄입니다(모드 없이 바닐라에서 효과가 있습니다).

- 한 함수에서만 쓰는 임시 스코어를 없애고, `if`/`else`의 중간 플래그를 조건으로 바꿉니다.
- 명령 하나짜리 함수 호출은 그 명령으로 바꿉니다(반복문은 한 바퀴에 함수 호출이 하나 줄어듭니다).
- 재귀 호출 때는 호출 뒤에도 필요한 임시값만 저장합니다.
- 배열 인덱스 탐색은 찾으면 바로 끝납니다(1.20.3+).
- `int`의 `+`, `-`, `*`는 명령이 가장 적은 모양으로 바꿉니다(`a * b + a * c` → `a * (b + c)`). 여러 문장에 걸쳐서도 합니다. 같은 값을 내는 식들을 E-Graph에 모은 뒤 가장 싼 것을 고릅니다. `/`와 `%`는 값이 넘치거나 버려질 때 결과가 달라질 수 있어서 바꾸지 않습니다.
- 같은 `Milli`·`Q16` 곱셈, 나눗셈, 사인, 코사인, 탄젠트는 값이 그대로인 동안 한 번만 계산합니다. 매번 버림이 있으므로 순서는 바꾸지 않습니다.
- 아무도 읽지 않는 지역 변수(디버깅하다 남은 것 등)는 아예 쓰지 않습니다. 초기값에 있는 메서드 호출은 그대로 실행하고, 정적 필드와 `volatile` 변수는 항상 남깁니다.
- 26.3+의 `Q16` 곱셈에서 0인 항을 뺍니다.

계산 결과는 같습니다. 달라지는 것은 명령 수(`maxCommandChainLength`에 더 늦게 걸림)와, 이름 없는 임시 스코어·함수 파일의 모양입니다. 임시 스코어나 `_if`·`_loop` 같은 생성 함수에 기대는 코드는 만들지 마세요. `-O0`으로 끕니다.

## 4. 대상 버전과 분기

빌드는 **버전별로 분기**됩니다. 컴파일러는 모든 버전이 공통으로 가진 기능(교집합)만 쓰지 않습니다. 대상 범위 안의 버전 그룹마다 코드를 한 번씩 컴파일하고, 각 그룹이 지원하는 가장 좋은 명령어를 사용합니다. 결과가 똑같은 그룹은 하나로 합쳐집니다.

```
$ ./mcs build
Build succeeded: out/versions (Minecraft 1.20.1 – 26.4.1)
  base           1.20.1             3 functions
  mcs_1_20_2     1.20.2-1.20.6      4 functions
  mcs_1_21       1.21-1.21.1        4 functions
  mcs_1_21_2     1.21.2-1.21.8      4 functions
  mcs_1_21_9     1.21.9-26.4.1        6 functions
```

- **범위(`1.20.1-26.4.1`)** 를 지정하면 데이터팩 하나가 만들어집니다. 각 분기는 버전별 오버레이 폴더에 들어가고, 마인크래프트가 알맞은 분기를 자동으로 고릅니다.
- **단일 버전(`1.21.4`)** 을 지정하면 그 버전 전용 데이터팩이 오버레이 없이 만들어집니다.
- **1.20.1 – 26.4.1 밖의 버전**(예: `1.19.4`, `26.5`)은 빌드 오류입니다.

### 컴파일러가 자동으로 분기하는 항목

| 버전 | 달라지는 점 | MC#의 처리 |
|---|---|---|
| 1.20.2+ | 함수 매크로 | 실행 중 값으로 속성 설정 가능 (`x.maxHealth = hp;`) |
| 1.21+ | `functions/` 폴더가 `function/`으로 변경 | 알맞은 폴더에 출력 |
| 1.21.2+ | 속성 ID에서 `generic.` 제거, `boat` → `oak_boat` | 알맞은 ID로 출력 |
| 1.21.9+ | `pack.mcmeta`가 `min_format`/`max_format` 사용 | 알맞은 필드로 출력 |
| 1.21.9+ | 스폰 청크 삭제 (`#load` 실행 시점에 로드된 청크가 없음) | `GetWorldSpawn()`을 쓰거나 엔티티 소환·블록 설치를 하면 스폰 청크를 forceload하고, 로드가 끝난 뒤 `Main` 시작 |
| 26.3+ | `/compute` (숫자 제공자 식) | `Q16` `*` `/`, C# `int` `/` `%`, `Math.Sin/Cos/Tan`이 도우미 함수 대신 명령 하나로 |
| 26.4+ | 바닐라 정점 셰이더 `core/screenquad`가 `core/screentriangle`로 변경 | 후처리 효과에 알맞은 이름을 쓰고, 두 버전에 걸친 범위는 리소스팩 오버레이로 나눔 |
| 26.4+ | 소리 `intentionally_empty` 삭제, 사인 표를 가장 가까운 항목으로 읽음 | 무음 우클릭 아이템과 `Math.Sin/Cos/Tan`을 버전에 맞게 출력 |

### 코드 안에서 분기하기 (`#if`)

버전 그룹마다 `MC_<버전>_OR_GREATER` 형식의 심볼이 정의됩니다 (.NET의 `NET6_0_OR_GREATER`와 같은 방식). C#의 `#if`로 사용합니다:

```csharp
Milli hp = 30f;
#if MC_1_20_2_OR_GREATER
    hp = hp + 20f;
    h.maxHealth = hp;        // 실행 중 값 → 매크로 사용 (1.20.2+)
#else
    h.maxHealth = 30f;       // 1.20.1에는 매크로가 없어 상수만 가능
#endif
```

범위 안의 일부 버전에 없는 기능을 쓰면, 오류 메시지에 해당 버전이 표시됩니다:

```
macro.mcs(5,19): error MCS: [1.20.1] Setting maxHealth from a runtime value needs function macros (1.20.2+). Use '#if MC_1_20_2_OR_GREATER' or raise the minimum target version.
```

해결 방법은 두 가지입니다. 코드를 `#if`로 감싸거나, 최소 버전을 올리면 됩니다 (`--mc 1.20.2-26.4.1`).

심볼은 **팩 포맷 그룹의 첫 버전**에만 있습니다. `./mcs --versions`로 목록을 볼 수 있습니다:

```
MC_1_20_1_OR_GREATER  MC_1_20_2_OR_GREATER  MC_1_20_3_OR_GREATER  MC_1_20_5_OR_GREATER
MC_1_21_OR_GREATER    MC_1_21_2_OR_GREATER  MC_1_21_4_OR_GREATER  MC_1_21_5_OR_GREATER
MC_1_21_6_OR_GREATER  MC_1_21_7_OR_GREATER  MC_1_21_9_OR_GREATER  MC_1_21_11_OR_GREATER
MC_26_1_OR_GREATER    MC_26_2_OR_GREATER    MC_26_3_OR_GREATER
```

## 5. 오류

빌드에 실패하면 `파일(줄,열): error MCS: 메시지` 형식으로 오류를 출력하고 종료 코드 1로 끝납니다. 데이터팩은 만들어지지 않습니다.

- `CSxxxx`로 시작하는 오류는 Roslyn이 보고한 C# 타입·문법 오류입니다.
- 그 밖의 오류는 마인크래프트(또는 대상 버전 중 일부)에서 표현할 수 없는 기능을 사용했다는 뜻입니다.
- `[1.20.1]`처럼 앞에 버전이 붙은 오류는 그 버전에만 해당합니다.
- 명령줄, 파일 이름, `mcs.json` 설정이 잘못되면 한 줄로 알려 줍니다: `error: File not found: helo.mcs. Did you mean hello.mcs?`
- "This is a bug in MC#"는 그 위치에서 컴파일러 자체가 실패했다는 뜻입니다. 코드와 함께 [신고해 주세요](https://github.com/plertube2bd/mcs/issues). 환경 변수 `MCS_DEBUG=1`을 주면 컴파일러와 시뮬레이터가 자세한 기술 정보를 모두 출력합니다.
- **경고**(`파일(줄,열): warning MCS: …`)는 빌드를 멈추지 않습니다. 지금은 폐지 예정인 이름을 알려 줍니다: `float` / `double`은 아직 동작하지만 `Milli` / `Q16`으로 바꿔야 합니다.

## 6. 월드에 적용

1. 출력 폴더(예: `out/hello`)를 `<월드>/datapacks/` 안에 복사합니다.
2. 게임에서 `/reload`를 실행합니다. 새로 만드는 월드에서는 자동으로 로드됩니다.
3. `/datapack list enabled`로 활성화되었는지 확인합니다. `file/hello`로 표시됩니다.

데이터팩이 로드되면:
- `Main()`이 자동으로 실행됩니다 (`/reload`할 때마다 다시 실행됩니다).
- `[Load]`가 붙은 메서드는 로드할 때, `[Tick]`이 붙은 메서드는 매 틱마다 실행됩니다.
- 모든 메서드는 `/function <ns>:<메서드 이름>`으로 직접 호출할 수도 있습니다. 이름은 snake_case로 바뀝니다: `SpawnBoss` → `/function hello:spawn_boss`.

## 7. 출력 구조

```
out/hello/
├── pack.mcmeta                    # 지원 범위 + 오버레이 목록
├── data/                          # 기본 레이어 (가장 낮은 버전 그룹)
│   ├── hello/functions/
│   │   ├── __load.mcfunction      # 초기화(스코어보드, 상수, static 필드) + Main 호출
│   │   ├── main.mcfunction
│   │   └── main/_if0.mcfunction   # 제어 흐름용으로 생성된 하위 함수
│   └── minecraft/tags/functions/load.json, tick.json
├── mcs_1_21/data/...              # 1.21+ 오버레이 (function/ 폴더)
├── mcs_1_21_2/data/...            # 1.21.2+ 오버레이
└── mcs_1_21_9/data/...            # 1.21.9+ 오버레이
```

어떤 오버레이가 생기는지는 코드에 따라 다릅니다. 결과가 같은 분기는 합쳐집니다.

### 이름 규칙

| 항목 | 이름 |
|---|---|
| 스코어보드 objective | `mcs.<ns>` |
| 지역 변수 | `$<메서드>.<변수>` (예: `$main.sum`) |
| static 필드 | 최상위: `$static.<필드>`, 클래스 안: `$static.<네임스페이스·바깥 클래스·클래스>.<필드>` (예: `$static.lamps.state.lit`) |
| 반환값 / 임시값 | `$<메서드>#ret`, `$<메서드>#t0` |
| Entity 변수 태그 | `mcs.<ns>.<메서드>.<변수>` |
| 스토리지 | `<ns>:mcs` |

디버깅할 때는 게임에서 `/scoreboard players get $main.sum mcs.hello`처럼 값을 확인할 수 있습니다.

## 8. 컴파일러 직접 빌드하기

```sh
cd src/Mcs.Compiler
dotnet build -c Release
dotnet bin/Release/net8.0/mcs.dll ../../examples/hello.mcs -o ../../out/hello
```

**`mcs` 명령으로 설치.** 설치 도구가 미리 빌드된 릴리스(약 60 MB, SHA-256 체크섬으로 확인)를 내려받아 시험하고, `PATH`를 설정하고, VS Code가 있으면 확장도 설치합니다. 묻는 것도, 미리 준비할 것도 없습니다. .NET과 Python이 들어 있습니다. Linux(x64, ARM64, glibc), macOS(Apple 실리콘, Intel), Windows(x64, ARM에서도 사용)용이 있습니다. 그 밖의 환경이거나 내려받지 못하면 소스에서 빌드합니다.

내려받은 스크립트라서 Windows가 경고할 수 있습니다. "추가 정보"를 누르고 "실행"을 선택하세요.

**소스에서 빌드하려면** git 저장소 안에서 `./install.sh`, `./install.zsh`, `install.cmd`를 실행하거나 `--build`를 붙입니다. .NET 8 SDK가 필요하고(없으면 설치를 제안), 무언가를 바꾸기 전에 먼저 묻습니다.

| 운영체제 | |
|---|---|
| Linux | `curl -fsSL https://raw.githubusercontent.com/plertube2bd/mcs/main/install.sh \| bash` |
| macOS | `curl -fsSL https://raw.githubusercontent.com/plertube2bd/mcs/main/install.zsh \| zsh` |
| Windows | [install.cmd](https://github.com/plertube2bd/mcs/releases/latest/download/install.cmd)를 내려받아 더블 클릭 |

| 옵션 | 뜻 |
|---|---|
| `--yes` | 묻지 않음 |
| `--prefix <폴더>` | 설치 위치 변경 (기본 `~/.local`, Windows는 `%LOCALAPPDATA%\mcs`) |
| `--uninstall` | 제거 (설치할 때와 같은 `--prefix`) |
| `--no-path` | `PATH`와 셸 설정 파일을 건드리지 않음 |
| `--no-vscode` | VS Code 확장을 설치하지 않음 |
| `--no-update-check` | 하루 한 번 업데이트 확인을 끔 |
| `--prebuilt` | git 저장소 안에서도 릴리스를 설치 |
| `--build` | 소스에서 빌드 |
| `--from-github` | GitHub `main`의 소스를 내려받아 빌드 |

**VS Code 확장:** VS Code(Insiders, VSCodium 포함)가 있으면 설치 도구가 [확장](../../editors/vscode/README.md)도 설치합니다. 소스에서 빌드할 때는 먼저 묻고 확장도 빌드하며, 여기에는 Python 3과 Node.js가 필요합니다.

업데이트하려면 설치 도구를 다시 실행합니다. **업데이트 확인:** `mcs update-check`는 새 릴리스가 있는지, 소스에서 빌드했다면 GitHub `main`에 내 빌드에 없는 커밋이 있는지 알려 줍니다. 허용하면(소스 빌드 때의 질문 또는 `--yes`), 설치된 `mcs`가 터미널에서 빌드한 뒤 하루 한 번 스스로 확인합니다. 커밋 ID만 전송하며, 인터넷이 없으면 아무것도 하지 않습니다. `--check`(편집기), 출력을 넘겨받는 경우, CI에서는 실행되지 않고, `MCS_NO_UPDATE_CHECK=1`로 끌 수 있습니다.

| 파일 | 역할 |
|---|---|
| `Versions.cs` | 버전 표와 버전별 기능. **버전 분기는 전부 여기서 결정됩니다.** |
| `Preprocessor.cs` | MC# 전용 문법(`use`, `new T : K x;`, `asm`, 최상위 `asm` / `m.Mount`)을 C#으로 변환 |
| `Prelude.cs` | 내장 라이브러리의 C# 선언 ([라이브러리 레퍼런스](libraries.md) 참고) |
| `Codegen.cs` | 구문 트리 → mcfunction (언어 핵심) |
| `Codegen.Libs.cs` | BlockLib / PlayerLib / TuiLib / SpawnEntity / SetWorldSpawn |
| `Codegen.Math.cs` | `Q16`(Q15.16) 곱셈/나눗셈 헬퍼, C# 정수 나눗셈 헬퍼, MathLib (sin/cos/tan 룩업 테이블) |
| `Codegen.Gui.cs` | GuiLib (표시 슬롯, `Board`, `BossBar`) |
| `Codegen.Array.cs` | 쓰기 가능한 배열 (원소 스코어, 런타임 인덱스 탐색 트리와 매크로) |
| `Codegen.ByReference.cs` | `ref` / `out` 거부 (값은 복사됨) |
| `Codegen.Volatile.cs` | `volatile` 변수 |
| `ConstDivision.cs` | C#과 반올림이 다른 상수 나눗셈을 미리 계산 |
| `Optimizer.Macro.cs` | 연속된 함수 매크로 점수 읽기를 하나로 합침 |
| `Codegen.Objects.cs` | ItemLib, 오브젝트 한 번만 사용 규칙 (`Clone`, `Dispose`, 실행 시간 검사) |
| `Codegen.Events.cs` | 플레이어 이벤트 (`[OnJoin]`, `[OnDeath]`, …) |
| `Codegen.Mount.cs`, `Mount.cs` | `m.Mount` 연결, 스코어보드 클래스 (`class X : dummy`, 필드 자동 선언) |
| `McData.cs`, `Data/mcdata.json` | 버전별 블록·아이템·엔티티·효과 데이터, 블록 클래스 생성 |
| `Datapack.cs` | 분기 병합, 오버레이, pack.mcmeta, 파일 출력 |
| `Program.cs` | CLI, `mcs.json` |
| `tools/mcsim.py`, `tools/mcreal.py`, `tests/run.py` | 시뮬레이터, 실제 서버 실행기, 테스트 러너 (9절) |
| `editors/vscode/` | VS Code 확장 (10절) |

새 마인크래프트 버전을 지원하려면 `Versions.Releases`에 한 줄을 추가하세요. 새 버전에서 동작이 바뀌었다면 `TargetProfile`에 속성을 추가하면 됩니다.

## 9. 테스트와 시뮬레이터

**내 프로젝트:** `mcs test`가 `mcs.json`(또는 `mcs test file.mcs`)의 [`[Test]` 메서드](libraries.md#testlib)를 시뮬레이터에서 모든 버전 층마다 실행합니다. `--only 이름,다른이름`은 그 테스트만 실행하고, `--json`은 테스트마다 JSON 한 줄을 출력합니다(편집기용). 이 절의 나머지는 MC# 자체의 테스트에 대한 설명입니다.

```sh
python3 tests/run.py              # 전체 실행 (컴파일러를 먼저 빌드)
python3 tests/run.py arrays wait  # 이름에 "arrays"나 "wait"가 들어간 케이스만
python3 tests/run.py -u           # 기대 출력 다시 쓰기 — 그 뒤 git diff로 꼭 확인
```

| 폴더 | 검사 내용 |
|---|---|
| `tests/cases/*.mcs` | 전체 버전 범위로 컴파일한 뒤, 빌드가 만든 **모든 버전 레이어에서 시뮬레이터로 실행**합니다. 출력이 `<이름>.out`과 같아야 합니다. 레이어마다 동작이 다르면(예: `belowName` / `below_name`) `.out` 파일에 레이어별 `=== format N ===` 구역이 생깁니다. |
| `tests/errors/*.mcs` | 컴파일이 실패해야 하고, 모든 `// @error <텍스트>` 줄이 에러에 나와야 합니다. |
| `examples/*.mcs` | 컴파일되어야 합니다. |

케이스 안의 지시문: `// @mc 1.20.2-26.4.1`(버전 범위), `// @ticks 100`(시뮬레이션 길이. 기본은 예약된 작업이 없을 때까지, `[Tick]` 메서드가 있으면 20틱), `// @do 5 die Steve`(플레이어 행동 스크립트, 여러 줄 가능 — 아래 참고), `// @warning <텍스트>`(빌드가 이 경고를 출력해야 함), `// @real load`(실제 서버에서는 로드만 검사 — 시뮬레이터에 없는 블록이나 엔티티 NBT에 기대는 케이스용).

**시뮬레이터**(`tools/mcsim.py`)는 빌드된 데이터팩을 마인크래프트 없이 실행합니다:

```sh
python3 tools/mcsim.py out/hello               # 가장 최신 버전 레이어
python3 tools/mcsim.py out/hello --format 15   # 1.20.1 기준
python3 tools/mcsim.py out/hello --ticks 100
```

- **시뮬레이션하는 것:** 스코어보드(32비트 오버플로, 내림 나눗셈), data storage와 함수 매크로, `compute`(26.3: 32비트 float 계산과 게임의 사인 표까지 비트 단위로 동일), `function` / `schedule` / `#tick` / `#load`, `execute`(`if`/`unless score|entity|data`, `as`, `store …`), `tellraw` / `say`, 간단한 엔티티 모델(`summon`, `tag`, `kill`, `type=` `tag=` `name=` `scores=` `limit=` 셀렉터), 스크립트로 넣는 플레이어. `maxCommandChainLength`도 적용해서 무한 루프가 드러납니다.
- **하지 않는 것:** 블록, 위치, 엔티티 NBT (플레이어는 스크립트로 넣을 때만 존재). 이런 명령어는 `> <명령어>`로 출력되어 실행 기록 역할을 합니다. 마인크래프트가 거부할 명령어는 `! <오류>`로 출력됩니다.
- 틱 순서는 게임과 같습니다: `#tick` 함수 먼저, 그다음 예약된 함수.
- **플레이어 스크립트** (`--do "틱 행동"` 또는 테스트의 `// @do`, 0틱 = load 전): `join 이름`, `leave 이름`, `die 이름`, `respawn 이름`, `kill 이름`(그 플레이어가 무언가를 처치), `use 이름 아이템`, `stat 이름 criterion [N]`, `trigger 이름 objective [set|add N]`, `click 이름`(들고 있는 아이템으로 우클릭), `hold 이름 슬롯`, `offhand 이름 슬롯`, `interact 이름 태그` / `attack 이름 태그`(그 태그가 있는 interaction 엔티티를 우클릭 / 때림), `move 이름 X Y Z`, `look 이름 YAW PITCH`(yaw 0은 남쪽, -90은 동쪽, pitch -90은 위). 엔티티와 플레이어는 위치와 회전을 가집니다: `positioned`, `rotated`, `facing`, `anchored eyes`, `align`, `~`/`^` 좌표, `tp`, `distance=`, `sort=`가 동작합니다(플레이어의 눈은 발 위 1.62). 블록, 충돌, 스스로 움직이는 동작은 없습니다. 플레이어는 인벤토리가 있습니다 (`/give`로 채워지고 `if items`, `nbt={SelectedItem:…}`로 읽힘). 통계는 해당 criterion의 모든 objective에 반영되고, `/trigger`는 `enable`이 필요하며, `@e`는 죽은 플레이어를 고르지 않고, 특정 플레이어에게 보낸 메시지는 `to Steve: …`로 출력됩니다.

### 실제 마인크래프트 서버

시뮬레이터는 컴파일러와 같은 명령어 이해를 바탕으로 만들었기 때문에, 컴파일러가 틀린 명령어가 시뮬레이터에서도
통과할 수 있습니다. `--real`을 붙이면 모든 케이스와 예제를 **실제 바닐라 서버**(화면 없음, `tools/mcreal.py`)에서도 실행합니다:

```sh
python3 tests/run.py --real                              # 팩 포맷마다 최신 릴리스 하나씩 (서버 15개)
python3 tests/run.py --real --versions=1.20.1,1.21.11    # 이 버전만
python3 tests/run.py --real --servers=2 arrays           # 서버 2개씩 동시에, "arrays"만
```

- Java(21+, 26.x는 25)가 필요하고, 처음 쓰는 버전은 인터넷에서 받습니다. 서버 jar는 Mojang에서 한 번 받아 `~/.cache/mcs/servers`에 보관합니다.
- 팩을 하나씩 켜서 실행하고 다시 끕니다. 1.20.3+에서는 서버를 멈춘 뒤 `tick step`으로 진행해서 시뮬레이터와 정확히 같은 틱만큼 실행합니다. 1.20.1/1.20.2는 실제 시간으로 실행합니다.
- **실패 조건:** 그 팩에 대해 서버가 남긴 ERROR/WARN 로그(파싱이 안 되는 함수, 잘못된 태그·발전과제·오버레이 등), 그리고 **시뮬레이터와 다른 점수**(`$x` / `#x` 같은 가짜 플레이어, `scoreboard players list`로 읽음).
- 플레이어 스크립트(`// @do`)나 `// @real load`가 있는 케이스는 로드 검사만 합니다 (서버에 플레이어가 없음). 1.20.1/1.20.2의 `[Tick]` 케이스도 마찬가지입니다.

## 10. 에디터 지원 (VS Code)

```sh
python3 editors/vscode/install.py              # .vsix를 만들고 `code`로 설치
```

내 코드와 MC# API의 **자동 완성, 설명 표시, 정의로 이동, 모든 참조 찾기**와, 사이드바의 **API 찾기**(이름, 마인크래프트 명령어, 설명으로 검색)를 제공합니다. 언어 서버 `mcs lsp`(표준 입출력을 쓰는 LSP)를 사용하며, 다른 편집기에서도 실행할 수 있습니다.

테스트 패널에서 `[Test]`를 실행하면 실패한 줄에 이유가 표시됩니다. 파일을 시뮬레이터에서 **실행**하는 버튼과 프로젝트를 월드에 **배포**하는 버튼도 있습니다. **asm 변환기**(*MC#: asm을 MC#으로 변환*)는 단순한 명령을 API 코드로 바꿉니다. 전후를 나란히 보여 주고, 프로젝트의 모든 버전에서 같은 명령으로 컴파일되는 것만 변환합니다. 텍스트, 아이템, 조합법, 전리품 표 등 데이터팩 파일의 **편집기**도 들어 있습니다(ddavid050a의 Datapack EditER, 사용 통계 전송은 제거).

**입력하는 동안 에러 표시**(확장이 저장하지 않은 내용으로 컴파일러를 `--check` 실행. `mcs.json`이 있으면 프로젝트 전체 검사), C# + MC# 문법 강조(`asm` 내용은 mcfunction으로), 스니펫, `mcs.json` 검증, 빌드 작업용 `$mcs` 문제 매처를 제공합니다. [editors/vscode](../../editors/vscode/README.md) 참고.

**추천하는 커뮤니티 확장:** commandberry님의 [MC# Library Support](https://marketplace.visualstudio.com/items?itemName=commandberry.mcsharpsupport)는 문법 강조, Core API 자동 완성, 마우스를 올리면 나오는 문서를 더해 줍니다. 이 프로젝트가 아니라 커뮤니티 구성원이 만들었고, Microsoft VS Code 1.150 이상이 필요합니다(Open VSX에 없어서 VSCodium과 "Code - OSS" 빌드에서는 설치할 수 없습니다). 설치 도구가 MC# 확장 다음에 설치를 제안합니다(기본값은 아니오, `--yes`는 설치). 두 확장 모두 `.mcs` 파일을 자신의 언어로 등록하고 **함께 써서 확인해 보지는 않았습니다.** 편집기가 엉뚱한 쪽을 고르면 `"files.associations": { "*.mcs": "mcs" }`(이 프로젝트의 확장) 또는 `"*.mcs": "mcsharp"`(commandberry님의 확장)로 정하세요. `--uninstall`은 이 확장을 제거하지 않습니다.

## 11. Claude Code

```
/plugin install mcs --marketplace plertube2bd/mcs
```

Claude에게 MC#을 가르쳐, 모든 것을 `asm`으로 쓰지 않고 라이브러리를 쓰게 하는 플러그인입니다. `/mcs <할 일>`은 코드를 작성하고, `/mcs check`는 프로젝트의 `asm` 중 MC# API가 있는 것을 보여 줍니다. Claude가 파일을 고칠 때마다 방금 쓴 `asm` 중 API가 있는 줄을 알려 줍니다. 꼭 필요한 `asm`은 그 줄이나 그 위, 또는 메서드 위에 `// asm: <이유>`를 달면 검사에서 빠집니다. PATH에 있는 `mcs`와 Python 3이 필요합니다. [editors/claude-code](../../editors/claude-code/README.md) 참고.
