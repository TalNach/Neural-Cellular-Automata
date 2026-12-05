#version 300 es
// Paint (or erase) with the brush. Runs once per cell, like life.frag, and
// writes a copy of the state where every cell close enough to the brush
// stroke is set to u_value. All other cells are copied unchanged.
//
// The stroke is a line segment from u_from to u_to (the previous and the
// current mouse position), so a fast mouse drag paints a solid line instead
// of separate dots.

precision highp float;
precision highp int;

uniform sampler2D u_state;
uniform vec2 u_from;    // stroke start, in cells (a cell centre, e.g. (5.5, 3.5))
uniform vec2 u_to;      // stroke end, in cells
uniform float u_radius; // brush radius, in cells
uniform float u_value;  // 1.0 = paint alive, 0.0 = erase

out vec4 outState;

void main() {
  ivec2 pos = ivec2(gl_FragCoord.xy);
  vec2 size = vec2(textureSize(u_state, 0));
  vec2 centre = vec2(pos) + 0.5; // this cell's centre

  // Vector from the stroke start to this cell. The grid wraps around, and
  // the mouse position may be "outside" it after panning, so take the
  // shortest way round: shift by whole grid sizes into -size/2 .. size/2.
  vec2 d = centre - u_from;
  d -= size * floor(d / size + 0.5);

  // Distance from the cell to the closest point on the stroke segment.
  vec2 stroke = u_to - u_from;
  float len2 = dot(stroke, stroke);
  float t = len2 > 0.0 ? clamp(dot(d, stroke) / len2, 0.0, 1.0) : 0.0;
  float dist = length(d - t * stroke);

  float old = texelFetch(u_state, pos, 0).r;
  bool inBrush = dist <= u_radius + 0.001;
  outState = vec4(inBrush ? u_value : old, 0.0, 0.0, 1.0);
}
