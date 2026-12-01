import './style.css';
import { createGrid, randomize, resizeGrid, step, type LifeGrid } from './cpuLife';

// Stage 1: chunky Game of Life on the CPU, drawn with a 2D canvas.

// --- Settings (lil-gui controls come in Stage 3) ---
const CELL_SIZE = 24; // cell size in CSS pixels
const GAP = 2; // black gap between cells, in CSS pixels
const STEPS_PER_SECOND = 10;

/** Show a visible error on the page instead of a silent black screen. */
function showError(message: string): void {
  console.error(message);
  const box = document.createElement('div');
  box.className = 'error-box';
  box.textContent = message;
  document.body.appendChild(box);
}

const canvas = document.getElementById('canvas') as HTMLCanvasElement;
const maybeCtx = canvas.getContext('2d');
if (!maybeCtx) {
  showError('Could not get a 2D canvas context from the browser.');
  throw new Error('No 2D context');
}
const ctx: CanvasRenderingContext2D = maybeCtx;

// Two grids: we read `current` and write `next`, then swap them.
let current: LifeGrid;
let next: LifeGrid;

/** How many whole cells fit in the window (at least 1x1). */
function gridSizeForWindow(): [number, number] {
  return [
    Math.max(1, Math.floor(window.innerWidth / CELL_SIZE)),
    Math.max(1, Math.floor(window.innerHeight / CELL_SIZE)),
  ];
}

function resize(): void {
  // Backing store in real device pixels so drawing stays sharp on high-DPI.
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.floor(window.innerWidth * dpr);
  canvas.height = Math.floor(window.innerHeight * dpr);

  // Keep the existing cells if the grid size changed (crop or pad, no reset).
  const [w, h] = gridSizeForWindow();
  if (!current) {
    current = createGrid(w, h);
    randomize(current);
  } else if (w !== current.width || h !== current.height) {
    current = resizeGrid(current, w, h);
  }
  next = createGrid(w, h);
  draw();
}

function draw(): void {
  const dpr = window.devicePixelRatio || 1;
  const cellPx = CELL_SIZE * dpr; // cell size in device pixels
  const halfGap = (GAP * dpr) / 2;

  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = '#fff';
  const { width, height, cells } = current;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (cells[y * width + x] === 0) continue;
      // Round edges to whole device pixels so cells look crisp.
      const left = Math.round(x * cellPx + halfGap);
      const top = Math.round(y * cellPx + halfGap);
      const right = Math.round((x + 1) * cellPx - halfGap);
      const bottom = Math.round((y + 1) * cellPx - halfGap);
      ctx.fillRect(left, top, right - left, bottom - top);
    }
  }
}

// --- Render loop ---
// requestAnimationFrame calls us once per screen refresh (often 60+ Hz).
// We run the simulation at its own fixed rate by collecting elapsed time
// and taking as many steps as fit into it.
const stepMs = 1000 / STEPS_PER_SECOND;
let lastTime = performance.now();
let accumulated = 0;

function frame(now: number): void {
  accumulated += now - lastTime;
  lastTime = now;

  let steps = 0;
  while (accumulated >= stepMs && steps < 5) {
    step(current, next);
    [current, next] = [next, current]; // swap
    accumulated -= stepMs;
    steps++;
  }
  // If we fell far behind (e.g. the tab was hidden), don't try to catch up.
  if (steps === 5) accumulated = 0;

  if (steps > 0) draw();
  requestAnimationFrame(frame);
}

window.addEventListener('resize', resize);
resize();
requestAnimationFrame(frame);
