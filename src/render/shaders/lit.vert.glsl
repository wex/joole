#version 300 es
// Tessellated lit faces of the Lit render style (T6.19): position, uv in
// texels and the per-vertex RGB8 light.
layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec2 aTexel;
layout(location = 2) in vec3 aLight;

uniform mat4 uViewProjection;
uniform vec2 uTextureSize;

out vec2 vUv;
out vec3 vLight;

void main() {
  gl_Position = uViewProjection * vec4(aPosition, 1.0);
  vUv = aTexel / uTextureSize;
  vLight = aLight;
}
