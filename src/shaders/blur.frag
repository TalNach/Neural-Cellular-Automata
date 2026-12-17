#version 300 es
// Glow, part 1: blur the picture's brightness in ONE direction. Runs once
// per cell, at grid size (much cheaper than blurring every screen pixel).
//
// A 2D Gaussian blur can be done as two 1D blurs: first horizontally, then
// vertically (a "separable" blur). That needs 2 x (2R+1) reads per cell
// instead of (2R+1)^2. main.ts runs this shader twice with u_dir = (1, 0)
// and then (0, 1).
//
// Each cell's brightness is the larger of u_a and u_b (the state and its
// trail, so trails glow too). For the second pass both point to the output
// of the first.

precision highp float;
precision highp int;

uniform sampler2D u_a;
uniform sampler2D u_b;
uniform vec2 u_dir;     // (1, 0) = horizontal, (0, 1) = vertical
uniform float u_sigma;  // blur width in cells (the Gaussian's standard deviation)

out vec4 outGlow;

// Brightness of a cell, wrapping around the edges like the simulation.
float brightness(ivec2 p, ivec2 size) {
  p = (p % size + size) % size;
  return max(texelFetch(u_a, p, 0).r, texelFetch(u_b, p, 0).r);
}

void main() {
  ivec2 cell = ivec2(gl_FragCoord.xy);
  ivec2 size = textureSize(u_a, 0);
  // Read out to 2 sigma: further away the weights are tiny.
  int radius = min(int(ceil(2.0 * u_sigma)), 24);

  float sum = 0.0;
  float weights = 0.0;
  for (int i = -radius; i <= radius; i++) {
    float w = exp(-float(i * i) / (2.0 * u_sigma * u_sigma)); // Gaussian bell curve
    sum += w * brightness(cell + i * ivec2(u_dir), size);
    weights += w;
  }
  // Dividing by the total weight keeps an evenly lit area at the same
  // brightness: the blur only spreads light around, it doesn't add any.
  float v = sum / weights;
  outGlow = vec4(v, v, v, 1.0);
}
