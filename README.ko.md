# MC# (MCS)

[English](README.md) · 한국어

C#처럼 생긴 언어로 쓰면 마인크래프트 **바닐라 데이터팩**(`.mcfunction`)으로 컴파일합니다. 현재 언어 버전은 **MC# 3.9**입니다([명세](docs/ko/spec.md), `mcs --version`).

- **대상:** Minecraft Java **1.20.1 – 26.4.1**. 버전마다 다른 명령은 컴파일러가 맞춥니다.
- **의존성 없음:** 바닐라 명령만 출력합니다. 선택 사항인 [MC# 런타임](docs/ko/runtime.md)(`mcs.jar`, Fabric / NeoForge / Paper, 26.1+)을 설치하면 계산이 빨라지고 디버거·인터프리터 등이 생깁니다.
- **게임 없이 확인:** `mcs run`이 데이터팩을 시뮬레이터에서 실행합니다.

## 5분 시작

```csharp
public static void Main()
{
    int sum = 0;
    for (int i = 1; i <= 10; i++) sum += i;
    m.Console.WriteLine($"합계: {sum}");
}
```

```sh
./mcs run hello.mcs                 # 게임 없이 실행
./mcs hello.mcs -o out/hello        # out/hello 를 월드의 datapacks 에 복사하고 /reload
```

설치 없이 저장소의 `./mcs`를 써도 됩니다. .NET 8 SDK가 필요하고, `mcs run`에는 Python 3도 필요합니다.

## 설치

| 운영체제 | |
|---|---|
| Linux | `curl -fsSL https://raw.githubusercontent.com/plertube2bd/mcs/main/install.sh \| bash` |
| macOS | `curl -fsSL https://raw.githubusercontent.com/plertube2bd/mcs/main/install.zsh \| zsh` |
| Windows | [install.cmd](https://github.com/plertube2bd/mcs/releases/latest/download/install.cmd)를 내려받아 더블 클릭 |

미리 빌드된 릴리스(약 60 MB)를 묻지 않고 설치하고 `PATH`를 설정합니다. .NET과 Python이 들어 있어 따로 설치할 것이 없습니다. git 저장소 안에서 `./install.sh`, `./install.zsh`, `install.cmd`를 실행하면 그 소스를 빌드합니다(.NET 8 SDK 필요). [옵션과 업데이트 확인](docs/ko/compiling.md#3-컴파일)

## 문서

| 목적 | 문서 |
|---|---|
| 처음 보기 | [소개](docs/ko/intro.md) · [전문가용 소개](docs/ko/intro-advanced.md) |
| 배우기 | **[튜토리얼 (11장)](docs/ko/tutorial/README.md)** · [레시피](docs/ko/cookbook/README.md) |
| 정확한 규칙 | [언어 명세](docs/ko/spec.md) |
| 찾아보기 | [언어 가이드](docs/ko/language.md) · [라이브러리](docs/ko/libraries.md) · [API 레퍼런스(자동 생성, 영어)](docs/api.md) |
| 빌드와 배포 | [컴파일하기](docs/ko/compiling.md) · [리소스팩](docs/ko/resourcepack.md) · [M-POST](docs/ko/mpost.md) · [런타임](docs/ko/runtime.md) |

## 할 수 있는 것

- `if` / `for` / `while` / `switch`, 클래스·상속·제네릭, 재귀, 배열과 런타임 문자열
- 엔티티 클래스, 플레이어 이벤트, 엔티티·플레이어마다 따로 흐르는 `Wait()`
- 블록·아이템·디스플레이·파티클·소리·보스바·팀, 컷신(Blender glTF 카메라 경로 재생 포함)
- 레시피, 전리품 테이블, 발전 과제를 코드로 작성, `[Test]`와 `mcs test`로 게임 없이 테스트
- 데이터 업그레이드(`[Upgrade(n)]`)와 깨끗한 제거(`<ns>:__uninstall`, `/mcs remove`)
- 명령 최적화(기본 켬, `-O0`으로 끔)

## 타입 대응

| MC# | 마인크래프트 |
|---|---|
| `int`, `bool` | 스코어보드 (`mcs.<ns>` 목표), `m.Mount`로는 원하는 스코어 |
| `Milli` | 스코어보드, ×1000 고정소수점 (정밀도 1/1000). `float`도 되지만 지원 중단 예정 |
| `Q16` | 스코어보드, ×65536 Q15.16 고정소수점 (정밀도 1/65536, 범위 ±32768). `double`은 지원 중단 예정 |
| `int[]`, `bool[]`, `Milli[]`, `Q16[]` | 원소마다 스코어 하나. 런타임 인덱스는 탐색 트리 (1.20.2+의 긴 배열은 함수 매크로) |
| `NArray<T>` | NBT 저장소의 런타임 길이 배열 |
| `string` | 컴파일 타임 상수 |
| `NString` | NBT 저장소의 런타임 문자열 |
| 클래스, 구조체, 제네릭 | 필드는 스코어로 펼치고 메서드는 함수로 만듦. 제네릭은 타입 인수마다 컴파일 |
| `Entity` | 태그 (`@e[tag=…,limit=1]`) |
| `Position` | execute 접두어 (`at …` / `positioned …`) |

`int`의 `/`, `%`는 마인크래프트의 내림 나눗셈입니다. C# 방식은 `#/`, `[CSharpDivision]`, `"division": "csharp"`로 씁니다.

## 제한 사항

- 인자는 복사됩니다. `ref`, `out`은 컴파일 오류입니다(오브젝트, `NArray`, 엔티티는 참조처럼 동작).
- 재귀는 저장소 스택으로 동작하지만 호출마다 변수당 몇 개의 명령이 들어, 깊은 재귀는 `maxCommandChainLength`에 걸릴 수 있습니다.
- 클래스 참조는 컴파일 시간에 정해집니다(`null` 없음, `if`로 객체를 고를 수 없음). 필드의 객체는 내장되어 클래스가 자기 자신을 담을 수 없습니다. `T[]` 길이는 컴파일 시간에 정해지며, 런타임 길이는 `NArray<T>`를 씁니다.
- `NString` 이어 붙이기, `NArray`의 런타임 인덱스, 런타임 속성 값(`x.maxHealth = hp;`)은 1.20.2 이상이 필요합니다.
- 오브젝트(엔티티·블록·아이템)는 한 번만 소환·배치·지급할 수 있습니다. 다시 쓰려면 `.Clone()`을 사용합니다.
- static 메서드의 `Wait()` 뒤에는 실행 맥락(`@s`, 위치)이 이어지지 않습니다.
- `GetWorldSpawn()`은 로드할 때 놓은 마커를 씁니다. `/setworldspawn`으로 바꿨다면 `/reload`하세요.

## 터미널 디버깅

`./mcs tui out/mypack` — 시뮬레이터 위에 마인크래프트 같은 3D 텍스트 세계를 엽니다 ([mctui](docs/ko/tui.md), Python만 필요).

## 개발

`python3 tests/run.py`는 시뮬레이터에서 테스트를 실행하고, `--real`을 붙이면 실제 서버에서도 확인합니다. `python3 editors/vscode/install.py`는 VS Code 확장(자동 완성, API 찾기, 테스트, asm 변환, 입력 중 오류 표시)을 설치합니다.

**추천하는 도구:**

- **MC# for Claude Code**(이 프로젝트의 플러그인): `/plugin install mcs --marketplace plertube2bd/mcs`는 Claude에게 MC#을 가르쳐 `asm` 대신 라이브러리를 쓰게 합니다 ([자세히](docs/ko/compiling.md#11-claude-code)).
- commandberry님의 [MC# Library Support](https://marketplace.visualstudio.com/items?itemName=commandberry.mcsharpsupport)는 Core API 자동 완성과 호버 문서를 더해 주는 VS Code 확장입니다(커뮤니티 구성원이 만들었습니다. [에디터 지원](docs/ko/compiling.md#10-에디터-지원-vs-code) 참고).

## 라이선스

[MIT](LICENSE)
