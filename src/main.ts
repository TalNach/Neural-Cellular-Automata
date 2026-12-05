import './style.css';
import { createGrid, randomize } from './cpuLife';
import {
  GLError,
  Program,
  createStateBuffer,
  deleteStateBuffer,
  getWebGL2,
  r8Spec,
  runPass,
  type StateBuffer,
} from './gl';
import { runGpuTest } from './gpuTest';
import { setupInput, wrapView, zoomAt, type View } from './input';
import { createUI, type Settings, type Stats } from './ui';
import vertexSource from './shaders/fullscreen.vert?raw';
import lifeSource from './shaders/life.frag?raw';
import displaySource from './shaders/display.frag?raw';
import copySource from './shaders/copy.frag?raw';
import paintSource from './shaders/paint.frag?raw';

// Game of Life on the GPU (WebGL2), with mouse painting, zoom/pan and a
// control panel. The simulation runs in life.frag, drawing in display.frag;
// this file sets things up, connects input and UI, and runs the loop.

const params = new URLSearchParams(window.location.search);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

// --- App state ---
const settings: Settings = { paused: false, stepsPerSecond: 10, cellSize: 24, brushSize: 3 };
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

// GPU resources. All of them are rebuilt from scratch if the context is lost.
let lifeProgram: Program;
let displayProgram: Program;
let copyProgram: Program;
let paintProgram: Program;
// Ping-pong: each step reads `current` and writes `next`, then they swap.
let current: StateBuffer | null = null;
let next: StateBuffer | null = null;

/** Create the shader programs. Called at startup and after a context restore. */
function initGL(): void {
  gl = getWebGL2(canvas);
  lifeProgram = new Program(gl, vertexSource, lifeSource, 'life.frag');
  displayProgram = new Program(gl, vertexSource, displaySource, 'display.frag');
  copyProgram = new Program(gl, vertexSource, copySource, 'copy.frag');
  paintProgram = new Program(gl, vertexSource, paintSource, 'paint.frag');
  // Old buffers (if any) died with the old context.
  current = null;
  next = null;
}

/** How many whole cells fit in the window (at least 1x1, at most the GPU's texture limit). */
function gridSizeForWindow(): [number, number] {
  const maxSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
  return [
    clamp(Math.floor(window.innerWidth / settings.cellSize), 1, maxSize),
    clamp(Math.floor(window.innerHeight / settings.cellSize), 1, maxSize),
  ];
}

/** Upload a CPU grid as a new state. R8 textures read 255 as 1.0, so alive = 255. */
function uploadGrid(randomCells: boolean, w: number, h: number): StateBuffer {
  const grid = createGrid(w, h);
  if (randomCells) randomize(grid);
  return createStateBuffer(gl, w, h, [r8Spec(gl)], [grid.cells.map((v) => v * 255)]);
}

/** Size the canvas and grid to the window. Also runs when the cell size changes. */
function resize(): void {
  // Backing store in real device pixels so drawing stays sharp on high-DPI.
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.floor(window.innerWidth * dpr);
  canvas.height = Math.floor(window.innerHeight * dpr);

  const [w, h] = gridSizeForWindow();
  if (!current) {
    current = uploadGrid(true, w, h); // first start: random cells
  } else if (w !== current.width || h !== current.height) {
    // Grid size changed: copy the old cells into a new texture on the GPU
    // (crop or pad with dead cells, anchored top-left). No reset.
    const resized = createStateBuffer(gl, w, h, [r8Spec(gl)]);
    runPass(gl, copyProgram, resized, { u_src: current.textures[0] });
    deleteStateBuffer(gl, current);
    current = resized;
  }
  // The scratch buffer just needs the right size; its contents get overwritten.
  if (!next || next.width !== w || next.height !== h) {
    if (next) deleteStateBuffer(gl, next);
    next = createStateBuffer(gl, w, h, [r8Spec(gl)]);
  }
  wrapView(view, w, h);
  draw();
}

/** One Game of Life step, entirely on the GPU. */
function simulateStep(): void {
  if (!current || !next) return;
  runPass(gl, lifeProgram, next, { u_state: current.textures[0] });
  [current, next] = [next, current]; // swap
  stats.generation++;
}

/** Paint or erase along a stroke (cell centres), as one GPU pass. */
function paint(from: [number, number], to: [number, number], alive: boolean): void {
  if (!current || !next) return;
  runPass(gl, paintProgram, next, { u_state: current.textures[0] }, () => {
    paintProgram.setVec2('u_from', from[0], from[1]);
    paintProgram.setVec2('u_to', to[0], to[1]);
    paintProgram.setFloat('u_radius', settings.brushSize * 0.5);
    paintProgram.setFloat('u_value', alive ? 1 : 0);
  });
  [current, next] = [next, current];
  needsDraw = true;
}

/** Replace the whole grid with random cells or with all-dead cells. */
function resetCells(randomCells: boolean): void {
  if (!current) return;
  const fresh = uploadGrid(randomCells, current.width, current.height);
  deleteStateBuffer(gl, current);
  current = fresh;
  stats.generation = 0;
  needsDraw = true;
}

function draw(): void {
  if (!current) return;
  const dpr = window.devicePixelRatio || 1;
  const screenCell = settings.cellSize * view.zoom; // on-screen cell size, CSS px
  // Gap is 1/12 of a cell (2 px at 24 px) and grows with zoom; tiny cells get none.
  const gap = screenCell >= 6 ? screenCell / 12 : 0;
  runPass(gl, displayProgram, null, { u_state: current.textures[0] }, () => {
    displayProgram.setFloat('u_cellPx', screenCell * dpr);
    displayProgram.setFloat('u_gapPx', gap * dpr);
    displayProgram.setVec2('u_offset', view.offsetX, view.offsetY);
    displayProgram.setFloat('u_canvasHeight', canvas.height);
    displayProgram.setVec2('u_brushCentre', brushCell?.[0] ?? 0, brushCell?.[1] ?? 0);
    displayProgram.setFloat('u_brushRadius', brushCell ? settings.brushSize * 0.5 : 0);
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
    resize();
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
  stats.generation = 0;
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

window.addEventListener('resize', () => safely(resize));

start();

// --- Mouse ---
setupInput(canvas, view, {
  cellSize: () => settings.cellSize,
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
createUI(settings, view, stats, {
  stepOnce: () => safely(() => {
    simulateStep();
    needsDraw = true;
  }),
  randomize: () => safely(() => resetCells(true)),
  clear: () => safely(() => resetCells(false)),
  resetView: () => {
    view.zoom = 1;
    view.offsetX = 0;
    view.offsetY = 0;
    needsDraw = true;
  },
  cellSizeChanged: () => safely(resize),
  setZoom: (zoom) => {
    zoomAt(view, settings.cellSize, window.innerWidth / 2, window.innerHeight / 2, zoom);
    if (current) wrapView(view, current.width, current.height);
    needsDraw = true;
  },
});

// Dev check: ?test=1 compares the GPU rule against the CPU reference.
if (params.has('test')) {
  try {
    const result = runGpuTest();
    showMessage(result.message, result.pass ? 'test-box pass' : 'test-box fail');
  } catch (e) {
    showMessage(describeError(e));
  }
}
