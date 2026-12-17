// What every rule (Game of Life, Lenia, later Neural) provides.
//
// main.ts only talks to rules through this interface, so adding a rule
// means adding one rule file (plus its shader) and listing it in main.ts.

import type { Controller, GUI } from 'lil-gui';
import type { StateBuffer, TextureSpec } from '../gl';
import type { Look } from '../look';

/**
 * What left-drag paints:
 *  - solid: every cell in the brush becomes fully alive (1);
 *  - noise: every cell in the brush gets a random value 0..1;
 *  - stamp: places `pattern` (rows of values 0..1, square) centred on the
 *    cursor, turned randomly; dragging places more, spaced apart.
 * Right-drag always erases with the round brush.
 */
export type Brush =
  | { kind: 'solid' }
  | { kind: 'noise' }
  | { kind: 'stamp'; pattern: number[][] };

/** What a rule can ask the app to do (used by its panel controls). */
export interface RuleHost {
  /** The rule's grid size setting changed: rebuild the grid, keeping the pattern (crop/pad). */
  regrid(): void;
  /** Replace every cell with data made by `make` (e.g. a preset). Resets the generation count. */
  loadCells(make: (width: number, height: number) => ArrayBufferView): void;
  /** Change the look (palette, trails, glow), e.g. when a preset comes with its own colours. */
  setLook(look: Look): void;
}

export interface Rule {
  readonly id: string; // used in code and (later) in URLs
  readonly name: string; // shown in the Rule dropdown
  /** One or two sentences for the help card: what the rule does. */
  readonly helpText: string;
  /** Help card text for left-drag, e.g. "Draw live cells". */
  readonly paintLabel: string;
  /** Speed, brush size and look (palette, trails, glow) to use when switching to this rule. */
  readonly defaults: { stepsPerSecond: number; brushSize: number; look: Look };
  /** Draw black gaps between cells (Life) or not (Lenia). */
  readonly showGaps: boolean;
  /** true: the grid has a fixed size setting and ignores window resizes. false: the grid follows the window. */
  readonly fixedGrid: boolean;
  /** What left-drag does right now (it can depend on the rule's settings). */
  brush(): Brush;

  /** Compile shaders and create GPU resources. Called at startup and after a context loss. */
  init(gl: WebGL2RenderingContext, vertexSource: string): void;
  /** The texture format of the state. Throws GLError if this GPU can't support the rule. */
  stateSpec(): TextureSpec;
  /** The grid size (in cells) the rule wants right now. */
  gridSize(): [number, number];
  /** On-screen cell size in CSS pixels at zoom 1, for a grid `gridWidth` cells wide. */
  cellSize(gridWidth: number): number;
  /** Starting cells, already in the texture's upload format: random, or all empty. */
  makeCells(width: number, height: number, random: boolean): ArrayBufferView;
  /** One simulation step: read `from`, write `to`. */
  step(gl: WebGL2RenderingContext, from: StateBuffer, to: StateBuffer): void;
  /** Add this rule's own controls (sliders, presets) to its panel folder. */
  addControls(folder: GUI, host: RuleHost): void;
  /**
   * The rule's own settings as text, for share links and saved presets,
   * e.g. { cell: '24' }. Keys must not clash with the general ones in
   * share.ts (rule, speed, brush, palette, trail, glow, glowSize, smooth).
   */
  getSettings(): Record<string, string>;
  /**
   * Apply settings from a link or preset (as made by getSettings). Unknown
   * keys are ignored; out-of-range numbers are clamped. Called before the
   * grid is rebuilt. Returns a short note for each value it had to reject.
   */
  setSettings(values: Record<string, string>): string[];
  /**
   * Optional: called with true when this rule becomes the active one and
   * false when another rule takes over. For UI outside the panel folder
   * (the Neural rule's editor card).
   */
  setActive?(active: boolean): void;
}

/**
 * Read a number setting from a link or preset, for setSettings.
 * Returns undefined if the key is missing. A value that isn't a number adds
 * a note to `problems` and returns undefined; one outside lo..hi is clamped.
 */
export function readNumber(
  values: Record<string, string>,
  key: string,
  lo: number,
  hi: number,
  problems: string[],
): number | undefined {
  if (!(key in values)) return undefined;
  const v = Number(values[key]);
  if (values[key].trim() === '' || !Number.isFinite(v)) {
    problems.push(`${key}: "${values[key]}" is not a number`);
    return undefined;
  }
  return Math.min(hi, Math.max(lo, v));
}

/** Add a hover tooltip to a panel control (shared by ui.ts and the rules). */
export function tip<C extends Controller>(controller: C, text: string): C {
  controller.domElement.title = text;
  return controller;
}
