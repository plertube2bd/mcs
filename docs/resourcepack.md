# Resource packs and post effects

An MC# project builds a **resource pack** next to its datapack. Since 26.3 the server can put a resource pack's **post effects** (full-screen shaders) on players with `/posteffect`. In MC# you define the effects in code, and the build checks the shaders too.

## Project

```json
{ "namespace": "game", "sources": ["game.mcs"], "minecraft": "26.3", "resourcepack": "rp" }
```

`rp/` mirrors a resource pack root (`assets/…`, optional `pack.png`) and is copied as is.

| `mcs.json` | Command line | Description | Default |
|---|---|---|---|
| `resourcepack` | `--resourcepack <dir>` | Resource pack source folder | — |
| `resourcepackOutput` | `--rp-out <dir>` | Output folder | `<datapack output>_rp` |
| `resourcepackZip` | `--rp-zip` | Also write `<output>.zip` (for server resource packs) | `false` |
| `deploy` | `--deploy <instance>` | Copy the packs into a Prism Launcher instance (name or folder) or a game folder | — |
| `world` | `--world <name>` | World for `deploy` | the most recently played one |

`pack.mcmeta` gets the **resource pack format** of the target range (not the datapack format; 26.3 = 97.1, 26.4.1 = 104), unless the source folder has its own. A pack is also built when there are `[PostEffect]` methods but no folder.

## Actor skins

[CutsceneLib](libraries.md#cutscenelib) actors can wear a texture from this pack: `Actor.Spawn(pos, "skins/guide")` uses `rp/assets/<ns>/textures/skins/guide.png` (a 64×64 player skin). The build warns when the file is missing.

## Animated fonts

[FontLib](libraries.md#fontlib) writes into this pack: the frames of each GIF (`assets/<ns>/textures/font/anim/`), a font per place (`assets/<ns>/font/anim/`), the text shader (`assets/minecraft/shaders/core/text.*`) and its licence. 26.3 and 26.4 have different text shaders: each version gets its own through the overlays `mcs_26_3` and `mcs_26_4`, and older versions keep the game's. With a `pack.mcmeta` of your own, add the overlay entries the warning shows. If your folder already has a `core/text` shader, it is kept, with a warning.

## Defining post effects

```csharp
use PlayerLib;
use RenderLib;

[PostEffect]                           // → assets/game/post_effect/wave.json (id game:wave)
static void Wave(PostEffectBuilder fx) {
    fx.Target("swap");
    fx.Pass("post/wave")               // assets/game/shaders/post/wave.fsh
        .In("In", "minecraft:main")    // the game image as InSampler
        .Out("swap")
        .Uniforms("WaveConfig").Float("Amplitude", 0.006).Float("Frequency", 40).Float("Speed", 2000);
    fx.Pass("minecraft:post/blit").In("In", "swap")
        .Uniforms("BlitConfig").Vec4("ColorModulate", 1, 1, 1, 1);
}

public static void Wavy() { PostEffects.Add(Player.Self, Wave); }   // posteffect add @s game:wave
public static void Off()  { PostEffects.Clear(Player.Self); }
```

| Method | JSON |
|---|---|
| `fx.Target(name, width, height, persistent, clearColor)` | `"targets": { name: { … } }` |
| `fx.Pass(fragment, vertex = "minecraft:core/screenquad")` | one pass; ids without `:` are in the pack's namespace |
| `.In(sampler, target, bilinear, depth)` | a render target input; the shader declares `uniform sampler2D <sampler>Sampler;` |
| `.Texture(sampler, location, width, height, bilinear)` | a texture input (`assets/<ns>/textures/effect/<name>.png`) |
| `.Out(target)` | the output target (default `minecraft:main`) |
| `.Uniforms(block)` then `.Float` `.Int` `.Vec2` `.Vec3` `.Vec4` `.IVec3` | a std140 uniform block's members, **in the shader's order** |

Values are compile-time constants: a `[PostEffect]` method is run by the compiler, not turned into a function. The id is the method name in snake_case, or `[PostEffect("id")]`. Hand-written `rp/assets/<ns>/post_effect/<id>.json` files work too and get the same checks.

Minecraft 26.4 renamed the default vertex shader to `minecraft:core/screentriangle`. In `[PostEffect]` methods either name works: the compiler writes the one each version has, and a range such as `26.3-26.4.1` gets the overlay `mcs_26_4` (with a `pack.mcmeta` of your own, add the overlay entry the warning shows). Hand-written JSON is copied as it is, so it gets a warning when its shader is missing in a target version.

`PostEffects.Add(players, effect)` / `Remove(players, effect)` / `Clear(players)` compile to `/posteffect` (26.3+; use `#if MC_26_3_OR_GREATER` for wider ranges). `effect` is a `[PostEffect]` method or an id string (`"minecraft:invert"`). Players must have the resource pack (on a server: `resource-pack` in `server.properties`, with the zip).

## Shader checks

Every post effect is checked at build time:

- the targets it uses are declared (or are game targets such as `minecraft:main`);
- its shader and texture files exist (in the pack or in vanilla);
- each uniform block it fills matches the shader's `std140` block — names, order and types — and no block of the shader is left without values (`SamplerInfo` and the blocks of vanilla include files are filled by the game);
- every input has its `<sampler>Sampler`, and every sampler of the shader has an input;
- with `glslangValidator` installed, each shader is compiled, with `#include <ns:file.glsl>` expanded and errors reported at the right file and line;
- string ids given to `PostEffects.Add` exist.

Vanilla files are read from an installed **client jar** (Prism Launcher `libraries/com/mojang/minecraft/<version>/`, `~/.minecraft/versions/<version>/`, or `MCS_CLIENT_JAR`). Without one, or without `glslangValidator`, those checks are skipped with a warning.

## Development loop

```sh
mcs build --deploy "My Instance"      # build, then copy into the Prism Launcher instance
mcs watch --deploy "My Instance"      # rebuild and copy whenever a source, mcs.json or resource pack file changes
```

The resource pack goes to `resourcepacks/<name>` (enabled in `options.txt`; a running game keeps its own list, so enable it once in Options → Resource Packs), the datapack to `saves/<world>/datapacks/<ns>`. In game, **F3+T** reloads resource packs and `/reload` the datapack.

Example: [`examples/posteffect/`](../examples/posteffect/).
