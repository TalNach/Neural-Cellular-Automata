// The live rule editor card for the Neural rule (in the style of
// neuralpatterns.io): a 3x3 grid of filter weights, a code box for the
// activation function, presets, and a status line for compile errors.
//
// This file only builds and runs the HTML card. It doesn't touch the GPU:
// it edits the shared `state` object and calls the functions in
// EditorOptions (given by rules/neural.ts), which do the actual work.

/** What the editor edits. rules/neural.ts reads `weights` every step. */
export interface EditorState {
  weights: number[]; // 9 numbers, row by row from the top-left; index 4 = the cell itself
  code: string; // the body of the activation function, as typed
  start: 'noise' | 'binary'; // how Randomize grid (R) fills the grid
}

export interface EditorOptions {
  state: EditorState;
  presetNames: string[];
  /** Name of the preset loaded last (shown in the dropdown). */
  currentPreset(): string;
  /** Compile `code`. Returns null on success, or an error message to show. */
  compile(code: string): string | null;
  loadPreset(name: string): void;
  randomizeWeights(symmetric: boolean): void;
  randomizeGrid(): void;
}

export interface Editor {
  /** The Neural rule became active (true) or another rule took over (false). */
  setActive(active: boolean): void;
  /** Show or hide the card (the E key and the panel button). */
  toggle(): void;
  /** Re-read the state into the inputs (after a preset or randomize). */
  refresh(): void;
}

const HIDDEN_KEY = 'nca.editorHidden'; // remembers if the user closed the editor
const COMPILE_DELAY_MS = 500; // recompile this long after the last keystroke

/** Escape text for use inside innerHTML. */
function escapeHtml(text: string): string {
  return text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

export function createEditor(opts: EditorOptions): Editor {
  const { state } = opts;
  let active = false;
  let hiddenByUser = localStorage.getItem(HIDDEN_KEY) === '1';

  const card = document.createElement('div');
  card.className = 'editor-card';
  card.innerHTML = `
    <button class="help-close" title="Hide the editor (E)">&times;</button>
    <h2>Neural rule editor  <kbd>E</kbd></h2>
    <label class="editor-row" title="Load a ready-made rule: weights, activation and colours. The grid restarts from random noise. Inspired by Emergent Garden's neuralpatterns.io.">
      Preset
      <select class="editor-preset">
        ${opts.presetNames.map((n) => `<option>${escapeHtml(n)}</option>`).join('')}
      </select>
    </label>

    <h3>1. Filter weights</h3>
    <p class="editor-hint">Each step, a cell multiplies itself (centre) and its 8 neighbours
    by these numbers and adds them up into <code>x</code>.</p>
    <div class="editor-weights"></div>
    <div class="editor-row">
      <button class="editor-random" title="Give the 9 weights new random values between -1 and 1. If the screen goes empty, press R to restart the grid.">Randomize weights</button>
      <label title="Mirror the random weights: all corners equal, all edges equal. Gives more regular, pattern-like results.">
        <input type="checkbox" class="editor-symmetric" checked> Symmetric
      </label>
    </div>

    <h3>2. Activation function</h3>
    <p class="editor-hint">Turns <code>x</code> into the cell's new value (kept between 0 and 1).
    GLSL code, e.g. <code>return abs(x);</code>. Note: <code>pow(x, 2.0)</code> is undefined for
    negative x; write <code>x * x</code>.</p>
    <pre class="editor-code-line">float activation(float x) {</pre>
    <textarea class="editor-code" spellcheck="false" rows="6"
      title="The body of the activation function, in GLSL. It recompiles half a second after you stop typing, or right away with Ctrl+Enter. Use decimal points: 1.0, not 1."></textarea>
    <pre class="editor-code-line">}</pre>
    <div class="editor-status" aria-live="polite"></div>
    <label class="editor-row" title="How Randomize grid (R) fills the grid. Random values: every cell gets a value from 0 to 1 (most rules). 0 and 1 cells: 30% of cells at 1, the rest 0 (needed for Game of Life-style rules, which test for exact whole numbers).">
      Start
      <select class="editor-start">
        <option value="noise">Random values (0 to 1)</option>
        <option value="binary">0 and 1 cells</option>
      </select>
    </label>
    <div class="editor-row">
      <button class="editor-apply" title="Compile the activation now (same as Ctrl+Enter).">Apply  [Ctrl+Enter]</button>
      <button class="editor-grid" title="Restart the grid from random values (same as R).">Randomize grid  [R]</button>
    </div>
  `;
  document.body.appendChild(card);

  const presetSelect = card.querySelector<HTMLSelectElement>('.editor-preset')!;
  const weightsBox = card.querySelector<HTMLDivElement>('.editor-weights')!;
  const symmetric = card.querySelector<HTMLInputElement>('.editor-symmetric')!;
  const codeBox = card.querySelector<HTMLTextAreaElement>('.editor-code')!;
  const status = card.querySelector<HTMLDivElement>('.editor-status')!;
  const startSelect = card.querySelector<HTMLSelectElement>('.editor-start')!;

  // --- Weights: 9 number boxes in a 3x3 grid. Changes apply immediately
  // (the rule reads state.weights every step; no recompile needed). ---
  const weightInputs = state.weights.map((_, i) => {
    const input = document.createElement('input');
    input.type = 'number';
    input.step = '0.01';
    input.title = i === 4 ? 'Weight of the cell itself (centre).' : 'Weight of this neighbour.';
    if (i === 4) input.classList.add('editor-centre');
    input.addEventListener('input', () => {
      const v = parseFloat(input.value);
      if (Number.isFinite(v)) state.weights[i] = v; // ignore half-typed values like "-"
    });
    weightsBox.appendChild(input);
    return input;
  });

  // --- Status line ---
  function showStatus(error: string | null): void {
    if (error === null) {
      status.className = 'editor-status ok';
      status.textContent = '✓ Compiled: running this code.';
    } else {
      status.className = 'editor-status error';
      status.textContent = `${error}\n\nStill running the last version that worked.`;
    }
  }

  // --- Code box: recompile after a pause in typing, or on Ctrl+Enter. ---
  let timer = 0;
  function compileNow(): void {
    clearTimeout(timer);
    state.code = codeBox.value;
    showStatus(opts.compile(state.code));
  }
  codeBox.addEventListener('input', () => {
    clearTimeout(timer);
    status.className = 'editor-status';
    status.textContent = 'Typing… (compiles when you pause)';
    timer = window.setTimeout(compileNow, COMPILE_DELAY_MS);
  });
  codeBox.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      compileNow();
    } else if (e.key === 'Tab') {
      // Tab would move focus out of the box; insert two spaces instead.
      e.preventDefault();
      codeBox.setRangeText('  ', codeBox.selectionStart, codeBox.selectionEnd, 'end');
    }
  });

  // --- Buttons ---
  presetSelect.addEventListener('change', () => {
    opts.loadPreset(presetSelect.value);
    presetSelect.blur(); // so keys like Space go back to the app
  });
  card.querySelector('.editor-random')!.addEventListener('click', () => {
    opts.randomizeWeights(symmetric.checked);
  });
  card.querySelector('.editor-apply')!.addEventListener('click', compileNow);
  startSelect.addEventListener('change', () => {
    state.start = startSelect.value === 'binary' ? 'binary' : 'noise';
    startSelect.blur();
  });
  card.querySelector('.editor-grid')!.addEventListener('click', () => opts.randomizeGrid());
  card.querySelector('.help-close')!.addEventListener('click', () => toggle());

  // --- Visibility: only while the Neural rule is active, unless closed. ---
  function updateVisible(): void {
    card.hidden = !(active && !hiddenByUser);
  }
  function toggle(): void {
    hiddenByUser = !hiddenByUser;
    localStorage.setItem(HIDDEN_KEY, hiddenByUser ? '1' : '0');
    updateVisible();
  }

  // The E key. Same guards as the shortcuts in ui.ts: not while typing,
  // not with Ctrl/Alt/Cmd, not while a dropdown has focus.
  window.addEventListener('keydown', (e) => {
    if (!active || e.key.toLowerCase() !== 'e') return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target;
    if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement) return;
    e.preventDefault();
    toggle();
  });

  function refresh(): void {
    state.weights.forEach((w, i) => (weightInputs[i].value = String(w)));
    codeBox.value = state.code;
    presetSelect.value = opts.currentPreset();
    startSelect.value = state.start;
    showStatus(opts.compile(state.code));
  }
  refresh();
  updateVisible();

  return {
    setActive(isActive) {
      active = isActive;
      updateVisible();
    },
    toggle,
    refresh,
  };
}
