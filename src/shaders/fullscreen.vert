#version 300 es
// Full-screen triangle, shared by every pass.
//
// A vertex shader decides WHERE things are drawn. We draw a single triangle
// that is bigger than the screen, so it covers every pixel; the part outside
// is clipped away for free. No vertex buffer is needed: the three corners are
// computed from the vertex number (gl_VertexID = 0, 1, 2):
//   0 -> (-1, -1)   bottom-left
//   1 -> ( 3, -1)   far off to the right
//   2 -> (-1,  3)   far off to the top
// (Screen coordinates run from -1 to 1 in both directions.)

void main() {
  vec2 corner = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); // (0,0) (2,0) (0,2)
  gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}
