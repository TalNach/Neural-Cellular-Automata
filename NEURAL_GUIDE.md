# Neural Mode: How It Works and How to Use It

Neural mode is a cellular automaton whose rule **you write yourself**, live, while it runs. Nine numbers and one small formula decide everything. Tiny changes can turn crawling worms into expanding waves, dividing cells or twinkling stars.

It's inspired by [neuralpatterns.io](https://neuralpatterns.io) by Emergent Garden.

> For how the code works inside, see section 5e of `CODE_GUIDE.md`. This guide is about using it.

---

## 1. The idea in one minute

The screen is a grid of cells. Each cell holds a number from **0** (dark) to **1** (bright). Many times a second, **every cell updates at the same time**, in two steps:

**Step 1: the filter.** The cell looks at itself and its 8 neighbours (a 3×3 square). It multiplies each one by a **weight** and adds everything up into a single number called **`x`**:

```
 neighbour values          weights            each value × its weight
 ┌─────┬─────┬─────┐   ┌─────┬─────┬─────┐
 │ 0.2 │ 0.0 │ 0.9 │   │  1  │  1  │  1  │
 ├─────┼─────┼─────┤   ├─────┼─────┼─────┤      x = 0.2 + 0.0 + 0.9
 │ 0.5 │ 1.0 │ 0.0 │ × │  1  │  9  │  1  │        + 0.5 + 9.0 + 0.0
 ├─────┼─────┼─────┤   ├─────┼─────┼─────┤        + 0.0 + 1.0 + 0.4
 │ 0.0 │ 1.0 │ 0.4 │   │  1  │  1  │  1  │      x = 12.0
 └─────┴─────┴─────┘   └─────┴─────┴─────┘
   (centre = the cell itself)
```

**Step 2: the activation.** A formula you write turns `x` into the cell's **new value**. For example `return abs(x);` means "the new value is `x` without its minus sign". Whatever comes out is kept between 0 and 1.

That's all. The magic is that every cell does this at once, over and over, and patterns emerge that nobody drew.

*Why "neural"?* A neural network does the same two things: a weighted sum of its inputs, then an "activation function". Neural mode is a single tiny neuron, copied onto every cell.

---

## 2. Getting started

1. Open the app (`npm run dev`, or the GitHub Pages link).
2. At the top of the panel on the right, set **Rule** to **Neural**.
3. Orange worms start crawling, and the **Neural rule editor** card appears at the top left.

| Key | What it does |
|---|---|
| `E` | Show / hide the rule editor |
| `R` | Restart the grid from random values (use it when the screen goes empty) |
| `Space` | Pause / resume |
| `N` | One step at a time (while paused) |
| `P` | Next colour palette |
| `S` | Save a screenshot (PNG) |
| `C` | Clear the grid |
| `H` | Show / hide the help card |
| Left-drag | Draw bright cells (value 1) |
| Right-drag | Erase |
| Mouse wheel / middle-drag | Zoom / move the view |

In the panel's **Neural settings** folder you'll find **Grid width**: more cells mean finer patterns, and it's a bit slower. You'll also find a button to show or hide the editor.

---

## 3. The rule editor

From top to bottom:

**Preset.** Loads a ready-made rule: weights, formula and colours. The grid restarts from random values.

**1. Filter weights.** The 3×3 boxes are the weights from section 1. The centre box (blue border) is the cell's own weight. **Changes apply instantly**: type a new number and watch the pattern react on the next step.

**Randomize weights.** Rolls new random weights between −1 and 1.
- With **Symmetric** ticked, all four corners get the same value and all four edges get the same value, the way every preset is built. Symmetric rules treat every direction alike, so they tend to make regular, organic-looking patterns. Without it, things often drift in one direction.
- Many random rules die out at once. Just press **R** to restart the grid, or roll again.

**2. Activation function.** The code box holds the *inside* of the function. The first line, `float activation(float x) {`, and the closing `}` are written for you. Your code gets `x` and must `return` the new value.
- It **recompiles half a second after you stop typing**, or right away with **Ctrl+Enter** (or the Apply button).
- **Tab** inserts two spaces.

**Status line.**
- **Green** "✓ Compiled": your code is running.
- **Grey** "Typing…": it will compile when you pause.
- **Red**: your code has an error. It shows the line number *in your code* and that line, for example:
  ```
  Line 1: 'foo' : undeclared identifier
    1 | return foo;
  ```
  **The last working version keeps running**, so a typo never breaks the picture. Fix the line and it turns green again.

**Start.** How **Randomize grid** (and `R`) fills the grid:
- **Random values (0 to 1):** every cell gets a random value. Right for most rules.
- **0 and 1 cells:** 30% of cells are exactly 1, the rest exactly 0. Needed for Game of Life-style rules, which test for exact whole numbers (`x == 3.0`). A random value like 0.37 would never add up to exactly 3.

Presets set this for you; change it when you build such a rule by hand.

**Randomize grid [R].** A fresh random start with the current rule.

---

## 4. The presets

| Preset | What you'll see | Weights | Activation |
|---|---|---|---|
| **Worms** | Thick, wriggling worms with a checkered skin | corners +0.68, edges −0.9, centre −0.66 | `1.0 - 1.0 / pow(2.0, 0.6 * x * x)` |
| **Mitosis** | Small blobs that grow and split in two, like dividing cells | corners −0.939, edges +0.88, centre +0.4 | `1.0 - 1.0 / (0.9 * x * x + 1.0)` |
| **Slime mould** | Strands and blobs that creep and join | corners +0.8, edges −0.85, centre −0.2 | `1.0 - 1.0 / (0.89 * x * x + 1.0)` |
| **Waves** | Rings that spread out and cross like ripples on water | corners +0.565, edges −0.716, centre +0.627 | `abs(1.2 * x)` |
| **Stars** | A field of twinkling points | like Waves, with left/right edges −0.759 | `abs(x)` |
| **Pathways** | Thin lines that grow into maze-like paths | a plus shape: edges and centre 1, corners 0 | `1.0 / pow(2.0, d * d)` with `d = x - 3.5` |
| **Game of Life** | Conway's Game of Life, rebuilt from weights | all 1, centre 9 | alive if `x` is 3, 11 or 12 |

**Smoothing.** Each preset also sets the **Smoothing** slider (in the panel's **Look** folder): 0.85 for Worms, around 0.5 for most others, 0 for Game of Life. See section 5b for what it does and why.

**How Game of Life fits in.** Cells are only 0 or 1. With the centre weight 9 and the others 1, `x` = (number of live neighbours) + (9 if the cell itself is alive). So:
- `x == 3`: a dead cell with exactly 3 neighbours, **born**;
- `x == 11` or `x == 12`: a live cell with 2 or 3 neighbours, **survives**;
- anything else: dead.

Those are exactly Conway's rules. (The automatic test checks that this preset matches the real Game of Life cell for cell.)

**Reading the activation shapes.** Most presets use a bell-curve-like formula. The Worms formula, for example, gives:

| x | −2 | −1 | 0 | 1 | 2 |
|---|---|---|---|---|---|
| new value | 0.81 | 0.34 | 0 | 0.34 | 0.81 |

So a cell becomes bright when its weighted sum is far from zero in *either* direction, and dark when the sum is near zero. The weights decide which neighbourhood shapes give big sums, and that's what sculpts the worms.

---

## 5. Writing your own activation

### GLSL for a Python programmer

The code is **GLSL**, the language GPU shaders are written in. It looks like C. For our purposes you need very little:

| Python | GLSL | Note |
|---|---|---|
| `return abs(x)` | `return abs(x);` | Every statement ends with `;` |
| `1` | `1.0` | **Use decimal points.** `1` is an int and GLSL won't mix ints and floats: `float y = 1;` is an error. |
| `y = x * 2` | `float y = x * 2.0;` | New variables need a type: `float` |
| `x ** 2` | `x * x` | See the warning about `pow` below |
| `if x > 1: return 1` | `if (x > 1.0) return 1.0;` | Brackets around the condition |
| `a and b`, `a or b`, `not a` | `a && b`, `a \|\| b`, `!a` | |
| `math.sin(x)` | `sin(x)` | Also `cos`, `tan`, `exp`, `log`, `sqrt` |
| `max(a, b)`, `min(a, b)` | `max(a, b)`, `min(a, b)` | |
| `# comment` | `// comment` | |

Handy built-in functions:

| Function | What it gives |
|---|---|
| `abs(x)` | `x` without its sign |
| `clamp(x, lo, hi)` | `x` limited to `lo..hi` |
| `mix(a, b, t)` | blends from `a` (t = 0) to `b` (t = 1) |
| `step(edge, x)` | 0 if `x < edge`, else 1: a hard switch |
| `smoothstep(lo, hi, x)` | a soft switch from 0 to 1 between `lo` and `hi` |
| `fract(x)` | the part after the decimal point (like `x % 1`) |
| `mod(x, y)` | remainder, like Python's `%` |
| `exp(x)`, `pow(a, b)`, `sqrt(x)`, `log(x)` | the usual maths |
| `sin(x)`, `cos(x)`, `tanh(x)` | waves and soft S-curves |

### Things that go wrong, and why

- **`pow(x, 2.0)` with negative `x` is undefined in GLSL.** It may give 0, garbage or NaN depending on the graphics card. Write `x * x` instead. (`pow(2.0, something)` is fine, because the base 2.0 is positive.)
- **NaN and infinity become 0.** `sqrt(-1.0)`, `log(0.0)` or dividing by zero give "not a number" or infinity. Neural mode quietly turns those into 0 so one bad cell can't spread garbage everywhere. If your screen goes dark in patches, that's often why.
- **Every result is kept between 0 and 1.** `return 5.0;` acts like 1, and `return -3.0;` acts like 0. Shapes that matter happen inside 0..1.
- **Don't write endless loops** (`while (true) {}`). The graphics card can freeze for a moment. The browser then resets WebGL, and the app rebuilds itself with your last code that compiled, from a fresh random grid.

---

## 5b. Flicker and the Smoothing slider

Many Neural rules make cells **flip back and forth on every step**: bright, dark, bright, dark. At 60 steps per second that looks like strobing. Worms is the extreme case: measured on the CPU, its cells change by about 0.37 *on average every step*, even though the worms themselves move slowly.

**Smoothing** (in the panel's **Look** folder) fixes the picture without touching the simulation. Each step, the picture moves only part of the way towards the new cells:

```
picture = old picture + (1 - smoothing) × (new cells - old picture)
```

With smoothing 0.85, the picture moves 15% of the way each step. A cell that flips every step averages out to a steady middle value, but the worms, which stay put for many steps, still show clearly. For Worms this cuts the frame-to-frame flicker about tenfold.

- **0** = off: you see the exact cells (best for Game of Life).
- **Higher** = calmer, but fast changes blur slightly, and a new pattern takes a few steps to "develop".
- It only affects the picture, never the rule itself. (It is saved in presets and share links, like the other Look settings.)
- Painting still shows instantly, even while paused.

---

## 6. Things to try

These are experiments. Nobody knows exactly what you'll get, which is the point.

1. **Nudge one number.** Load **Waves** and change the centre weight from 0.627 to 0.6, then 0.65. Small changes can switch a pattern between calm and chaotic.
2. **Swap formulas between presets.** Load **Worms**, then paste in the Waves formula `return abs(1.2 * x);`. Same weights, very different world.
3. **Hard versus soft switches.** In any preset, try `return step(0.5, abs(x));` (hard on/off) against `return smoothstep(0.2, 0.8, abs(x));` (soft). Hard switches tend to look pixelated and Life-like; soft ones look organic.
4. **Waves with a wiggle.** `return abs(sin(2.0 * x));` puts a wave inside the activation itself.
5. **Random hunting.** Tick **Symmetric**, press **Randomize weights**, and keep pressing (with `R` when it dies) until something interesting appears. Then fine-tune it by hand.
6. **Draw into it.** Pause (`Space`), draw a shape with the mouse, and step with `N` to watch how the rule treats it.
7. **Change the look.** Open **Look** in the panel. Try a different palette (`P`), add **Trail length** to see where things have been, or raise **Glow strength**.

8. **Compare with and without Smoothing.** Load **Worms** and drag **Smoothing** from 0.85 down to 0. That strobing at 0 is what the rule really does each step.

**When you find something you like, keep it:** open **Presets & sharing** in the panel.
- Type a **Name** and press **Save current settings**. It's stored in this browser and appears under **My presets** (pick it and press **Load selected**).
- **Copy share link** copies a link with everything: weights, formula, Start, colours, speed. Anyone who opens it gets your rule, starting from a fresh random grid. (A link holds settings, not the cells.)
- **Screenshot [S]** downloads a PNG of the picture.

---

## 7. Troubleshooting

| Problem | What to do |
|---|---|
| The screen went black / empty | The rule died out. Press **R**. If it dies again at once, the rule may simply not sustain anything. Try other weights. |
| It flickers or strobes | Raise **Smoothing** in the **Look** folder (see section 5b). |
| Game of Life rebuilt by hand dies at once after `R` | Set **Start** to **0 and 1 cells**: Life needs cells that are exactly 0 or 1. |
| The screen is all white or all one colour | The rule pushes everything to 1. Try smaller weights, or an activation that returns small values near `x = 0`. |
| Red error in the status line | Read the line it points at. Common causes: a missing `;`, a missing `return`, `1` instead of `1.0`, or a misspelled name. |
| The editor card covers the help card | Press `H` to hide the help, or `E` to hide the editor. |
| I can't find the editor | It only appears when **Rule** is **Neural**. Press `E`, or use **Show / hide editor** in Neural settings. |
| Everything froze, then reset | Probably an endless or very long loop in the code. The app recovered with your last working code. |
