# Code Guide

A plain-language tour of the code: what each file does, how the pieces fit together, and the concepts behind them. Written for someone who knows Python but is new to TypeScript, WebGL and shaders.

This guide is updated whenever the code changes. `CLAUDE.md` holds the plan and rules; this file explains the code as it exists now.

**Covers:** Stage 0 (setup) and Stage 1 (Game of Life on the CPU).

---

## 1. The big picture

Right now the app is a Game of Life simulation that runs on the **CPU** (in normal TypeScript code) and draws onto a `<canvas>` element using the browser's 2D drawing API.

```
index.html ──loads──▶ src/main.ts ──uses──▶ src/cpuLife.ts
   (page)              (drawing + loop)       (pure Game of Life logic)
                          │
                          └──imports──▶ src/style.css
```

What happens when the page opens:

1. The browser loads `index.html`, which contains one `<canvas>` and a `<script>` tag pointing at `src/main.ts`.
2. `main.ts` sizes the canvas to the window, creates a grid sized to fit the window, and fills it randomly.
3. It starts a loop that runs once per screen refresh. About 10 times a second the loop advances the simulation one step and redraws.

---

## 2. File map

| File | What it is | Python analogy |
|---|---|---|
| `package.json` | Project name, scripts (`dev`, `build`, `preview`) and dependencies | `requirements.txt` + `pyproject.toml` scripts |
| `package-lock.json` | Exact installed versions of every package (auto-generated, don't edit) | a pip lock file |
| `node_modules/` | Installed packages (git-ignored) | `.venv/` |
| `tsconfig.json` | TypeScript compiler settings (strictness, target JS version) | mypy config |
| `vite.config.ts` | Settings for Vite, the dev server and bundler | — |
| `index.html` | The page itself: a canvas and a script tag | — |
| `src/style.css` | Page styling: black background, full-window canvas, error box | — |
| `src/main.ts` | Entry point: canvas setup, drawing, render loop, resize handling | `if __name__ == '__main__':` |
| `src/cpuLife.ts` | Pure Game of Life logic, no drawing | a plain module with pure functions |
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

It sets one thing: `base: './'`. This makes every link in the built site **relative** (`./assets/...` rather than `/assets/...`). It matters because GitHub Pages serves the site from a sub-folder (`/Neural-Cellular-Automata/`), and Lively may open it straight from disk. Relative paths work in both places.

### `tsconfig.json`

The important settings:
- `"strict": true` turns on all of TypeScript's safety checks. For example, it won't let you use something that might be `null` without checking it first.
- `"noUnusedLocals"` / `"noUnusedParameters"` report leftover variables as errors.
- `"types": ["vite/client"]` lets TypeScript understand Vite-specific imports, such as importing a `.css` file or (from Stage 2) a shader file as a string with `?raw`.

### Deployment: `.github/workflows/deploy.yml`

On every push to `main`, GitHub starts a fresh Linux machine. It installs Node, runs `npm ci` (a clean install from the lock file), runs `npm run build`, and publishes `dist/` to GitHub Pages.

---

## 4. `index.html` and `src/style.css`

`index.html` is tiny: a `<canvas id="canvas">` and a `<script type="module" src="/src/main.ts">`. `type="module"` means the script can use `import` / `export`, like Python modules.

`style.css`:
- removes the default page margin and scrollbars, and makes the background black;
- stretches the canvas to fill the window (`width: 100%; height: 100%`);
- defines `.error-box`, the red message box used by `showError()` in `main.ts`, so a failure shows a message on the page instead of a silent black screen.

---

## 5. `src/cpuLife.ts`: the Game of Life rules

This file is **pure**: no canvas, no DOM (the browser's page objects), no global state. Input goes in and output comes out. That's deliberate. In Stage 2 the GPU version gets tested by running the same grid through both versions and comparing the results.

### How the grid is stored

```ts
export interface LifeGrid {
  width: number;
  height: number;
  cells: Uint8Array;
}
```

- An `interface` describes the shape of an object, like a Python `TypedDict` or a dataclass without methods.
- `Uint8Array` is a fixed-size array of bytes (0–255), very much like `np.zeros(n, dtype=np.uint8)`. It's fast and compact.
- The 2D grid is stored **flat**, row after row. Cell `(x, y)` is at index `y * width + x`.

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
| `randomize(grid, density = 0.3, random = Math.random)` | Each cell becomes alive with a 30% chance. `random` can be swapped for a seeded generator in tests, so results are reproducible. |
| `step(current, next)` | Computes one generation: reads `current` and writes into `next`. |
| `resizeGrid(old, w, h)` | Returns a new grid of the new size, copying over the old cells from the top-left. It crops if the grid got smaller and pads with dead cells if it got bigger. |

### Inside `step()`

For each cell it counts the 8 neighbours, then applies the rules:

- a **live** cell with **2 or 3** neighbours survives;
- a **dead** cell with exactly **3** neighbours is born;
- everything else is dead in the next generation.

```ts
dst[row + x] = neighbours === 3 || (alive && neighbours === 2) ? 1 : 0;
```
(`===` is "strictly equal", which TypeScript uses instead of `==`. `cond ? a : b` is Python's `a if cond else b`.)

**Wrapping edges.** The grid behaves like a torus, so whatever leaves one edge comes back at the opposite edge. This is done with the modulo operator:

```ts
const left  = (x - 1 + w) % w;   // x = 0  → w - 1 (last column)
const right = (x + 1) % w;       // x = w-1 → 0   (first column)
```
The `+ w` is needed because JavaScript's `%` can return negative numbers (`-1 % 5` is `-1` in JS, but `4` in Python).

**Why two grids?** If `step()` updated cells in place, cells later in the loop would see a mix of old and new neighbours, which would give wrong results. So it reads only from `current` and writes only to `next`. `main.ts` then **swaps** them, so the old grid becomes the scratch space for the next step and no new memory is allocated each step. The GPU version uses the same trick (called *ping-pong*).

---

## 6. `src/main.ts`: drawing and the loop

### Settings

```ts
const CELL_SIZE = 24;        // CSS pixels per cell
const GAP = 2;               // black gap between cells
const STEPS_PER_SECOND = 10;
```
Plain constants for now. In Stage 3 they become sliders in a lil-gui panel.

### Getting the canvas

```ts
const canvas = document.getElementById('canvas') as HTMLCanvasElement;
const maybeCtx = canvas.getContext('2d');
```
- `document.getElementById` finds the `<canvas>` from `index.html`. `as HTMLCanvasElement` tells TypeScript what kind of element it is (a type cast).
- `getContext('2d')` returns the 2D drawing API, or `null` if the browser can't provide one. Because of strict mode, the code must handle `null`, and it does so by calling `showError()`.

### CSS pixels vs device pixels

A canvas has **two** sizes:
- its **CSS size**: how big it looks on the page (set by `style.css` to fill the window);
- its **backing store**: how many real pixels it contains (`canvas.width` / `canvas.height`).

On a high-DPI screen (for example a laptop at 150% scaling) one CSS pixel is 1.5 real pixels; `window.devicePixelRatio` is `1.5`. `resize()` sets the backing store to `CSS size × devicePixelRatio` so the image is drawn at full resolution and stays sharp.

The **grid size** comes from CSS pixels: `floor(window width / 24)` cells across. So cells look the same size on any screen.

### `resize()`

It runs once at startup and again whenever the window changes size:
1. resizes the canvas backing store;
2. works out the new grid size;
3. on the first call, creates and randomizes the grid; afterwards, if the size changed, calls `resizeGrid()` to **keep** the existing pattern;
4. recreates the `next` scratch grid at the matching size, then redraws.

### `draw()`

It fills the whole canvas black, then draws one white rectangle per live cell. The rectangle is inset by half the gap on each side, which produces the black lines between cells. Coordinates are rounded to whole device pixels, so edges are crisp instead of blurry.

### The loop: `requestAnimationFrame` with a fixed step rate

`requestAnimationFrame(frame)` asks the browser to call `frame()` before the next screen refresh, usually 60 times per second (more on fast monitors). It also pauses automatically when the tab is hidden.

The simulation should run at its **own** speed (10 steps per second) whatever the monitor's refresh rate. So the loop adds up elapsed time and takes a step each time 100 ms has built up:

```ts
accumulated += now - lastTime;
while (accumulated >= stepMs && steps < 5) {
  step(current, next);
  [current, next] = [next, current];   // swap, same as Python's a, b = b, a
  accumulated -= stepMs;
  steps++;
}
```
The `steps < 5` cap stops it from running hundreds of steps at once after the tab has been in the background. It only redraws when at least one step happened.

### `showError()`

It logs the message to the browser console (F12 → Console) **and** adds a red box to the page, so a failure is never a silent black screen.

---

## 7. TypeScript ↔ Python quick reference

| TypeScript | Python |
|---|---|
| `const x = 5;` | `x = 5` (and never reassigned) |
| `let x = 5;` | `x = 5` (may be reassigned) |
| `function f(a: number): void {}` | `def f(a: int) -> None:` |
| `(a, b) => a + b` | `lambda a, b: a + b` |
| `a === b` / `a !== b` | `a == b` / `a != b` |
| `cond ? a : b` | `a if cond else b` |
| `for (let i = 0; i < n; i++)` | `for i in range(n):` |
| `const { width, cells } = grid;` | `width, cells = grid.width, grid.cells` |
| `[a, b] = [b, a];` | `a, b = b, a` |
| `import { step } from './cpuLife';` | `from cpuLife import step` |
| `export function ...` | (anything public in a module) |
| `null` / `undefined` | `None` |

---

## 8. Glossary

- **DOM**: the browser's object model of the page (elements like `<canvas>`, `<div>`). `document.getElementById` reaches into it.
- **Canvas 2D context**: the browser's simple drawing API (`fillRect`, `fillStyle`, …). Stage 2 replaces it with WebGL2.
- **devicePixelRatio**: real screen pixels per CSS pixel.
- **Torus / wrapping edges**: the grid's opposite edges are connected, like the screen in Asteroids.
- **Ping-pong**: keeping two buffers, reading one and writing the other, then swapping them.
