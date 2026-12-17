// The Neural rule on the CPU: a reference for testing neural.frag.
// Pure functions only (no canvas, no GPU), like cpuLife.ts and cpuLenia.ts.
//
// The GPU version runs GLSL code typed by the user, which we can't run in
// JavaScript, so the test passes the same activation written as a JS
// function (for a couple of presets).

/**
 * One step: for every cell, x = sum of the 3x3 neighbourhood times `weights`
 * (row by row from the top-left, index 4 = the cell itself, edges wrap),
 * then new value = clamp(activation(x), 0, 1), with NaN/infinity -> 0.
 * `current` and `next` hold one value per cell, row 0 first.
 */
export function neuralStep(
  current: Float32Array,
  next: Float32Array,
  width: number,
  height: number,
  weights: number[],
  activation: (x: number) => number,
): void {
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = (x + dx + width) % width;
          const ny = (y + dy + height) % height;
          sum += weights[(dy + 1) * 3 + (dx + 1)] * current[ny * width + nx];
        }
      }
      let v = activation(sum);
      if (!Number.isFinite(v)) v = 0;
      next[y * width + x] = Math.min(1, Math.max(0, v));
    }
  }
}
