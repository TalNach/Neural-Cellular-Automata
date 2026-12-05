#version 300 es
// Stamp a small pattern (e.g. an Orbium creature) into the grid, centred on
// u_centre and turned by u_turns quarter turns. Cells inside the pattern's
// square are replaced by the pattern (empty parts clear what was there);
// all other cells are copied unchanged. Runs once per cell.

precision highp float;
precision highp int;

uniform sampler2D u_state;
uniform sampler2D u_pattern; // n x n values (row 0 = top row of the pattern)
uniform vec2 u_centre;       // where to put the pattern's centre, in cells (unwrapped)
uniform int u_turns;         // 0-3: rotate by this many quarter turns

out vec4 outState;

void main() {
  ivec2 pos = ivec2(gl_FragCoord.xy);
  vec2 size = vec2(textureSize(u_state, 0));
  int n = textureSize(u_pattern, 0).x;

  // Offset from the stamp centre to this cell, the shortest way round the
  // wrapped grid (same trick as paint.frag).
  vec2 d = vec2(pos) + 0.5 - u_centre;
  d -= size * floor(d / size + 0.5);
  ivec2 local = ivec2(floor(d + float(n) * 0.5)); // 0..n-1 inside the square

  float old = texelFetch(u_state, pos, 0).r;
  if (any(lessThan(local, ivec2(0))) || any(greaterThanEqual(local, ivec2(n)))) {
    outState = vec4(old, 0.0, 0.0, 1.0); // outside the stamp
    return;
  }

  // Rotate: look up the pattern pixel that lands on this cell.
  int m = n - 1;
  ivec2 src = local;
  if (u_turns == 1) src = ivec2(local.y, m - local.x);
  else if (u_turns == 2) src = ivec2(m - local.x, m - local.y);
  else if (u_turns == 3) src = ivec2(m - local.y, local.x);

  outState = vec4(texelFetch(u_pattern, src, 0).r, 0.0, 0.0, 1.0);
}
