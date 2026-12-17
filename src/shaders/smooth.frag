#version 300 es
// Smoothing: a display-only running average of the state, updated once per
// step. Some rules (Neural Worms especially) make cells flip back and forth
// every step, which looks like flicker or strobing. Moving the picture only
// part of the way towards each new step averages that flipping out, while
// real motion (which lasts many steps) still shows.
//
//   shown = old shown + amount * (state - old shown)
//
// amount = 1 means no smoothing (shown = state). The rule never reads this;
// the display, trails and glow use it instead of the raw state.

precision highp float;

uniform sampler2D u_state;  // the grid right after the step
uniform sampler2D u_shown;  // the smoothed picture before this step
uniform float u_amount;     // 1 - smoothing: how far to move towards the new state

out vec4 outShown;

void main() {
  ivec2 cell = ivec2(gl_FragCoord.xy);
  // mix(a, b, t) = a + t * (b - a). All four channels, so it works for any state format.
  outShown = mix(texelFetch(u_shown, cell, 0), texelFetch(u_state, cell, 0), u_amount);
}
