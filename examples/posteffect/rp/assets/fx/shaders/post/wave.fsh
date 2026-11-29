#version 330
#extension GL_ARB_separate_shader_objects : require

#include <minecraft:globals.glsl>

uniform sampler2D InSampler;

layout(std140) uniform SamplerInfo {
    vec2 OutSize;
    vec2 InSize;
};

layout(std140) uniform WaveConfig {
    float Amplitude;
    float Frequency;
    float Speed;
};

layout(location = 0) in vec2 texCoord;
layout(location = 0) out vec4 fragColor;

void main() {
    // GameTime: 0..1 over a day (Globals); Speed scales it to waves per day
    float phase = GameTime * Speed;
    vec2 uv = texCoord + vec2(sin(texCoord.y * Frequency + phase), cos(texCoord.x * Frequency + phase)) * Amplitude;
    fragColor = vec4(texture(InSampler, clamp(uv, 0.0, 1.0)).rgb, 1.0);
}
