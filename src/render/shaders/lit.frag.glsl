#version 300 es
precision highp float;

uniform sampler2D uTexture;

in vec2 vUv;
in vec3 vLight;

out vec4 outColor;

void main() {
  outColor = vec4(texture(uTexture, vUv).rgb * vLight, 1.0);
}
