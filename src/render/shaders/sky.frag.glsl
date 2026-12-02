#version 300 es
precision highp float;

uniform sampler2D uTexture;

in vec2 vUv;
out vec4 outColor;

void main() {
  outColor = vec4(texture(uTexture, vUv).rgb, 1.0);
}
