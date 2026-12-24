#version 330
#extension GL_ARB_separate_shader_objects : require
#include <mpostlib:mpost.glsl>

uniform sampler2D InSampler;
uniform sampler2D DataSampler;

layout(location = 0) in vec2 texCoord;
layout(location = 0) out vec4 fragColor;

// a red screen edge that grows as the first number falls from 200 to 0
void main() {
    vec3 c = texture(InSampler, texCoord).rgb;
    if (mpostReady(DataSampler, 0)) {
        float health = clamp(float(mpost(DataSampler, 0).x) / 200.0, 0.0, 1.0);
        float edge = smoothstep(0.35, 0.75, distance(texCoord, vec2(0.5)));
        c = mix(c, vec3(0.7, 0.0, 0.0), edge * (1.0 - health));
    }
    fragColor = vec4(c, 1.0);
}
