#version 300 es
// Copy one texture into another, pixel by pixel, anchored at the top-left
// (row 0, column 0). Pixels outside the source come out as 0 (dead).
//
// Used for:
//  - window resize: copy the old grid into a bigger/smaller one (crop or pad),
//    the GPU version of resizeGrid() in cpuLife.ts;
//  - readback: copy an R8 state into an RGBA8 texture, the only format
//    WebGL2 guarantees we can read back to the CPU.

precision highp float;
precision highp int;

uniform sampler2D u_src;

out vec4 outColor;

void main() {
  ivec2 pos = ivec2(gl_FragCoord.xy);
  ivec2 size = textureSize(u_src, 0);
  if (pos.x < size.x && pos.y < size.y) {
    outColor = texelFetch(u_src, pos, 0);
  } else {
    outColor = vec4(0.0);
  }
}
