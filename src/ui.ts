// The control panel (lil-gui), keyboard shortcuts, the help card and the
// "Paused" badge.
//
// lil-gui builds a panel from a plain object: gui.add(obj, 'name', min, max)
// makes a slider that reads and writes obj.name; if obj.name is a function,
// it becomes a button.

import GUI, { type Controller } from 'lil-gui';
import { MAX_ZOOM, MIN_ZOOM, type View } from './input';

/** Settings the panel edits directly. main.ts reads them every frame. */
export interface Settings {
  paused: boolean;
  stepsPerSecond: number;
  cellSize: number; // CSS px per cell at zoom 1
  brushSize: number; // brush diameter in cells
}

/** Read-only numbers shown in the panel. */
export interface Stats {
  generation: number;
}

/** Things the panel asks main.ts to do. */
export interface UIActions {
  stepOnce(): void;
  randomize(): void;
  clear(): void;
  resetView(): void;
  cellSizeChanged(): void;
  setZoom(zoom: number): void; // zoom around the centre of the screen
}

const HELP_HIDDEN_KEY = 'nca.helpHidden'; // remembers if the user closed the help card
const TEXT_SIZE_KEY = 'nca.textSize'; // remembers the "Text size" slider

/**
 * Size the panel, help card and badge to the screen. Big or high-resolution
 * screens get a bigger UI automatically (a 1080p window is about 1.2x, a 4K
 * screen at 100% Windows scaling about 2.4x); the "Text size" slider
 * multiplies that. style.css multiplies every UI size by --ui-scale.
 */
function applyUiScale(textSize: number): void {
  const auto = Math.min(3, Math.max(1, Math.min(window.innerWidth / 1500, window.innerHeight / 850)));
  document.documentElement.style.setProperty('--ui-scale', String(auto * textSize));
}

export function createUI(settings: Settings, view: View, stats: Stats, actions: UIActions): void {
  const gui = new GUI({ title: 'Game of Life' });

  // --- UI size ---
  const uiPrefs = { textSize: Number(localStorage.getItem(TEXT_SIZE_KEY)) || 1 };
  applyUiScale(uiPrefs.textSize);
  window.addEventListener('resize', () => applyUiScale(uiPrefs.textSize));

  /** Add a hover tooltip to a control. */
  function tip<C extends Controller>(controller: C, text: string): C {
    controller.domElement.title = text;
    return controller;
  }

  // --- Pause badge ---
  const badge = document.createElement('div');
  badge.className = 'paused-badge';
  badge.textContent = 'Paused';
  document.body.appendChild(badge);

  // --- Help card ---
  const help = document.createElement('div');
  help.className = 'help-card';
  help.innerHTML = `
    <button class="help-close" title="Hide help (H)">&times;</button>
    <h2>Game of Life</h2>
    <p>Each step, a live cell with 2 or 3 live neighbours survives, a dead cell
    with exactly 3 comes alive, and every other cell dies.</p>
    <table>
      <tr><td>Left-drag</td><td>Draw live cells</td></tr>
      <tr><td>Right-drag</td><td>Erase cells</td></tr>
      <tr><td>Mouse wheel</td><td>Zoom in / out</td></tr>
      <tr><td>Middle-drag</td><td>Move the view (it wraps around)</td></tr>
      <tr><td><kbd>Space</kbd></td><td>Pause / resume</td></tr>
      <tr><td><kbd>N</kbd></td><td>Step once (while paused)</td></tr>
      <tr><td><kbd>R</kbd> / <kbd>C</kbd></td><td>Randomize / clear</td></tr>
      <tr><td><kbd>0</kbd></td><td>Reset zoom and position</td></tr>
      <tr><td><kbd>H</kbd></td><td>Show / hide this help</td></tr>
    </table>
    <p class="help-tip">Tip: pause, draw a shape, then press Space to watch it evolve.</p>
  `;
  document.body.appendChild(help);

  function setHelpVisible(visible: boolean): void {
    help.hidden = !visible;
    localStorage.setItem(HELP_HIDDEN_KEY, visible ? '0' : '1');
  }
  setHelpVisible(localStorage.getItem(HELP_HIDDEN_KEY) !== '1');
  help.querySelector('.help-close')!.addEventListener('click', () => setHelpVisible(false));

  // --- Panel ---
  // Button actions. lil-gui shows each function as a button.
  const buttons = {
    pause: () => togglePause(),
    step: () => {
      if (settings.paused) actions.stepOnce();
    },
    randomize: () => actions.randomize(),
    clear: () => actions.clear(),
    resetView: () => actions.resetView(),
    help: () => setHelpVisible(Boolean(help.hidden)), // hidden -> show, shown -> hide
  };

  const sim = gui.addFolder('Simulation');
  const pauseButton = tip(sim.add(buttons, 'pause'), 'Stop or continue the simulation.');
  const stepButton = tip(
    sim.add(buttons, 'step').name('Step once  [N]'),
    'Advance exactly one generation. Available while paused.',
  );
  tip(
    sim.add(settings, 'stepsPerSecond', 1, 120, 1).name('Speed (steps/s)'),
    'How many generations are computed per second.',
  );
  tip(
    sim.add(stats, 'generation').name('Generation').disable().listen(),
    'Generations since the last Clear or Randomize.',
  );

  const grid = gui.addFolder('Grid');
  tip(
    grid.add(settings, 'cellSize', 1, 64, 1).name('Cell size (px)').onChange(actions.cellSizeChanged),
    'Size of one cell on screen. Smaller cells = more cells. The current pattern is kept.',
  );
  tip(grid.add(buttons, 'randomize').name('Randomize  [R]'), 'Fill the grid with random cells (30% alive).');
  tip(grid.add(buttons, 'clear').name('Clear  [C]'), 'Make every cell dead.');

  const brush = gui.addFolder('Brush');
  tip(
    brush.add(settings, 'brushSize', 1, 40, 1).name('Size (cells)'),
    'Brush diameter in cells. Left-drag draws, right-drag erases. The blue tint shows the brush.',
  );

  const viewFolder = gui.addFolder('View');
  // A getter/setter pair, so the slider shows the current zoom (also after
  // wheel zooming) and moving it zooms around the screen centre.
  const zoomProxy = {
    get zoom() {
      return view.zoom;
    },
    set zoom(z: number) {
      actions.setZoom(z);
    },
  };
  tip(
    viewFolder.add(zoomProxy, 'zoom', MIN_ZOOM, MAX_ZOOM, 0.1).name('Zoom').decimals(1).listen(),
    'How close you look. The mouse wheel zooms toward the cursor. Only the view changes, not the grid.',
  );
  tip(viewFolder.add(buttons, 'resetView').name('Reset view  [0]'), 'Back to zoom 1 with no panning.');
  tip(
    viewFolder
      .add(uiPrefs, 'textSize', 0.6, 2, 0.1)
      .name('Text size')
      .decimals(1)
      .onChange((size: number) => {
        applyUiScale(size);
        localStorage.setItem(TEXT_SIZE_KEY, String(size));
      }),
    'Make this panel and the help card bigger or smaller. Remembered for next time.',
  );

  tip(gui.add(buttons, 'help').name('Show / hide help  [H]'), 'Mouse and keyboard controls.');

  /** Pause or resume, and update everything that shows the state. */
  function togglePause(): void {
    settings.paused = !settings.paused;
    refreshPaused();
  }
  function refreshPaused(): void {
    pauseButton.name(settings.paused ? '▶ Resume  [Space]' : '❚❚ Pause  [Space]');
    stepButton.enable(settings.paused);
    badge.hidden = !settings.paused;
  }
  refreshPaused();

  // --- Keyboard shortcuts ---
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return; // leave browser shortcuts alone
    // Don't steal keys while typing a number into the panel.
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

    const handlers: Record<string, () => void> = {
      ' ': buttons.pause,
      n: buttons.step,
      r: buttons.randomize,
      c: buttons.clear,
      '0': buttons.resetView,
      h: buttons.help,
    };
    const handler = handlers[e.key.toLowerCase()];
    if (!handler) return;
    e.preventDefault(); // e.g. Space would otherwise scroll or "click" a focused button
    // If a panel button has focus, Space would also press it; unfocus it first.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    handler();
  });
}
