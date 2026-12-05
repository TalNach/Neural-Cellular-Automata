#version 300 es
// Lenia rule. Runs once per cell, like life.frag, but cells hold values
// from 0 to 1 and look at a whole ring of neighbours, not just 8.
// Same maths as leniaStep() in cpuLenia.ts:
//   u = weighted average of the neighbourhood (weights from u_kernel),
//   g = 2 * exp(-(u - mu)^2 / (2 sigma^2)) - 1   (growth, from -1 to +1),
//   new = clamp(old + dt * g, 0, 1).
//
// State: float texture, value in the red channel.

precision highp float;
precision highp int;

uniform sampler2D u_state;  // current values
uniform sampler2D u_kernel; // (2R+1) x (2R+1) weights, adding up to 1 (from buildKernel)
uniform int u_radius;       // R
uniform float u_mu;         // growth centre
uniform float u_sigma;      // growth width
uniform float u_dt;         // time step

out vec4 outState;

void main() {
  ivec2 size = textureSize(u_state, 0);
  ivec2 pos = ivec2(gl_FragCoord.xy);

  // 1. Convolution: visit every neighbour within the radius, multiply its
  // value by its kernel weight, and add it all up. With R = 13 that's up to
  // 27 x 27 = 729 neighbours per cell, which is why Lenia's grid is smaller.
  float u = 0.0;
  for (int dy = -u_radius; dy <= u_radius; dy++) {
    for (int dx = -u_radius; dx <= u_radius; dx++) {
      float weight = texelFetch(u_kernel, ivec2(dx + u_radius, dy + u_radius), 0).r;
      if (weight == 0.0) continue; // outside the ring: skip the texture read
      // Wrap around the edges. Two modulos, because pos + dx can be
      // negative by up to R.
      ivec2 p = ((pos + ivec2(dx, dy)) % size + size) % size;
      u += weight * texelFetch(u_state, p, 0).r;
    }
  }

  // 2. Growth: +1 when u is exactly mu, falling smoothly to -1 away from it.
  float d = u - u_mu;
  float growth = 2.0 * exp(-(d * d) / (2.0 * u_sigma * u_sigma)) - 1.0;

  // 3. Small step in that direction, kept between 0 and 1.
  float old = texelFetch(u_state, pos, 0).r;
  outState = vec4(clamp(old + u_dt * growth, 0.0, 1.0), 0.0, 0.0, 1.0);
}
