# 후처리 효과에 숫자 보내기 (M-POST)

셰이더는 점수를 읽지 못합니다. **MPostLib**는 데이터팩의 숫자를 `[PostEffect]`로 보내서, 체력이나 타이머처럼 세고 있는 값에 따라 효과가 바뀌게 합니다. RA-IDER가 만든 별도의 리소스팩 [M-POST](https://github.com/HO-RIZON/M-POST)와 함께 동작합니다.

**시작하기 전에:** **Minecraft 26.3**, 싱글플레이, 그리고 플레이어가 설치한 M-POST 리소스팩이 필요합니다. M-POST는 알파 버전이고 아직 26.4에서는 동작하지 않습니다.

## 설치

1. [M-POST 릴리스](https://github.com/HO-RIZON/M-POST/releases)에서 *Runtime* 리소스팩을 받아 게임에서 켭니다.
2. 프로젝트를 [리소스팩](resourcepack.md)과 함께 빌드하고, 그 리소스팩도 켭니다.
3. 데이터팩은 평소처럼 설치합니다. 명령어는 MC#이 만들기 때문에 M-POST의 *Commands* 데이터팩은 필요 없습니다.

MC#은 M-POST를 포함하거나 내려받지 않습니다.

## 완성된 예제

접속한 뒤 10초가 지나는 동안 화면 가장자리가 점점 붉어집니다. 파일은 세 개입니다.

`mcs.json`

```json
{ "namespace": "countdown", "sources": ["countdown.mcs"], "minecraft": "26.3", "resourcepack": "rp" }
```

`countdown.mcs`

```csharp
use PlayerLib;
use RenderLib;
use MPostLib;

static int left;

[PostEffect]
static void Edge(PostEffectBuilder fx) {
    fx.MPostData("data");
    fx.Target("swap");
    fx.Pass("post/edge").In("In", "minecraft:main").In("Data", "data").Out("swap");
    fx.Pass("minecraft:post/blit").In("In", "swap")
        .Uniforms("BlitConfig").Vec4("ColorModulate", 1, 1, 1, 1);
}

[OnJoin]
static void Join() {
    MPost.Start(Player.Self, Edge);
    left = 200;
    MPost.Send(0, left);
}

[Tick]
static void Count() {
    if (left > 0) {
        left--;
        MPost.Send(0, left);
    }
}
```

`rp/assets/countdown/shaders/post/edge.fsh`

```glsl
#version 330
#extension GL_ARB_separate_shader_objects : require
#include <countdown:mpost.glsl>

uniform sampler2D InSampler;
uniform sampler2D DataSampler;

layout(location = 0) in vec2 texCoord;
layout(location = 0) out vec4 fragColor;

void main() {
    vec3 c = texture(InSampler, texCoord).rgb;
    if (mpostReady(DataSampler, 0)) {
        float left = float(mpost(DataSampler, 0).x) / 200.0;
        float edge = smoothstep(0.35, 0.75, distance(texCoord, vec2(0.5)));
        c = mix(c, vec3(0.7, 0.0, 0.0), edge * (1.0 - left));
    }
    fragColor = vec4(c, 1.0);
}
```

`#include` 줄의 `countdown`은 데이터팩의 네임스페이스입니다. include 파일은 컴파일러가 직접 만듭니다.

## 메서드

| 메서드 | 하는 일 |
|---|---|
| `MPost.Start(player, effect)` | 플레이어 한 명에게 M-POST와 효과를 켭니다. 매 틱이 아니라 한 번만 부르세요 |
| `MPost.Send(lane, a, b, c)` | 숫자를 세 개까지 보냅니다. `lane`은 0부터 7까지의 상수이고, `b`와 `c`는 생략할 수 있습니다 |
| `MPost.Stop()` | 둘 다 끕니다 |
| `fx.MPostData("data")` | `[PostEffect]` 메서드에서 모든 패스보다 먼저 씁니다. 숫자를 `data` 타깃으로 받습니다 |

GLSL에서는 `#include <ns:mpost.glsl>`을 쓴 뒤:

| 함수 | 결과 |
|---|---|
| `mpostReady(DataSampler, lane)` | 레인에 값이 한 번이라도 도착했으면 `true` |
| `mpost(DataSampler, lane)` | `ivec3(a, b, c)` |

## 무엇을 보낼까

- 숫자는 각각 0 – 65535이고, 벗어나면 한 바퀴 돌아갑니다. 음수는 일정한 값을 더해서, 소수는 `x * 100`처럼 바꿔서 보내세요.
- 레인은 마지막 값을 유지합니다. 값이 바뀔 때만 보내면 됩니다.
- 숫자는 몇 프레임 늦게 도착하고, 금방 바뀐 값은 보이지 않을 수 있습니다. 한 번뿐인 사건이 아니라 현재 상태(체력, 타이머)를 보내세요.
- 레인 8개에 3개씩, 모두 24개의 숫자를 보낼 수 있습니다.

## 한계

- 한 번에 한 명만 쓸 수 있습니다. 다른 플레이어에게 `MPost.Start`를 하면 이전 세션은 끝나고, 데이터팩 두 개가 동시에 M-POST를 쓸 수 없습니다.
- 창 크기는 158 × 235픽셀 이상이어야 합니다.
- M-POST의 패킷이 왼쪽 위에 작은 점으로 보입니다. 왼쪽 아래 17픽셀은 이웃 픽셀의 색으로 채워집니다.
- `MPost.Start`가 효과를 직접 켜므로 `PostEffects.Add`로 또 넣지 마세요. `PostEffects.Clear` 뒤에는 `MPost.Start`를 다시 부르세요.

## 동작하지 않을 때

| 증상 | 이유 |
|---|---|
| 효과가 전혀 바뀌지 않음 | M-POST *Runtime* 팩이 꺼져 있거나 `MPost.Start`가 실행되지 않았습니다. 값이 도착하기 전에는 `mpostReady`가 `false`입니다 |
| `M-POST 0.1 is made for Minecraft 26.3` | 대상 버전에 26.4 이상이 있습니다. `"minecraft": "26.3"`으로 정하거나 `#if MC_26_4_OR_GREATER`로 MPost를 빼세요 |
| `MPost needs Minecraft 26.3` | 대상 버전이 `/posteffect`가 없는 26.3 미만부터 시작합니다 |
| `receives nothing: start it with fx.MPostData` | `MPost.Start`에 준 효과에 `fx.MPostData(...)`가 없습니다 |
| `The namespace 'mpost' belongs to M-POST` | 데이터팩의 네임스페이스를 다른 이름으로 바꾸세요 |

데이터 전달은 M-POST의 원본 셰이더로 GPU에서, 명령어는 26.3 서버에서 시험했지만, 실행 중인 게임 클라이언트에서는 아직 확인하지 못했습니다. 써 보고 문제가 있으면 [알려 주세요](https://github.com/plertube2bd/mcs/issues).

## 라이선스

M-POST는 Apache License 2.0으로 배포됩니다("Copyright 2026 RA-IDER"). MC#에도, MC#이 만든 팩에도 M-POST의 파일은 들어 있지 않습니다.

배포하는 팩에 M-POST를 직접 넣으면 그 부분에는 M-POST의 라이선스가 적용됩니다. `LICENSE`와 `NOTICE`를 함께 넣고, 저작권 표시를 유지하고, 수정한 파일에는 수정했다고 표시하세요. M-POST 릴리스를 링크로 안내하면 신경 쓰지 않아도 됩니다.

MC#은 M-POST와 제휴 관계가 아니며 보증을 받지도 않았습니다. [THIRD_PARTY.md](https://github.com/plertube2bd/mcs/blob/main/THIRD_PARTY.md) 참고.
