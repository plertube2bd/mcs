# 리소스팩과 후처리 효과

MC# 프로젝트는 데이터팩과 함께 **리소스팩**도 빌드합니다. 26.3부터는 리소스팩의 **후처리 효과**(화면 전체에 셰이더를 거는 효과)를 서버가 `/posteffect`로 플레이어에게 걸 수 있습니다. MC#에서는 효과를 코드로 정의하고, 빌드할 때 셰이더까지 검사합니다.

## 프로젝트 설정

```
mygame/
  mcs.json
  game.mcs
  rp/                          ← 리소스팩 원본 (리소스팩 루트와 같은 구조)
    pack.png                   (선택)
    assets/game/shaders/post/wave.fsh
    assets/game/textures/…, lang/…, models/… (무엇이든)
```

```json
{ "namespace": "game", "sources": ["game.mcs"], "minecraft": "26.3", "resourcepack": "rp" }
```

| `mcs.json` | 명령줄 | 설명 | 기본값 |
|---|---|---|---|
| `resourcepack` | `--resourcepack <dir>` | 리소스팩 원본 폴더. 그대로 복사됩니다. | — |
| `resourcepackOutput` | `--rp-out <dir>` | 출력할 리소스팩 폴더 | `<데이터팩 출력>_rp` |
| `resourcepackZip` | `--rp-zip` | `<출력>.zip`도 만듦 (서버 리소스팩 배포용) | `false` |
| `deploy` | `--deploy <인스턴스>` | 빌드 후 Prism Launcher 인스턴스(이름 또는 폴더)나 게임 폴더에 복사 | — |
| `world` | `--world <이름>` | `deploy`할 월드 | 가장 최근에 플레이한 월드 |

- `pack.mcmeta`는 대상 버전 범위의 **리소스팩 포맷**으로 만들어집니다 (데이터팩 포맷과 번호가 다릅니다. 26.3 = 97.1, 26.4.1 = 104). 원본 폴더에 `pack.mcmeta`가 있으면 그것을 씁니다.
- `[PostEffect]` 메서드가 있으면 `resourcepack` 폴더가 없어도 리소스팩이 만들어집니다.

## 액터 스킨

[CutsceneLib](libraries.md#cutscenelib)의 액터는 이 팩의 텍스처를 입을 수 있습니다: `Actor.Spawn(pos, "skins/guide")`는 `rp/assets/<ns>/textures/skins/guide.png`(64×64 플레이어 스킨)를 씁니다. 파일이 없으면 빌드가 경고합니다.

## 애니메이션 폰트

[FontLib](libraries.md#fontlib)은 이 팩에 GIF의 프레임(`assets/<ns>/textures/font/anim/`), 표시 위치별 폰트(`assets/<ns>/font/anim/`), 텍스트 셰이더(`assets/minecraft/shaders/core/text.*`)와 그 라이선스를 씁니다. 26.3과 26.4는 텍스트 셰이더가 서로 달라서 오버레이 `mcs_26_3`과 `mcs_26_4`로 버전마다 맞는 것을 넣고, 그보다 낮은 버전은 게임의 셰이더를 그대로 씁니다. `pack.mcmeta`를 직접 쓴다면 경고에 나오는 오버레이 항목을 추가하세요. 원본 폴더에 `core/text` 셰이더가 이미 있으면 그것을 그대로 두고 경고합니다.

## 후처리 효과 정의하기

```csharp
use PlayerLib;
use RenderLib;

[PostEffect]                           // → assets/game/post_effect/wave.json  (id: game:wave)
static void Wave(PostEffectBuilder fx) {
    fx.Target("swap");                 // 내부 렌더 타깃 (크기 생략 = 화면 크기)
    fx.Pass("post/wave")               // assets/game/shaders/post/wave.fsh
        .In("In", "minecraft:main")    // 게임 화면을 InSampler로
        .Out("swap")
        .Uniforms("WaveConfig").Float("Amplitude", 0.006).Float("Frequency", 40).Float("Speed", 2000);
    fx.Pass("minecraft:post/blit").In("In", "swap")          // 바닐라 셰이더도 그대로 사용
        .Uniforms("BlitConfig").Vec4("ColorModulate", 1, 1, 1, 1);
}

public static void Wavy() { PostEffects.Add(Player.Self, Wave); }   // posteffect add @s game:wave
public static void Off()  { PostEffects.Clear(Player.Self); }
```

| 메서드 | JSON |
|---|---|
| `fx.Target(name, width, height, persistent, clearColor)` | `"targets": { name: { … } }` |
| `fx.Pass(fragment, vertex = "minecraft:core/screenquad")` | 패스 하나. `":"`가 없는 id는 이 팩의 네임스페이스 (`"post/wave"` → `game:post/wave`) |
| `.In(sampler, target, bilinear, depth)` | 렌더 타깃 입력. 셰이더에서는 `uniform sampler2D <sampler>Sampler;` |
| `.Texture(sampler, location, width, height, bilinear)` | 텍스처 입력 (`assets/<ns>/textures/effect/<이름>.png`) |
| `.Out(target)` | 출력 타깃 (생략하면 `minecraft:main`) |
| `.Uniforms(block)` 다음에 `.Float` `.Int` `.Vec2` `.Vec3` `.Vec4` `.IVec3` | std140 uniform 블록의 멤버를 **셰이더와 같은 순서로** |

- 값은 모두 컴파일 타임 상수입니다. `[PostEffect]` 메서드는 함수가 되지 않고, 빌드할 때 실행되어 JSON이 됩니다. id는 메서드 이름의 snake_case이고, `[PostEffect("id")]`로 정할 수도 있습니다.
- JSON을 직접 써도 됩니다: `rp/assets/<ns>/post_effect/<id>.json`. 같은 검사를 받습니다.
- 26.4에서 기본 정점 셰이더 이름이 `minecraft:core/screentriangle`로 바뀌었습니다. `[PostEffect]` 메서드에서는 어느 이름을 써도 컴파일러가 버전에 맞게 쓰고, `26.3-26.4.1` 같은 범위에는 오버레이 `mcs_26_4`를 만듭니다 (`pack.mcmeta`를 직접 쓴다면 경고에 나오는 오버레이 항목을 추가하세요). 직접 쓴 JSON은 그대로 복사되므로, 대상 버전에 없는 셰이더를 쓰면 경고가 나옵니다.

### 적용

| MC# | 명령 |
|---|---|
| `PostEffects.Add(players, Wave)` / `PostEffects.Add(players, "minecraft:invert")` | `posteffect add <players> <id>` |
| `PostEffects.Remove(players, Wave)` | `posteffect remove …` |
| `PostEffects.Clear(players)` | `posteffect clear …` |

여러 효과를 동시에 걸 수 있습니다. 26.3 미만을 대상으로 하면 오류이므로 `#if MC_26_3_OR_GREATER`로 감싸세요. 효과는 **클라이언트의 리소스팩**에 있어야 보입니다 (서버라면 `server.properties`의 `resource-pack`으로 zip을 배포).

## 셰이더 작성과 검사

셰이더는 GLSL 330 파일입니다 (`.fsh` 프래그먼트, `.vsh` 버텍스). 바닐라 셰이더처럼 씁니다.

```glsl
#version 330
#extension GL_ARB_separate_shader_objects : require

#include <minecraft:globals.glsl>        // GameTime, ScreenSize …

uniform sampler2D InSampler;             // .In("In", …)

layout(std140) uniform SamplerInfo { vec2 OutSize; vec2 InSize; };   // 게임이 채움
layout(std140) uniform WaveConfig { float Amplitude; float Frequency; float Speed; };   // .Uniforms("WaveConfig")…

layout(location = 0) in vec2 texCoord;
layout(location = 0) out vec4 fragColor;

void main() { … }
```

빌드할 때 모든 post effect(코드로 정의한 것과 JSON 둘 다)를 검사합니다.

- 패스가 참조하는 타깃이 선언되어 있는지 (`minecraft:main` 등 게임 타깃 포함)
- 셰이더와 텍스처 파일이 있는지 (팩 또는 바닐라)
- 효과가 주는 uniform 블록이 셰이더의 `std140` 블록과 **이름·순서·타입**까지 같은지, 셰이더의 블록 중 값을 받지 못한 것이 없는지 (`SamplerInfo`와 바닐라 include의 블록은 게임이 채움)
- 입력마다 `<sampler>Sampler`가 있는지, 셰이더의 샘플러마다 입력이 있는지
- `glslangValidator`가 있으면 셰이더를 실제로 컴파일합니다. `#include <ns:file.glsl>`(`assets/<ns>/shaders/include/`)를 펼쳐서 컴파일하고, 오류는 원래 파일과 줄로 보여 줍니다.
- `PostEffects.Add`에 쓴 문자열 id가 있는 효과인지

```
rp/assets/game/shaders/post/wave.fsh(24,1): error MCS: GLSL: 'GameTimeX' : undeclared identifier
game.mcs(6,13): error MCS: post effect game:wave: pass 1: uniform block WaveConfig does not match the shader (…): the shader has { float Amplitude; float Frequency; float Speed }, the effect gives { float Speed; float Amplitude } (same members, same order).
```

바닐라 파일(`minecraft:post/blit`, `minecraft:globals.glsl` 등)은 설치된 **클라이언트 jar**에서 읽습니다: Prism Launcher의 `libraries/com/mojang/minecraft/<버전>/`, `~/.minecraft/versions/<버전>/`, 또는 환경 변수 `MCS_CLIENT_JAR`. 찾지 못하면 바닐라 파일에 대한 검사만 건너뛰고 경고를 냅니다. `glslangValidator`가 없을 때도 경고만 냅니다 (Arch: `pacman -S glslang`, Ubuntu: `apt install glslang-tools`).

## 개발 루프

```sh
mcs build --deploy "테스트"                 # 빌드 후 Prism 인스턴스 "테스트"에 복사
mcs watch --deploy "테스트"                 # 소스·mcs.json·리소스팩이 바뀔 때마다 다시 빌드하고 복사
```

- 리소스팩은 `resourcepacks/<이름>`에 복사되고 `options.txt`에서 켜집니다. 게임이 실행 중이면 게임이 자기 설정을 유지하므로, 처음 한 번은 **옵션 → 리소스 팩**에서 켜 주세요.
- 데이터팩은 `saves/<월드>/datapacks/<ns>`에 복사됩니다.
- 게임 안에서: 리소스팩은 **F3+T**, 데이터팩은 `/reload`로 다시 불러옵니다.

예제: [`examples/posteffect/`](../../examples/posteffect/) (`mcs build --deploy <인스턴스>` 후 `/fx:wavy`, `/fx:tint`, `/fx:invert`, `/fx:off` — 숏컷은 MC# 런타임이 있을 때, 없으면 `/function fx:wavy`).
