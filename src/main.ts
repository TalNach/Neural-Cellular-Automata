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
import vertexSource from './shaders/fullscreen.vert?raw';
import lifeSource from './shaders/life.frag?raw';
import displaySource from './shaders/display.frag?raw';
import copySource from './shaders/copy.frag?raw';

// Stage 2: Game of Life on the GPU (WebGL2). The simulation runs in
// life.frag, the drawing in display.frag; this file sets things up and runs
// the loop.

// --- Settings (lil-gui controls come in Stage 3) ---
// Temporary: ?cell=4 sets the cell size, ?speed=30 the steps per second.
const params = new URLSearchParams(window.location.search);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const CELL_SIZE = clamp(Number(params.get('cell')) || 24, 1, 256); // CSS pixels
const STEPS_PER_SECOND = clamp(Number(params.get('speed')) || 10, 1, 240);
// Black gap between cells in CSS pixels. Small cells get no gap, or they'd be all gap.
const GAP = CELL_SIZE >= 6 ? 2 : 0;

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
// Ping-pong: each step reads `current` and writes `next`, then they swap.
let current: StateBuffer | null = null;
let next: StateBuffer | null = null;

/** Create the shader programs. Called at startup and after a context restore. */
function initGL(): void {
  gl = getWebGL2(canvas);
  lifeProgram = new Program(gl, vertexSource, lifeSource, 'life.frag');
  displayProgram = new Program(gl, vertexSource, displaySource, 'display.frag');
  copyProgram = new Program(gl, vertexSource, copySource, 'copy.frag');
  // Old buffers (if any) died with the old context.
  current = null;
  next = null;
}

/** How many whole cells fit in the window (at least 1x1, at most the GPU's texture limit). */
function gridSizeForWindow(): [number, number] {
  const maxSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
  return [
    clamp(Math.floor(window.innerWidth / CELL_SIZE), 1, maxSize),
    clamp(Math.floor(window.innerHeight / CELL_SIZE), 1, maxSize),
  ];
}

function resize(): void {
  // Backing store in real device pixels so drawing stays sharp on high-DPI.
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.floor(window.innerWidth * dpr);
  canvas.height = Math.floor(window.innerHeight * dpr);

  const [w, h] = gridSizeForWindow();
  if (!current) {
    // First start: random cells, made on the CPU and uploaded once.
    // R8 textures read 255 as 1.0, so alive cells are stored as 255.
    const grid = createGrid(w, h);
    randomize(grid);
    current = createStateBuffer(gl, w, h, [r8Spec(gl)], [grid.cells.map((v) => v * 255)]);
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
  draw();
}

/** One Game of Life step, entirely on the GPU. */
function simulateStep(): void {
  if (!current || !next) return;
  runPass(gl, lifeProgram, next, { u_state: current.textures[0] });
  [current, next] = [next, current]; // swap
}

function draw(): void {
  if (!current) return;
  const dpr = window.devicePixelRatio || 1;
  runPass(gl, displayProgram, null, { u_state: current.textures[0] }, () => {
    displayProgram.setFloat('u_cellPx', CELL_SIZE * dpr);
    displayProgram.setFloat('u_gapPx', GAP * dpr);
    displayProgram.setFloat('u_canvasHeight', canvas.height);
  });
}

// --- Render loop ---
// requestAnimationFrame calls us once per screen refresh (often 60+ Hz).
// We run the simulation at its own fixed rate by collecting elapsed time
// and taking as many steps as fit into it.
const stepMs = 1000 / STEPS_PER_SECOND;
const MAX_STEPS_PER_FRAME = 5;
let lastTime = performance.now();
let accumulated = 0;
let frameId = 0;

function frame(now: number): void {
  accumulated += now - lastTime;
  lastTime = now;

  let steps = 0;
  while (accumulated >= stepMs && steps < MAX_STEPS_PER_FRAME) {
    simulateStep();
    accumulated -= stepMs;
    steps++;
  }
  // If we fell far behind (e.g. the tab was hidden), don't try to catch up.
  if (steps === MAX_STEPS_PER_FRAME) accumulated = 0;

  if (steps > 0) draw();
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
  start();
});

window.addEventListener('resize', () => {
  if (!gl || gl.isContextLost()) return;
  try {
    resize();
  } catch (e) {
    showMessage(describeError(e));
  }
});

start();

// Dev check: ?test=1 compares the GPU rule against the CPU reference.
if (params.has('test')) {
  try {
    const result = runGpuTest();
    showMessage(result.message, result.pass ? 'test-box pass' : 'test-box fail');
  } catch (e) {
    showMessage(describeError(e));
  }
}
