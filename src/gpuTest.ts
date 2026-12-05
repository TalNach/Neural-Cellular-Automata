// CPU-vs-GPU check for the rules (dev only, opened with ?test=1).
//
// Runs the same seeded random grid through the CPU reference (cpuLife.ts,
// cpuLenia.ts) and the GPU shader (life.frag, lenia.frag), compares them
// after every step, and reports the first difference. Uses its own hidden
// canvas and WebGL context, so it doesn't touch the running simulation.

import { buildKernel, leniaStep, type LeniaParams } from './cpuLenia';
import { createGrid, randomize, step } from './cpuLife';
import {
  GLError,
  Program,
  createStateBuffer,
  createTexture,
  deleteStateBuffer,
  floatStateSpec,
  getWebGL2,
  r32fSpec,
  r8Spec,
  readPixelsRGBA,
  rgba8Spec,
  runPass,
  type StateBuffer,
} from './gl';
import vertexSource from './shaders/fullscreen.vert?raw';
import lifeSource from './shaders/life.frag?raw';
import leniaSource from './shaders/lenia.frag?raw';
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

/**
 * Copy texture 0 of `state` into the RGBA8 `readback` buffer and read it.
 * Returns the red channel of every cell as 0..1 (row 0 first). This is the
 * only readback format WebGL2 guarantees, so values come back in steps of 1/255.
 */
function readValues(gl: WebGL2RenderingContext, copy: Program, state: StateBuffer, readback: StateBuffer): Float32Array {
  runPass(gl, copy, readback, { u_src: state.textures[0] });
  const pixels = readPixelsRGBA(gl, readback);
  const values = new Float32Array(state.width * state.height);
  for (let i = 0; i < values.length; i++) values[i] = pixels[i * 4] / 255;
  return values;
}

/** Game of Life: must match exactly. */
function testLife(gl: WebGL2RenderingContext, copy: Program, width = 64, height = 48, steps = 100, seed = 12345): TestResult {
  const life = new Program(gl, vertexSource, lifeSource, 'life.frag');
  let cpu = createGrid(width, height);
  let cpuNext = createGrid(width, height);
  randomize(cpu, 0.3, seededRandom(seed));

  // Same starting cells on the GPU. R8 textures read 255 as 1.0, so alive = 255.
  let gpu = createStateBuffer(gl, width, height, [r8Spec(gl)], [cpu.cells.map((v) => v * 255)]);
  let gpuNext = createStateBuffer(gl, width, height, [r8Spec(gl)]);
  const readback = createStateBuffer(gl, width, height, [rgba8Spec(gl)]);

  function compare(stepNumber: number): TestResult | null {
    const values = readValues(gl, copy, gpu, readback);
    for (let i = 0; i < values.length; i++) {
      const gpuAlive = values[i] > 0.5 ? 1 : 0;
      if (gpuAlive !== cpu.cells[i]) {
        const [x, y] = [i % width, Math.floor(i / width)];
        return {
          pass: false,
          message:
            `Life FAIL at step ${stepNumber}, cell (${x}, ${y}): ` +
            `CPU says ${cpu.cells[i] ? 'alive' : 'dead'}, GPU says ${gpuAlive ? 'alive' : 'dead'}.`,
        };
      }
    }
    return null;
  }

  try {
    const uploadError = compare(0); // step 0 checks the upload itself
    if (uploadError) return uploadError;
    for (let s = 1; s <= steps; s++) {
      step(cpu, cpuNext);
      [cpu, cpuNext] = [cpuNext, cpu];
      runPass(gl, life, gpuNext, { u_state: gpu.textures[0] });
      [gpu, gpuNext] = [gpuNext, gpu];
      const error = compare(s);
      if (error) return error;
    }
    const population = cpu.cells.reduce((sum, v) => sum + v, 0);
    return {
      pass: true,
      message:
        `Life PASS: CPU and GPU match for ${steps} steps on a ${width}x${height} grid ` +
        `(seed ${seed}, ${population} cells alive at the end).`,
    };
  } finally {
    [gpu, gpuNext, readback].forEach((b) => deleteStateBuffer(gl, b));
    life.delete();
  }
}

/**
 * Lenia: values are decimals, so they must match within a small tolerance.
 * The readback is 8-bit (steps of 1/255 = 0.004), so the tolerance is 0.006.
 */
function testLenia(gl: WebGL2RenderingContext, copy: Program, width = 48, height = 40, steps = 10, seed = 777): TestResult {
  const TOLERANCE = 0.006;
  const params: LeniaParams = { radius: 5, mu: 0.15, sigma: 0.03, dt: 0.1 };
  let spec;
  try {
    spec = floatStateSpec(gl);
  } catch (e) {
    return { pass: false, message: `Lenia FAIL: ${e instanceof Error ? e.message : String(e)}` };
  }
  const lenia = new Program(gl, vertexSource, leniaSource, 'lenia.frag');
  const kernel = buildKernel(params.radius);
  const kernelSize = 2 * params.radius + 1;
  const kernelTexture = createTexture(gl, kernelSize, kernelSize, r32fSpec(gl), kernel);

  // CPU: one value per cell. A 24x24 patch of random values, the rest empty.
  const random = seededRandom(seed);
  let cpu = new Float32Array(width * height);
  let cpuNext = new Float32Array(width * height);
  for (let y = 8; y < 32; y++) for (let x = 12; x < 36; x++) cpu[y * width + x] = random();

  // GPU: the same values in the red channel of an RGBA float texture.
  const upload = new Float32Array(width * height * 4);
  cpu.forEach((v, i) => (upload[i * 4] = v));
  let gpu = createStateBuffer(gl, width, height, [spec], [upload]);
  let gpuNext = createStateBuffer(gl, width, height, [spec]);
  const readback = createStateBuffer(gl, width, height, [rgba8Spec(gl)]);
  let maxError = 0;

  function compare(stepNumber: number): TestResult | null {
    const values = readValues(gl, copy, gpu, readback);
    for (let i = 0; i < values.length; i++) {
      const error = Math.abs(values[i] - cpu[i]);
      maxError = Math.max(maxError, error);
      if (error > TOLERANCE) {
        const [x, y] = [i % width, Math.floor(i / width)];
        return {
          pass: false,
          message:
            `Lenia FAIL at step ${stepNumber}, cell (${x}, ${y}): ` +
            `CPU ${cpu[i].toFixed(4)}, GPU ${values[i].toFixed(4)}.`,
        };
      }
    }
    return null;
  }

  try {
    const uploadError = compare(0);
    if (uploadError) return uploadError;
    for (let s = 1; s <= steps; s++) {
      leniaStep(cpu, cpuNext, width, height, kernel, params);
      [cpu, cpuNext] = [cpuNext, cpu];
      runPass(gl, lenia, gpuNext, { u_state: gpu.textures[0], u_kernel: kernelTexture }, () => {
        lenia.setInt('u_radius', params.radius);
        lenia.setFloat('u_mu', params.mu);
        lenia.setFloat('u_sigma', params.sigma);
        lenia.setFloat('u_dt', params.dt);
      });
      [gpu, gpuNext] = [gpuNext, gpu];
      const error = compare(s);
      if (error) return error;
    }
    const mass = cpu.reduce((sum, v) => sum + v, 0);
    const format = spec.internalFormat === gl.RGBA32F ? '32-bit' : '16-bit';
    return {
      pass: true,
      message:
        `Lenia PASS: CPU and GPU match for ${steps} steps on a ${width}x${height} grid ` +
        `(${format} floats, largest difference ${maxError.toFixed(4)}, total mass ${mass.toFixed(1)}).`,
    };
  } finally {
    [gpu, gpuNext, readback].forEach((b) => deleteStateBuffer(gl, b));
    gl.deleteTexture(kernelTexture);
    lenia.delete();
  }
}

/** Run every rule's check. Passes only if all pass. */
export function runGpuTest(): TestResult {
  const gl = getWebGL2(document.createElement('canvas'));
  const copy = new Program(gl, vertexSource, copySource, 'copy.frag');
  try {
    const results = [testLife(gl, copy), testLenia(gl, copy)];
    return {
      pass: results.every((r) => r.pass),
      message: results.map((r) => r.message).join('\n'),
    };
  } catch (e) {
    if (e instanceof GLError) return { pass: false, message: e.message };
    throw e;
  } finally {
    // Free the test's WebGL context.
    copy.delete();
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
