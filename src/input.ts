// Mouse input: paint (left), erase (right), pan (middle-drag), zoom (wheel).
//
// The view (zoom + pan) is view-only: it changes what the display shader
// shows and how the mouse maps to cells, never the grid itself.
//
// Coordinates used here:
//  - screen: CSS pixels from the top-left of the window (event.clientX/Y);
//  - grid:   position in cells, as a float. (5.5, 3.5) is the centre of cell
//            (5, 3). It isn't wrapped: after panning it can be negative or
//            bigger than the grid. The shaders wrap it.

export interface View {
  zoom: number; // 1 = cells at their normal size, 2 = twice as big, ...
  offsetX: number; // grid position shown at the top-left corner of the screen, in cells
  offsetY: number;
}

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 32;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Screen position (CSS px) -> grid position (cells, float, unwrapped). Same maths as display.frag. */
export function screenToGrid(view: View, cellSize: number, x: number, y: number): [number, number] {
  const s = cellSize * view.zoom; // on-screen cell size in CSS px
  return [x / s + view.offsetX, y / s + view.offsetY];
}

/** Change the zoom while keeping the grid point under (x, y) in the same place on screen. */
export function zoomAt(view: View, cellSize: number, x: number, y: number, newZoom: number): void {
  const [gx, gy] = screenToGrid(view, cellSize, x, y);
  view.zoom = clamp(newZoom, MIN_ZOOM, MAX_ZOOM);
  const s = cellSize * view.zoom;
  // Solve x / s + offsetX = gx for offsetX, so (x, y) still shows (gx, gy).
  view.offsetX = gx - x / s;
  view.offsetY = gy - y / s;
}

/** Keep the pan offset inside 0..grid size (the grid wraps, so this changes nothing visible). */
export function wrapView(view: View, gridWidth: number, gridHeight: number): void {
  view.offsetX = ((view.offsetX % gridWidth) + gridWidth) % gridWidth;
  view.offsetY = ((view.offsetY % gridHeight) + gridHeight) % gridHeight;
}

/** What input.ts needs from the rest of the app. */
export interface InputCallbacks {
  cellSize(): number; // CSS px per cell at zoom 1
  gridSize(): [number, number];
  /** Paint (alive = true) or erase along a stroke between two cell centres. */
  paint(from: [number, number], to: [number, number], alive: boolean): void;
  /** Where the brush preview should be drawn (a cell centre), or null to hide it. */
  hover(cell: [number, number] | null): void;
  /** Zoom or pan changed: redraw. */
  viewChanged(): void;
}

export function setupInput(canvas: HTMLCanvasElement, view: View, cb: InputCallbacks): void {
  // What the current drag is doing, if any.
  let mode: 'paint' | 'erase' | 'pan' | null = null;
  let lastCell: [number, number] = [0, 0]; // previous cell centre while painting
  let lastX = 0; // previous screen position while panning
  let lastY = 0;

  /** The centre of the cell under the mouse. */
  function cellUnder(e: MouseEvent): [number, number] {
    const [gx, gy] = screenToGrid(view, cb.cellSize(), e.clientX, e.clientY);
    return [Math.floor(gx) + 0.5, Math.floor(gy) + 0.5];
  }

  // Pointer events cover mouse, pen and touch. `button`: 0 = left, 1 = middle, 2 = right.
  canvas.addEventListener('pointerdown', (e) => {
    if (mode) return; // already dragging with another button
    if (e.button === 0 || e.button === 2) {
      mode = e.button === 0 ? 'paint' : 'erase';
      lastCell = cellUnder(e);
      cb.paint(lastCell, lastCell, mode === 'paint');
    } else if (e.button === 1) {
      mode = 'pan';
      lastX = e.clientX;
      lastY = e.clientY;
      canvas.style.cursor = 'grabbing';
      cb.hover(null);
    } else {
      return;
    }
    // Keep receiving moves even if the mouse leaves the canvas mid-drag.
    canvas.setPointerCapture(e.pointerId);
  });

  canvas.addEventListener('pointermove', (e) => {
    if (mode === 'pan') {
      const s = cb.cellSize() * view.zoom;
      // Dragging right moves the picture right, so the offset goes left.
      view.offsetX -= (e.clientX - lastX) / s;
      view.offsetY -= (e.clientY - lastY) / s;
      lastX = e.clientX;
      lastY = e.clientY;
      wrapView(view, ...cb.gridSize());
      cb.viewChanged();
      return;
    }
    const cell = cellUnder(e);
    if (mode && (cell[0] !== lastCell[0] || cell[1] !== lastCell[1])) {
      cb.paint(lastCell, cell, mode === 'paint');
      lastCell = cell;
    }
    cb.hover(cell);
  });

  const endDrag = (e: PointerEvent) => {
    if (!mode) return;
    mode = null;
    canvas.style.cursor = '';
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    cb.hover(cellUnder(e));
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('pointerleave', () => {
    if (!mode) cb.hover(null);
  });

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault(); // don't scroll the page
    // deltaY is usually in pixels, but some mice report lines or pages.
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1;
    const factor = Math.exp(-e.deltaY * unit * 0.0015); // smooth: ~1.16x per wheel notch
    zoomAt(view, cb.cellSize(), e.clientX, e.clientY, view.zoom * factor);
    wrapView(view, ...cb.gridSize());
    cb.hover(cellUnder(e));
    cb.viewChanged();
  }, { passive: false }); // passive: false is needed for preventDefault to work

  // Right-click erases, so don't open the browser's context menu.
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  // Middle-click pans, so don't start the browser's auto-scroll.
  canvas.addEventListener('mousedown', (e) => {
    if (e.button === 1) e.preventDefault();
  });
}
