// Lenia as a rule module: smooth, lifelike "creatures" on a fixed-size grid
// of values from 0 to 1. The maths is in cpuLenia.ts (reference) and
// shaders/lenia.frag (GPU).

import { buildKernel, type LeniaParams } from '../cpuLenia';
import { GLError, Program, createTexture, floatStateSpec, r32fSpec, runPass, type TextureSpec } from '../gl';
import leniaSource from '../shaders/lenia.frag?raw';
import { readNumber, tip, type Rule } from './rule';

/** The rule's settings, edited by the panel sliders. Starts at Orbium's values. */
const params: LeniaParams = { radius: 13, mu: 0.15, sigma: 0.015, dt: 0.1 };
const grid = { width: 256 }; // cells across; the height follows the window's shape
/** What left-drag does: place Orbium creatures, or spray random values. */
const brushSetting = { type: 'creature' as 'creature' | 'noise' };

const GRID_WIDTHS = [128, 192, 256, 384, 512];
// Slider ranges, shared by the panel and by setSettings (which clamps link values into them).
const RANGES = { radius: [3, 30], mu: [0.01, 0.5], sigma: [0.001, 0.1], dt: [0.01, 1] } as const;

/** The allowed value closest to `v` (e.g. a grid width from a link). */
const nearest = (options: number[], v: number) =>
  options.reduce((best, o) => (Math.abs(o - v) < Math.abs(best - v) ? o : best));

// Orbium, the classic Lenia glider, found by Bert Chan (values 0..1, 20 x 20).
// It needs R = 13, mu = 0.15, sigma = 0.015, dt = 0.1.
const ORBIUM_PARAMS: LeniaParams = { radius: 13, mu: 0.15, sigma: 0.015, dt: 0.1 };
const ORBIUM: number[][] = [
  [0, 0, 0, 0, 0, 0, 0.1, 0.14, 0.1, 0, 0, 0.03, 0.03, 0, 0, 0.3, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0.08, 0.24, 0.3, 0.3, 0.18, 0.14, 0.15, 0.16, 0.15, 0.09, 0.2, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0.15, 0.34, 0.44, 0.46, 0.38, 0.18, 0.14, 0.11, 0.13, 0.19, 0.18, 0.45, 0, 0, 0],
  [0, 0, 0, 0, 0.06, 0.13, 0.39, 0.5, 0.5, 0.37, 0.06, 0, 0, 0, 0.02, 0.16, 0.68, 0, 0, 0],
  [0, 0, 0, 0.11, 0.17, 0.17, 0.33, 0.4, 0.38, 0.28, 0.14, 0, 0, 0, 0, 0, 0.18, 0.42, 0, 0],
  [0, 0, 0.09, 0.18, 0.13, 0.06, 0.08, 0.26, 0.32, 0.32, 0.27, 0, 0, 0, 0, 0, 0, 0.82, 0, 0],
  [0.27, 0, 0.16, 0.12, 0, 0, 0, 0.25, 0.38, 0.44, 0.45, 0.34, 0, 0, 0, 0, 0, 0.22, 0.17, 0],
  [0, 0.07, 0.2, 0.02, 0, 0, 0, 0.31, 0.48, 0.57, 0.6, 0.57, 0, 0, 0, 0, 0, 0, 0.49, 0],
  [0, 0.59, 0.19, 0, 0, 0, 0, 0.2, 0.57, 0.69, 0.76, 0.76, 0.49, 0, 0, 0, 0, 0, 0.36, 0],
  [0, 0.58, 0.19, 0, 0, 0, 0, 0, 0.67, 0.83, 0.9, 0.92, 0.87, 0.12, 0, 0, 0, 0, 0.22, 0.07],
  [0, 0, 0.46, 0, 0, 0, 0, 0, 0.7, 0.93, 1, 1, 1, 0.61, 0, 0, 0, 0, 0.18, 0.11],
  [0, 0, 0.82, 0, 0, 0, 0, 0, 0.47, 1, 1, 0.98, 1, 0.96, 0.27, 0, 0, 0, 0.19, 0.1],
  [0, 0, 0.46, 0, 0, 0, 0, 0, 0.25, 1, 1, 0.84, 0.92, 0.97, 0.54, 0.14, 0.04, 0.1, 0.21, 0.05],
  [0, 0, 0, 0.4, 0, 0, 0, 0, 0.09, 0.8, 1, 0.82, 0.8, 0.85, 0.63, 0.31, 0.18, 0.19, 0.2, 0.01],
  [0, 0, 0, 0.36, 0.1, 0, 0, 0, 0.05, 0.54, 0.86, 0.79, 0.74, 0.72, 0.6, 0.39, 0.28, 0.24, 0.13, 0],
  [0, 0, 0, 0.01, 0.3, 0.07, 0, 0, 0.08, 0.36, 0.64, 0.7, 0.64, 0.6, 0.51, 0.39, 0.29, 0.19, 0.04, 0],
  [0, 0, 0, 0, 0.1, 0.24, 0.14, 0.1, 0.15, 0.29, 0.45, 0.53, 0.52, 0.46, 0.4, 0.31, 0.21, 0.08, 0, 0],
  [0, 0, 0, 0, 0, 0.08, 0.21, 0.21, 0.22, 0.29, 0.36, 0.39, 0.37, 0.33, 0.26, 0.18, 0.09, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0.03, 0.13, 0.19, 0.22, 0.24, 0.24, 0.23, 0.18, 0.13, 0.05, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0.02, 0.06, 0.08, 0.09, 0.07, 0.05, 0.01, 0, 0, 0, 0, 0],
];

let gl: WebGL2RenderingContext;
let program: Program;
let spec: TextureSpec | null = null; // float format, or null if the GPU can't render floats
let specError = '';
let kernelTexture: WebGLTexture | null = null;
let kernelRadius = -1; // the radius kernelTexture was built for

/** (Re)build the kernel texture if the radius changed since last time. */
function ensureKernel(): void {
  if (kernelTexture && kernelRadius === params.radius) return;
  if (kernelTexture) gl.deleteTexture(kernelTexture);
  const size = 2 * params.radius + 1;
  kernelTexture = createTexture(gl, size, size, r32fSpec(gl), buildKernel(params.radius));
  kernelRadius = params.radius;
}

const randomInt = (n: number) => Math.floor(Math.random() * n);

/** An empty RGBA float grid (4 floats per cell; the value lives in red). */
const emptyCells = (width: number, height: number) => new Float32Array(width * height * 4);

/** Set the cell at (x, y), wrapping around the edges. */
function setCell(data: Float32Array, width: number, height: number, x: number, y: number, v: number): void {
  const wx = ((x % width) + width) % width;
  const wy = ((y % height) + height) % height;
  data[(wy * width + wx) * 4] = v;
}

/**
 * A few square patches of random values. Filling the whole grid with noise
 * usually dies out or explodes. With Orbium's settings, patches need to be
 * about 3 kernel radii wide to have a chance (tested on the CPU: smaller
 * ones always faded), and even then most fade; the survivors become
 * creatures or wandering blobs.
 */
function randomPatches(width: number, height: number): Float32Array {
  const data = emptyCells(width, height);
  const side = Math.round(params.radius * 3);
  const count = Math.min(40, Math.max(1, Math.round((width * height) / (side * side * 4))));
  for (let n = 0; n < count; n++) {
    const x0 = randomInt(width);
    const y0 = randomInt(height);
    for (let y = 0; y < side; y++) {
      for (let x = 0; x < side; x++) setCell(data, width, height, x0 + x, y0 + y, Math.random());
    }
  }
  return data;
}

/** A few Orbiums at random places, each turned a random multiple of 90 degrees. */
function placeOrbiums(width: number, height: number): Float32Array {
  const data = emptyCells(width, height);
  const n = ORBIUM.length; // 20
  const count = Math.min(12, Math.max(1, Math.round((width * height) / (80 * 80))));
  for (let k = 0; k < count; k++) {
    const x0 = randomInt(width);
    const y0 = randomInt(height);
    const turns = randomInt(4);
    for (let row = 0; row < n; row++) {
      for (let col = 0; col < n; col++) {
        // Rotate the pattern by `turns` quarter turns.
        const [x, y] = [
          [col, row],
          [n - 1 - row, col],
          [n - 1 - col, n - 1 - row],
          [row, n - 1 - col],
        ][turns];
        setCell(data, width, height, x0 + x, y0 + y, ORBIUM[row][col]);
      }
    }
  }
  return data;
}

export const leniaRule: Rule = {
  id: 'lenia',
  name: 'Lenia',
  helpText:
    'Each cell holds a value from 0 to 1. Each step it looks at a ring of ' +
    'neighbours: if their average is close to the growth centre it grows, ' +
    'otherwise it fades. Try Lenia settings → Load Orbium.',
  paintLabel: 'Place Orbium creatures (or spray noise: see Brush type)',
  // Default look: the Lenia palette with a soft glow.
  defaults: {
    stepsPerSecond: 30,
    brushSize: 16,
    look: { palette: 'Lenia', trailLength: 0, glow: 0.6, glowSize: 4, smoothing: 0 },
  },
  showGaps: false,
  fixedGrid: true,
  brush: () => (brushSetting.type === 'creature' ? { kind: 'stamp', pattern: ORBIUM } : { kind: 'noise' }),

  init(context, vertexSource) {
    gl = context;
    program = new Program(gl, vertexSource, leniaSource, 'lenia.frag');
    kernelTexture = null; // any old texture died with the old context
    // Find a float format now, but don't fail startup: Life still works without it.
    try {
      spec = floatStateSpec(gl);
    } catch (e) {
      spec = null;
      specError = e instanceof Error ? e.message : String(e);
    }
  },

  stateSpec() {
    if (!spec) throw new GLError(specError);
    return spec;
  },

  // Fixed width; the height matches the window's shape (when the grid is made),
  // so the cells come out square when stretched to fill the screen.
  gridSize: () => [
    grid.width,
    Math.max(16, Math.round((grid.width * window.innerHeight) / window.innerWidth)),
  ],

  // The grid is stretched to fill the window's width.
  cellSize: (gridWidth) => window.innerWidth / gridWidth,

  makeCells: (width, height, random) => (random ? randomPatches(width, height) : emptyCells(width, height)),

  step(context, from, to) {
    ensureKernel();
    runPass(context, program, to, { u_state: from.textures[0], u_kernel: kernelTexture! }, () => {
      program.setInt('u_radius', params.radius);
      program.setFloat('u_mu', params.mu);
      program.setFloat('u_sigma', params.sigma);
      program.setFloat('u_dt', params.dt);
    });
  },

  addControls(folder, host) {
    tip(
      folder.add(grid, 'width', GRID_WIDTHS).name('Grid width (cells)').onChange(() => host.regrid()),
      'How many cells across. The grid is stretched to fill the screen. Bigger = more room, but slower.',
    );
    tip(
      folder.add(params, 'radius', ...RANGES.radius, 1).name('Kernel radius'),
      'How far each cell looks, in cells (R). Creatures scale with it. Larger is slower.',
    );
    tip(
      folder.add(params, 'mu', ...RANGES.mu, 0.001).name('Growth centre (μ)').decimals(3),
      'The neighbourhood average at which a cell grows the most. Lower = cells grow more easily.',
    );
    tip(
      folder.add(params, 'sigma', ...RANGES.sigma, 0.001).name('Growth width (σ)').decimals(3),
      'How far from the growth centre cells still grow. Wider = more spreading; narrower = more dying out.',
    );
    tip(
      folder.add(params, 'dt', ...RANGES.dt, 0.01).name('Time step (dt)').decimals(2),
      'How much a cell changes per step. Smaller = smoother but slower motion.',
    );
    tip(
      folder.add(brushSetting, 'type', { 'Orbium creature': 'creature', 'Random noise': 'noise' }).name('Brush type'),
      'What left-click does. Orbium creature: places a ready-made creature (drag for a trail of them). ' +
        "Random noise: sprays random values; with Orbium's settings noise almost always fades, " +
        'but it can grow once you change the sliders.',
    );
    const presets = {
      orbium: () => {
        Object.assign(params, ORBIUM_PARAMS);
        folder.controllersRecursive().forEach((c) => c.updateDisplay());
        host.loadCells(placeOrbiums);
      },
    };
    tip(
      folder.add(presets, 'orbium').name('Load Orbium'),
      "Reset the sliders to Orbium's values and place a few Orbium creatures. They glide slowly across the screen.",
    );
  },

  // Share links / presets, e.g. "grid=256&R=13&mu=0.15&sigma=0.015&dt=0.1&lbrush=creature".
  getSettings: () => ({
    grid: String(grid.width),
    R: String(params.radius),
    mu: String(params.mu),
    sigma: String(params.sigma),
    dt: String(params.dt),
    lbrush: brushSetting.type,
  }),

  setSettings(values) {
    const problems: string[] = [];
    const width = readNumber(values, 'grid', 1, 100000, problems);
    if (width !== undefined) grid.width = nearest(GRID_WIDTHS, width);
    const radius = readNumber(values, 'R', ...RANGES.radius, problems);
    if (radius !== undefined) params.radius = Math.round(radius);
    params.mu = readNumber(values, 'mu', ...RANGES.mu, problems) ?? params.mu;
    params.sigma = readNumber(values, 'sigma', ...RANGES.sigma, problems) ?? params.sigma;
    params.dt = readNumber(values, 'dt', ...RANGES.dt, problems) ?? params.dt;
    if ('lbrush' in values) {
      if (values.lbrush === 'creature' || values.lbrush === 'noise') brushSetting.type = values.lbrush;
      else problems.push(`lbrush: "${values.lbrush}" is not creature or noise`);
    }
    return problems;
  },
};
