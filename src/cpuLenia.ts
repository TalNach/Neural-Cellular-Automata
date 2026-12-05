// CPU Lenia: the reference implementation (like cpuLife.ts for Life).
//
// Pure logic, no canvas or DOM. Used to build the kernel that the GPU uses,
// and by the ?test=1 check to compare against lenia.frag.
//
// Lenia in short: every cell holds a value from 0 to 1. Each step:
//   1. u = weighted average of the cells in a ring around it (the kernel),
//   2. g = growth(u): +1 if u is right at mu, falling to -1 further away,
//   3. new value = clamp(old + dt * g, 0, 1).
// The formulas follow Bert Chan's original Lenia (exponential kernel core,
// Gaussian-shaped growth), which the Orbium creature was found with.

export interface LeniaParams {
  radius: number; // R: how far each cell looks, in cells
  mu: number; // growth centre: the neighbourhood average where growth is highest
  sigma: number; // growth width: how far from mu growth is still positive
  dt: number; // time step: how much a cell changes per step
}

/**
 * The shape of the ring, for a distance r from 0 (centre) to 1 (edge of
 * the radius). 0 at the centre and the edge, 1 at r = 0.5: a smooth bump.
 */
export function kernelCore(r: number): number {
  return r > 0 && r < 1 ? Math.exp(4 - 1 / (r * (1 - r))) : 0;
}

/**
 * The kernel: a (2R+1) x (2R+1) table of weights, row by row (dy = -R first).
 * Weights add up to 1, so "sum of weight x cell value" is a weighted average.
 */
export function buildKernel(radius: number): Float32Array {
  const size = 2 * radius + 1;
  const kernel = new Float32Array(size * size);
  let total = 0;
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const weight = kernelCore(Math.hypot(dx, dy) / radius);
      kernel[(dy + radius) * size + (dx + radius)] = weight;
      total += weight;
    }
  }
  for (let i = 0; i < kernel.length; i++) kernel[i] /= total;
  return kernel;
}

/** Growth: +1 when u == mu, smoothly down to -1 far from it (a Gaussian bump shifted down). */
export function growth(u: number, mu: number, sigma: number): number {
  const d = u - mu;
  return 2 * Math.exp(-(d * d) / (2 * sigma * sigma)) - 1;
}

/**
 * One Lenia step on a width x height grid with wrapping edges.
 * `current` and `next` hold one value per cell, row by row.
 * `kernel` comes from buildKernel(params.radius).
 */
export function leniaStep(
  current: Float32Array,
  next: Float32Array,
  width: number,
  height: number,
  kernel: Float32Array,
  params: LeniaParams,
): void {
  const R = params.radius;
  const size = 2 * R + 1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      // 1. Weighted average of the neighbourhood (a convolution).
      let u = 0;
      for (let dy = -R; dy <= R; dy++) {
        const row = (((y + dy) % height) + height) % height; // wrap
        for (let dx = -R; dx <= R; dx++) {
          const weight = kernel[(dy + R) * size + (dx + R)];
          if (weight === 0) continue;
          const col = (((x + dx) % width) + width) % width; // wrap
          u += weight * current[row * width + col];
        }
      }
      // 2-3. Grow or shrink, and keep the value between 0 and 1.
      const i = y * width + x;
      const value = current[i] + params.dt * growth(u, params.mu, params.sigma);
      next[i] = Math.min(1, Math.max(0, value));
    }
  }
}
