# Project: Neural Cellular Automata (GPU)

## What this project is

A cellular automaton playground that runs in the browser on the GPU. It starts as a classic Game of Life with big, chunky cells and grows step by step into Lenia (smooth, lifelike creatures), a live "neural" rule editor in the style of neuralpatterns.io, and a wallpaper mode so it can run as an animated Windows desktop background through Lively Wallpaper (like Drawquarium).

The goal is something that looks impressive, is fun to play with, and can be shared as a single link.

## Who you are working with

- I'm building this by vibe coding: you write most of the code, I test it and steer.
- I also want to **understand** what we build. I know Python well, but I'm new to TypeScript, WebGL and shaders.
- After each change, briefly explain what you changed and why, in plain language. When a concept is new (framebuffer, uniform, texture, convolution), explain it in a sentence or two the first time it appears.
- I work in PyCharm on Windows and test in the browser with `npm run dev`.

## How to work with me

- For anything bigger than a small fix, **propose a plan first and wait for my OK** before writing code.
- Make small, focused changes. Only touch the files the task needs. If another file should change, say so first.
- Don't rewrite working code unless I ask. Don't undo anything listed under Decisions.
- After a change, tell me how to check it worked (what I should see on screen).
- Make runtime failures visible: log shader compile errors with line numbers and detail, and show a short message on the page instead of a silent black screen.
- Prefer simple, readable code over clever code. Comment the rule logic and anything GPU-specific.
- Don't add dependencies without saying why. Currently: `lil-gui` only (installed in Stage 3).
- **Every feature must be clear to the user.** Keep the interface clean yet self-explanatory: plain-language labels, a tooltip on every control, shortcut keys shown in labels, visible state (e.g. the Paused badge, brush preview), and the help card updated when controls change.
- Never put API keys or secrets in the code.
- At the end of each stage, update **Current status** below and add any new settled choices to **Decisions**.
- **Keep `CODE_GUIDE.md` up to date.** It explains the code in plain language for a Python developer (what each file does, how they connect, new concepts). Whenever code is added or changed, update the relevant sections in the same change, and update its "Covers" line.
- **Keep `CODE_REFERENCE.md` up to date** (every file and every function: what it does, inputs, output, who calls it) in the same change as the code, and its "Up to date with" line.
- **Keep `STAGES.md` up to date:** at the end of each stage (and for notable fixes), add what changed, which files, why, how it was checked, and the commit hash once committed.

## Non-goals

- No React, Vue or other frameworks: vanilla TypeScript only.
- No backend or server. The site is fully static.
- No WebGPU for now (WebGL2 only).
- No 3D.

## Tech stack

- **Language:** TypeScript
- **Build tool / dev server:** Vite (vanilla TypeScript template)
- **Graphics:** WebGL2 with GLSL ES 3.00 fragment shaders
- **UI controls:** lil-gui
- **Hosting:** GitHub Pages from the repo `Neural-Cellular-Automata`, deployed by a GitHub Actions workflow on every push to `main`. (Repo Settings → Pages → Source must be set to **GitHub Actions**.)
- **Wallpaper:** Lively Wallpaper (Windows), loading either the GitHub Pages URL or the local `dist/` folder (local loading to be verified in Stage 0).

## Architecture

The CPU side (TypeScript) handles setup, input, controls and the render loop. All per-cell work happens on the GPU.

- The grid is stored in **textures**, one pixel per cell.
- A **simulation shader** reads the current state and writes the next state.
- A shader can't read and write the same texture, so we use **ping-pong**: two sets of textures and framebuffers. Each step reads A and writes B, then they swap.
- A separate **display shader** turns the state into colours on screen. Visual style (gaps between cells, palettes, trails, glow) and the view (zoom, pan) live here, not in the simulation.
- Adding a new rule should mean adding one `.frag` file plus its controls, without changing the rest of the pipeline.
- **Don't hard-code a single channel or a single texture per state.** Later rules (Stage 9) will need several RGBA textures written at once (multiple render targets). Keep the state abstraction able to grow into that.

Planned file layout:

```
src/
  main.ts          // setup, render loop, ping-pong
  gl.ts            // WebGL2 helpers: compile/link shaders, textures, framebuffers, full-screen triangle, context-loss handling
  input.ts         // mouse painting/erasing, zoom and pan
  ui.ts            // lil-gui panel, keys, help card, toasts, Presets & sharing folder
  share.ts         // settings <-> share-link text (after #), saved presets in localStorage
  look.ts          // palettes (colour stops -> lookup table), Look settings type, trail fade
  editor.ts        // live rule editor (filter weights + activation code box, recompile)
  wallpaper.ts     // ?wallpaper=1 mode
  cpuLife.ts       // CPU reference Game of Life, used to test the GPU version
  cpuLenia.ts      // CPU reference Lenia (also builds the kernel the GPU uses)
  cpuNeural.ts     // CPU reference Neural step (activation as a JS function)
  gpuTest.ts       // ?test=1 CPU-vs-GPU check (Life exact, Lenia within 0.006, Neural: Life preset exact + Worms) + share-link round trip
  rules/
    rule.ts        // Rule interface (state format, grid sizing, step, cells, brush, controls)
    life.ts        // Game of Life rule module
    lenia.ts       // Lenia rule module (params, kernel texture, Orbium)
    neural.ts      // Neural rule module (presets, activation code injection, compile with fallback)
  shaders/
    fullscreen.vert // full-screen triangle used by every pass
    copy.frag      // texture copy: resize (crop/pad) and RGBA8 readback
    paint.frag     // brush: set cells along a stroke to alive/dead/noise
    stamp.frag     // place a rotated pattern (Orbium creature brush)
    life.frag      // Game of Life rule
    lenia.frag     // Lenia rule
    neural.frag    // 3x3 filter + activation function (template; activation code injected)
    trail.frag     // display-only fading trails, updated after each step
    blur.frag      // one direction of the separable Gaussian blur for the glow
    smooth.frag    // display-only smoothed picture (running average against flicker)
    display.frag   // colouring (palette), gaps, trails, glow, zoom/pan
```

Shaders live in `.frag` files and are imported as strings with Vite's `?raw` import.

## Decisions

These are settled. Don't change them without asking.

- **Vite `base` is `'./'`** (relative paths). One build then works on GitHub Pages and, if Stage 0 confirms it, when Lively loads `dist/` from disk.
- **Each rule chooses how its grid is sized:**
  - **Life:** the grid comes from the window size and the cell size: `grid width = floor(window CSS width / cell size)`, same for height. Cell size is in **CSS pixels**, and changing it rebuilds the grid. **On window resize**, keep the existing state and crop it, or pad it with dead cells, to the new grid size. Don't reset.
  - **Lenia and Neural:** use a fixed **grid size** setting (for example 256–512 cells wide), scaled up by the display shader to fill the screen. Window resize does not change their grid.
- **Zoom and pan are view-only.** They change what the display shader shows and how the mouse maps to cells. They never change the grid or the simulation.
- The canvas backing store is sized with `devicePixelRatio` so it stays sharp on high-DPI screens.
- **Texture filtering is NEAREST** for state textures.
- **Edges wrap around** (REPEAT wrapping, or modulo in the shader).
- **Game of Life** state is an R8 texture (0 or 1). Default look: about **24 px cells with a small black gap**, white live cells on black.
- **Float rules (Lenia, Neural):** try RGBA32F with `EXT_color_buffer_float`; if that isn't renderable, fall back to RGBA16F; only then show an error.
- **Lenia's kernel cost:** a radius-R kernel reads about (2R+1)² neighbours per cell (~700 at R=13), so cost grows fast with grid size. That is why Lenia uses a fixed, smaller grid.
- **GPU readback** (tests, wallpaper population checks) uses `readPixels` with `RGBA` / `UNSIGNED_BYTE`, the only format WebGL2 guarantees. Don't read R8 textures back directly; draw or copy into an RGBA8 target first.
- **Context loss:** listen for `webglcontextlost` / `webglcontextrestored` and rebuild GL resources on restore.
- Use `requestAnimationFrame` for the loop, with a separate steps-per-second setting for the simulation.
- Respect `gl.MAX_TEXTURE_SIZE` when sizing grids.
- **Rules are modules** in `src/rules/` implementing the `Rule` interface; `main.ts` must stay rule-agnostic. A new rule = one rule file + its shader + an entry in `RULES`.
- **Lenia grid:** width is the Grid width setting; height = width × window height / window width, computed when the grid is (re)built. Window resizes don't change it; the display stretches it to the window width (the grid wraps if the window gets taller).
- **Lenia brush defaults to placing Orbium creatures**, because with Orbium's parameters random noise almost never survives (CPU experiment, Stage 4a). The noise brush stays as an option.
- **The look is display-only and per rule:** palette, trails and glow never affect the simulation. Each rule has a default look in `defaults.look`, applied on rule switch (Life: Classic, no trails, no glow; Lenia: Lenia palette, glow 0.6).
- **Trails** live in a display-only RGBA8 texture at grid size, updated once per simulation step (not per frame) with `max(value, trail × fade − 1.5/255)`. Erasing also clears trails under the brush; replacing the grid resets them.
- **Glow** is a separable Gaussian blur at grid size, computed at draw time. The glow texture is the one exception to NEAREST: it uses **LINEAR** filtering so the halo is smooth. State textures stay NEAREST.
- **Palettes** are 256×1 RGBA8 lookup textures read with `texelFetch`. Gaps use the palette's background colour.
- **Neural rule:** 9 weights as an array uniform (live, no recompile); the user types only the activation **body**, injected at `//ACTIVATION` in `neural.frag` after `#line 1` (so errors use the user's line numbers). Output: NaN/infinity → 0, then clamp to 0..1. Recompile 500 ms after typing stops, or Ctrl+Enter; a failed compile keeps the last working program. Fixed grid, default width 512. Presets carry their own look and restart the grid.
- **Rules may have UI outside the panel** (the Neural editor card) via the optional `Rule.setActive(active)` hook; presets may change the look via `RuleHost.setLook`.
- **Share links** carry settings, not cells, as readable `key=value` pairs after `#` (`URLSearchParams`, spaces as `%20`). Each rule provides `getSettings()` / `setSettings()`; rule keys must not clash with the general keys (`rule, speed, brush, palette, trail, glow, glowSize, smooth`). Bad values are clamped or skipped with a toast, never fatal. A link's Neural code is compiled and only kept if it compiles. Opening a link starts a fresh random grid.
- **Saved presets** live in `localStorage` (`nca.presets`) as `{name, hash}`: the same text as a link, so one loader serves both.
- **Smoothing** (Look) is display-only: `shown = mix(shown, cells, 1 − smoothing)` after each step, in the rule's own state format; display, trails and glow read `shown`. Brush strokes go to both cells and `shown`. Per-preset defaults (Worms 0.85; Life, Lenia and the Neural Game of Life preset 0).
- **Neural Start pattern** (`noise` / `binary`) is part of the editor state and of presets/links; Randomize follows it.
- **Screenshots:** draw without the brush preview, then `canvas.toBlob()` immediately (no `preserveDrawingBuffer`); file name `<rule>-YYYY-MM-DD_HH-MM-SS.png` in local time. Key `S`.
- **Lenia uses Bert Chan's original formulas:** kernel core `exp(4 - 1/(r(1-r)))`, growth `2·exp(-(u-μ)²/(2σ²)) - 1`, update `clamp(A + dt·G, 0, 1)`.

## Testing

- Keep the Stage 1 CPU Game of Life (`cpuLife.ts`) as a **reference implementation**. Its `step()` logic must be pure (no canvas or DOM code) so tests can import it.
- Provide a dev-only check (for example a `?test=1` URL or a console function) that runs the same small random grid through the CPU and GPU versions for N steps, reads the GPU result back (as RGBA/UNSIGNED_BYTE), and reports whether they match.

## Roadmap

We build in stages. Each stage ends with something that runs and gets committed.

0. **Setup:** Vite project in the existing repo root (it already has `.idea/`, `.gitignore`, `CLAUDE.md`; don't delete them), full-window black canvas, `base: './'`, GitHub Pages deploy working. **Lively smoke test:** load the built `dist/` from disk in Lively and confirm it runs. If module scripts are blocked from `file://`, choose between bundling into a single HTML file (e.g. `vite-plugin-singlefile`) or using only the Pages URL, and record the choice under Decisions.
1. **Chunky Game of Life on the CPU:** 2D canvas, 24 px cells with gaps, wrapping edges, random start. Grid in a `Uint8Array` with a separate array for the next state. Keep `step()` pure, separate from drawing. Kept afterwards as `cpuLife.ts`, the reference for tests.
2. **Move it to the GPU:** WebGL2 ping-pong with `life.frag` and `display.frag`. Same look as Stage 1, cell size down to 1 px and still smooth. Add the CPU-vs-GPU check.
3. **Interaction:** paint with left mouse, erase with right, brush size, zoom with the wheel toward the cursor (cells stay sharp at every zoom), pan with middle-drag (wraps past the edge), and a lil-gui panel (pause, step once, speed, cell size, clear, randomize).
4. **Lenia and visuals** (separate sessions): first the Lenia rule (ring kernel radius R, Gaussian growth with mu and sigma, time step dt, sliders, rule dropdown, Orbium preset, fixed grid-size setting scaled up); then visuals (palettes, fading trails, soft glow).
5. **Live rule editor (neuralpatterns.io style):** a "Neural" rule: each step applies a 3x3 convolution filter, then an activation function. The 9 weights are editable live (uniforms). The activation function is typed as GLSL in a code box, injected into the shader template and recompiled on change. On a compile error, show it and keep running the last working shader. Randomize-weights button and presets.
6. **Wallpaper mode:** with `?wallpaper=1`, hide all UI, cap at 30 fps, load a preset from `?preset=`, pause when the page is hidden. **Auto-reseed:** about once a second, read back a small downsampled population count; if it stays within ~1% for 10 seconds, or drops to zero, reseed. (Life usually settles into still lifes plus blinkers, so "the grid stopped changing" never becomes true; use the population check instead.) **Mouse:** decide whether painting works on the wallpaper (Lively can pass mouse input through) and record it under Decisions. Test in Lively Wallpaper both from the URL and from local `dist/`.
7. **Presets and sharing:** save named presets, encode all settings in the URL so a link reproduces it, screenshot button.

Optional later:

8. **AI rule generator:** the user describes a pattern, an AI model returns filter weights and an activation function as JSON, and the Stage 5 editor loads them. The user pastes their own API key, stored only in localStorage. The AI is never called per frame.
9. **Trained neural CA:** following Distill's "Growing Neural Cellular Automata": 16 channels per cell (four RGBA textures via multiple render targets), random per-cell updates, weights stored in a texture. Trained in Python (PyTorch, Google Colab) and exported. Much bigger than Stage 5.

## Current status

**Current stage:** 7 done (presets, share links, screenshots, Smoothing). Next: Stage 6 (wallpaper, on hold; discuss options first) or the optional Stages 8–9.

- Stage 0: Vite 8 + TypeScript 7 project, `base: './'`, GitHub Pages workflow (`.github/workflows/deploy.yml`). Pages deploy is live at `https://talnach.github.io/Neural-Cellular-Automata/` (repo made public; Pages needs that on a free account).
- **Wallpaper on hold (Stage 6):** the user wants a built-in wallpaper feature rather than relying on Lively, and has put it aside for now. The Lively smoke test is dropped. When resumed, discuss options first (e.g. our own small desktop wrapper app that places the page behind the desktop icons); this would change the Non-goals/Tech stack, so ask before doing it.
- Stage 1: `src/cpuLife.ts` (pure `createGrid`, `randomize`, `step`, `resizeGrid`) and `src/main.ts` (2D canvas drawing, 24 px cells with 2 px gap, 10 steps/s, resize keeps state). Settings are constants in `main.ts` until the Stage 3 GUI.
- Stage 2: `src/gl.ts` (context, `Program` with readable compile errors, `StateBuffer` = list of textures + one framebuffer, `runPass`, `readPixelsRGBA`), shaders `fullscreen.vert`, `life.frag`, `display.frag`, `copy.frag`. Resize copies the old state on the GPU (no reset). Context loss rebuilds everything and reseeds randomly. `?test=1` runs `gpuTest.ts` (64×48, seed 12345, 100 steps) and shows PASS/FAIL; it passes. Gap is 2 px for cells ≥ 6 px, none below.
- Stage 3: `src/input.ts` (left-drag paint, right-drag erase, wheel zoom toward cursor 1–32×, middle-drag pan with wrap; `screenToGrid` uses the same maths as `display.frag`), `src/ui.ts` (lil-gui panel with folders Simulation / Grid / Brush / View, tooltips on every control, shortcuts Space/N/R/C/0/H, help card remembered in localStorage, Paused badge, UI scaled by screen size via `--ui-scale` plus a saved Text size slider), `paint.frag` (stroke = segment between mouse positions, wraps). `display.frag` does zoom/pan/wrap and a blue brush preview; the gap is 1/12 of the on-screen cell (grows with zoom, none under 6 px). The temporary `?cell=` / `?speed=` options are gone. Checked in headless Chrome with simulated mouse/keys: paint, erase, zoom, pan, reset, step, pause badge all work; `?test=1` still passes.
- Stage 4a: rule modules in `src/rules/` (`Rule` interface; `main.ts` is rule-agnostic; Rule dropdown + one panel folder per rule). Lenia: `lenia.frag` + `cpuLenia.ts` (exponential kernel core, Gaussian growth, Chan's formulas), RGBA32F state via `floatStateSpec` (16F fallback), kernel as R32F texture, sliders R/μ/σ/dt, Grid width 128–512 (default 256), Load Orbium preset. Lenia brush defaults to stamping Orbiums (`stamp.frag`), noise brush optional. `?test=1` passes for both rules; Orbium verified to glide in headless Chrome.
- Stage 4b: `src/look.ts` (6 palettes: Classic, Fire, Ocean, Viridis, Neon, Lenia; LUT builder; trail fade), `trail.frag`, `blur.frag`, palette/trail/glow in `display.frag`, `setLinearFiltering` in `gl.ts`. Panel **Look** folder (Palette [P], Trail length, Glow strength, Glow size) with per-rule defaults. Verified with headless Chrome screenshots; `?test=1` still passes.
- Stage 5: Neural rule (`rules/neural.ts`, `neural.frag` template, `cpuNeural.ts`) and the editor card (`editor.ts`, key E): 3×3 weights (live), activation body (auto-recompile, errors with user line numbers, last working shader keeps running), Randomize weights (symmetric option), 7 presets inspired by neuralpatterns.io (Worms, Mitosis, Slime mould, Waves, Stars, Pathways, Game of Life) each with its own look. `?test=1` adds Neural (Life preset matches cpuLife exactly; Worms within 0.006). User guide: `NEURAL_GUIDE.md`.
- Stage 7: `share.ts` (settings ↔ `#key=value` link text, saved presets), `Rule.getSettings/setSettings`, panel folder **Presets & sharing** (Name, Save, My presets, Load, Delete, Copy share link, Screenshot [S]), toasts, links applied at startup and on `hashchange`. Flicker fix: **Smoothing** slider (`smooth.frag`, display-only EMA; Worms 0.85). Neural editor **Start** dropdown (random values / 0 and 1 cells). `?test=1` adds a share round trip (Share PASS). Verified in headless Chrome: links, presets, bad-link toast, paused painting with smoothing, screenshot PNG.
