#version 300 es
// Trails: a display-only memory of recent cell values. Runs once per cell
// after every simulation step (not every frame, so a trail's length is
// measured in generations and looks the same at any speed).
//
//   new trail = max(cell value now, old trail * fade - a tiny bit)
//
// So a cell that was alive stays bright in the trail and then fades out
// over the next steps. The rule never reads this texture; only the display
// does. With fade = 0 the trail is just a copy of the current values.

precision highp float;

uniform sampler2D u_state; // the grid right after the step (value in red)
uniform sampler2D u_trail; // the trail before this step
uniform float u_fade;      // how much of the trail survives one step (0 = none)

out vec4 outTrail;

void main() {
  ivec2 cell = ivec2(gl_FragCoord.xy);
  float value = clamp(texelFetch(u_state, cell, 0).r, 0.0, 1.0);
  float old = texelFetch(u_trail, cell, 0).r;
  // The trail texture stores 8 bits (1/255 steps). Multiplying alone could
  // round back to the same value forever and leave a faint ghost, so we
  // also subtract 1.5/255 each step: every trail reaches 0 eventually.
  float faded = max(old * u_fade - 1.5 / 255.0, 0.0);
  outTrail = vec4(max(value, faded), 0.0, 0.0, 1.0);
}
