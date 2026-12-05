# Code Guide

A plain-language tour of the code: what each file does, how the pieces fit together, and the concepts behind them. Written for someone who knows Python but is new to TypeScript, WebGL and shaders.

This guide is updated whenever the code changes. `CLAUDE.md` holds the plan and rules; this file explains the code as it exists now. For a lookup of every function see `CODE_REFERENCE.md`; for what changed in each stage see `STAGES.md`.

**Covers:** Stage 0 (setup), Stage 1 (Game of Life on the CPU, kept as the reference), Stage 2 (Game of Life on the GPU) and Stage 3 (mouse painting, zoom/pan, control panel, keyboard shortcuts, help card).

---

## 1. The big picture

The app runs Conway's Game of Life on the **GPU** (the graphics card) using WebGL2. You can draw and erase cells with the mouse, zoom and pan, and control everything from a panel. The CPU version from Stage 1 is still there, but only as a **reference** that the GPU version is tested against.

```
index.html ──loads──▶ src/main.ts ──uses──▶ src/gl.ts           (WebGL2 helpers)
   (page)            (setup + loop)  │
                                     ├──uses──▶ src/shaders/*.vert, *.frag  (programs that run on the GPU)
                                     ├──uses──▶ src/input.ts    (mouse: paint, erase, zoom, pan)
                                     ├──uses──▶ src/ui.ts       (lil-gui panel, keys, help card)
                                     ├──uses──▶ src/cpuLife.ts  (random start grid; CPU reference)
                                     └──uses──▶ src/gpuTest.ts  (?test=1: CPU vs GPU check)
```

`main.ts` owns the state (settings, view, GPU textures). `input.ts` and `ui.ts` never touch the GPU themselves: they change settings or call functions that `main.ts` hands them (**callbacks**). That keeps all the GPU work in one place.

What happens when the page opens:

1. The browser loads `index.html`, which contains one `<canvas>` and a `<script>` tag pointing at `src/main.ts`.
2. `main.ts` gets a WebGL2 context from the canvas and compiles the shaders.
3. It makes a random grid on the CPU (with `cpuLife.ts`) and uploads it to the GPU as a **texture**.
4. It starts a loop. About 10 times a second the GPU computes the next generation, and the result is drawn to the screen.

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
| `src/style.css` | Page styling: black background, full-window canvas, help card, Paused badge, error and test boxes | — |
| `src/main.ts` | Entry point: app state, GPU setup, resize, paint/clear/randomize, render loop, context loss | `if __name__ == '__main__':` |
| `src/gl.ts` | Reusable WebGL2 helpers (shaders, textures, framebuffers, passes) | a small utility library |
| `src/input.ts` | Mouse handling and the zoom/pan maths | an event-handler module |
| `src/ui.ts` | The lil-gui panel, keyboard shortcuts, help card, Paused badge | a small GUI module (like a Tkinter panel) |
| `src/cpuLife.ts` | Pure Game of Life logic on the CPU, the reference | a plain module with pure functions |
| `src/gpuTest.ts` | The CPU-vs-GPU check, run with `?test=1` | a test file |
| `src/shaders/fullscreen.vert` | Vertex shader: one triangle covering the whole target | — |
| `src/shaders/life.frag` | The Game of Life rule, run once per cell | the body of `step()` |
| `src/shaders/display.frag` | Turns cells into screen colours (cell size, gaps, zoom/pan, brush preview) | the old `draw()` |
| `src/shaders/copy.frag` | Copies one texture into another (resize, readback) | `resizeGrid()` |
| `src/shaders/paint.frag` | Sets cells along a brush stroke to alive or dead | — |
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

## 6. `src/gl.ts`: WebGL2 helpers

Generic building blocks. Nothing in here knows about Game of Life, so later rules (Lenia, Neural) reuse it unchanged.

| Function / type | What it does |
|---|---|
| `GLError` | An error class for messages meant for the user (compile errors, no WebGL2). `main.ts` shows these on the page as they are. |
| `getWebGL2(canvas)` | Gets a WebGL2 context, with antialiasing etc. turned off; throws a readable error if the browser has none. |
| `formatCompileError(name, log, source)` | Turns the driver's terse compile log (`ERROR: 0:12: 'foo' : undeclared identifier`) into the message plus the offending source line, marked with `>`, and one line of context either side. |
| `class Program` | Compiles and links a vertex + fragment shader. `setInt`, `setFloat`, `setVec2` set uniforms by name (locations are cached in a `Map`, like a Python dict). |
| `TextureSpec`, `r8Spec(gl)`, `rgba8Spec(gl)` | Describe a texture's pixel format. R8 = 1 byte per pixel; RGBA8 = 4 bytes. |
| `createTexture(...)` | Makes a texture with **NEAREST** filtering (never blends neighbouring cells) and **REPEAT** wrapping. Sets `UNPACK_ALIGNMENT` to 1 because WebGL otherwise expects each uploaded row to be a multiple of 4 bytes. |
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

### `display.frag`: the look (and the view)

It runs once per **screen** pixel, not per cell. Each pixel:
1. flips y, because the GPU's `(0, 0)` is the **bottom**-left but our row 0 is the top;
2. works out its **grid position**: `px / u_cellPx + u_offset`. `u_cellPx` is the on-screen cell size with zoom included, and `u_offset` is the pan (which grid position sits at the top-left corner);
3. **wraps** that position with `mod(..., size)`, so the grid repeats forever and panning past an edge shows the other side;
4. paints black if the pixel is within half a gap (`u_gapPx`) of a cell edge (`fract()` gives the position inside the cell, like Python's `x % 1`);
5. otherwise paints white if the cell is alive, black if dead;
6. **brush preview:** cells within `u_brushRadius` of `u_brushCentre` are tinted blue (dark blue if dead, light blue if alive). It uses the same distance test as `paint.frag`, so the tint shows exactly what a click would paint.

**Zoom and pan are only here.** They change which cell each screen pixel shows, never the grid itself. Cells stay sharp at any zoom because each pixel reads exactly one cell with `texelFetch`; nothing gets blended or stretched.

Palettes, trails and glow will be added here later; the simulation won't need to change.

### `paint.frag`: the brush

It runs once per cell, like `life.frag`, and writes a copy of the state in which every cell close enough to the brush stroke is set to `u_value` (1 = draw, 0 = erase). The stroke is a **line segment** from the previous mouse position (`u_from`) to the current one (`u_to`). A fast mouse jumps several cells between events, so painting along the line instead of at single points keeps the stroke solid.

The distance is "shortest way round" the wrapped grid (`d -= size * floor(d / size + 0.5)`), so a brush at the right edge also paints the left edge, just as you see it on screen.

Brush size is a diameter in cells: size 1 paints one cell, size 3 a 3×3 block, and larger sizes paint a disc.

### `copy.frag`

It copies a texture pixel by pixel, top-left anchored, filling anything outside the source with 0 (dead). It's used for:
- **resizing**: the GPU version of `resizeGrid()` (crop or pad, no reset);
- **readback in the test**: copying the R8 state into an RGBA8 texture.

---

## 8. `src/main.ts`: setup and the loop

### App state

```ts
const settings: Settings = { paused: false, stepsPerSecond: 10, cellSize: 24, brushSize: 3 };
const view: View = { zoom: 1, offsetX: 0, offsetY: 0 };
const stats: Stats = { generation: 0 };
let brushCell: [number, number] | null = null;
let needsDraw = true;
```
- `settings` is edited directly by the control panel; the loop reads it every frame. (Objects are passed by reference in TypeScript, as in Python, so `ui.ts` and `main.ts` see the same object.)
- `view` is the zoom and pan, shared with `input.ts`.
- `stats.generation` counts steps since the last Clear/Randomize; the panel shows it.
- `brushCell` is where to draw the brush preview, or `null` when the mouse isn't over the canvas.
- `needsDraw` says "redraw on the next frame even though no step happened", for example after painting, zooming or moving the mouse while paused.

The only URL option left is `?test=1`. The temporary `?cell=` / `?speed=` from Stage 2 are replaced by the panel.

### GPU resources

`initGL()` gets the context and compiles four programs: `lifeProgram`, `displayProgram`, `copyProgram` and `paintProgram`. `current` and `next` are the two ping-pong `StateBuffer`s.

### `resize()`

It runs at startup, whenever the window changes size, and when the **Cell size** slider moves:
1. sets the canvas backing store to window size × `devicePixelRatio` (see *CSS pixels vs device pixels* below);
2. computes the grid size: `floor(window width / settings.cellSize)`, capped at the GPU's `MAX_TEXTURE_SIZE`;
3. **first time:** makes a random grid on the CPU with `cpuLife.ts` (`uploadGrid`), multiplies it by 255 and uploads it as a texture;
   **size changed:** creates a new texture and copies the old cells into it with `copy.frag`, so the pattern survives;
4. makes sure `next` has the matching size, then draws.

### The GPU actions

Each one is a single pass followed by a ping-pong swap:

```ts
// simulateStep(): compute the next generation
runPass(gl, lifeProgram, next, { u_state: current.textures[0] });
[current, next] = [next, current];
```
- `paint(from, to, alive)` runs `paintProgram` the same way, passing the stroke ends, the brush radius and 1 or 0 as uniforms.
- `resetCells(random)` (used by Randomize and Clear) builds a new grid on the CPU, random or empty, uploads it, and resets the generation count.

### `draw()`

It runs `displayProgram` with the screen as the target. It passes, in device pixels:
- the on-screen cell size, `cellSize × zoom`;
- the gap, 1/12 of a cell (2 px at 24 px), which grows with zoom; cells under 6 px get no gap;
- the pan offset and the canvas height;
- the brush preview position and radius (radius 0 hides it).

### Wiring input and the panel

At the bottom, `main.ts` calls `setupInput(canvas, view, {...})` and `createUI(settings, view, stats, {...})`. The `{...}` objects are the callbacks: small functions such as `paint: (from, to, alive) => ...` that the other modules call when something happens. Every GPU action goes through `safely()`, which shows any error on the page instead of failing silently.

### CSS pixels vs device pixels

A canvas has **two** sizes:
- its **CSS size**: how big it looks on the page (set by `style.css` to fill the window);
- its **backing store**: how many real pixels it contains (`canvas.width` / `canvas.height`).

On a high-DPI screen (for example a laptop at 150% scaling) one CSS pixel is 1.5 real pixels; `window.devicePixelRatio` is `1.5`. The backing store is `CSS size × devicePixelRatio`, so the image is drawn at full resolution. The grid size comes from CSS pixels, so cells look the same size on any screen. The display shader receives sizes in device pixels (`CELL_SIZE * dpr`).

### The loop: `requestAnimationFrame` with a fixed step rate

`requestAnimationFrame(frame)` asks the browser to call `frame()` before the next screen refresh, usually 60 times per second. It pauses automatically when the tab is hidden.

The simulation runs at its **own** speed (the Speed slider, default 10 steps per second), whatever the monitor's refresh rate. The loop adds up elapsed time and takes a step every time `1000 / settings.stepsPerSecond` ms has built up, at most 5 per frame, so it doesn't run hundreds of steps at once after the tab was in the background. While paused, the time collected is thrown away. It redraws when a step happened or `needsDraw` is set.

### Context loss

```ts
canvas.addEventListener('webglcontextlost', (event) => { event.preventDefault(); ... });
canvas.addEventListener('webglcontextrestored', () => start());
```
`addEventListener` registers a callback, like connecting a signal in Qt. `preventDefault()` tells the browser "we'd like the context back". On restore, `start()` rebuilds the programs and textures. The old cells can't be recovered, so the grid restarts from a random pattern.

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

lil-gui builds a panel from a plain object. `gui.add(settings, 'stepsPerSecond', 1, 120, 1)` makes a slider from 1 to 120 that reads and writes `settings.stepsPerSecond` directly. If the property is a **function**, `add` makes a button that calls it. `.name('...')` sets the label, `.onChange(fn)` runs `fn` after a change, `.listen()` keeps the display in sync when the value changes elsewhere, and `.disable()` makes it read-only. `gui.addFolder('Grid')` groups controls under a collapsible heading.

### The panel

| Folder | Controls |
|---|---|
| Simulation | Pause/Resume `[Space]`, Step once `[N]` (only enabled while paused), Speed, Generation (read-only) |
| Grid | Cell size (rebuilds the grid but keeps the pattern), Randomize `[R]`, Clear `[C]` |
| Brush | Size (cells) |
| View | Zoom, Reset view `[0]`, Text size |
| — | Show / hide help `[H]` |

Every control has a **tooltip** (shown when you hover it), set with the small `tip()` helper through the HTML `title` attribute. Shortcut keys are written in the button labels.

**The Zoom slider** uses a `get`/`set` pair (TypeScript's version of a Python `@property` with a setter). Reading `zoomProxy.zoom` returns `view.zoom`, so the slider follows wheel zooming; setting it calls `actions.setZoom()`, which zooms around the centre of the screen.

**Pause** flips `settings.paused` and then `refreshPaused()` updates everything that shows it: the button label (`❚❚ Pause` / `▶ Resume`), whether Step once is enabled, and the **Paused badge** at the top of the screen.

### UI size

`applyUiScale()` sets `--ui-scale` (see `style.css`). It starts from the window size, so bigger or higher-resolution screens get a bigger UI: about 1.2× in a 1080p window, about 2.4× on a 4K screen at 100% Windows scaling, never below 1×. The **Text size** slider multiplies that. Its value is saved in `localStorage`, and the scale is recomputed when the window is resized.

### Help card

A small HTML card (bottom left) that explains the mouse and keys, plus one tip. It's created with `innerHTML` (a string of HTML). The × button or `H` hides it, and the choice is remembered in **`localStorage`** (a small key-value store the browser keeps per site, like a tiny persistent dict), so it stays hidden on the next visit.

### Keyboard shortcuts

One `keydown` listener on the window looks up the key in a dict of handlers: Space, N, R, C, 0, H. It ignores keys while Ctrl/Alt/Cmd is held (browser shortcuts) and while you're typing a number into a panel field. It also removes focus from any panel button first; otherwise Space would press the focused button as well and pause twice.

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

## 12. `src/gpuTest.ts`: the CPU-vs-GPU check

Open the app with `?test=1` (for example `http://localhost:5173/?test=1`). `runGpuTest()`:

1. creates its **own hidden canvas and WebGL context**, so the running app isn't affected;
2. makes a 64×48 grid with a **seeded** random generator (`seededRandom`, the mulberry32 algorithm; same seed, same grid every time, like `random.seed()`);
3. uploads it to the GPU and checks that the upload matches (step 0);
4. for 100 steps: steps the CPU with `step()`, steps the GPU with `life.frag`, copies the GPU state into an RGBA8 texture with `copy.frag`, reads it back with `readPixelsRGBA`, and compares every cell;
5. returns PASS, or FAIL with the step number and cell coordinates of the first difference.

`main.ts` shows the result in a green or red box at the bottom of the page. The `finally` block (same as Python's) frees the test's GPU memory and context even when it returns early.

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
