# Numbers in post effects (M-POST)

A shader cannot read a score. **MPostLib** sends numbers from the datapack to a `[PostEffect]`, so an effect can follow health, a timer or anything else you count. It works together with [M-POST](https://github.com/HO-RIZON/M-POST), a separate resource pack by RA-IDER.

**Before you start:** this needs **Minecraft 26.3**, single-player, and the M-POST resource pack installed by the player. M-POST is an alpha version and does not work on 26.4 yet.

## Install

1. Download the *Runtime* resource pack from the [M-POST releases](https://github.com/HO-RIZON/M-POST/releases) and enable it in the game.
2. Build your project with a [resource pack](resourcepack.md) and enable that pack as well.
3. Install the datapack as usual. M-POST's own *Commands* datapack is not needed: MC# generates the commands.

MC# neither includes nor downloads M-POST.

## A complete example

The edge of the screen turns red while ten seconds run out after joining. The project has three files.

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

`countdown` in the `#include` line is the namespace of the datapack. The compiler writes the include file itself.

## Methods

| Method | What it does |
|---|---|
| `MPost.Start(player, effect)` | Turns M-POST and the effect on for one player. Call it once, not every tick |
| `MPost.Send(lane, a, b, c)` | Sends up to three numbers. `lane` is a constant from 0 to 7; `b` and `c` are optional |
| `MPost.Stop()` | Turns both off again |
| `fx.MPostData("data")` | In the `[PostEffect]` method, before every pass: receives the numbers into the target `data` |

In GLSL, with `#include <ns:mpost.glsl>`:

| Function | Result |
|---|---|
| `mpostReady(DataSampler, lane)` | `true` once something has arrived on the lane |
| `mpost(DataSampler, lane)` | `ivec3(a, b, c)` |

## What to send

- Each number is 0 – 65535; others wrap around. Add an offset for negative numbers, and send fractions as e.g. `x * 100`.
- A lane keeps its last numbers. Send only when something changes.
- Numbers arrive a few frames later, and a value that is replaced quickly may never be seen. Send the current state (health, a timer), not one-time events.
- With 8 lanes of 3 numbers there is room for 24 numbers.

## Limits

- One player at a time. `MPost.Start` for another player ends the previous session, and two datapacks cannot use M-POST at once.
- The window must be at least 158 × 235 pixels.
- M-POST's packets are visible as small dots in the upper left corner. 17 pixels at the lower left take the colour of their neighbours.
- `MPost.Start` adds the effect itself: don't add it with `PostEffects.Add` as well. After `PostEffects.Clear`, call `MPost.Start` again.

## When it doesn't work

| Problem | Reason |
|---|---|
| The effect never changes | M-POST's *Runtime* pack is not enabled, or `MPost.Start` did not run. Until something arrives, `mpostReady` is `false` |
| `M-POST 0.1 is made for Minecraft 26.3` | The target range includes 26.4 or newer. Set `"minecraft": "26.3"`, or leave MPost out with `#if MC_26_4_OR_GREATER` |
| `MPost needs Minecraft 26.3` | The target range starts before 26.3, which has no `/posteffect` |
| `receives nothing: start it with fx.MPostData` | The effect given to `MPost.Start` has no `fx.MPostData(...)` |
| `The namespace 'mpost' belongs to M-POST` | Give your datapack another namespace |

The data path was tested with M-POST's original shaders on a GPU and the commands on a 26.3 server, but not yet in a running game client. Please [report](https://github.com/plertube2bd/mcs/issues) what you find.

## Licence

M-POST is licensed under the Apache License 2.0, "Copyright 2026 RA-IDER". Neither MC# nor the packs it generates contain files of M-POST.

If you put M-POST into a pack that you distribute, its licence applies to that part: include its `LICENSE` and `NOTICE`, keep the notices, and mark the files you changed. Linking to the M-POST releases avoids this.

MC# is not affiliated with or endorsed by M-POST. See [THIRD_PARTY.md](https://github.com/plertube2bd/mcs/blob/main/THIRD_PARTY.md).
