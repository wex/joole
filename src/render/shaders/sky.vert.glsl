#version 300 es
// The worldspawn sky environment: a cube centred on the camera (T6.6i).
layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec2 aUv;

uniform mat4 uViewProjection;
uniform vec3 uCenter;
uniform float uScale;

out vec2 vUv;

void main() {
  gl_Position = uViewProjection * vec4(aPosition * uScale + uCenter, 1.0);
  vUv = aUv;
}
