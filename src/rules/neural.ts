// The Neural rule as a rule module, in the style of neuralpatterns.io by
// Emergent Garden: each step every cell adds up its 3x3 neighbourhood times
// 9 weights, then passes that sum through an "activation function" written
// in GLSL by the user. Both are edited live in the editor card (editor.ts).
//
// The weights are uniforms (instant changes). The activation is pasted into
// the shader template (shaders/neural.frag) and recompiled; if the new code
// doesn't compile, the last working program keeps running.

import { createEditor, type Editor, type EditorState } from '../editor';
import { GLError, Program, floatStateSpec, runPass, type TextureSpec } from '../gl';
import type { Look } from '../look';
import neuralTemplate from '../shaders/neural.frag?raw';
import { tip, type Rule } from './rule';

export interface NeuralPreset {
  name: string;
  weights: number[]; // row by row from the top-left; index 4 = the cell itself
  activation: string; // body of `float activation(float x) { ... }`
  look: Look;
  /** How Randomize fills the grid: random values 0..1, or 0/1 cells (Game of Life). */
  start: 'noise' | 'binary';
}

const look = (palette: string, glow = 0, glowSize = 2, trailLength = 0): Look => ({
  palette,
  trailLength,
  glow,
  glowSize,
});

// Presets inspired by neuralpatterns.io. pow(x, 2.0) is undefined for
// negative x in GLSL, so squares are written as x * x.
export const NEURAL_PRESETS: NeuralPreset[] = [
  {
    name: 'Worms',
    weights: [0.68, -0.9, 0.68, -0.9, -0.66, -0.9, 0.68, -0.9, 0.68],
    activation: '// Upside-down bell: 0 at x = 0, up to 1.\nreturn 1.0 - 1.0 / pow(2.0, 0.6 * x * x);',
    look: look('Fire', 0.4, 1.5),
    start: 'noise',
  },
  {
    name: 'Mitosis',
    weights: [-0.939, 0.88, -0.939, 0.88, 0.4, 0.88, -0.939, 0.88, -0.939],
    activation: 'return 1.0 - 1.0 / (0.9 * x * x + 1.0);',
    look: look('Viridis', 0.3, 2),
    start: 'noise',
  },
  {
    name: 'Slime mould',
    weights: [0.8, -0.85, 0.8, -0.85, -0.2, -0.85, 0.8, -0.85, 0.8],
    activation: 'return 1.0 - 1.0 / (0.89 * x * x + 1.0);',
    look: look('Lenia', 0.4, 2),
    start: 'noise',
  },
  {
    name: 'Waves',
    weights: [0.565, -0.716, 0.565, -0.716, 0.627, -0.716, 0.565, -0.716, 0.565],
    activation: 'return abs(1.2 * x);',
    look: look('Ocean', 0.3, 2),
    start: 'noise',
  },
  {
    name: 'Stars',
    weights: [0.565, -0.716, 0.565, -0.759, 0.627, -0.759, 0.565, -0.716, 0.565],
    activation: 'return abs(x);',
    look: look('Neon', 0.6, 2),
    start: 'noise',
  },
  {
    name: 'Pathways',
    weights: [0, 1, 0, 1, 1, 1, 0, 1, 0],
    activation: '// Bell curve: 1 at x = 3.5, 0 far away.\nfloat d = x - 3.5;\nreturn 1.0 / pow(2.0, d * d);',
    look: look('Classic', 0.3, 1.5),
    start: 'noise',
  },
  {
    name: 'Game of Life',
    weights: [1, 1, 1, 1, 9, 1, 1, 1, 1],
    activation:
      '// x = live neighbours, +9 if alive.\n' +
      '// 3: born. 11 or 12: survives.\n' +
      'if (x == 3.0 || x == 11.0 || x == 12.0)\n' +
      '  return 1.0;\n' +
      'return 0.0;',
    look: look('Classic', 0, 1.5, 6),
    start: 'binary',
  },
];

const DEFAULT_PRESET = NEURAL_PRESETS[0];
const GRID_WIDTHS = [256, 384, 512, 768, 1024];
const grid = { width: 512 }; // cells across; the height follows the window's shape

// What the editor edits (weights are read every step).
const state: EditorState = { weights: [...DEFAULT_PRESET.weights], code: DEFAULT_PRESET.activation };
let preset: NeuralPreset = DEFAULT_PRESET; // the preset loaded last
let workingCode = DEFAULT_PRESET.activation; // the last code that compiled

let gl: WebGL2RenderingContext;
let vertexSource = '';
let program: Program | null = null;
let spec: TextureSpec | null = null;
let specError = '';
let editor: Editor | null = null;

/**
 * Put the user's activation code into the shader template, in place of the
 * //ACTIVATION line. `#line 1` tells the compiler "the next line is line 1",
 * so errors in the user's code report the line numbers they see in the code
 * box. The second #line switches back to the template's own numbering.
 */
export function buildNeuralSource(code: string): string {
  const lines = neuralTemplate.split('\n');
  const marker = lines.findIndex((l) => l.trim() === '//ACTIVATION');
  return [...lines.slice(0, marker), '#line 1', code, `#line ${marker + 2}`, ...lines.slice(marker + 1)].join('\n');
}

/**
 * Turn the driver's error log into messages about the user's code:
 * "ERROR: 0:2: 'foo' : undeclared identifier" becomes
 * "Line 2: 'foo' : undeclared identifier" plus that line of their code.
 */
function describeCompileError(log: string, code: string): string {
  const codeLines = code.split('\n');
  const out: string[] = [];
  for (const message of log.split('\n').map((s) => s.trim()).filter(Boolean)) {
    const match = /^(?:ERROR|WARNING):\s*\d+:(\d+):\s*(.*)$/.exec(message);
    if (!match) continue; // e.g. "1 compilation errors. No code generated."
    const n = Number(match[1]);
    if (n >= 1 && n <= codeLines.length) {
      out.push(`Line ${n}: ${match[2]}\n  ${n} | ${codeLines[n - 1]}`);
    } else {
      // Reported outside the user's lines: usually a missing } or return.
      out.push(`${match[2]} (check for a missing semicolon, bracket or return)`);
    }
  }
  return out.length > 0 ? out.join('\n') : log.trim();
}

/**
 * Compile `code` as the activation. On success it becomes the running
 * program; on failure the old program keeps running. Returns null on
 * success, or an error message for the editor.
 */
function compile(code: string): string | null {
  if (!gl) return 'WebGL is not ready.';
  try {
    const fresh = new Program(gl, vertexSource, buildNeuralSource(code), 'neural.frag');
    program?.delete();
    program = fresh;
    workingCode = code;
    return null;
  } catch (e) {
    if (e instanceof GLError && e.log) return describeCompileError(e.log, code);
    return e instanceof Error ? e.message : String(e);
  }
}

/** Starting cells: random values 0..1, or (Game of Life preset) 30% cells at 1. */
function randomCells(width: number, height: number): Float32Array {
  const data = new Float32Array(width * height * 4); // RGBA; the value is in red
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = preset.start === 'binary' ? (Math.random() < 0.3 ? 1 : 0) : Math.random();
  }
  return data;
}

/** Random weights between -1 and 1 (3 decimals). Symmetric: corners equal, edges equal. */
function randomWeights(symmetric: boolean): number[] {
  const r = () => Math.round((Math.random() * 2 - 1) * 1000) / 1000;
  if (!symmetric) return Array.from({ length: 9 }, r);
  const [corner, edge, centre] = [r(), r(), r()];
  return [corner, edge, corner, edge, centre, edge, corner, edge, corner];
}

export const neuralRule: Rule = {
  id: 'neural',
  name: 'Neural',
  helpText:
    'Each step, every cell adds up its 3×3 neighbourhood times 9 weights, then ' +
    'passes the sum through an activation function. Edit both live in the rule ' +
    'editor (E), or try its presets.',
  paintLabel: 'Draw cells (value 1)',
  // A getter, so switching back to this rule restores the look of the preset
  // loaded last (main.ts reads it at switch time).
  get defaults() {
    return { stepsPerSecond: 60, brushSize: 6, look: { ...preset.look } };
  },
  showGaps: false,
  fixedGrid: true,
  brush: () => ({ kind: 'solid' }),

  init(context, vertex) {
    gl = context;
    vertexSource = vertex;
    program = null; // any old program died with the old context
    // Rebuild the last working program. The default preset always compiles.
    if (compile(workingCode) !== null) compile(DEFAULT_PRESET.activation);
    try {
      spec = floatStateSpec(gl);
    } catch (e) {
      spec = null;
      specError = e instanceof Error ? e.message : String(e);
    }
  },

  stateSpec() {
    if (!spec) throw new GLError(specError.replace('Lenia', 'The Neural rule'));
    return spec;
  },

  // Same sizing as Lenia: fixed width, height from the window's shape.
  gridSize: () => [
    grid.width,
    Math.max(16, Math.round((grid.width * window.innerHeight) / window.innerWidth)),
  ],
  cellSize: (gridWidth) => window.innerWidth / gridWidth,

  makeCells: (width, height, random) =>
    random ? randomCells(width, height) : new Float32Array(width * height * 4),

  step(context, from, to) {
    if (!program) return;
    const p = program;
    runPass(context, p, to, { u_state: from.textures[0] }, () => {
      p.setFloatArray('u_weights', state.weights);
    });
  },

  addControls(folder, host) {
    const loadPreset = (name: string) => {
      preset = NEURAL_PRESETS.find((p) => p.name === name) ?? DEFAULT_PRESET;
      state.weights = [...preset.weights];
      state.code = preset.activation;
      compile(state.code);
      host.setLook(preset.look);
      host.loadCells(randomCells);
      editor?.refresh();
    };

    editor = createEditor({
      state,
      presetNames: NEURAL_PRESETS.map((p) => p.name),
      currentPreset: () => preset.name,
      compile,
      loadPreset,
      randomizeWeights: (symmetric) => {
        state.weights = randomWeights(symmetric);
        editor?.refresh();
      },
      randomizeGrid: () => host.loadCells(randomCells),
    });

    tip(
      folder.add(grid, 'width', GRID_WIDTHS).name('Grid width (cells)').onChange(() => host.regrid()),
      'How many cells across. The grid is stretched to fill the screen. Bigger = finer patterns, a bit slower.',
    );
    tip(
      folder.add({ editor: () => editor?.toggle() }, 'editor').name('Show / hide editor  [E]'),
      'The rule editor: the 9 filter weights, the activation function, and presets.',
    );
  },

  setActive(active) {
    editor?.setActive(active);
  },
};
