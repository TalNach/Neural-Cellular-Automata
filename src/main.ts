import './style.css';
import {
  GLError,
  Program,
  createStateBuffer,
  createTexture,
  deleteStateBuffer,
  getWebGL2,
  r32fSpec,
  rgba8Spec,
  runPass,
  setLinearFiltering,
  type StateBuffer,
} from './gl';
import { runGpuTest } from './gpuTest';
import { setupInput, wrapView, zoomAt, type View } from './input';
import { PALETTE_NAMES, buildPaletteLUT, trailFade } from './look';
import { leniaRule } from './rules/lenia';
import { lifeRule } from './rules/life';
import { neuralRule } from './rules/neural';
import type { Rule, RuleHost } from './rules/rule';
import { createUI, type Settings, type Stats } from './ui';
import vertexSource from './shaders/fullscreen.vert?raw';
import displaySource from './shaders/display.frag?raw';
import copySource from './shaders/copy.frag?raw';
import paintSource from './shaders/paint.frag?raw';
import stampSource from './shaders/stamp.frag?raw';
import trailSource from './shaders/trail.frag?raw';
import blurSource from './shaders/blur.frag?raw';

// Sets everything up, connects input and UI, and runs the loop. The
// simulation itself lives in the rule modules (src/rules/) and their
// shaders; this file doesn't know what any rule does, only how to call it.

/** All rules, in the order the Rule dropdown shows them. */
const RULES: Rule[] = [lifeRule, leniaRule, neuralRule];

const params = new URLSearchParams(window.location.search);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

// --- App state ---
let rule: Rule = lifeRule;
const settings: Settings = {
  ruleId: rule.id,
  paused: false,
  stepsPerSecond: rule.defaults.stepsPerSecond,
  brushSize: rule.defaults.brushSize,
  look: { ...rule.defaults.look }, // a copy: the panel edits it
};
const view: View = { zoom: 1, offsetX: 0, offsetY: 0 };
const stats: Stats = { generation: 0 };
let brushCell: [number, number] | null = null; // brush preview position, or null when hidden
let needsDraw = true; // redraw on the next frame even if no step happened

/** Show a message box on the page (errors by default), and log it to the console. */
function showMessage(message: string, className = 'error-box'): void {
  if (className === 'error-box') console.error(message);
  else console.log(message);
  const box = document.createElement('div');
  box.className = className;
  box.textContent = message;
  document.body.appendChild(box);
}

function describeError(e: unknown): string {
  if (e instanceof GLError) return e.message;
  return `Unexpected error: ${e instanceof Error ? e.stack ?? e.message : String(e)}`;
}

const canvas = document.getElementById('canvas') as HTMLCanvasElement;
let gl: WebGL2RenderingContext;

// GPU resources shared by all rules. Rebuilt from scratch if the context is lost.
let displayProgram: Program;
let copyProgram: Program;
let paintProgram: Program;
let stampProgram: Program;
let trailProgram: Program;
let blurProgram: Program;
// One 256 x 1 colour lookup texture per palette, by name.
const paletteTextures = new Map<string, WebGLTexture>();
// Stamp patterns uploaded as small textures, made once per pattern.
const patternTextures = new Map<number[][], WebGLTexture>();
// Ping-pong: each step reads `current` and writes `next`, then they swap.
let current: StateBuffer | null = null;
let next: StateBuffer | null = null;
// Display-only buffers, the same size as the grid (see resetLookBuffers).
let trail: StateBuffer | null = null; // fading trails (ping-pong with trailNext)
let trailNext: StateBuffer | null = null;
let glowTmp: StateBuffer | null = null; // glow after the horizontal blur
let glow: StateBuffer | null = null; // glow after both blurs, read by the display

/** Create the shared programs and let every rule build its own. Startup and context restore. */
function initGL(): void {
  gl = getWebGL2(canvas);
  displayProgram = new Program(gl, vertexSource, displaySource, 'display.frag');
  copyProgram = new Program(gl, vertexSource, copySource, 'copy.frag');
  paintProgram = new Program(gl, vertexSource, paintSource, 'paint.frag');
  stampProgram = new Program(gl, vertexSource, stampSource, 'stamp.frag');
  trailProgram = new Program(gl, vertexSource, trailSource, 'trail.frag');
  blurProgram = new Program(gl, vertexSource, blurSource, 'blur.frag');
  patternTextures.clear(); // old textures died with the old context
  paletteTextures.clear();
  for (const name of PALETTE_NAMES) {
    paletteTextures.set(name, createTexture(gl, 256, 1, rgba8Spec(gl), buildPaletteLUT(name)));
  }
  RULES.forEach((r) => r.init(gl, vertexSource));
  // Old buffers (if any) died with the old context.
  current = null;
  next = null;
  trail = trailNext = glowTmp = glow = null;
}

/**
 * (Re)create the display-only buffers at the grid's size, all empty: trails
 * start fresh. RGBA8 because it can always be rendered into and filtered;
 * 8 bits per value is plenty for something only shown on screen. Called
 * whenever the grid is replaced (new grid, regrid, Clear/Randomize/presets).
 */
function resetLookBuffers(): void {
  for (const b of [trail, trailNext, glowTmp, glow]) if (b) deleteStateBuffer(gl, b);
  trail = trailNext = glowTmp = glow = null;
  if (!current) return;
  const make = () => createStateBuffer(gl, current!.width, current!.height, [rgba8Spec(gl)]);
  trail = make();
  trailNext = make();
  glowTmp = make();
  glow = make();
  setLinearFiltering(gl, glow.textures[0]); // smooth when stretched over big cells
}

/** The rule's wanted grid size, limited to what the GPU allows. */
function wantedGridSize(): [number, number] {
  const maxSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
  const [w, h] = rule.gridSize();
  return [clamp(w, 1, maxSize), clamp(h, 1, maxSize)];
}

/** On-screen cell size in CSS px at zoom 1. */
function cellSize(): number {
  return rule.cellSize(current ? current.width : 1);
}

/** Make `next` match `current` in size and format (its contents get overwritten anyway). */
function matchNext(): void {
  if (next) deleteStateBuffer(gl, next);
  next = current ? createStateBuffer(gl, current.width, current.height, [rule.stateSpec()]) : null;
}

/** Start a brand-new grid for the current rule (random cells). Used at startup and when switching rules. */
function freshGrid(): void {
  const [w, h] = wantedGridSize();
  if (current) deleteStateBuffer(gl, current);
  current = createStateBuffer(gl, w, h, [rule.stateSpec()], [rule.makeCells(w, h, true)]);
  matchNext();
  resetLookBuffers();
  stats.generation = 0;
  wrapView(view, w, h);
  needsDraw = true;
}

/**
 * Bring the grid to the rule's wanted size, keeping the cells: copy the old
 * grid into a new one on the GPU (crop or pad with empty cells, anchored
 * top-left). No reset.
 */
function regrid(): void {
  if (!current) return freshGrid();
  const [w, h] = wantedGridSize();
  if (w === current.width && h === current.height) return;
  const resized = createStateBuffer(gl, w, h, [rule.stateSpec()]);
  runPass(gl, copyProgram, resized, { u_src: current.textures[0] });
  deleteStateBuffer(gl, current);
  current = resized;
  matchNext();
  resetLookBuffers();
  wrapView(view, w, h);
  needsDraw = true;
}

/** Replace every cell with new data in the rule's format (Randomize, Clear, presets). */
function loadCells(make: (width: number, height: number) => ArrayBufferView): void {
  if (!current) return;
  const { width, height } = current;
  const fresh = createStateBuffer(gl, width, height, [rule.stateSpec()], [make(width, height)]);
  deleteStateBuffer(gl, current);
  current = fresh;
  resetLookBuffers();
  stats.generation = 0;
  needsDraw = true;
}

/** Size the canvas backing store in real device pixels, so drawing stays sharp on high-DPI. */
function resizeCanvas(): void {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.floor(window.innerWidth * dpr);
  canvas.height = Math.floor(window.innerHeight * dpr);
  needsDraw = true;
}

/** Window resized: resize the canvas; rules whose grid follows the window also regrid. */
function onWindowResize(): void {
  resizeCanvas();
  if (!rule.fixedGrid) regrid();
  draw();
}

/**
 * Switch to another rule: new grid in its format, its default speed and
 * brush, view reset. Returns false (and stays put) if this GPU can't run it.
 */
function switchRule(id: string): boolean {
  const newRule = RULES.find((r) => r.id === id);
  if (!newRule) return false;
  try {
    newRule.stateSpec(); // throws if e.g. float textures aren't supported
  } catch (e) {
    showMessage(describeError(e));
    return false;
  }
  if (current) deleteStateBuffer(gl, current);
  current = null;
  rule = newRule;
  settings.ruleId = rule.id;
  settings.stepsPerSecond = rule.defaults.stepsPerSecond;
  settings.brushSize = rule.defaults.brushSize;
  // Copy into the existing object: the panel's controls are bound to it.
  Object.assign(settings.look, rule.defaults.look);
  view.zoom = 1;
  view.offsetX = 0;
  view.offsetY = 0;
  freshGrid();
  return true;
}

/** One simulation step of the current rule, entirely on the GPU. */
function simulateStep(): void {
  if (!current || !next) return;
  rule.step(gl, current, next);
  [current, next] = [next, current]; // swap
  stats.generation++;
  updateTrails();
}

/** After a step: fold the new cell values into the fading trails (trail.frag). */
function updateTrails(): void {
  if (!current || !trail || !trailNext) return;
  runPass(gl, trailProgram, trailNext, { u_state: current.textures[0], u_trail: trail.textures[0] }, () => {
    trailProgram.setFloat('u_fade', trailFade(settings.look.trailLength));
  });
  [trail, trailNext] = [trailNext, trail];
}

/** Paint or erase along a stroke (cell centres), as one GPU pass. */
function paint(from: [number, number], to: [number, number], alive: boolean): void {
  if (!current || !next) return;
  const brush = rule.brush();
  if (alive && brush.kind === 'stamp') return stampAlong(from, to, brush.pattern);
  runPass(gl, paintProgram, next, { u_state: current.textures[0] }, () => {
    paintProgram.setVec2('u_from', from[0], from[1]);
    paintProgram.setVec2('u_to', to[0], to[1]);
    paintProgram.setFloat('u_radius', settings.brushSize * 0.5);
    paintProgram.setFloat('u_value', alive ? 1 : 0);
    paintProgram.setInt('u_noise', brush.kind === 'noise' ? 1 : 0);
    paintProgram.setFloat('u_seed', Math.random() * 1000);
  });
  [current, next] = [next, current];
  // Erasing also wipes the trails under the brush, or erased cells would
  // still show as their trail (the trail only fades when steps happen).
  if (!alive && trail && trailNext) {
    runPass(gl, paintProgram, trailNext, { u_state: trail.textures[0] }, () => {
      paintProgram.setVec2('u_from', from[0], from[1]);
      paintProgram.setVec2('u_to', to[0], to[1]);
      paintProgram.setFloat('u_radius', settings.brushSize * 0.5);
      paintProgram.setFloat('u_value', 0);
      paintProgram.setInt('u_noise', 0);
    });
    [trail, trailNext] = [trailNext, trail];
  }
  needsDraw = true;
}

/** The GPU texture for a stamp pattern (rows of values), created on first use. */
function patternTexture(pattern: number[][]): WebGLTexture {
  let texture = patternTextures.get(pattern);
  if (!texture) {
    const n = pattern.length;
    texture = createTexture(gl, n, n, r32fSpec(gl), new Float32Array(pattern.flat()));
    patternTextures.set(pattern, texture);
  }
  return texture;
}

let lastStamp: [number, number] = [0, 0]; // where the last stamp of this drag went

/**
 * Stamp brush: a click places one pattern; while dragging, place another
 * each time the mouse has moved a bit more than a pattern's width, so they
 * don't land on top of each other.
 */
function stampAlong(from: [number, number], to: [number, number], pattern: number[][]): void {
  const newStroke = from[0] === to[0] && from[1] === to[1]; // input.ts sends (c, c) on mouse down
  const spacing = pattern.length * 1.2;
  if (!newStroke && Math.hypot(to[0] - lastStamp[0], to[1] - lastStamp[1]) < spacing) return;
  lastStamp = to;
  runPass(gl, stampProgram, next!, { u_state: current!.textures[0], u_pattern: patternTexture(pattern) }, () => {
    stampProgram.setVec2('u_centre', to[0], to[1]);
    stampProgram.setInt('u_turns', Math.floor(Math.random() * 4)); // random direction
  });
  [current, next] = [next, current];
  needsDraw = true;
}

/**
 * Glow, part 1: blur the brightness (cells and trails) at grid size, first
 * horizontally into glowTmp, then vertically into glow (blur.frag).
 */
function updateGlow(): void {
  if (!current || !trail || !glowTmp || !glow) return;
  const sigma = settings.look.glowSize;
  runPass(gl, blurProgram, glowTmp, { u_a: current.textures[0], u_b: trail.textures[0] }, () => {
    blurProgram.setVec2('u_dir', 1, 0);
    blurProgram.setFloat('u_sigma', sigma);
  });
  // Second pass: both inputs are the first pass's result.
  runPass(gl, blurProgram, glow, { u_a: glowTmp.textures[0], u_b: glowTmp.textures[0] }, () => {
    blurProgram.setVec2('u_dir', 0, 1);
    blurProgram.setFloat('u_sigma', sigma);
  });
}

function draw(): void {
  if (!current || !trail || !glow) return;
  if (settings.look.glow > 0) updateGlow();
  const dpr = window.devicePixelRatio || 1;
  const screenCell = cellSize() * view.zoom; // on-screen cell size, CSS px
  // Gap is 1/12 of a cell (2 px at 24 px) and grows with zoom; tiny cells
  // and rules without gaps (Lenia) get none.
  const gap = rule.showGaps && screenCell >= 6 ? screenCell / 12 : 0;
  // Brush preview size: the stamp's size for stamp brushes, else the brush size.
  const brush = rule.brush();
  const previewRadius = brush.kind === 'stamp' ? brush.pattern.length / 2 : settings.brushSize / 2;
  const inputs = {
    u_state: current.textures[0],
    u_trail: trail.textures[0],
    u_palette: paletteTextures.get(settings.look.palette) ?? paletteTextures.get('Classic')!,
    u_glowTex: glow.textures[0],
  };
  runPass(gl, displayProgram, null, inputs, () => {
    displayProgram.setFloat('u_cellPx', screenCell * dpr);
    displayProgram.setFloat('u_gapPx', gap * dpr);
    displayProgram.setVec2('u_offset', view.offsetX, view.offsetY);
    displayProgram.setFloat('u_canvasHeight', canvas.height);
    displayProgram.setVec2('u_brushCentre', brushCell?.[0] ?? 0, brushCell?.[1] ?? 0);
    displayProgram.setFloat('u_brushRadius', brushCell ? previewRadius : 0);
    displayProgram.setFloat('u_glow', settings.look.glow);
  });
  needsDraw = false;
}

// --- Render loop ---
// requestAnimationFrame calls us once per screen refresh (often 60+ Hz).
// We run the simulation at its own fixed rate by collecting elapsed time
// and taking as many steps as fit into it.
const MAX_STEPS_PER_FRAME = 5;
let lastTime = performance.now();
let accumulated = 0;
let frameId = 0;

function frame(now: number): void {
  const stepMs = 1000 / settings.stepsPerSecond;
  accumulated = settings.paused ? 0 : accumulated + (now - lastTime);
  lastTime = now;

  let steps = 0;
  while (accumulated >= stepMs && steps < MAX_STEPS_PER_FRAME) {
    simulateStep();
    accumulated -= stepMs;
    steps++;
  }
  // If we fell far behind (e.g. the tab was hidden), don't try to catch up.
  if (steps === MAX_STEPS_PER_FRAME) accumulated = 0;

  if (steps > 0 || needsDraw) draw();
  frameId = requestAnimationFrame(frame);
}

/** Build everything and start the loop. Also used after a context restore. */
function start(): void {
  try {
    initGL();
    resizeCanvas();
    freshGrid();
    draw();
    lastTime = performance.now();
    accumulated = 0;
    frameId = requestAnimationFrame(frame);
  } catch (e) {
    showMessage(describeError(e));
  }
}

// --- Context loss ---
// The browser can take the GPU away from us (driver update, too many tabs,
// laptop switching GPUs). All textures and programs are then gone. We stop
// the loop and rebuild everything when it comes back. The cells can't be
// recovered, so the grid starts again from a random pattern.
canvas.addEventListener('webglcontextlost', (event) => {
  event.preventDefault(); // tells the browser we want the context back
  cancelAnimationFrame(frameId);
  console.warn('WebGL context lost; waiting for it to be restored.');
});
canvas.addEventListener('webglcontextrestored', () => {
  console.warn('WebGL context restored; rebuilding.');
  start();
});

/** Run a GPU action, showing any error on the page instead of failing silently. */
function safely(action: () => void): void {
  if (!gl || gl.isContextLost()) return;
  try {
    action();
  } catch (e) {
    showMessage(describeError(e));
  }
}

window.addEventListener('resize', () => safely(onWindowResize));

start();

// --- Mouse ---
setupInput(canvas, view, {
  cellSize,
  gridSize: () => (current ? [current.width, current.height] : [1, 1]),
  paint: (from, to, alive) => safely(() => paint(from, to, alive)),
  hover: (cell) => {
    brushCell = cell;
    needsDraw = true;
  },
  viewChanged: () => {
    needsDraw = true;
  },
});

// --- Control panel and keyboard ---
// What rules may ask for from their own panel controls.
const ruleHost: RuleHost = {
  regrid: () => safely(regrid),
  loadCells: (make) => safely(() => loadCells(make)),
  setLook: (look) => {
    Object.assign(settings.look, look); // the Look controls follow (they .listen())
    needsDraw = true;
  },
};

createUI(settings, view, stats, RULES, ruleHost, {
  setRule: (id) => {
    let ok = false;
    safely(() => {
      ok = switchRule(id);
    });
    return ok;
  },
  stepOnce: () => safely(() => {
    simulateStep();
    needsDraw = true;
  }),
  randomize: () => safely(() => loadCells((w, h) => rule.makeCells(w, h, true))),
  clear: () => safely(() => loadCells((w, h) => rule.makeCells(w, h, false))),
  resetView: () => {
    view.zoom = 1;
    view.offsetX = 0;
    view.offsetY = 0;
    needsDraw = true;
  },
  redraw: () => {
    needsDraw = true;
  },
  setZoom: (zoom) => {
    zoomAt(view, cellSize(), window.innerWidth / 2, window.innerHeight / 2, zoom);
    if (current) wrapView(view, current.width, current.height);
    needsDraw = true;
  },
});

// Dev check: ?test=1 compares the GPU rules against the CPU references.
if (params.has('test')) {
  try {
    const result = runGpuTest();
    showMessage(result.message, result.pass ? 'test-box pass' : 'test-box fail');
  } catch (e) {
    showMessage(describeError(e));
  }
}
