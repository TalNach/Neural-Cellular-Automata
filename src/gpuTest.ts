// CPU-vs-GPU check for the rules (dev only, opened with ?test=1).
//
// Runs the same seeded random grid through the CPU reference (cpuLife.ts,
// cpuLenia.ts, cpuNeural.ts) and the GPU shader (life.frag, lenia.frag,
// neural.frag), compares them
// after every step, and reports the first difference. Uses its own hidden
// canvas and WebGL context, so it doesn't touch the running simulation.

import { buildKernel, leniaStep, type LeniaParams } from './cpuLenia';
import { createGrid, randomize, step } from './cpuLife';
import { neuralStep } from './cpuNeural';
import { NEURAL_PRESETS, buildNeuralSource } from './rules/neural';
import type { Rule } from './rules/rule';
import { decodeSnapshot, encodeSnapshot, type Snapshot } from './share';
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

/**
 * Neural: two presets, run through neural.frag (with the preset's GLSL
 * activation) and through cpuNeural.ts (with the same formula in JS).
 *  - "Game of Life" from a 0/1 grid: sums are whole numbers, so it must
 *    match the real Game of Life (cpuLife.ts) exactly. This checks the
 *    convolution, the weight order and the wrapping.
 *  - "Worms" from random values: must match within 0.006 (8-bit readback).
 */
function testNeural(gl: WebGL2RenderingContext, copy: Program, width = 48, height = 40, seed = 4242): TestResult {
  let spec;
  try {
    spec = floatStateSpec(gl);
  } catch (e) {
    return { pass: false, message: `Neural FAIL: ${e instanceof Error ? e.message : String(e)}` };
  }
  const cases = [
    { preset: 'Game of Life', steps: 50, tolerance: 0, binary: true, js: (x: number) => (x === 3 || x === 11 || x === 12 ? 1 : 0) },
    { preset: 'Worms', steps: 10, tolerance: 0.006, binary: false, js: (x: number) => 1 - 1 / Math.pow(2, 0.6 * x * x) },
  ];
  const lines: string[] = [];
  for (const c of cases) {
    const preset = NEURAL_PRESETS.find((p) => p.name === c.preset)!;
    const program = new Program(gl, vertexSource, buildNeuralSource(preset.activation), `neural.frag (${c.preset})`);
    const random = seededRandom(seed);
    let cpu = new Float32Array(width * height);
    let cpuNext = new Float32Array(width * height);
    for (let i = 0; i < cpu.length; i++) cpu[i] = c.binary ? (random() < 0.3 ? 1 : 0) : random();
    // For Game of Life, also run the real reference alongside.
    let life = createGrid(width, height);
    let lifeNext = createGrid(width, height);
    cpu.forEach((v, i) => (life.cells[i] = v));

    const upload = new Float32Array(width * height * 4);
    cpu.forEach((v, i) => (upload[i * 4] = v));
    let gpu = createStateBuffer(gl, width, height, [spec], [upload]);
    let gpuNext = createStateBuffer(gl, width, height, [spec]);
    const readback = createStateBuffer(gl, width, height, [rgba8Spec(gl)]);
    let maxError = 0;
    let failure: string | null = null;
    try {
      for (let s = 1; s <= c.steps && !failure; s++) {
        neuralStep(cpu, cpuNext, width, height, preset.weights, c.js);
        [cpu, cpuNext] = [cpuNext, cpu];
        runPass(gl, program, gpuNext, { u_state: gpu.textures[0] }, () => {
          program.setFloatArray('u_weights', preset.weights);
        });
        [gpu, gpuNext] = [gpuNext, gpu];
        if (c.binary) {
          step(life, lifeNext);
          [life, lifeNext] = [lifeNext, life];
        }
        const values = readValues(gl, copy, gpu, readback);
        for (let i = 0; i < values.length && !failure; i++) {
          const error = Math.abs(values[i] - cpu[i]);
          maxError = Math.max(maxError, error);
          const [x, y] = [i % width, Math.floor(i / width)];
          if (error > c.tolerance + 1e-6) {
            failure = `Neural FAIL (${c.preset}) at step ${s}, cell (${x}, ${y}): CPU ${cpu[i].toFixed(4)}, GPU ${values[i].toFixed(4)}.`;
          } else if (c.binary && cpu[i] !== life.cells[i]) {
            failure = `Neural FAIL (${c.preset}) at step ${s}, cell (${x}, ${y}): differs from the real Game of Life.`;
          }
        }
      }
    } finally {
      [gpu, gpuNext, readback].forEach((b) => deleteStateBuffer(gl, b));
      program.delete();
    }
    if (failure) return { pass: false, message: failure };
    lines.push(
      c.binary
        ? `${c.preset}: matches the real Game of Life exactly for ${c.steps} steps`
        : `${c.preset}: CPU and GPU match for ${c.steps} steps (largest difference ${maxError.toFixed(4)})`,
    );
  }
  return { pass: true, message: `Neural PASS on a ${width}x${height} grid: ${lines.join('; ')}.` };
}

/**
 * Share links (no GPU): every rule's current settings, plus a Neural
 * activation full of characters that mean something in a URL (& # = + %,
 * spaces, line breaks, non-ASCII), must survive settings -> link text ->
 * settings unchanged.
 */
function testShare(rules: Rule[]): TestResult {
  const tricky = '// a & b # c = d + e % f\nfloat y = x * 0.5; // ünïcödé\nreturn abs(y);';
  const cases: Snapshot[] = rules.map((r) => ({
    rule: r.id,
    stepsPerSecond: r.defaults.stepsPerSecond,
    brushSize: r.defaults.brushSize,
    look: { ...r.defaults.look },
    ruleSettings: r.getSettings(),
  }));
  const neural = cases.find((c) => c.rule === 'neural');
  if (neural) cases.push({ ...neural, ruleSettings: { ...neural.ruleSettings, code: tricky } });
  for (const original of cases) {
    const text = encodeSnapshot(original);
    const decoded = decodeSnapshot(text, rules.map((r) => r.id), (id) => rules.find((r) => r.id === id)!.defaults);
    const same = decoded !== null && decoded.problems.length === 0 &&
      JSON.stringify(decoded.snapshot) === JSON.stringify(original);
    if (!same) {
      return {
        pass: false,
        message:
          `Share FAIL (${original.rule}): settings changed on the way through a link.\n` +
          `before: ${JSON.stringify(original)}\nafter:  ${JSON.stringify(decoded)}`,
      };
    }
  }
  return { pass: true, message: `Share PASS: ${cases.length} snapshots survive a round trip through a link unchanged.` };
}

/** Run every rule's check, and the share-link check. Passes only if all pass. */
export function runGpuTest(rules: Rule[]): TestResult {
  const gl = getWebGL2(document.createElement('canvas'));
  const copy = new Program(gl, vertexSource, copySource, 'copy.frag');
  try {
    const results = [testLife(gl, copy), testLenia(gl, copy), testNeural(gl, copy), testShare(rules)];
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
