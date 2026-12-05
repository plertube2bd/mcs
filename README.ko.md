# MC# (MCS)

[English](README.md) · 한국어

C#처럼 생긴 언어로 쓰면 마인크래프트 **바닐라 데이터팩**(`.mcfunction`)으로 컴파일합니다. 현재 언어 버전은 **MC# 1.0**입니다([명세](docs/ko/spec.md), `mcs --version`).

- **대상:** Minecraft Java **1.20.1 – 26.3**. 버전마다 다른 명령은 컴파일러가 맞춥니다.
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

| 운영체제 | 저장소를 받은 경우 | 받지 않고 바로 |
|---|---|---|
| Linux | `./install.sh` | `curl -fsSL https://raw.githubusercontent.com/plertube2bd/mcs/main/install.sh \| bash` |
| macOS | `./install.zsh` | `curl -fsSL https://raw.githubusercontent.com/plertube2bd/mcs/main/install.zsh \| zsh` |
| Windows | `install.cmd` (더블 클릭 가능) | `install.cmd`를 내려받아 실행 |

설치 도구가 필요한 프로그램을 확인하고 `mcs`를 빌드한 뒤 `PATH`를 설정합니다. [옵션과 업데이트 확인](docs/ko/compiling.md#3-컴파일)

## 문서

| 목적 | 문서 |
|---|---|
| 처음 보기 | [소개](docs/ko/intro.md) · [전문가용 소개](docs/ko/intro-advanced.md) |
| 배우기 | **[튜토리얼 (11장)](docs/ko/tutorial/README.md)** · [레시피](docs/ko/cookbook/README.md) |
| 정확한 규칙 | [언어 명세](docs/ko/spec.md) |
| 찾아보기 | [언어 가이드](docs/ko/language.md) · [라이브러리](docs/ko/libraries.md) · [API 레퍼런스(자동 생성, 영어)](docs/api.md) |
| 빌드와 배포 | [컴파일하기](docs/ko/compiling.md) · [리소스팩](docs/ko/resourcepack.md) · [런타임](docs/ko/runtime.md) |

## 할 수 있는 것

- `if` / `for` / `while` / `switch`, 클래스·상속·제네릭, 재귀, 배열과 런타임 문자열
- 엔티티 클래스, 플레이어 이벤트, 엔티티·플레이어마다 따로 흐르는 `Wait()`
- 블록·아이템·디스플레이·파티클·소리·보스바·팀, 컷신(Blender glTF 카메라 경로 재생 포함)
- 데이터 업그레이드(`[Upgrade(n)]`)와 깨끗한 제거(`<ns>:__uninstall`, `/mcs remove`)
- 명령 최적화(기본 켬, `-O0`으로 끔)

## 개발

`python3 tests/run.py`는 시뮬레이터에서 테스트를 실행하고, `--real`을 붙이면 실제 서버에서도 확인합니다. `python3 editors/vscode/install.py`는 VS Code 확장(문법 강조, 입력 중 오류 표시)을 설치합니다.

## 라이선스

[MIT](LICENSE)
