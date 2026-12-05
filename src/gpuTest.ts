// CPU-vs-GPU check for Game of Life (dev only, opened with ?test=1).
//
// Runs the same seeded random grid through cpuLife.ts (the reference) and
// life.frag on the GPU, compares them after every step, and reports the
// first difference. Uses its own hidden canvas and WebGL context, so it
// doesn't touch the running simulation.

import { createGrid, randomize, step } from './cpuLife';
import {
  Program,
  createStateBuffer,
  deleteStateBuffer,
  getWebGL2,
  r8Spec,
  readPixelsRGBA,
  rgba8Spec,
  runPass,
  type StateBuffer,
} from './gl';
import vertexSource from './shaders/fullscreen.vert?raw';
import lifeSource from './shaders/life.frag?raw';
import copySource from './shaders/copy.frag?raw';

export interface TestResult {
  pass: boolean;
  message: string;
}

/** Small seeded random generator (mulberry32): same seed, same numbers. */
function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function runGpuTest(width = 64, height = 48, steps = 100, seed = 12345): TestResult {
  const gl = getWebGL2(document.createElement('canvas'));
  const life = new Program(gl, vertexSource, lifeSource, 'life.frag');
  const copy = new Program(gl, vertexSource, copySource, 'copy.frag');

  // CPU side: the reference.
  let cpu = createGrid(width, height);
  let cpuNext = createGrid(width, height);
  randomize(cpu, 0.3, seededRandom(seed));

  // GPU side: same starting cells. R8 textures read 255 as 1.0, so alive = 255.
  let gpu = createStateBuffer(gl, width, height, [r8Spec(gl)], [cpu.cells.map((v) => v * 255)]);
  let gpuNext = createStateBuffer(gl, width, height, [r8Spec(gl)]);
  const readback = createStateBuffer(gl, width, height, [rgba8Spec(gl)]);

  /** Copy the GPU state into the RGBA8 buffer, read it, and find the first mismatch. */
  function compare(state: StateBuffer, stepNumber: number): TestResult | null {
    runPass(gl, copy, readback, { u_src: state.textures[0] });
    const pixels = readPixelsRGBA(gl, readback);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        const gpuAlive = pixels[i * 4] > 127 ? 1 : 0; // red channel of pixel i
        if (gpuAlive !== cpu.cells[i]) {
          return {
            pass: false,
            message:
              `FAIL at step ${stepNumber}, cell (${x}, ${y}): ` +
              `CPU says ${cpu.cells[i] ? 'alive' : 'dead'}, GPU says ${gpuAlive ? 'alive' : 'dead'}.`,
          };
        }
      }
    }
    return null;
  }

  try {
    // Step 0 checks the upload itself.
    const uploadError = compare(gpu, 0);
    if (uploadError) return uploadError;

    for (let s = 1; s <= steps; s++) {
      step(cpu, cpuNext);
      [cpu, cpuNext] = [cpuNext, cpu];

      runPass(gl, life, gpuNext, { u_state: gpu.textures[0] });
      [gpu, gpuNext] = [gpuNext, gpu];

      const error = compare(gpu, s);
      if (error) return error;
    }

    const population = cpu.cells.reduce((sum, v) => sum + v, 0);
    return {
      pass: true,
      message:
        `PASS: CPU and GPU match for ${steps} steps on a ${width}x${height} grid ` +
        `(seed ${seed}, ${population} cells alive at the end).`,
    };
  } finally {
    // Free the GPU memory and the test's WebGL context.
    [gpu, gpuNext, readback].forEach((b) => deleteStateBuffer(gl, b));
    life.delete();
    copy.delete();
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
