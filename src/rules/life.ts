// Conway's Game of Life as a rule module. Behaviour is unchanged from
// Stages 2-3; it just moved here from main.ts.

import { createGrid, randomize } from '../cpuLife';
import { Program, r8Spec, runPass } from '../gl';
import lifeSource from '../shaders/life.frag?raw';
import { readNumber, tip, type Rule } from './rule';

const settings = { cellSize: 24 }; // CSS px per cell; the grid follows the window
const CELL_SIZE_RANGE: [number, number] = [1, 64];

let gl: WebGL2RenderingContext;
let program: Program;

export const lifeRule: Rule = {
  id: 'life',
  name: 'Game of Life',
  helpText:
    'Each step, a live cell with 2 or 3 live neighbours survives, a dead cell ' +
    'with exactly 3 comes alive, and every other cell dies.',
  paintLabel: 'Draw live cells',
  // Default look: plain white on black, as in Stages 1-3.
  defaults: {
    stepsPerSecond: 10,
    brushSize: 3,
    look: { palette: 'Classic', trailLength: 0, glow: 0, glowSize: 1.5, smoothing: 0 },
  },
  showGaps: true,
  fixedGrid: false,
  brush: () => ({ kind: 'solid' }),

  init(context, vertexSource) {
    gl = context;
    program = new Program(gl, vertexSource, lifeSource, 'life.frag');
  },

  // One byte per cell; alive is stored as 255 so the shader reads it as 1.0.
  stateSpec: () => r8Spec(gl),

  // As many whole cells as fit in the window.
  gridSize: () => [
    Math.max(1, Math.floor(window.innerWidth / settings.cellSize)),
    Math.max(1, Math.floor(window.innerHeight / settings.cellSize)),
  ],

  cellSize: () => settings.cellSize,

  makeCells(width, height, random) {
    const grid = createGrid(width, height);
    if (random) randomize(grid); // 30% alive
    return grid.cells.map((v) => v * 255);
  },

  step(context, from, to) {
    runPass(context, program, to, { u_state: from.textures[0] });
  },

  addControls(folder, host) {
    tip(
      folder.add(settings, 'cellSize', ...CELL_SIZE_RANGE, 1).name('Cell size (px)').onChange(() => host.regrid()),
      'Size of one cell on screen. Smaller cells = more cells. The current pattern is kept.',
    );
  },

  // Share links / presets: just the cell size, e.g. "cell=24".
  getSettings: () => ({ cell: String(settings.cellSize) }),

  setSettings(values) {
    const problems: string[] = [];
    const cell = readNumber(values, 'cell', ...CELL_SIZE_RANGE, problems);
    if (cell !== undefined) settings.cellSize = Math.round(cell);
    return problems;
  },
};
