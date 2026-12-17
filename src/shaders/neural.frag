#version 300 es
// Neural rule (in the style of neuralpatterns.io). Runs once per cell:
//   1. x = the 3x3 neighbourhood multiplied by 9 weights and added up
//      (a tiny convolution, like one layer of a neural network);
//   2. new value = activation(x), a function the user writes in the editor.
//
// This file is a TEMPLATE: rules/neural.ts replaces the //ACTIVATION line
// below with the user's code before compiling. The 9 weights are uniforms,
// so changing them needs no recompile.
//
// State: float texture, value (0..1) in the red channel.

precision highp float;
precision highp int;

uniform sampler2D u_state;
// The filter, row by row from the top-left: index (dy + 1) * 3 + (dx + 1).
// Index 4 is the cell itself.
uniform float u_weights[9];

out vec4 outState;

float activation(float x) {
//ACTIVATION
}

void main() {
  ivec2 size = textureSize(u_state, 0);
  ivec2 pos = ivec2(gl_FragCoord.xy);

  // 1. Convolution over the 3x3 neighbourhood, wrapping around the edges.
  float x = 0.0;
  for (int dy = -1; dy <= 1; dy++) {
    for (int dx = -1; dx <= 1; dx++) {
      ivec2 p = (pos + ivec2(dx, dy) + size) % size;
      x += u_weights[(dy + 1) * 3 + (dx + 1)] * texelFetch(u_state, p, 0).r;
    }
  }

  // 2. The user's activation function.
  float v = activation(x);

  // A bad formula can give NaN ("not a number", e.g. log of a negative) or
  // infinity. Those would spread and turn the screen black, so treat them
  // as 0. Then keep the value between 0 and 1.
  if (isnan(v) || isinf(v)) v = 0.0;
  outState = vec4(clamp(v, 0.0, 1.0), 0.0, 0.0, 1.0);
}
