// The "look" of the simulation: colour palettes, smoothing, fading trails and glow.
// These only change how cells are DRAWN, never what the simulation does.
//
// A palette is a colour gradient from value 0 (empty cell, the background)
// to value 1 (fully alive). We describe each one by a few colour "stops"
// and turn it into a 256 x 1 lookup texture (a LUT): pixel i holds the
// colour for value i / 255. display.frag then just looks the colour up.

/** The look settings edited in the panel's Look folder. Each rule has its own defaults. */
export interface Look {
  palette: string; // a key of PALETTES
  trailLength: number; // in steps; 0 = no trails
  glow: number; // glow strength; 0 = no glow
  glowSize: number; // glow radius in cells
  smoothing: number; // 0 = off; up to 0.95 = very calm (hides step-to-step flicker)
}

/**
 * Slider ranges for the look, shared by the panel (ui.ts) and by share
 * links (share.ts), which clamp values from a link into these ranges.
 */
export const LOOK_RANGES: Record<Exclude<keyof Look, 'palette'>, [number, number]> = {
  trailLength: [0, 60],
  glow: [0, 2],
  glowSize: [0.5, 10],
  smoothing: [0, 0.95],
};

/** A colour stop: [position 0..1, '#rrggbb']. */
type Stop = [number, string];

/** The palettes, in the order the dropdown shows them. Keys are also the dropdown labels. */
export const PALETTES: Record<string, Stop[]> = {
  Classic: [
    [0, '#000000'],
    [1, '#ffffff'],
  ],
  Fire: [
    [0, '#000000'],
    [0.25, '#5a0a00'],
    [0.5, '#d23200'],
    [0.75, '#ffa000'],
    [1, '#ffffc8'],
  ],
  Ocean: [
    [0, '#000814'],
    [0.35, '#003566'],
    [0.7, '#00a8cc'],
    [1, '#e0fbfc'],
  ],
  // Based on matplotlib's "viridis": purple background, yellow when alive.
  Viridis: [
    [0, '#440154'],
    [0.25, '#3b528b'],
    [0.5, '#21918c'],
    [0.75, '#5ec962'],
    [1, '#fde725'],
  ],
  Neon: [
    [0, '#05000f'],
    [0.3, '#3a0ca3'],
    [0.65, '#f72585'],
    [1, '#4cc9f0'],
  ],
  Lenia: [
    [0, '#030a1e'],
    [0.3, '#1b3a8a'],
    [0.6, '#19b4a0'],
    [0.85, '#f0e650'],
    [1, '#fffbd0'],
  ],
};

export const PALETTE_NAMES = Object.keys(PALETTES);

/** '#rrggbb' -> [r, g, b], each 0..255. */
function parseHex(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * Build the palette's lookup table: 256 RGBA colours (4 bytes each), ready
 * to upload as a 256 x 1 texture. Between two stops the colour is blended
 * in a straight line (linear interpolation, like numpy.interp per channel).
 */
export function buildPaletteLUT(name: string): Uint8Array {
  const stops = PALETTES[name] ?? PALETTES.Classic;
  const lut = new Uint8Array(256 * 4);
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    // Find the two stops around t (stops are sorted by position).
    let k = 0;
    while (k < stops.length - 2 && t > stops[k + 1][0]) k++;
    const [p0, c0] = stops[k];
    const [p1, c1] = stops[k + 1];
    const f = p1 > p0 ? Math.min(1, Math.max(0, (t - p0) / (p1 - p0))) : 0;
    const a = parseHex(c0);
    const b = parseHex(c1);
    for (let ch = 0; ch < 3; ch++) lut[i * 4 + ch] = Math.round(a[ch] + (b[ch] - a[ch]) * f);
    lut[i * 4 + 3] = 255;
  }
  return lut;
}

/**
 * How much of the trail survives one step, for a trail `length` steps long:
 * chosen so the trail has faded to 5% after `length` steps
 * (fade ** length = 0.05). 0 steps = no trail at all.
 */
export function trailFade(length: number): number {
  return length > 0 ? Math.pow(0.05, 1 / length) : 0;
}
