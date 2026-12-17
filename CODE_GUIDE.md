# Code Guide

A plain-language tour of the code: what each file does, how the pieces fit together, and the concepts behind them. Written for someone who knows Python but is new to TypeScript, WebGL and shaders.

This guide is updated whenever the code changes. `CLAUDE.md` holds the plan and rules; this file explains the code as it exists now. For a lookup of every function see `CODE_REFERENCE.md`; for what changed in each stage see `STAGES.md`.

**Covers:** Stage 0 (setup), Stage 1 (Game of Life on the CPU, kept as the reference), Stage 2 (Game of Life on the GPU), Stage 3 (mouse painting, zoom/pan, control panel, keyboard shortcuts, help card), Stage 4a (the Lenia rule and the rule system), Stage 4b (the look: colour palettes, fading trails, glow), Stage 5 (the Neural rule and its live rule editor) and Stage 7 (share links, saved presets, screenshots, and Smoothing against flicker).

---

## 1. The big picture

The app runs cellular automata on the **GPU** (the graphics card) using WebGL2. Right now there are three **rules** to choose from: Conway's **Game of Life** (cells on or off), **Lenia** (smooth values, lifelike gliding creatures) and **Neural** (a 3×3 filter plus an activation function you write yourself, edited live). You can draw and erase with the mouse, zoom and pan, and control everything from a panel. Each rule has a CPU version (`cpuLife.ts`, `cpuLenia.ts`, `cpuNeural.ts`) that serves as a **reference** the GPU version is tested against.

```
index.html ──loads──▶ src/main.ts ──uses──▶ src/gl.ts           (WebGL2 helpers)
   (page)            (setup + loop)  │
                                     ├──uses──▶ src/rules/*.ts   (one module per rule: Life, Lenia, Neural)
                                     │              ├──uses──▶ src/shaders/life.frag, lenia.frag, neural.frag
                                     │              └──uses──▶ src/editor.ts (Neural's rule editor card)
                                     ├──uses──▶ src/shaders/*    (display, copy, paint, stamp, trail, blur, smooth)
                                     ├──uses──▶ src/look.ts      (palettes, trail fade: the "look")
                                     ├──uses──▶ src/input.ts     (mouse: paint, erase, zoom, pan)
                                     ├──uses──▶ src/ui.ts        (lil-gui panel, keys, help card, toasts)
                                     ├──uses──▶ src/share.ts     (settings <-> link text, saved presets)
                                     └──uses──▶ src/gpuTest.ts   (?test=1: CPU vs GPU check)
```

`main.ts` owns the state (settings, view, GPU textures) but doesn't know what any rule does: it asks the current **rule module** to make cells and run steps. `input.ts` and `ui.ts` never touch the GPU themselves: they change settings or call functions that `main.ts` hands them (**callbacks**). That keeps all the GPU work in one place.

What happens when the page opens:

1. The browser loads `index.html`, which contains one `<canvas>` and a `<script>` tag pointing at `src/main.ts`.
2. `main.ts` gets a WebGL2 context from the canvas and compiles the shaders.
3. It asks the current rule (Game of Life at start) for a random grid, made on the CPU, and uploads it to the GPU as a **texture**.
4. It starts a loop. Several times a second (10 for Life, 30 for Lenia) the GPU computes the next generation, and the result is drawn to the screen.

The CPU no longer touches individual cells after the start. That's why tiny cells (1 px, millions of cells) still run smoothly.

---

## 2. File map

| File | What it is | Python analogy |
|---|---|---|
| `package.json` | Project name, scripts (`dev`, `build`, `preview`) and dependencies | `requirements.txt` + `pyproject.toml` scripts |
| `package-lock.json` | Exact installed versions of every package (auto-generated, don't edit) | a pip lock file |
| `node_modules/` | Installed packages (git-ignored). The only runtime package is **lil-gui** (the control panel). | `.venv/` |
| `tsconfig.json` | TypeScript compiler settings (strictness, target JS version) | mypy config |
| `vite.config.ts` | Settings for Vite, the dev server and bundler | — |
| `index.html` | The page itself: a canvas and a script tag | — |
| `src/style.css` | Page styling: black background, full-window canvas, help card, Paused badge, Neural editor card, error and test boxes | — |
| `src/main.ts` | Entry point: app state, GPU setup, grid building, rule switching, paint/stamp, render loop, context loss | `if __name__ == '__main__':` |
| `src/gl.ts` | Reusable WebGL2 helpers (shaders, textures, framebuffers, passes) | a small utility library |
| `src/input.ts` | Mouse handling and the zoom/pan maths | an event-handler module |
| `src/ui.ts` | The lil-gui panel, keyboard shortcuts, help card, Paused badge | a small GUI module (like a Tkinter panel) |
| `src/look.ts` | The look: palette colours, building their lookup tables, the `Look` settings type, the trail fade maths | a small config + helper module |
| `src/rules/rule.ts` | The `Rule` interface every rule follows, plus the `Brush` type and `tip()` helper | an abstract base class / `Protocol` |
| `src/rules/life.ts` | Game of Life as a rule module | a plugin |
| `src/rules/lenia.ts` | Lenia as a rule module: settings, kernel texture, Orbium data, presets | a plugin |
| `src/rules/neural.ts` | The Neural rule: presets, putting the user's code into the shader, compiling with fallback | a plugin |
| `src/editor.ts` | The Neural rule editor card: weight boxes, code box, presets, error display | a small GUI module |
| `src/cpuNeural.ts` | Pure Neural step on the CPU (activation passed as a JS function), the reference | a plain module with pure functions |
| `src/cpuLife.ts` | Pure Game of Life logic on the CPU, the reference | a plain module with pure functions |
| `src/cpuLenia.ts` | Pure Lenia logic on the CPU (kernel, growth, step), the reference | a plain module with pure functions |
| `src/gpuTest.ts` | The CPU-vs-GPU check, run with `?test=1` | a test file |
| `src/shaders/fullscreen.vert` | Vertex shader: one triangle covering the whole target | — |
| `src/shaders/life.frag` | The Game of Life rule, run once per cell | the body of `step()` |
| `src/shaders/lenia.frag` | The Lenia rule, run once per cell | the body of `leniaStep()` |
| `src/shaders/neural.frag` | The Neural rule **template**: 3×3 filter, then the user's activation (pasted in at `//ACTIVATION`) | the body of `neuralStep()` |
| `src/shaders/display.frag` | Turns cells into screen colours (palette, trails, glow, cell size, gaps, zoom/pan, brush preview) | the old `draw()` |
| `src/shaders/trail.frag` | After each step, updates the fading trails (display only) | — |
| `src/shaders/blur.frag` | Blurs the brightness in one direction, for the glow (display only) | `scipy.ndimage.gaussian_filter1d` |
| `src/shaders/smooth.frag` | After each step, moves the smoothed picture part of the way towards the new cells (display only, against flicker) | an exponential moving average |
| `src/share.ts` | Settings to share-link text and back; saved presets in `localStorage` | `urllib.parse.urlencode` / `parse_qs` + a small JSON store |
| `src/shaders/copy.frag` | Copies one texture into another (resize, readback) | `resizeGrid()` |
| `src/shaders/paint.frag` | Sets cells along a brush stroke to alive, dead or random noise | — |
| `src/shaders/stamp.frag` | Places a small pattern (an Orbium) into the grid, rotated | — |
| `.github/workflows/deploy.yml` | Tells GitHub how to build and publish the site | a CI config |
| `dist/` | Build output from `npm run build` (git-ignored) | a built wheel |

---

## 3. Tooling: npm, Vite, TypeScript

- **npm** is the package manager that ships with Node.js, like pip. `npm install` reads `package.json` and fills `node_modules/`.
- **TypeScript** is JavaScript with type annotations, a bit like Python with type hints, except the types are actually checked. Browsers only run JavaScript, so the types are stripped before the code runs.
- **Vite** does two jobs:
  - `npm run dev` starts a local server that converts TypeScript on the fly and reloads the page when you save a file.
  - `npm run build` first runs `tsc` (the type checker; the build stops on type errors), then bundles everything into a few small files in `dist/`.

### `vite.config.ts`

It sets one thing: `base: './'`. This makes every link in the built site **relative** (`./assets/...` rather than `/assets/...`). It matters because GitHub Pages serves the site from a sub-folder (`/Neural-Cellular-Automata/`). Relative paths work there and when the files are opened from disk.

### `tsconfig.json`

The important settings:
- `"strict": true` turns on all of TypeScript's safety checks. For example, it won't let you use something that might be `null` without checking it first.
- `"noUnusedLocals"` / `"noUnusedParameters"` report leftover variables as errors.
- `"types": ["vite/client"]` lets TypeScript understand Vite-specific imports, such as importing a `.css` file or a shader file as a string with `?raw` (see section 7).

### Deployment: `.github/workflows/deploy.yml`

On every push to `main`, GitHub starts a fresh Linux machine. It installs Node, runs `npm ci` (a clean install from the lock file), runs `npm run build`, and publishes `dist/` to GitHub Pages.

---

## 4. `index.html` and `src/style.css`

`index.html` is tiny: a `<canvas id="canvas">` and a `<script type="module" src="/src/main.ts">`. `type="module"` means the script can use `import` / `export`, like Python modules.

`style.css`:
- removes the default page margin and scrollbars, and makes the background black;
- stretches the canvas to fill the window (`width: 100%; height: 100%`), with a crosshair cursor. `touch-action: none` lets a finger drag paint instead of scrolling;
- `[hidden] { display: none !important; }` makes the HTML `hidden` attribute always win, which is how `ui.ts` shows and hides the help card and badge;
- **UI scale:** every size of the panel, help card and badge is multiplied by a CSS variable `--ui-scale` (`calc(13px * var(--ui-scale))`). `ui.ts` sets it. lil-gui reads its own sizes from CSS variables (`--font-size`, `--widget-height`, `--width`, ...); the `body .lil-gui` rule sets bigger ones, and because it is more specific than lil-gui's own `.lil-gui` rule, ours wins;
- styles the **help card** (bottom left) and the **Paused badge** (top centre) in the same dark look as the lil-gui panel;
- styles the **Neural editor card** (`.editor-card`, top left, Stage 5): the same dark look, scrolls if it's taller than the window, the 3×3 weight boxes laid out with a CSS grid (`grid-template-columns: repeat(3, 1fr)`, three equal columns), a monospace code box, and a status line that turns green (`.ok`) or red (`.error`);
- defines `.error-box`, the red message box at the top for errors, so a failure shows a message on the page instead of a silent black screen;
- defines `.test-box` (green `.pass` / red `.fail`), the box that shows the `?test=1` result.

lil-gui brings its own CSS; we only override its size variables.

---

## 5. GPU concepts (new in Stage 2)

The CPU is a few very fast workers. The GPU is thousands of slower workers that all run **the same small program at the same time**, each on a different pixel. A cellular automaton fits this perfectly: every cell follows the same rule, and cells don't depend on each other within a step.

- **WebGL2**: the browser's API for talking to the GPU. You get it from a canvas with `canvas.getContext('webgl2')`, and the object you get back (`gl`) has hundreds of functions such as `gl.createTexture()` and `gl.drawArrays()`.
- **Texture**: an image stored in GPU memory. We use it as a 2D array with **one pixel per cell**, like a NumPy array living on the graphics card. Life uses an **R8** texture: one byte per pixel (only the red channel). The shader reads that byte as a number from 0.0 to 1.0, so we store alive as 255 (reads as 1.0) and dead as 0.
- **Shader**: a small program, written in **GLSL** (a C-like language), that runs on the GPU. There are two kinds:
  - a **vertex shader** decides *where* to draw (the corners of shapes);
  - a **fragment shader** decides *what value each pixel gets*. It runs once per pixel, in parallel. All our real logic is in fragment shaders.
- **Program**: a vertex shader plus a fragment shader, compiled and linked together. Shaders are compiled **at runtime by the graphics driver**, which is why compile errors only show up in the browser, not in `npm run build`.
- **Uniform**: an input to a shader that's the same for every pixel in one draw, set from TypeScript. For example `u_cellPx`, the cell size. It's like a function argument shared by all the parallel workers. By convention, our uniform names start with `u_`.
- **Sampler**: a uniform that refers to a texture the shader can read. Textures are passed in through numbered **texture units**: bind the texture to unit 0, then set the sampler uniform to `0`.
- **Framebuffer**: a render target. Normally drawing goes to the screen; with a framebuffer bound, it goes into textures instead. This is how a shader "writes the next state".
- **Pass**: one run of a program over a whole target, the screen or a framebuffer. One simulation step is one pass; drawing to the screen is another.
- **Ping-pong**: a shader can't read and write the same texture in one pass, so we keep two state buffers, `current` and `next`. Each step reads `current`, writes `next`, then they swap. It's the same trick as the two `Uint8Array`s in Stage 1.
- **Context loss**: the browser can take the GPU away (driver update, too many tabs). Every texture and program is then gone and must be rebuilt.

---

## 5b. Lenia concepts (new in Stage 4a)

Lenia is a smooth version of the Game of Life, invented by Bert Chan. Three ideas make it work:

- **Continuous values.** A cell isn't just on or off; it holds a number from 0 to 1, shown as brightness.
- **Convolution with a kernel.** Instead of counting 8 neighbours, each cell takes a **weighted average** of every cell within a radius R (13 by default). The table of weights is the **kernel**. Lenia's kernel is a **ring**: weight 0 at the centre and at the edge, highest halfway out. "Convolution" just means: for each cell, multiply the neighbours by the kernel weights and add them up. NumPy users know it as `scipy.signal.convolve2d`.
- **Growth function.** The average `u` decides what happens: if `u` is close to the **growth centre** μ (0.15), the cell grows; further away, it shrinks. The **growth width** σ (0.015) says how close is close enough. Each step moves the value a little (**time step** dt = 0.1) in that direction and keeps it between 0 and 1:

```
u     = sum(kernel × neighbours)                       # weighted average of the ring
g     = 2 · exp(-(u - μ)² / (2σ²)) - 1                 # +1 at u = μ, down to -1 far away
value = clamp(value + dt · g, 0, 1)
```

With the right μ and σ, blobs hold their shape and move: **Orbium** is the classic one, a 20×20 pattern that glides steadily. With these exact settings Lenia is very picky. A CPU experiment showed that random noise patches almost always fade, which is why Lenia's brush places ready-made Orbiums by default.

**Cost.** R = 13 means up to 27×27 = 729 neighbours per cell (the kernel is stored as a small texture, and zero weights are skipped). That's why Lenia uses a **fixed, smaller grid** (256 cells wide by default), stretched to fill the screen, instead of one cell per few pixels like Life.

**Float textures.** Life fits in one byte per cell (0 or 255), but Lenia needs fractions like 0.137. So Lenia's state is a **float texture** (RGBA32F: four 32-bit floats per pixel; we only use red). WebGL2 can always *read* float textures but needs the `EXT_color_buffer_float` extension to *write* them. `floatStateSpec()` in `gl.ts` tries 32-bit, falls back to 16-bit, and otherwise reports a clear error. Life keeps working either way.

## 5c. The rule system (new in Stage 4a)

Each rule is a **module** in `src/rules/` that fills in the `Rule` interface from `rules/rule.ts`. An `interface` in TypeScript is like a Python `Protocol`: a list of what an object must provide.

| Part of `Rule` | Life | Lenia | Neural |
|---|---|---|---|
| `stateSpec()` (texture format) | R8, one byte | RGBA32F (or 16F) | RGBA32F (or 16F) |
| `gridSize()` | follows the window: `floor(window / cellSize)` | fixed width setting; height matches the window's shape | same as Lenia (default 512 wide) |
| `fixedGrid` | `false` (regrids on window resize) | `true` (ignores resizes; the display stretches it) | `true` |
| `cellSize(gridWidth)` | the Cell size slider | `window width / grid width` | `window width / grid width` |
| `makeCells(w, h, random)` | 30% random alive, or empty | a few random patches, or empty | random values 0..1 (0/1 for the Game of Life preset), or empty |
| `step(gl, from, to)` | one pass of `life.frag` | one pass of `lenia.frag` with the kernel texture and μ, σ, dt | one pass of the compiled `neural.frag` with the 9 weights |
| `brush()` | solid | Orbium stamp or random noise (the Brush type setting) | solid |
| `showGaps` | yes | no | no |
| `defaults` | 10 steps/s, brush 3, Classic look | 30 steps/s, brush 16, Lenia palette + glow 0.6 | 60 steps/s, brush 6, the look of the preset loaded last (a getter) |
| `addControls(folder, host)` | Cell size slider | grid width, R, μ, σ, dt, Brush type, Load Orbium | grid width, Show/hide editor; also creates the editor card |
| `setActive(active)` (optional) | — | — | shows or hides the editor card |
| `getSettings()` | `cell` | `grid`, `R`, `mu`, `sigma`, `dt`, `lbrush` | `grid`, `w` (9 weights), `code`, `start`, `preset` |
| `setSettings(values)` | reads them back (from a link or saved preset), clamps numbers to the slider ranges, and returns notes about anything it skipped | same | same; `code` is compiled first and kept only if it compiles |

`main.ts` only ever calls these. Adding the Neural rule (Stage 5) worked exactly that way: `rules/neural.ts` plus its shader, and one entry in the `RULES` list in `main.ts`. The only interface additions were the optional `setActive` hook and the host's `setLook`. Stage 7 added `getSettings` / `setSettings` for share links: each rule turns its own settings into short text keys (a `Record<string, string>`, like a Python `dict[str, str]`) and reads them back. The helper `readNumber()` in `rule.ts` does the common part: parse a number, clamp it to a range, or note that it wasn't a number.

A rule's own controls can ask the app for three things through a **`RuleHost`**: `regrid()` (my grid size setting changed; rebuild, keeping the pattern), `loadCells(make)` (replace all cells, e.g. with a preset) and `setLook(look)` (change palette, trails and glow; used by Neural presets).

## 5d. The look: palettes, trails and glow (new in Stage 4b)

All three only change how cells are **drawn**. The rules never see them, so the simulation (and `?test=1`) is unaffected. They're set in the panel's **Look** folder, and each rule has its own default look (`defaults.look`): Life is plain white on black, Lenia uses the Lenia palette with a soft glow.

**Palettes as a lookup texture (LUT).** A palette is a colour gradient from value 0 (the background) to value 1 (fully alive). `look.ts` describes each one by a few colour stops, like `[0.5, '#d23200']`, and `buildPaletteLUT()` blends between them (like `numpy.interp` per colour channel) into 256 colours. These are uploaded as a 256×1 texture: a texture doesn't have to be a picture, it can just be a table the GPU reads very quickly. `display.frag` then reads texel `value × 255` to get the colour. All palettes are made once at startup.

**Trails need memory.** The display shader only sees the grid as it is *now*, so it can't know a cell was alive three steps ago. So there's an extra display-only **trail texture**, the same size as the grid. After every step, `trail.frag` computes

```
new trail = max(value now, old trail × fade)
```

so a cell that dies stays lit and fades out over the next steps. `fade` is chosen so the trail is down to 5% after *Trail length* steps (`trailFade()` in `look.ts`: `fade = 0.05 ** (1 / length)`). It's updated per **step**, not per frame, so the trail length is the same at any speed. The trail texture is ping-pong too (`trail` / `trailNext`). It's RGBA8: 8 bits are plenty for something only shown on screen, and any GPU can render into it. Because 8-bit values could round back to the same number forever, the shader also subtracts 1.5/255 each step, so every trail reaches zero.

**Glow is a blur added on top.** Bright cells should bleed light into their surroundings, like a neon sign. We blur the brightness (cells plus trails) and add it over the picture:
- **Separable blur.** A 2D Gaussian blur can be done as a horizontal 1D blur followed by a vertical one. For a radius of 8 that's 2 × 17 = 34 reads per cell instead of 17 × 17 = 289. `blur.frag` does one direction; `main.ts` runs it twice.
- **At grid size, not screen size.** The blur runs once per cell, which is much cheaper than per screen pixel (a 24 px Life cell covers 576 screen pixels).
- **LINEAR filtering.** The blurred texture is much smaller than the screen. Read with NEAREST it would look blocky, so this one texture uses LINEAR filtering: reading between texel centres blends the nearest four, giving a smooth halo. Cell states keep NEAREST, so cells stay sharp.
- **Mixing it in.** `display.frag` turns the blurred brightness into a glow amount with `1 - exp(-strength × blur × 4)`, which grows quickly and then levels off, and adds it with a **"screen" blend**, `1 - (1 - colour) × (1 - glow)`. That brightens the way overlapping light does and never goes past white. The glow also lights up the gaps between Life cells.

**Smoothing calms flicker (Stage 7).** Many Neural rules make cells flip between bright and dark on *every* step, which at 60 steps/s looks like strobing. Smoothing shows a running average instead of the raw cells. Each step, `smooth.frag` computes, per cell:

```
shown = mix(shown, cells, 1 - smoothing)    # = shown + (1 - smoothing) * (cells - shown)
```

This is an **exponential moving average** (EMA), like `pandas.Series.ewm`. A cell that flips every step averages to a steady middle value, while anything that stays put for a few steps shows at full strength. Measured on the CPU for Worms, smoothing 0.85 cuts the frame-to-frame change from 0.37 to 0.04 while keeping most of the contrast (a plain average of two steps did much worse).

The smoothed picture lives in two more ping-pong buffers, `shown` / `shownNext`, in the **rule's own state format** (R8 for Life, float for Lenia/Neural, so no precision is lost). The display, trails and glow all read `shown` instead of the cells. With smoothing 0, `shown` is an exact copy of the cells. Brush strokes are applied to both the cells and `shown`, so painting appears at once, even while paused. Like the rest of the look, it never feeds back into the simulation.

## 5e. The Neural rule and the live editor (new in Stage 5)

In the style of Emergent Garden's **neuralpatterns.io**. (For how to *use* it, with examples and GLSL tips, see `NEURAL_GUIDE.md`.) Each step, every cell does two things:

1. **Filter (a 3×3 convolution):** multiply the cell and its 8 neighbours by 9 **weights** and add them up into one number, `x`. It's the same idea as Lenia's kernel, but tiny, and the weights can be negative. In a neural network this would be one layer's weighted sum.
2. **Activation:** a function turns `x` into the cell's new value, for example `return abs(x);`. The result is kept between 0 and 1. NaN ("not a number", from e.g. `sqrt(-1.0)`) and infinity become 0, so a bad formula can't black out the screen for good.

Small changes to either give completely different worlds: worms, expanding waves, dividing cells, slime, twinkling stars. That's the fun of it, so both are editable live in the **rule editor** card (press `E`).

**Weights are uniforms.** The 9 weights go to the shader as an **array uniform** (`uniform float u_weights[9]`), set before every step. Editing a weight box takes effect on the very next step, with no recompile.

**The activation is code, so it's compiled.** You can't pass a *function* to a shader as a uniform; it has to be part of the shader's source. So `neural.frag` is a **template** with a `//ACTIVATION` placeholder line. `buildNeuralSource(code)` (in `rules/neural.ts`) swaps your code in, like Python's `template.replace('//ACTIVATION', code)`, and the result is compiled as a brand-new program. If that works, it replaces the running program. **If it fails, the old program keeps running** and the editor shows the error.

**Error line numbers in your code.** Compile errors normally give line numbers in the *whole* shader (e.g. line 27). The template therefore puts `#line 1` right before your code. That's a GLSL directive meaning "call the next line line 1", so an error on the second line of *your* code is reported as line 2. A second `#line` after your code switches back to the template's own numbering. `describeCompileError()` turns the driver's log (`ERROR: 0:2: 'foo' : undeclared identifier`) into `Line 2: 'foo' : undeclared identifier` plus that line of your code.

**When it recompiles:** half a second after you stop typing (a **debounce**: every keystroke restarts a 500 ms timer, and only the last one fires), or right away with Ctrl+Enter or the Apply button.

**GLSL gotchas the editor warns about:**
- `pow(x, 2.0)` is *undefined* for negative `x` in GLSL; write `x * x`;
- numbers need a decimal point: `1.0`, not `1` (GLSL won't mix int and float).

**Presets** set the weights, the activation code, the **Start** pattern and a matching look (palette, glow, smoothing), then restart the grid.

**Start pattern (Stage 7).** The editor's **Start** dropdown says how Randomize fills the grid: *Random values (0 to 1)* or *0 and 1 cells* (30% exactly 1). Game of Life-style rules test for exact whole numbers like `x == 3.0`, so they need the second; before Stage 7 only the Game of Life preset knew that, so typing its weights and formula by hand gave a rule that died at once. "Game of Life" is a neat one: centre weight 9, the others 1, so `x` = neighbours + 9 if alive, and the activation says alive if `x` is 3 (birth), 11 or 12 (survival). The test uses it to prove the Neural shader is right (see section 12).

**Risk:** an endless loop in your code (e.g. `while (true) {}`) can freeze the GPU. The browser then resets the WebGL context, and the app rebuilds everything (see Context loss), with a fresh random grid. Since `workingCode` only changes on a successful compile, the rebuild uses the last code that compiled.

---

## 6. `src/gl.ts`: WebGL2 helpers

Generic building blocks. Nothing in here knows about Game of Life, so later rules (Lenia, Neural) reuse it unchanged.

| Function / type | What it does |
|---|---|
| `GLError` | An error class for messages meant for the user (compile errors, no WebGL2). `main.ts` shows these on the page as they are. For compile errors it also carries the driver's raw `log`, which the Neural editor formats its own way. |
| `getWebGL2(canvas)` | Gets a WebGL2 context, with antialiasing etc. turned off; throws a readable error if the browser has none. |
| `formatCompileError(name, log, source)` | Turns the driver's terse compile log (`ERROR: 0:12: 'foo' : undeclared identifier`) into the message plus the offending source line, marked with `>`, and one line of context either side. |
| `class Program` | Compiles and links a vertex + fragment shader. `setInt`, `setFloat`, `setVec2`, `setFloatArray` set uniforms by name (locations are cached in a `Map`, like a Python dict). |
| `TextureSpec`, `r8Spec(gl)`, `rgba8Spec(gl)`, `r32fSpec(gl)` | Describe a texture's pixel format. R8 = 1 byte per pixel; RGBA8 = 4 bytes; R32F = one 32-bit float (used for Lenia's kernel). |
| `floatStateSpec(gl)` | Picks a float format the GPU can render into: RGBA32F, else RGBA16F, else throws a `GLError`. It switches on the needed extension. Uses the internal helper `canRenderTo()`, which tries a 1×1 framebuffer. |
| `createTexture(...)` | Makes a texture with **NEAREST** filtering (never blends neighbouring cells) and **REPEAT** wrapping. Sets `UNPACK_ALIGNMENT` to 1 because WebGL otherwise expects each uploaded row to be a multiple of 4 bytes. |
| `setLinearFiltering(gl, texture)` | Switches one texture to **LINEAR** filtering (blend the nearest four texels). Only used for the glow texture; states stay NEAREST. |
| `StateBuffer`, `createStateBuffer(...)` | A grid's full state: a **list** of textures of the same size plus one framebuffer that writes into all of them. Life uses a list of one; later rules can use several (planned for Stage 9). It checks the framebuffer is usable and throws a clear error if not. |
| `runPass(gl, program, target, inputs, setUniforms?)` | Runs `program` over every pixel of `target` (a `StateBuffer`, or `null` for the screen). `inputs` maps sampler names to textures, e.g. `{ u_state: current.textures[0] }`. |
| `readPixelsRGBA(gl, buffer)` | Reads an **RGBA8** buffer back to the CPU as bytes. RGBA/UNSIGNED_BYTE is the only readback format WebGL2 guarantees, so R8 states are copied into RGBA8 first. It's slow, so it's only used in tests. |

**How "every pixel" works:** `runPass` draws one triangle that's bigger than the target (see `fullscreen.vert`). The part outside is clipped away, so every pixel is covered exactly once, and the fragment shader runs once for each.

---

## 7. The shaders (`src/shaders/`)

Shaders live in their own files and are imported **as text**:

```ts
import lifeSource from './shaders/life.frag?raw';   // lifeSource is a string
```
The `?raw` suffix tells Vite "give me the file's contents as a string". That string is passed to `new Program(...)`, which compiles it on the GPU.

Every shader starts with `#version 300 es` (GLSL ES 3.00, the WebGL2 shader language). It must be the very first line. `precision highp float;` asks for full 32-bit floats.

### `fullscreen.vert`

It computes the triangle's 3 corners from `gl_VertexID` (0, 1, 2), so no vertex data needs to be uploaded. Every pass uses it.

### `life.frag`: the rule

It runs once per cell. `gl_FragCoord.xy` is the pixel being computed (e.g. `(5.5, 3.5)` for cell `(5, 3)`; `ivec2(...)` turns it into whole numbers).

```glsl
ivec2 wrapped = (pos + size) % size;              // wrap edges, like the CPU's (x - 1 + w) % w
return texelFetch(u_state, wrapped, 0).r > 0.5 ? 1 : 0;
```
`texelFetch` reads one exact pixel by integer coordinates. The loop adds up the 8 neighbours, and the last line applies the same rule as `cpuLife.ts`:
```glsl
bool nextAlive = neighbours == 3 || (alive && neighbours == 2);
```
GLSL looks like C: `int`, `float`, `bool`, `vec2` (2 floats), `ivec2` (2 ints), and every statement ends with `;`.

### `lenia.frag`: the Lenia rule

It runs once per cell, with the same maths as `leniaStep()` in `cpuLenia.ts`. A double loop over `-R..R` reads each kernel weight from `u_kernel` (skipping zeros), wraps the neighbour position, and adds up `weight × value`. Then it applies the growth function and clamps. Uniforms: `u_radius`, `u_mu`, `u_sigma`, `u_dt`. Loop bounds can be uniforms in GLSL ES 3.00, so changing the radius doesn't need a recompile, only a new kernel texture.

### `neural.frag`: the Neural rule (a template)

It runs once per cell. It adds up the 3×3 neighbourhood times `u_weights[(dy + 1) * 3 + (dx + 1)]` (row by row from the top-left; index 4 is the cell itself), with wrapping. Then it calls `activation(x)`, whose body is the user's code pasted in at the `//ACTIVATION` line, replaces NaN or infinity with 0 (`isnan`, `isinf`), and clamps to 0..1. This file never compiles as it is; only through `buildNeuralSource()`.

### `display.frag`: the look (and the view)

It runs once per **screen** pixel, not per cell. Each pixel:
1. flips y, because the GPU's `(0, 0)` is the **bottom**-left but our row 0 is the top;
2. works out its **grid position**: `px / u_cellPx + u_offset`. `u_cellPx` is the on-screen cell size with zoom included, and `u_offset` is the pan (which grid position sits at the top-left corner);
3. **wraps** that position with `mod(..., size)`, so the grid repeats forever and panning past an edge shows the other side;
4. checks whether the pixel is within half a gap (`u_gapPx`) of a cell edge (`fract()` gives the position inside the cell, like Python's `x % 1`). Gap pixels get the palette's background colour (black for Classic);
5. otherwise takes the larger of the cell's value and its **trail** (`u_trail`) and looks up its **colour in the palette** (`u_palette`, read with `texelFetch` at `value × 255`). With the Classic palette that's 0 = black, 1 = white, exactly as before;
6. **glow** (if `u_glow > 0`): reads the blurred brightness (`u_glowTex`) with `texture()`, which, unlike `texelFetch`, uses the texture's LINEAR filtering and takes 0..1 coordinates (`gridPos / size`). It adds the glow with a screen blend, on cells and gaps alike (see section 5d);
7. **brush preview:** cells within `u_brushRadius` of `u_brushCentre` are tinted blue, from dark blue (empty) to light blue (full). It uses the same distance test as `paint.frag`. For Lenia's creature brush, the circle shows the stamp's size instead.

**Zoom and pan are only here.** They change which cell each screen pixel shows, never the grid itself. Cells stay sharp at any zoom because each pixel reads exactly one cell with `texelFetch`; nothing gets blended or stretched.

### `trail.frag`: fading trails

It runs once per cell after every step: `max(value now, old trail × u_fade − 1.5/255)`, clamped at 0. With `u_fade = 0` (Trail length 0) the trail is just a copy of the current values, so nothing extra shows. Only `display.frag` and `blur.frag` read the result.

### `blur.frag`: one direction of the glow blur

It runs once per cell and averages the cells along one line (`u_dir` = (1, 0) for horizontal, (0, 1) for vertical), out to 2 × `u_sigma` cells, weighted by a Gaussian bell curve `exp(-i² / 2σ²)`. Dividing by the total weight means an evenly lit area keeps its brightness. Each cell's brightness is `max(u_a, u_b)`: in the first pass that's the state and the trail; in the second pass both are the first pass's result. It wraps at the edges like the rules.

### `smooth.frag`: the smoothed picture

Runs once per cell after every step: `mix(shown, state, u_amount)` with `u_amount = 1 − Smoothing`. `mix(a, b, t)` is GLSL's `a + t × (b − a)`. With `u_amount = 1` (Smoothing 0) it is a plain copy. See section 5d.

### `paint.frag`: the brush

It runs once per cell, like `life.frag`, and writes a copy of the state in which every cell close enough to the brush stroke is set to `u_value` (1 = draw, 0 = erase). The stroke is a **line segment** from the previous mouse position (`u_from`) to the current one (`u_to`). A fast mouse jumps several cells between events, so painting along the line instead of at single points keeps the stroke solid.

The distance is "shortest way round" the wrapped grid (`d -= size * floor(d / size + 0.5)`), so a brush at the right edge also paints the left edge, just as you see it on screen.

Brush size is a diameter in cells: size 1 paints one cell, size 3 a 3×3 block, and larger sizes paint a disc.

**Noise mode** (`u_noise`, Lenia's "Random noise" brush): instead of 1, each painted cell gets a random value. GLSL has no `Math.random()`, so `random01()` makes one from the cell position and a seed with an integer **hash** (pcg3d), which scrambles the bits so neighbouring cells get unrelated numbers. The seed (`u_seed`) changes every stroke.

### `stamp.frag`: placing a creature

It places a small square pattern, the 20×20 Orbium uploaded as a texture (`u_pattern`), centred on `u_centre`, turned by `u_turns` quarter turns (0–3). Cells inside the square get the pattern's value, including its zeros, which clears whatever was there; everything else is copied. It uses the same wrap-around distance trick as `paint.frag`, so stamps work across the edges.

### `copy.frag`

It copies a texture pixel by pixel, top-left anchored, filling anything outside the source with 0 (dead). It's used for:
- **resizing**: the GPU version of `resizeGrid()` (crop or pad, no reset);
- **readback in the test**: copying the R8 (Life) or float (Lenia) state into an RGBA8 texture.

It copies all four channels, so it works for any state format.

---

## 8. `src/main.ts`: setup and the loop

### App state

```ts
const RULES: Rule[] = [lifeRule, leniaRule, neuralRule];
let rule: Rule = lifeRule;
const settings: Settings = { ruleId, paused, stepsPerSecond, brushSize, look };
const view: View = { zoom: 1, offsetX: 0, offsetY: 0 };
const stats: Stats = { generation: 0 };
let brushCell: [number, number] | null = null;
let needsDraw = true;
```
- `RULES` lists every rule (in dropdown order: Life, Lenia, Neural); `rule` is the one running.
- `settings` is edited directly by the control panel; the loop reads it every frame. (Objects are passed by reference in TypeScript, as in Python, so `ui.ts` and `main.ts` see the same object.) Rule-specific settings, like Life's cell size or Lenia's μ, live in the rule modules. `settings.look` holds the Look folder's palette, trail length, glow strength, glow size and smoothing.
- `view` is the zoom and pan, shared with `input.ts`.
- `stats.generation` counts steps since the last Clear/Randomize/preset; the panel shows it.
- `brushCell` is where to draw the brush preview, or `null` when the mouse isn't over the canvas.
- `needsDraw` says "redraw on the next frame even though no step happened", for example after painting, zooming or moving the mouse while paused.

The only URL option is `?test=1`. Settings in a share link go after `#` instead (see "Share links, presets and screenshots" below).

### GPU resources

`initGL()` gets the context, compiles the seven shared programs (`displayProgram`, `copyProgram`, `paintProgram`, `stampProgram`, `trailProgram`, `blurProgram`, `smoothProgram`), uploads one palette lookup texture per palette (`paletteTextures`), and calls every rule's `init()`, so each compiles its own shader. `current` and `next` are the two ping-pong `StateBuffer`s. `patternTextures` caches stamp patterns uploaded as textures.

The display-only buffers, all the same size as the grid: `shown` / `shownNext` (the smoothed picture, in the rule's own format), and, in RGBA8, `trail` / `trailNext` (ping-pong for the trails), `glowTmp` (after the horizontal blur) and `glow` (after both, with LINEAR filtering).

### Building the grid

| Function | When | What |
|---|---|---|
| `freshGrid()` | startup, rule switch | new grid at the rule's wanted size, filled with the rule's random cells |
| `regrid()` | window resize (Life only), Cell size / Grid width change | new size, **keeping the cells**: copies the old grid in with `copy.frag` (crop/pad) |
| `loadCells(make)` | Randomize, Clear, presets | same size, every cell replaced by `make(width, height)`; generation back to 0 |
| `matchNext()` | after any of those | makes `next` the same size and format as `current` |
| `resetLookBuffers()` | after any of those | recreates the display-only buffers at the grid's size: `shown` starts as a copy of the cells, trails start empty |
| `wantedGridSize()` | | the rule's `gridSize()`, capped at the GPU's `MAX_TEXTURE_SIZE` |
| `resizeCanvas()` | startup, window resize | canvas backing store = window size × `devicePixelRatio` |

`onWindowResize()` always resizes the canvas, but only calls `regrid()` if the rule's grid follows the window (`!rule.fixedGrid`). Lenia's grid stays put and the display simply stretches it.

### Switching rules

`switchRule(id)` first checks that the GPU can run the new rule (`stateSpec()` throws if, say, float textures aren't supported) and shows the error otherwise. Then it sets the rule, applies its default speed, brush size and look (copied into the existing `settings.look` object with `Object.assign`, because the panel's controls are bound to that object), resets the view and calls `freshGrid()`. It returns `true`/`false` so the panel can undo the dropdown choice on failure.

### The GPU actions

Each one is a single pass followed by a ping-pong swap:

```ts
// simulateStep(): ask the rule to compute the next generation
rule.step(gl, current, next);
[current, next] = [next, current];
```
- After each step, `updateShown()` runs `smooth.frag` (cells + old `shown` → new `shown`), then `updateTrails()` runs `trail.frag` (`shown` + old trail → new trail). Each swaps its pair of buffers.
- `brushPass(program, extraInputs, setUniforms)` runs a brush shader on the cells and then the same pass on `shown`, so strokes show at once even with smoothing on. That's why random values (the noise seed, the stamp's rotation) are picked **once, before** the passes: both must get the same values.
- `paint(from, to, alive)` looks at `rule.brush()`. **Solid or noise:** a `brushPass` of `paintProgram` with the stroke ends, the radius, 1 or 0, the noise flag and a random seed. **Stamp** (and not erasing): hands over to `stampAlong()`. **Erasing** also runs `paintProgram` on the trail texture with value 0; otherwise erased cells would still show their trail until steps make it fade (and not at all while paused).
- `stampAlong(from, to, pattern)` places a pattern on mouse-down. While dragging, it places another only after the mouse has moved 1.2 pattern-widths from the last one, so creatures don't pile up. Each stamp gets a random rotation.
- `patternTexture(pattern)` uploads a pattern (a list of rows) as an R32F texture on first use and caches it in a `Map`.

### `draw()`

If glow is on, it first calls `updateGlow()`: two passes of `blur.frag` (horizontal into `glowTmp`, then vertical into `glow`). The glow is computed at draw time, not per step, so painting while paused glows straight away.

Then it runs `displayProgram` with the screen as the target. Its texture inputs are the smoothed picture (`shown`), the trail, the current palette's lookup texture and the glow; `u_glow` is the glow strength (0 = off). It also passes, in device pixels:
- the on-screen cell size, `rule.cellSize(grid width) × zoom`;
- the gap: only if the rule shows gaps, 1/12 of a cell (2 px at 24 px), growing with zoom; none under 6 px;
- the pan offset and the canvas height;
- the brush preview position and radius: the stamp's half-size for stamp brushes, else half the brush size; 0 hides it.

### Wiring input and the panel

At the bottom, `main.ts` calls `setupInput(canvas, view, {...})` and `createUI(settings, view, stats, RULES, ruleHost, {...})`. The `{...}` objects are the callbacks: small functions such as `paint: (from, to, alive) => ...` that the other modules call when something happens. `ruleHost` is what rule controls may call (`regrid`, `loadCells`, and `setLook`, which Neural presets use to bring their own colours). The panel can also ask for `currentHash()`, `loadHash(hash)` and `screenshot()`. `createUI` returns `{ refresh }`, which `main.ts` calls after a link is applied, so the panel shows the new settings. Every GPU action goes through `safely()`, which shows any error on the page instead of failing silently.

### Share links, presets and screenshots

- `currentSnapshot()` collects everything a link carries: the rule, speed, brush size, look, and `rule.getSettings()`. Not the cells: a link would get far too long (a 512-wide grid is 150,000+ numbers).
- `applySnapshot(s)` does it the other way round, in a careful order: the rule's own settings first (they may change the grid size), then `switchRule()` (fresh random grid, the rule's defaults), then speed, brush and look on top. It returns notes about skipped values.
- `loadHash(hash)` decodes link text with `share.ts` and applies it. It's used three ways: at startup (a link someone opened), on the window's **`hashchange`** event (pasting a different link into the same tab changes only the part after `#`, which doesn't reload the page), and by the panel's **Load selected** (a saved preset stores the same text as a link).
- `screenshot()` hides the brush preview, draws, and calls `canvas.toBlob()` straight away. A WebGL canvas only guarantees its picture until the browser shows it, so draw and copy must happen in the same go. The PNG is downloaded by clicking a temporary `<a download>` link, named like `neural-2026-12-17_23-15-02.png` (local time).

### CSS pixels vs device pixels

A canvas has **two** sizes:
- its **CSS size**: how big it looks on the page (set by `style.css` to fill the window);
- its **backing store**: how many real pixels it contains (`canvas.width` / `canvas.height`).

On a high-DPI screen (for example a laptop at 150% scaling) one CSS pixel is 1.5 real pixels; `window.devicePixelRatio` is `1.5`. The backing store is `CSS size × devicePixelRatio`, so the image is drawn at full resolution. The grid size comes from CSS pixels, so cells look the same size on any screen. The display shader receives sizes in device pixels (`CELL_SIZE * dpr`).

### The loop: `requestAnimationFrame` with a fixed step rate

`requestAnimationFrame(frame)` asks the browser to call `frame()` before the next screen refresh, usually 60 times per second. It pauses automatically when the tab is hidden.

The simulation runs at its **own** speed (the Speed slider: 10 steps per second for Life, 30 for Lenia), whatever the monitor's refresh rate. The loop adds up elapsed time and takes a step every time `1000 / settings.stepsPerSecond` ms has built up, at most 5 per frame, so it doesn't run hundreds of steps at once after the tab was in the background. While paused, the time collected is thrown away. It redraws when a step happened or `needsDraw` is set.

### Context loss

```ts
canvas.addEventListener('webglcontextlost', (event) => { event.preventDefault(); ... });
canvas.addEventListener('webglcontextrestored', () => start());
```
`addEventListener` registers a callback, like connecting a signal in Qt. `preventDefault()` tells the browser "we'd like the context back". On restore, `start()` rebuilds the programs (every rule's too) and textures. The old cells can't be recovered, so the grid restarts from a random pattern of the current rule.

### Errors

Everything that can fail (no WebGL2, a shader compile error, an unusable texture format) throws a `GLError`. `start()` catches it and `showMessage()` shows it in the red box and in the console (F12 → Console). A shader typo therefore gives you the error and the offending line on the page, not a black screen.

---

## 9. `src/input.ts`: the mouse

### Two kinds of coordinates

- **Screen:** CSS pixels from the top-left of the window (`event.clientX`, `event.clientY`).
- **Grid:** position in cells, as a float. `(5.5, 3.5)` is the centre of cell `(5, 3)`. It isn't wrapped, so after panning it can be negative or bigger than the grid; the shaders wrap it.

```ts
export function screenToGrid(view, cellSize, x, y) {
  const s = cellSize * view.zoom;            // on-screen cell size
  return [x / s + view.offsetX, y / s + view.offsetY];
}
```
This is the same formula `display.frag` uses, so the cell you click is exactly the cell you see under the cursor.

### Zoom toward the cursor

`zoomAt()` remembers which grid point is under the mouse, changes the zoom, then moves the offset so that the same grid point is under the mouse again. That's why the wheel zooms into the spot you point at instead of into the corner. Zoom is limited to 1×–32×.

`wrapView()` keeps the offset between 0 and the grid size. Because the grid wraps, this changes nothing on screen; it just stops the numbers growing forever.

### Events

`setupInput()` registers **event listeners**: functions the browser calls when something happens, like connecting a callback to a button in Tkinter.

- **`pointerdown`**: which button? `0` = left (paint), `2` = right (erase), `1` = middle (pan). Paints one dot straight away, then calls `setPointerCapture` so the drag keeps working even if the mouse leaves the canvas.
- **`pointermove`**: while painting, it paints a stroke from the last cell to the new one, only when the cell actually changed. While panning, it shifts the offset by the mouse movement divided by the cell size. Otherwise it just moves the brush preview.
- **`pointerup` / `pointercancel`**: end the drag.
- **`pointerleave`**: hide the brush preview.
- **`wheel`**: zoom by `exp(-deltaY × 0.0015)`, about 1.16× per wheel notch, smooth on touchpads too. `preventDefault()` stops the page from scrolling; it only works because the listener is registered with `{ passive: false }`.
- **`contextmenu`** and middle-button **`mousedown`**: `preventDefault()` turns off the right-click menu and the browser's middle-click auto-scroll, since those buttons are ours now.

"Pointer" events cover mouse, pen and touch in one API, so a finger drag paints too.

---

## 10. `src/ui.ts`: panel, keys and help

### lil-gui in one paragraph

lil-gui builds a panel from a plain object. `gui.add(settings, 'stepsPerSecond', 1, 120, 1)` makes a slider from 1 to 120 that reads and writes `settings.stepsPerSecond` directly. If the property is a **function**, `add` makes a button that calls it. If you pass a list or a `{label: value}` object instead of min/max, it makes a **dropdown** (used for Rule, Grid width and Brush type). `.name('...')` sets the label, `.onChange(fn)` runs `fn` after a change, `.listen()` keeps the display in sync when the value changes elsewhere, and `.disable()` makes it read-only. `gui.addFolder('Grid')` groups controls under a collapsible heading.

### The panel

| Folder | Controls |
|---|---|
| (top) | **Rule** dropdown: Game of Life / Lenia / Neural |
| Simulation | Pause/Resume `[Space]`, Step once `[N]` (only enabled while paused), Speed, Generation (read-only) |
| Grid | Randomize `[R]`, Clear `[C]` |
| Game of Life settings | Cell size (rebuilds the grid but keeps the pattern) |
| Lenia settings | Grid width, Kernel radius, Growth centre (μ), Growth width (σ), Time step (dt), Brush type, Load Orbium |
| Neural settings | Grid width, Show / hide editor `[E]` (the editor itself is a separate card, see section 10b) |
| Brush | Size (cells) |
| Look | Palette `[P]`, Trail length (steps), Glow strength, Glow size (cells), Smoothing. Reset to the rule's own look when you switch rules. |
| Presets & sharing | Name, Save current settings, My presets, Load selected, Delete selected, Copy share link, Screenshot `[S]` |
| View | Zoom, Reset view `[0]`, Text size |
| — | Show / hide help `[H]` |

**One folder per rule.** `createUI` makes a folder for every rule and lets the rule fill it (`rule.addControls(folder, ruleHost)`). `applyRule()` shows only the active rule's folder (`folder.show(bool)`), tells every rule whether it's active (`rule.setActive?.(bool)`; the `?.` means "only if the rule has this method", so Neural can show or hide its editor card), puts that rule's name, description and left-drag text into the help card, and refreshes every control's display (`updateDisplay()`), because switching rules changes the speed, brush size and look.

**The Look controls** use `.listen()`, so they follow changes made elsewhere (a rule switch, a Neural preset), and call `actions.redraw()` on change, so a new palette or glow shows immediately, even while paused. The `P` key (`buttons.nextPalette`) steps to the next palette in the list and updates the dropdown.

**The Rule dropdown** calls `actions.setRule(id)`. If that fails (the GPU can't run the rule), it puts the dropdown back to the previous rule.

**Presets & sharing.** *Save current settings* stores `actions.currentHash()` under the typed name with `savePreset()` (same name = replace). *My presets* is a dropdown whose options change, so `updatePresetList()` rebuilds them with lil-gui's `.options()` (which returns a new controller; we keep the newest). *Copy share link* puts the page address plus `#` plus the settings on the clipboard with `navigator.clipboard.writeText()`; if the browser refuses (some do on plain `http`), a `prompt()` box shows the link to copy by hand. The ranges of Speed, Brush size and the Look sliders come from `SPEED_RANGE`, `BRUSH_RANGE` and `LOOK_RANGES`, the same numbers a link is clamped to.

**Toasts.** `showToast(text, ms)` shows a short message at the bottom of the screen ("Link copied", "Saved preset", a list of skipped link values) that disappears by itself. `main.ts` uses it too.

Every control has a **tooltip** (shown when you hover it), set with the small `tip()` helper through the HTML `title` attribute. Shortcut keys are written in the button labels.

**The Zoom slider** uses a `get`/`set` pair (TypeScript's version of a Python `@property` with a setter). Reading `zoomProxy.zoom` returns `view.zoom`, so the slider follows wheel zooming; setting it calls `actions.setZoom()`, which zooms around the centre of the screen.

**Pause** flips `settings.paused` and then `refreshPaused()` updates everything that shows it: the button label (`❚❚ Pause` / `▶ Resume`), whether Step once is enabled, and the **Paused badge** at the top of the screen.

### UI size

`applyUiScale()` sets `--ui-scale` (see `style.css`). It starts from the window size, so bigger or higher-resolution screens get a bigger UI: about 1.2× in a 1080p window, about 2.4× on a 4K screen at 100% Windows scaling, never below 1×. The **Text size** slider multiplies that. Its value is saved in `localStorage`, and the scale is recomputed when the window is resized.

### Help card

A small HTML card (bottom left) that explains the current rule (its title, description and what left-drag does change with the rule), the mouse and keys, plus one tip (which also points to the Look folder). It's created with `innerHTML` (a string of HTML). The × button or `H` hides it, and the choice is remembered in **`localStorage`** (a small key-value store the browser keeps per site, like a tiny persistent dict), so it stays hidden on the next visit.

### Keyboard shortcuts

One `keydown` listener on the window looks up the key in a dict of handlers: Space, N, R, C, 0, P, S, H. It ignores keys while Ctrl/Alt/Cmd is held (browser shortcuts), while you're typing a number into a panel field, and while a dropdown has focus. It also removes focus from any panel button first; otherwise Space would press the focused button as well and pause twice.

---

## 10b. `src/editor.ts`: the Neural rule editor card

A plain HTML card (top left), built by `createEditor(opts)` with `innerHTML` like the help card. `rules/neural.ts` calls it once, from `addControls`, and gets back `setActive`, `toggle` and `refresh`. It knows nothing about WebGL. It edits a shared **`state`** object (`weights` and `code`) and calls functions that `rules/neural.ts` hands it (`compile`, `loadPreset`, `randomizeWeights`, `randomizeGrid`). It's the same callback style as `ui.ts`, and it keeps all GPU work in the rule module.

| Part | What it does |
|---|---|
| Preset dropdown | Loads a preset (weights, code, look) and restarts the grid. |
| 3×3 weight boxes | `<input type="number">`. On every edit, a valid number goes straight into `state.weights[i]`; half-typed values like `-` are ignored. The centre box (the cell itself) has a blue border. |
| Randomize weights + Symmetric | New random weights from −1 to 1. Symmetric: all corners equal, all edges equal (like every preset), which gives more regular patterns. |
| Code box | A `<textarea>` between the fixed lines `float activation(float x) {` and `}`. Typing starts the 500 ms debounce timer; Ctrl+Enter compiles at once; Tab inserts two spaces instead of leaving the box. |
| Status line | Green "✓ Compiled", grey "Typing…", or red: the error with your line number, plus "Still running the last version that worked." |
| Start | How Randomize fills the grid: random values 0..1, or 0 and 1 cells (for Game of Life-style rules). |
| Apply, Randomize grid | Compile now / restart the grid (same as `R`). |
| × and the `E` key | Hide or show the card; the choice is remembered in `localStorage`. |

**Visibility:** the card shows only while Neural is the active rule (`setActive(true)`) and the user hasn't closed it. Its own `keydown` listener handles `E` (only while Neural is active), with the same guards as `ui.ts`: not while typing in a box, not with Ctrl/Alt/Cmd.

`refresh()` copies `state` back into the inputs after a preset or randomize, and recompiles so the status line is current.

---

## 10c. `src/share.ts`: share links and saved presets

A share link looks like this (the part after `#` is the settings):

```
https://.../#rule=neural&speed=60&palette=Neon&smooth=0.85&w=0.68%2C-0.9%2C...&code=return%20abs(x)%3B
```

- **Why after `#`?** The part after `#` (the **hash**, or fragment) never goes to a server, and changing it doesn't reload the page. Our site is static, so everything happens in the browser anyway.
- **`URLSearchParams`** is the browser's built-in `key=value&key=value` reader/writer, like Python's `urllib.parse.urlencode` / `parse_qs`. It escapes characters that mean something in a URL (`&`, `#`, `=`, `%`, line breaks), so activation code survives. It writes spaces as `+`; `encodeSnapshot` changes that to `%20`, which every program reads the same way.
- **`Snapshot`**: `{ rule, stepsPerSecond, brushSize, look, ruleSettings }`. `encodeSnapshot(s)` writes the general keys (`rule`, `speed`, `brush`, `palette`, `trail`, `glow`, `glowSize`, `smooth`) and then the rule's own keys.
- **`decodeSnapshot(hash, knownRules, defaultsFor)`** reads it back. It starts from the rule's defaults, so a link may leave keys out. Numbers are clamped to the slider ranges, unknown palettes and non-numbers are skipped, and each skip becomes a short note (shown in a toast). It returns `null` when the text holds no settings at all (an ordinary page load).
- **Saved presets**: `loadSavedPresets()`, `savePreset(name, hash)`, `deletePreset(name)`. They live in `localStorage` under `nca.presets` as JSON: a list of `{ name, hash }`. Storing the same text as a link means one loader serves both.
- **Safety note:** a Neural link carries GLSL code, which runs on the GPU of whoever opens it. The browser keeps shader code sandboxed (it can't read files or other pages), but a nasty loop could freeze the tab, after which the app rebuilds. The Copy share link tooltip mentions this.

---

## 11. `src/cpuLife.ts`: the CPU reference

Unchanged since Stage 1. It's **pure**: no canvas, no DOM, no global state. The app uses only `createGrid` and `randomize` (to make the random starting grid); `gpuTest.ts` uses `step` as the reference.

### How the grid is stored

```ts
export interface LifeGrid {
  width: number;
  height: number;
  cells: Uint8Array;
}
```

- An `interface` describes the shape of an object, like a Python `TypedDict` or a dataclass without methods.
- `Uint8Array` is a fixed-size array of bytes (0–255), very much like `np.zeros(n, dtype=np.uint8)`.
- The 2D grid is stored **flat**, row after row. Cell `(x, y)` is at index `y * width + x`. Textures use the same layout: the first row uploaded becomes texture row 0.

```
width = 4
row 0: idx 0  1  2  3
row 1: idx 4  5  6  7      cell (x=2, y=1) → 1*4 + 2 = 6
row 2: idx 8  9 10 11
```

### The functions

| Function | What it does |
|---|---|
| `createGrid(w, h)` | Returns a new all-dead grid. |
| `randomize(grid, density = 0.3, random = Math.random)` | Each cell becomes alive with a 30% chance. `random` can be swapped for a seeded generator, which the test does. |
| `step(current, next)` | Computes one generation: reads `current` and writes into `next`. |
| `resizeGrid(old, w, h)` | Returns a resized copy (crop/pad, anchored top-left). The app now does this on the GPU with `copy.frag`, but it stays as reference. |

### Inside `step()`

For each cell it counts the 8 neighbours, then applies the rules: a **live** cell with **2 or 3** neighbours survives; a **dead** cell with exactly **3** is born; everything else dies.

```ts
dst[row + x] = neighbours === 3 || (alive && neighbours === 2) ? 1 : 0;
```
(`===` is "strictly equal". `cond ? a : b` is Python's `a if cond else b`.)

**Wrapping edges** use modulo: `(x - 1 + w) % w`. The `+ w` is needed because JavaScript's `%` can return negative numbers (`-1 % 5` is `-1` in JS, but `4` in Python).

**Why two grids?** If `step()` updated cells in place, later cells would see a mix of old and new neighbours. It reads only from `current` and writes only to `next`, and the caller swaps them. The GPU version does exactly the same with textures.

---

## 11b. `src/cpuLenia.ts`: the Lenia reference

Pure functions, like `cpuLife.ts`. They also build the real kernel the GPU uses, so CPU and GPU share one definition.

| Function | What it does |
|---|---|
| `kernelCore(r)` | The ring's shape for a distance `r` from 0 (centre) to 1 (edge): `exp(4 - 1/(r(1-r)))`, a smooth bump that is 0 at both ends and 1 at `r = 0.5`. |
| `buildKernel(radius)` | A (2R+1)×(2R+1) `Float32Array` of weights (`kernelCore(distance / R)`), **normalised** so they add up to 1, which makes the convolution a weighted average. |
| `growth(u, mu, sigma)` | `2·exp(-(u-μ)²/(2σ²)) - 1`: +1 at `u = μ`, down to -1 far away. |
| `leniaStep(current, next, w, h, kernel, params)` | One step for every cell: the convolution (with wrapping), growth, `clamp(value + dt·g, 0, 1)`. One float per cell, row by row. |

`LeniaParams` is `{ radius, mu, sigma, dt }`.

## 11c. `src/cpuNeural.ts`: the Neural reference

One pure function, `neuralStep(current, next, width, height, weights, activation)`: for every cell, the 3×3 weighted sum (wrapping), then `clamp(activation(x), 0, 1)` with NaN/infinity → 0, exactly like `neural.frag`. The activation is a **JavaScript function** (`(x) => ...`), because the user's GLSL can't run on the CPU. So the test passes JS versions of a couple of preset formulas.

---

## 12. `src/gpuTest.ts`: the CPU-vs-GPU check

Open the app with `?test=1` (for example `http://localhost:5173/?test=1`). `runGpuTest()` creates its **own hidden canvas and WebGL context** (so the running app isn't affected) and runs one check per rule:

- **`testLife`:** a 64×48 grid from a **seeded** random generator (`seededRandom`, the mulberry32 algorithm; same seed, same grid every time, like `random.seed()`). It checks the upload (step 0), then for 100 steps runs `step()` on the CPU and `life.frag` on the GPU and compares every cell. They must match **exactly**.
- **`testLenia`:** a 48×40 grid with a 24×24 seeded random patch, radius 5. It checks that a float format is available, then runs 10 steps of `leniaStep()` and `lenia.frag` and compares. The values are decimals, so they must match **within 0.006**: the readback is 8-bit (steps of 1/255 ≈ 0.004), because RGBA/UNSIGNED_BYTE is the only guaranteed readback format. The message reports the largest difference seen (normally 0.002, which is just the rounding) and whether 32- or 16-bit floats were used.

- **`testNeural`:** two presets on a 48×40 grid, through `neural.frag` (with the preset's GLSL, via `buildNeuralSource`) and `neuralStep()` (with the same formula in JS):
  - **Game of Life** from a 0/1 grid, 50 steps: must match `neuralStep` **and the real Game of Life (`cpuLife.ts`) exactly**. This proves the weight order, the convolution and the wrapping are right;
  - **Worms** from random values, 10 steps: within 0.006.

`readValues()` does the readback for all of them: copy into an RGBA8 buffer with `copy.frag`, `readPixelsRGBA`, keep the red channel as 0..1.

- **`testShare`** (no GPU): every rule's settings, plus a Neural activation full of URL-special characters (`& # = + %`, spaces, line breaks, accents), go settings → link text → settings and must come back identical.

`main.ts` shows the combined result (one line per check) in a green or red box. `finally` blocks (same as Python's) free all GPU memory and the test context, even when a check returns early.

---

## 13. TypeScript ↔ Python quick reference

| TypeScript | Python |
|---|---|
| `const x = 5;` | `x = 5` (and never reassigned) |
| `let x = 5;` | `x = 5` (may be reassigned) |
| `function f(a: number): void {}` | `def f(a: int) -> None:` |
| `(a, b) => a + b` | `lambda a, b: a + b` |
| `a === b` / `a !== b` | `a == b` / `a != b` |
| `cond ? a : b` | `a if cond else b` |
| `x ?? y` | `x if x is not None else y` |
| `obj?.method()` | `obj.method() if obj is not None else None` |
| `for (let i = 0; i < n; i++)` | `for i in range(n):` |
| `const { width, cells } = grid;` | `width, cells = grid.width, grid.cells` |
| `[a, b] = [b, a];` | `a, b = b, a` |
| `` `step ${n}` `` | `f"step {n}"` |
| `import { step } from './cpuLife';` | `from cpuLife import step` |
| `export function ...` | (anything public in a module) |
| `class A { private x = 1; }` | `class A: _x = 1` (but enforced) |
| `Record<string, T>` | `dict[str, T]` |
| `try { } catch (e) { } finally { }` | `try: / except Exception as e: / finally:` |
| `null` / `undefined` | `None` |

---

## 14. Glossary

- **DOM**: the browser's object model of the page (elements like `<canvas>`, `<div>`). `document.getElementById` reaches into it.
- **devicePixelRatio**: real screen pixels per CSS pixel.
- **Torus / wrapping edges**: the grid's opposite edges are connected, like the screen in Asteroids.
- **Ping-pong**: keeping two buffers, reading one and writing the other, then swapping them.
- **WebGL2 / GLSL**: the browser's GPU API / the language shaders are written in.
- **Texture / texel**: an image in GPU memory / one pixel of it (for us, one cell).
- **Shader (vertex / fragment)**: a GPU program deciding where to draw / what each pixel gets.
- **Uniform**: a shader input set from TypeScript, the same for every pixel in one draw.
- **Framebuffer**: a render target that sends drawing into textures instead of the screen.
- **Pass**: one run of a shader program over a whole target.
- **NEAREST filtering**: reading a texture never blends neighbouring pixels.
- **Readback**: copying data from the GPU back to the CPU (`readPixels`). Slow, so only used for tests and checks.
- **Context loss**: the browser dropping the GPU connection; everything on the GPU must be rebuilt.
- **Callback**: a function you hand to other code so it can call you back later, e.g. `paint: (from, to, alive) => ...` passed to `setupInput`.
- **Event listener**: a callback the browser calls when something happens (`pointerdown`, `wheel`, `keydown`, `resize`).
- **Pointer capture**: asking the browser to keep sending one pointer's events to an element during a drag, even outside it.
- **View (zoom/pan)**: what part of the grid is on screen and how big. View-only: it never changes the cells.
- **localStorage**: a small key-value store the browser keeps per site; survives page reloads.
- **Rule**: one cellular automaton (Game of Life, Lenia). Each lives in its own module in `src/rules/`.
- **Convolution**: for each cell, multiply its neighbours by a table of weights and add them up (`scipy.signal.convolve2d`).
- **Kernel**: that table of weights. Lenia's is a smooth ring that adds up to 1.
- **Growth function**: Lenia's rule for turning the neighbourhood average into "grow" (+) or "shrink" (−).
- **Float texture**: a texture storing real numbers (RGBA32F / RGBA16F) instead of bytes. Writing to one needs `EXT_color_buffer_float`.
- **Hash (in shaders)**: a function that scrambles numbers into random-looking ones; GPUs have no built-in random generator.
- **Stamp**: placing a ready-made pattern (like an Orbium) into the grid.
- **Palette / LUT (lookup table)**: a colour gradient, stored as a 256×1 texture that maps a value 0..1 to a colour.
- **Trail**: a display-only memory that keeps recently alive cells lit while they fade out.
- **Glow / bloom**: a blurred copy of the bright parts, added on top so they seem to give off light.
- **Separable blur**: a 2D blur done as a horizontal 1D blur followed by a vertical one; much cheaper.
- **LINEAR filtering**: reading a texture between texel centres blends the nearest four texels (smooth), unlike NEAREST (sharp). Only the glow uses it.
- **Screen blend**: `1 - (1 - a) × (1 - b)`: combines two colours like overlapping light, never past white.
- **Activation function**: the function that turns a cell's weighted sum `x` into its new value (Neural rule); the name comes from neural networks.
- **Array uniform**: a uniform holding a list, e.g. `uniform float u_weights[9]`, set with `uniform1fv`.
- **Shader template / code injection**: shader source with a placeholder that's replaced by user code before compiling.
- **`#line`**: a GLSL directive that renumbers the following lines, so error messages point at the user's own lines.
- **Debounce**: wait until input has paused (here 500 ms) before acting, so we don't recompile on every keystroke.
- **NaN**: "not a number", the result of undefined maths like `0.0 / 0.0`; it spreads through every calculation it touches.
