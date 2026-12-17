// The control panel (lil-gui), keyboard shortcuts, the help card, the
// "Paused" badge and the UI scale.
//
// lil-gui builds a panel from a plain object: gui.add(obj, 'name', min, max)
// makes a slider that reads and writes obj.name; if obj.name is a function,
// it becomes a button; with a list or {label: value} object instead of
// min/max, it becomes a dropdown.

import GUI from 'lil-gui';
import { MAX_ZOOM, MIN_ZOOM, type View } from './input';
import { PALETTE_NAMES, type Look } from './look';
import { tip, type Rule, type RuleHost } from './rules/rule';

/** Settings the panel edits directly. main.ts reads them every frame. */
export interface Settings {
  ruleId: string; // which rule is running
  paused: boolean;
  stepsPerSecond: number;
  brushSize: number; // brush diameter in cells
  look: Look; // palette, trails, glow (reset to the rule's defaults on a rule switch)
}

/** Read-only numbers shown in the panel. */
export interface Stats {
  generation: number;
}

/** Things the panel asks main.ts to do. */
export interface UIActions {
  setRule(id: string): boolean; // false if the switch failed (e.g. GPU can't run it)
  stepOnce(): void;
  randomize(): void;
  clear(): void;
  resetView(): void;
  setZoom(zoom: number): void; // zoom around the centre of the screen
  redraw(): void; // a look setting changed: draw again (also while paused)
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

export function createUI(
  settings: Settings,
  view: View,
  stats: Stats,
  rules: Rule[],
  ruleHost: RuleHost,
  actions: UIActions,
): void {
  const gui = new GUI({ title: 'Cellular Automata' });

  // --- UI size ---
  const uiPrefs = { textSize: Number(localStorage.getItem(TEXT_SIZE_KEY)) || 1 };
  applyUiScale(uiPrefs.textSize);
  window.addEventListener('resize', () => applyUiScale(uiPrefs.textSize));

  // --- Pause badge ---
  const badge = document.createElement('div');
  badge.className = 'paused-badge';
  badge.textContent = 'Paused';
  document.body.appendChild(badge);

  // --- Help card ---
  // The title, description and left-drag text change with the rule (see applyRule).
  const help = document.createElement('div');
  help.className = 'help-card';
  help.innerHTML = `
    <button class="help-close" title="Hide help (H)">&times;</button>
    <h2 class="help-title"></h2>
    <p class="help-rule"></p>
    <table>
      <tr><td>Left-drag</td><td class="help-paint"></td></tr>
      <tr><td>Right-drag</td><td>Erase cells</td></tr>
      <tr><td>Mouse wheel</td><td>Zoom in / out</td></tr>
      <tr><td>Middle-drag</td><td>Move the view (it wraps around)</td></tr>
      <tr><td><kbd>Space</kbd></td><td>Pause / resume</td></tr>
      <tr><td><kbd>N</kbd></td><td>Step once (while paused)</td></tr>
      <tr><td><kbd>R</kbd> / <kbd>C</kbd></td><td>Randomize / clear</td></tr>
      <tr><td><kbd>0</kbd></td><td>Reset zoom and position</td></tr>
      <tr><td><kbd>P</kbd></td><td>Next colour palette</td></tr>
      <tr><td><kbd>H</kbd></td><td>Show / hide this help</td></tr>
    </table>
    <p class="help-tip">Tip: pick a rule at the top of the panel. Pause, draw
    a shape, then press Space to watch it evolve. Open <b>Look</b> for colours,
    fading trails and glow.</p>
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
    nextPalette: () => {
      const i = PALETTE_NAMES.indexOf(settings.look.palette);
      settings.look.palette = PALETTE_NAMES[(i + 1) % PALETTE_NAMES.length];
      paletteControl.updateDisplay();
      actions.redraw();
    },
  };

  // Rule dropdown: {label shown: value stored}.
  const ruleOptions = Object.fromEntries(rules.map((r) => [r.name, r.id]));
  let activeRuleId = settings.ruleId;
  const ruleControl = tip(
    gui.add(settings, 'ruleId', ruleOptions).name('Rule'),
    'Which cellular automaton to run. Switching starts a fresh grid.',
  );
  ruleControl.onChange((id: string) => {
    if (actions.setRule(id)) {
      activeRuleId = id;
    } else {
      settings.ruleId = activeRuleId; // switch failed: go back
    }
    applyRule();
  });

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
    'Generations since the last Clear, Randomize or preset.',
  );

  const grid = gui.addFolder('Grid');
  tip(
    grid.add(buttons, 'randomize').name('Randomize  [R]'),
    'Start again from a random pattern (Lenia: a few random patches).',
  );
  tip(grid.add(buttons, 'clear').name('Clear  [C]'), 'Make every cell empty.');

  // One folder per rule with its own settings; only the active rule's is shown.
  const ruleFolders = new Map<string, GUI>();
  for (const r of rules) {
    const folder = gui.addFolder(`${r.name} settings`);
    r.addControls(folder, ruleHost);
    ruleFolders.set(r.id, folder);
  }

  const brush = gui.addFolder('Brush');
  tip(
    brush.add(settings, 'brushSize', 1, 60, 1).name('Size (cells)'),
    'Brush diameter in cells, for drawing, spraying and erasing. (Lenia\'s creature brush always ' +
      "places a whole creature.) The blue tint shows what the brush will hit.",
  );

  // The look: only changes how cells are drawn, never the simulation.
  // Each rule has its own defaults, restored when you switch rules.
  // .listen() keeps the controls in sync when something else changes the
  // look (a rule switch, a Neural preset).
  const look = gui.addFolder('Look');
  const redraw = () => actions.redraw();
  const paletteControl = tip(
    look.add(settings.look, 'palette', PALETTE_NAMES).name('Palette  [P]').onChange(redraw).listen(),
    'Colours for empty to fully alive cells. The first colour is the background.',
  );
  tip(
    look.add(settings.look, 'trailLength', 0, 60, 1).name('Trail length (steps)').onChange(redraw).listen(),
    'Cells fade out over this many steps after they die, leaving a trail. 0 = no trails. ' +
      'Trails restart after Clear, Randomize or a grid change.',
  );
  tip(
    look.add(settings.look, 'glow', 0, 2, 0.05).name('Glow strength').onChange(redraw).listen(),
    'A soft light around bright cells. 0 = no glow.',
  );
  tip(
    look.add(settings.look, 'glowSize', 0.5, 10, 0.5).name('Glow size (cells)').onChange(redraw).listen(),
    'How far the glow spreads, in cells. Only matters when Glow strength is above 0.',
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

  /** Show the active rule's folder and help text, and refresh values the switch changed. */
  function applyRule(): void {
    const active = rules.find((r) => r.id === settings.ruleId)!;
    ruleFolders.forEach((folder, id) => folder.show(id === active.id));
    rules.forEach((r) => r.setActive?.(r.id === active.id)); // e.g. show/hide the Neural editor
    help.querySelector('.help-title')!.textContent = active.name;
    help.querySelector('.help-rule')!.textContent = active.helpText;
    help.querySelector('.help-paint')!.textContent = active.paintLabel;
    // Speed and brush size were reset to the rule's defaults.
    gui.controllersRecursive().forEach((c) => c.updateDisplay());
  }
  applyRule();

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
    if (e.target instanceof HTMLSelectElement) return; // the Rule dropdown uses keys too

    const handlers: Record<string, () => void> = {
      ' ': buttons.pause,
      n: buttons.step,
      r: buttons.randomize,
      c: buttons.clear,
      '0': buttons.resetView,
      h: buttons.help,
      p: buttons.nextPalette,
    };
    const handler = handlers[e.key.toLowerCase()];
    if (!handler) return;
    e.preventDefault(); // e.g. Space would otherwise scroll or "click" a focused button
    // If a panel button has focus, Space would also press it; unfocus it first.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    handler();
  });
}
