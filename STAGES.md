# Stages

What each stage of the project built, which files changed, and why. The newest stage is at the bottom. For how the code works now, see `CODE_GUIDE.md` (concepts) and `CODE_REFERENCE.md` (every function).

| Stage | What | Status |
|---|---|---|
| 0 | Project setup and GitHub Pages deploy | Done |
| 1 | Game of Life on the CPU | Done |
| 2 | Game of Life on the GPU (WebGL2) | Done |
| 3 | Interaction: paint, zoom, pan, control panel | Done |
| 4a | Lenia rule (and rule modules) | Done |
| 4b | Visuals: palettes, trails, glow | Done |
| 5 | Live "Neural" rule editor | Done |
| 6 | Wallpaper mode | On hold |
| 7 | Presets, URL sharing, screenshots (+ Smoothing against flicker) | Done |
| 8–9 | AI rule generator; trained neural CA | Optional, later |

---

## Before Stage 0: the repo

**Commits:** `abe2659` Initial commit, `b650c87` project files and `.gitignore`, `5ec0407` roadmap.

The GitHub repo started as an empty Python (PyCharm) project with a placeholder `main.py`. `CLAUDE.md` was added with the full plan: what we're building, the rules for working together, the architecture, the decisions and the roadmap.

---

## Stage 0: setup

**Commit:** `2da2184`, "Vite + TypeScript setup with GitHub Pages deploy" (2026-12-01).

**Goal:** an empty full-window black page that builds and publishes itself.

**Changes:**
- **Added** `package.json` / `package-lock.json` (Vite 8 and TypeScript 7 as dev tools), `tsconfig.json` (strict type checking), `vite.config.ts` with `base: './'` (relative paths, so one build works on GitHub Pages and from disk), `index.html` (a single canvas), `src/main.ts` (placeholder) and `src/style.css` (black, full-window canvas, red error box).
- **Added** `.github/workflows/deploy.yml`, which builds and publishes to GitHub Pages on every push to `main`.
- **Removed** the placeholder `main.py`. **Updated** `.gitignore` for `node_modules/` and `dist/`.

**Afterwards:** GitHub Pages wouldn't turn on because the repo was private (a free account needs public repos for Pages). The repo was made public, Pages → Source was set to GitHub Actions, and the site went live at `https://talnach.github.io/Neural-Cellular-Automata/`.

**Lively test:** planned, then dropped. You want a wallpaper feature built into the project rather than relying on the Lively app, so the wallpaper stage is on hold (see Stage 6).

---

## Stage 1: Game of Life on the CPU

**Commit:** `eff494d`, "chunky Game of Life on the CPU" (2026-12-01).

**Goal:** a working Game of Life with big chunky cells, written in plain TypeScript so it can later serve as the reference for testing the GPU version.

**Changes:**
- **Added** `src/cpuLife.ts`: pure functions `createGrid`, `randomize`, `step` (the rules, with wrapping edges) and `resizeGrid`. The grid is a flat `Uint8Array`, one byte per cell, with a second array for the next state; the two swap each step.
- **Rewrote** `src/main.ts`: draws with the browser's 2D canvas, 24 px cells with a 2 px black gap, white on black. The canvas backing store uses `devicePixelRatio` so it's sharp on high-DPI screens. The loop runs at a fixed 10 steps/s independent of the monitor. Resizing the window keeps the pattern (crop/pad) instead of resetting it.
- **Updated** `CLAUDE.md` status.

**Then (commit `5760e8c`):** added `CODE_GUIDE.md`, a plain-language explanation of the code for a Python developer, plus a rule in `CLAUDE.md` to keep it up to date with every change.

---

## Stage 2: Game of Life on the GPU

**Commit:** `b3eaca5`, "Move Game of Life simulation to WebGL2" (2026-12-05).

**Goal:** the same look and behaviour, but every cell computed on the graphics card, so tiny cells (down to 1 px) run smoothly. Plus an automatic check that the GPU gives exactly the same results as the CPU.

**Changes:**
- **Added** `src/gl.ts`, the WebGL2 helpers:
  - shader compiling with readable errors (the message plus the offending line, shown on the page);
  - `StateBuffer`: a *list* of textures plus one framebuffer, so later rules can store several textures per cell;
  - `runPass`, to run a shader over a whole texture or the screen;
  - `readPixelsRGBA`, for tests.
- **Added** shaders in `src/shaders/`:
  - `fullscreen.vert`: one triangle covering the screen, used by every pass;
  - `life.frag`: the rule, once per cell;
  - `display.frag`: draws cells and gaps;
  - `copy.frag`: texture copy, used for resizing and readback.
- **Added** `src/gpuTest.ts`: `?test=1` runs a seeded 64×48 grid through the CPU and GPU for 100 steps and shows PASS or FAIL. It passes.
- **Rewrote** `src/main.ts`:
  - WebGL instead of the 2D canvas, with ping-pong between two state textures;
  - resizing copies the old state on the GPU;
  - context loss is handled: everything is rebuilt and the grid is reseeded;
  - temporary URL options `?cell=` and `?speed=`.
- **Updated** `src/style.css` with the test result box. `cpuLife.ts` is unchanged; it's now the reference.
- **Updated** `CODE_GUIDE.md` with a new GPU concepts section (texture, shader, uniform, framebuffer, pass, ping-pong) and `CLAUDE.md` with the status and file layout.

**Visible difference:** none at the default 24 px. The gain is speed. Cells under 6 px get no gap.

---

## Stage 3: interaction and control panel

**Commit:** `a1b29c9`, "Add interactive controls for Game of Life" (2026-12-05).

**Goal:** make it playable (draw, erase, zoom, pan, control everything from a panel) while keeping the interface clean and self-explanatory for someone using it for the first time.

**Changes:**
- **Added** the dependency **lil-gui**, the small control-panel library that was already planned.
- **Added** `src/input.ts`:
  - left-drag paints, right-drag erases;
  - the wheel zooms toward the cursor (1–32×);
  - middle-drag pans, and the grid wraps around endlessly;
  - `screenToGrid` uses the same formula as the display shader, so you always paint the cell you see;
  - the browser's right-click menu and middle-click auto-scroll are turned off on the canvas.
- **Added** `src/ui.ts`:
  - **the lil-gui panel** with folders:
    - Simulation: Pause/Resume, Step once, Speed, Generation counter;
    - Grid: Cell size, Randomize, Clear;
    - Brush: Size;
    - View: Zoom, Reset view, Text size;
  - **clarity:** a tooltip on every control, shortcut keys shown in labels, a **PAUSED** badge, Step once only enabled while paused;
  - **help card:** explains the rules, mouse and keys; closing it is remembered;
  - **keys:** Space, N, R, C, 0, H.
- **Added** `src/shaders/paint.frag`: the brush as a GPU pass. It paints along the line between mouse positions, so fast strokes stay solid, and it wraps at the edges.
- **Changed** `src/shaders/display.frag`:
  - zoom and pan, view-only: the simulation never changes;
  - wrapping, so the grid repeats when panning;
  - a blue brush preview showing exactly which cells a click will hit;
  - the gap now scales with zoom.
- **Changed** `src/main.ts`:
  - the app state (`settings`, `view`, `stats`);
  - paint, clear and randomize actions;
  - redraws on demand (`needsDraw`);
  - connects input and the panel;
  - `?cell=` / `?speed=` removed, replaced by the panel.
- **Changed** `src/style.css`: help card, badge and crosshair cursor.
- **Fix after testing:** the panel and help card were too small to read on a large or high-resolution screen. The whole UI now scales with the screen size through the CSS variable `--ui-scale` (lil-gui's own size variables are overridden). A **Text size** slider adjusts it further and is remembered.
- **Docs:** `CODE_GUIDE.md` gained sections on `input.ts` and `ui.ts`. `CLAUDE.md` gained the status and a new rule: every feature must be clear to the user. Added `CODE_REFERENCE.md` (every file and function) and this file.

**Checked:** in a headless Chrome with simulated mouse and keyboard input: painting, erasing, the brush preview, zoom toward the cursor, panning, Reset view, Step once and the Paused badge all work. `?test=1` still passes.

---

## Stage 4a: Lenia

**Commit:** `81faf5d`, "Add Lenia rule and modularize simulations" (2026-12-05).

**Goal:** add Lenia, a smooth Game of Life with gliding, lifelike creatures, as a second rule you can switch to. On the way, restructure the code so every rule is a self-contained module, which makes the Neural rule in Stage 5 easy to add.

**Changes:**
- **Added the rule system** in `src/rules/`:
  - `rule.ts`: the `Rule` interface every rule fills in (state format, grid sizing, step, starting cells, brush, panel controls), plus the `Brush` type and the `tip()` helper;
  - `life.ts`: the Game of Life, moved out of `main.ts` and unchanged in behaviour;
  - `lenia.ts`: Lenia's settings, kernel texture, random patches, and the Orbium creature (preset and stamp).
- **Added** `src/cpuLenia.ts`: Lenia on the CPU as pure functions (kernel, growth, step). It's the test reference and also builds the real kernel the GPU uses.
- **Added shaders:**
  - `lenia.frag`: the Lenia rule (ring convolution, growth, clamp);
  - `stamp.frag`: places a rotated pattern, for the creature brush.
- **Changed shaders:**
  - `display.frag` shows a cell's value as brightness (greys for Lenia; Life looks the same);
  - `paint.frag` gained a random-noise mode with a GPU hash function.
- **Changed** `src/gl.ts`: `floatStateSpec()` picks a float texture format the GPU can write (RGBA32F, else RGBA16F, else a clear error) and switches on `EXT_color_buffer_float`. Also `r32fSpec()`.
- **Rewrote** `src/main.ts` to be rule-agnostic:
  - `freshGrid` / `regrid` / `loadCells`;
  - `switchRule`;
  - the stamp brush (`stampAlong`, spaced while dragging, random rotation);
  - fixed-size grids that ignore window resizes.
- **Changed** `src/ui.ts`:
  - a **Rule** dropdown at the top of the panel;
  - one settings folder per rule, showing only the active one;
  - the help card's title, description and left-drag text follow the rule;
  - Randomize/Clear moved to a general Grid folder.
- **Lenia controls:** Grid width (128–512), Kernel radius, Growth centre (μ), Growth width (σ), Time step (dt), Brush type (Orbium creature / Random noise), and **Load Orbium**. Every control has a tooltip.
- **Extended** `src/gpuTest.ts`: `?test=1` now also checks Lenia against the CPU, within 0.006 because the 8-bit readback rounds to 1/255.

**A change from the plan, and why:** the plan said Lenia's brush would spray random noise. A CPU experiment (144 trials of different patch sizes, shapes and strengths with Orbium's settings) showed that noise almost never survives: small patches always faded, and even big ones rarely lasted. So the default Lenia brush now **places Orbium creatures**: a click places one, and dragging places a spaced-out trail facing random directions. The noise brush is still available under Brush type. For the same reason, Randomize uses bigger patches (3 kernel radii wide), the only size that sometimes survives.

**Checked:**
- `?test=1`: Life PASS (100 steps, exact) and Lenia PASS (10 steps, largest difference 0.002, 32-bit floats).
- In headless Chrome:
  - Load Orbium places creatures that survive and glide (still intact after 269 generations);
  - the creature brush places one Orbium per click and a spaced trail when dragging, and they move off;
  - changing the grid width keeps the pattern;
  - switching back to Game of Life works, and the help card updates.

---

## Stage 4b: Visuals (palettes, trails, glow)

**Commit:** `1654391`, "Add colour palettes, fading trails and glow" (2026-12-17).

**Goal:** make it look good: colour palettes, fading trails behind moving cells, and a soft glow. All of it is display-only, so the rules and the CPU-vs-GPU test don't change.

**Changes:**
- **Added** `src/look.ts`: the `Look` settings type (palette, trail length, glow strength, glow size), six palettes as colour stops (Classic, Fire, Ocean, Viridis, Neon, Lenia), `buildPaletteLUT()` (stops → 256 colours) and `trailFade()` (trail length → fade per step, 5% left after the given number of steps).
- **Added shaders:**
  - `trail.frag`: after each step, `trail = max(value now, old trail × fade − 1.5/255)`. The small subtraction makes sure 8-bit trails always reach zero instead of leaving faint ghosts;
  - `blur.frag`: a 1D Gaussian blur along one direction, wrapping at the edges. It's run twice (horizontal, then vertical) to make the glow.
- **Changed** `display.frag`:
  - colours come from the palette lookup texture (`texelFetch` at value × 255);
  - shows `max(value, trail)`;
  - adds the glow with a "screen" blend (`1 − exp(−strength × blur × 4)`, so dense areas don't turn into a white blob);
  - gaps take the palette's background colour, and the glow also lights them up.
- **Changed** `src/main.ts`:
  - palette textures made at startup;
  - display-only RGBA8 buffers at grid size: `trail` / `trailNext` (ping-pong) and `glowTmp` / `glow`, recreated by `resetLookBuffers()` whenever the grid is replaced;
  - `updateTrails()` after every step;
  - `updateGlow()` (two blur passes) before drawing, only when glow is on;
  - erasing also clears trails under the brush;
  - rule switches apply the rule's default look.
- **Changed** `src/gl.ts`: `setLinearFiltering()`, used only for the glow texture so the halo is smooth when stretched over big cells.
- **Changed** `src/rules/rule.ts`, `life.ts`, `lenia.ts`: `defaults.look`. Life keeps its classic look (white on black, no trails, no glow); Lenia uses the Lenia palette with glow 0.6, size 4.
- **Changed** `src/ui.ts`:
  - a **Look** folder: Palette `[P]`, Trail length (steps), Glow strength, Glow size (cells), each with a tooltip;
  - the **P** key cycles palettes;
  - the help card lists `P` and its tip points to the Look folder.

**Choices made along the way:**
- **Trails update per step, not per frame,** so their length is in generations and looks the same at any speed or monitor refresh rate.
- **The glow is blurred at grid size, not screen size,** which is far cheaper (one 24 px Life cell covers 576 screen pixels). LINEAR filtering keeps it smooth on screen.
- **The glow is computed at draw time** (not per step), so painting while paused glows immediately.
- **Trails restart** after Clear, Randomize, presets, grid size changes and rule switches.

**Checked:**
- `npm run build` is clean.
- `?test=1`: Life PASS and Lenia PASS (unchanged).
- In headless Chrome (screenshots):
  - Life starts with exactly the old look;
  - Fire + trails 20 shows dying cells fading through red;
  - glow 1 gives a smooth halo that also covers the gaps;
  - `P` switches Fire → Ocean;
  - erasing while paused removes the cells and their trails;
  - switching to Lenia applies the Lenia palette and glow, and Orbiums leave wispy trails (trail 30, Neon, glow 1.5);
  - switching back to Game of Life restores the classic look.

---

## Stage 5: Neural rule and live rule editor

**Commit:** `5c74055`, "Add Neural rule with live rule editor" (2026-12-17).

**Goal:** a third rule in the style of Emergent Garden's neuralpatterns.io. Each step, every cell sums its 3×3 neighbourhood times 9 weights, then applies an activation function typed as GLSL, both edited live.

**Changes:**
- **Added** `src/shaders/neural.frag`: a **template**: 3×3 weighted sum (wrapping) → `activation(x)` → NaN/infinity become 0 → clamp to 0..1. The weights are an array uniform `u_weights[9]`; the activation body is pasted in at the `//ACTIVATION` line.
- **Added** `src/rules/neural.ts`:
  - **7 presets:** Worms, Mitosis, Slime mould, Waves, Stars, Pathways, Game of Life. Each has its own look;
  - `buildNeuralSource()` uses `#line 1` so errors use the user's own line numbers;
  - `compile()` keeps the last working program on failure, and `describeCompileError()` makes the driver log readable;
  - fixed grid width (256–1024, default 512), 60 steps/s, solid brush.
- **Added** `src/editor.ts`: the editor card (top left):
  - Preset dropdown;
  - 3×3 weight boxes (live);
  - Randomize weights, with a Symmetric option;
  - a code box between `float activation(float x) {` and `}`. It recompiles 500 ms after typing stops, or with Ctrl+Enter / Apply. Tab inserts spaces;
  - a status line: green OK or a red error with the line;
  - Randomize grid;
  - `E` or × hides it (remembered). It's only shown while Neural is active.
- **Added** `src/cpuNeural.ts`: `neuralStep()`, the CPU reference (the activation passed as a JS function).
- **Changed** `src/rules/rule.ts`: optional `Rule.setActive(active)` hook and `RuleHost.setLook(look)`.
- **Changed** `src/main.ts`: `neuralRule` added to `RULES`; `ruleHost.setLook`.
- **Changed** `src/ui.ts`: `applyRule()` calls `setActive` on every rule; the Look controls `.listen()` so presets update them.
- **Changed** `src/gl.ts`: `Program.setFloatArray()` (array uniforms); `GLError` carries the raw compile `log`.
- **Changed** `src/style.css`: editor card styles.
- **Extended** `src/gpuTest.ts`: `testNeural`.

**Choices made along the way (agreed before coding):**
- You type only the function **body**; the header and closing brace are fixed.
- Values are **clamped to 0..1** after the activation, and NaN/infinity become 0.
- Recompile **automatically after 0.5 s** of no typing, plus Ctrl+Enter.
- Presets restart the grid from random values: 0..1 noise, or 0/1 cells for Game of Life.
- GLSL's `pow(x, y)` is undefined for negative `x`, so the presets write squares as `x * x`, and the editor hint says so.

**Checked:**
- `npm run build` is clean.
- `?test=1`: Life PASS, Lenia PASS, **Neural PASS**:
  - the Game of Life preset matches the real Game of Life exactly for 50 steps;
  - Worms matches the CPU within 0.002 for 10 steps.
- In headless Chrome:
  - all 7 presets produce their pattern: worms, dividing blobs, expanding wave rings, slime strands, twinkling stars, maze-like pathways, and Life;
  - each preset applies its palette and glow;
  - compile errors show the right line in the user's code (`Line 2: 'foo' : undeclared identifier`), including a missing semicolon and `float y = 1;` (int to float), and the old shader keeps running;
  - Apply recompiles; Randomize weights gives symmetric weights;
  - `E` hides and shows the card; it hides on switching to Lenia and comes back on Neural;
  - no preset code needs sideways scrolling in the code box.

---

## Stage 7: Presets, share links, screenshots, and Smoothing

**Commit:** (not committed yet).

**Goal:** keep and share what you make: save named presets, copy a link that recreates all settings, and download a screenshot. Also, at your request, make Neural mode less "jumpy": many Neural rules flip cells between bright and dark on every step, which strobes at 60 steps/s.

**Changes:**
- **Added** `src/share.ts`:
  - `encodeSnapshot` / `decodeSnapshot`: settings ↔ readable `key=value` text after `#` in the address (`URLSearchParams`). Missing keys use the rule's defaults; numbers are clamped to the slider ranges; bad values are skipped with a note;
  - saved presets in `localStorage` (`nca.presets`): `loadSavedPresets`, `savePreset`, `deletePreset`. A preset stores the same text as a link.
- **Added** `src/shaders/smooth.frag`: the smoothed picture, `mix(shown, cells, 1 − smoothing)` per cell after each step (an exponential moving average).
- **Changed** `src/rules/rule.ts`: every rule now has `getSettings()` / `setSettings(values)` (its own settings as text keys, read back with clamping and notes); helper `readNumber()`.
- **Changed** `src/rules/life.ts` (`cell`), `src/rules/lenia.ts` (`grid`, `R`, `mu`, `sigma`, `dt`, `lbrush`; slider ranges moved into `RANGES`), `src/rules/neural.ts` (`grid`, `w`, `code`, `start`, `preset`; a link's code is compiled and kept only if it compiles).
- **Neural Start pattern:** `state.start` (`noise` or `binary`) with a **Start** dropdown in `src/editor.ts`. Presets set it; Randomize follows it. This fixes your earlier puzzle: typing the Game of Life weights and formula by hand didn't give Life, because the grid restarted from 0..1 noise, which never adds up to exactly 3.
- **Changed** `src/look.ts`: `Look.smoothing`, and `LOOK_RANGES` (shared by the sliders and the link decoder). Each Neural preset has its own smoothing (Worms 0.85 … Game of Life 0); Life and Lenia default to 0.
- **Changed** `src/main.ts`:
  - display-only `shown` / `shownNext` buffers and `updateShown()`; the display, trails and glow read `shown`;
  - `brushPass()` applies strokes to both the cells and `shown`, so painting shows at once even while paused;
  - `currentSnapshot`, `applySnapshot`, `loadHash` (startup, `hashchange`, Load selected), `screenshot()`.
- **Changed** `src/ui.ts`:
  - **Smoothing** slider in Look;
  - new **Presets & sharing** folder: Name, Save current settings, My presets, Load selected, Delete selected, Copy share link, Screenshot `[S]`;
  - `S` key; `showToast()` messages; help card updated; `createUI` returns `{ refresh }`.
- **Changed** `src/style.css`: `.toast`.
- **Extended** `src/gpuTest.ts`: `testShare`, a settings → link → settings round trip for every rule, plus Neural code full of `& # = + %`, spaces, line breaks and accents.
- **Docs:** `CODE_GUIDE.md`, `CODE_REFERENCE.md`, `NEURAL_GUIDE.md` (Start, section 5b on Smoothing, saving and sharing, troubleshooting), `CLAUDE.md`.

**Choices made along the way (agreed before coding):**
- Links carry **settings, not cells**: a 512-wide grid would be far too long for a link. Opening a link starts a fresh random grid.
- Settings go after **`#`** as human-readable `key=value` pairs, so a link can be read and even edited by hand.
- Bad link values are clamped or skipped, never fatal; a toast lists what was skipped.
- A Neural link carries GLSL that runs on the opener's GPU. It's sandboxed by the browser, but a bad loop can freeze the tab (the app then rebuilds); the Copy share link tooltip says so.
- **Flicker fix:** measured on the CPU first. For Worms the average per-step change of a cell is 0.37 (pure strobing). Averaging two steps only brought it to 0.11 and lost contrast; an exponential moving average with smoothing 0.85 brings it to 0.04 and keeps most of the contrast. It's display-only and per preset.
- The screenshot is taken right after a fresh draw (no `preserveDrawingBuffer`, which would slow every frame), without the brush preview.

**Checked:**
- `npm run build` is clean.
- `?test=1`: Life, Lenia, Neural PASS, and **Share PASS** (4 snapshots survive a round trip unchanged).
- In headless Chrome:
  - Worms with Smoothing 0.85 shows calm, solid worms; at 0 the same rule is speckled (screenshots compared);
  - a stroke painted while paused appears at once with smoothing on;
  - Copy share link puts a readable link on the clipboard and shows a toast; opening it in a fresh page restores rule, palette, glow, smoothing, speed, weights and code (including `& #` in the code), and the code compiles;
  - Save current settings → switch to Lenia → Load selected brings everything back;
  - pasting a Lenia link into the same tab applies it (`hashchange`): rule, speed, palette, R, μ, grid width;
  - a broken link (`speed=abc`, unknown palette, 2 weights, bad code, `glow=99`) shows a toast listing each skipped value, clamps glow to 2, and keeps the previous working code;
  - `S` downloads a 1600×900 PNG of the picture (thousands of colours, not blank) named like `neural-2026-12-17_23-15-02.png`.

---

## Coming next

- **Stage 6 (on hold):** wallpaper mode, to be built into the project rather than through Lively. The options will be discussed when we get there.
- **Optional later (Stages 8–9):** an AI rule generator that fills the Neural editor from a description, and a trained neural CA (Distill's "Growing Neural Cellular Automata").
