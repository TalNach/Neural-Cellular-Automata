// CPU Game of Life: the reference implementation.
//
// Everything in this file is pure logic: no canvas, no DOM. That way the
// GPU version (Stage 2) can be tested against it.
//
// The grid is a flat Uint8Array (like a NumPy uint8 array), one byte per
// cell: 1 = alive, 0 = dead. Cell (x, y) lives at index y * width + x.

export interface LifeGrid {
  width: number;
  height: number;
  cells: Uint8Array;
}

export function createGrid(width: number, height: number): LifeGrid {
  return { width, height, cells: new Uint8Array(width * height) };
}

/** Fill the grid randomly; each cell is alive with probability `density`. */
export function randomize(
  grid: LifeGrid,
  density = 0.3,
  random: () => number = Math.random,
): void {
  for (let i = 0; i < grid.cells.length; i++) {
    grid.cells[i] = random() < density ? 1 : 0;
  }
}

/**
 * One Game of Life step: reads `current`, writes the result into `next`.
 * Both grids must have the same size. Edges wrap around (a torus), so the
 * left neighbour of column 0 is the last column, and so on.
 *
 * Rules: a live cell with 2 or 3 live neighbours survives; a dead cell with
 * exactly 3 live neighbours is born; every other cell is dead next step.
 */
export function step(current: LifeGrid, next: LifeGrid): void {
  const { width: w, height: h, cells: src } = current;
  const dst = next.cells;

  for (let y = 0; y < h; y++) {
    // Rows above and below, wrapping at the top and bottom edges.
    const up = ((y - 1 + h) % h) * w;
    const row = y * w;
    const down = ((y + 1) % h) * w;

    for (let x = 0; x < w; x++) {
      // Columns left and right, wrapping at the side edges.
      const left = (x - 1 + w) % w;
      const right = (x + 1) % w;

      const neighbours =
        src[up + left] + src[up + x] + src[up + right] +
        src[row + left] + src[row + right] +
        src[down + left] + src[down + x] + src[down + right];

      const alive = src[row + x] === 1;
      dst[row + x] = neighbours === 3 || (alive && neighbours === 2) ? 1 : 0;
    }
  }
}

/**
 * Return a new grid of the given size that keeps the old cells: crops if it
 * got smaller, pads with dead cells if it got bigger (anchored top-left).
 * Used on window resize so the simulation isn't reset.
 */
export function resizeGrid(old: LifeGrid, width: number, height: number): LifeGrid {
  const grid = createGrid(width, height);
  const copyW = Math.min(width, old.width);
  const copyH = Math.min(height, old.height);
  for (let y = 0; y < copyH; y++) {
    const from = y * old.width;
    grid.cells.set(old.cells.subarray(from, from + copyW), y * width);
  }
  return grid;
}
