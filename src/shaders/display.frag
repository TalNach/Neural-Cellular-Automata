#version 300 es
// Display: turns the state texture into colours on screen.
// Runs once per SCREEN pixel (not per cell). Each pixel works out which cell
// it shows (taking zoom and pan into account) and whether it sits in the gap
// between cells. Zoom and pan only change what we look at, never the grid.
//
// The look (Stage 4b): a cell's brightness is the larger of its value and
// its trail (trail.frag). The colour comes from the palette, a 256 x 1
// lookup texture (see look.ts). On top of that we add the glow: a blurred
// copy of the brightness (blur.frag), which also lights up the gaps.

precision highp float;
precision highp int;

uniform sampler2D u_state;    // the grid, one texel per cell
uniform sampler2D u_trail;    // fading trails, same size as the grid (red channel)
uniform sampler2D u_palette;  // 256 x 1 colour lookup table
uniform sampler2D u_glowTex;  // blurred brightness, same size as the grid, LINEAR filtered
uniform float u_glow;         // glow strength; 0 = off
uniform float u_cellPx;       // on-screen cell size in device pixels (zoom included)
uniform float u_gapPx;        // gap between cells in device pixels (0 = no gap)
uniform vec2 u_offset;        // which grid position is at the top-left corner, in cells (pan)
uniform float u_canvasHeight; // canvas height in device pixels
uniform vec2 u_brushCentre;   // brush position in cells (a cell centre)
uniform float u_brushRadius;  // brush radius in cells; 0 = don't show the brush

out vec4 outColor;

// Shortest offset from a to b on a wrapped grid (each axis in -size/2 .. size/2).
vec2 wrappedDelta(vec2 a, vec2 b, vec2 size) {
  vec2 d = b - a;
  return d - size * floor(d / size + 0.5);
}

// The palette colour for a value 0..1. texelFetch reads one exact texel of
// the lookup table, so 0.0 is texel 0 (background) and 1.0 is texel 255.
vec3 paletteColor(float value) {
  return texelFetch(u_palette, ivec2(int(clamp(value, 0.0, 1.0) * 255.0 + 0.5), 0), 0).rgb;
}

void main() {
  // gl_FragCoord has (0, 0) at the BOTTOM-left of the canvas, but our grid
  // has row 0 at the TOP (like the CPU version), so flip y.
  vec2 px = vec2(gl_FragCoord.x, u_canvasHeight - gl_FragCoord.y);

  // Position in the grid, in cells. Can go past the edge after panning...
  vec2 gridPos = px / u_cellPx + u_offset;
  // ...so wrap it back in: the grid repeats forever in every direction.
  ivec2 size = textureSize(u_state, 0);
  vec2 sizeF = vec2(size);
  ivec2 cell = min(ivec2(floor(mod(gridPos, sizeF))), size - 1);

  // Position inside the cell in device pixels (0 .. u_cellPx). Half the gap
  // is taken off each side, which leaves a full gap between neighbours.
  vec2 inCell = fract(gridPos) * u_cellPx;
  float halfGap = u_gapPx * 0.5;
  bool inGap = any(lessThan(inCell, vec2(halfGap))) ||
               any(greaterThanEqual(inCell, vec2(u_cellPx - halfGap)));

  // The cell's value: 0 or 1 for Life, anything in between for Lenia.
  // Its trail keeps it lit for a while after it dies, so show the larger.
  float value = clamp(texelFetch(u_state, cell, 0).r, 0.0, 1.0);
  float shown = max(value, texelFetch(u_trail, cell, 0).r);
  // Gaps show the palette's background colour (value 0).
  vec3 color = inGap ? paletteColor(0.0) : paletteColor(shown);

  // Glow: read the blurred brightness. texture() (unlike texelFetch) uses
  // the texture's LINEAR filtering, which blends the 4 nearest texels, so
  // the glow is smooth instead of blocky. Coordinates are 0..1 across the
  // grid; the texture's REPEAT wrapping makes the glow wrap at the edges.
  if (u_glow > 0.0) {
    float blurred = texture(u_glowTex, gridPos / sizeF).r;
    // 1 - exp(-x) rises quickly and then levels off at 1, so dense areas
    // don't turn into a flat white blob.
    float amount = 1.0 - exp(-u_glow * blurred * 4.0);
    vec3 glowColor = paletteColor(mix(0.5, 1.0, blurred));
    // "Screen" blend: brightens like light on light, never past white.
    color = 1.0 - (1.0 - color) * (1.0 - glowColor * amount);
  }

  // Brush preview: tint the cells the brush would paint, using the same
  // distance test as paint.frag. Dark blue for empty, light blue for full.
  if (u_brushRadius > 0.0) {
    vec2 d = wrappedDelta(u_brushCentre, vec2(cell) + 0.5, sizeF);
    if (length(d) <= u_brushRadius + 0.001) {
      if (!inGap) color = mix(vec3(0.16, 0.26, 0.45), vec3(0.70, 0.82, 1.0), value);
    }
  }

  outColor = vec4(color, 1.0);
}
