#version 300 es
// Display: turns the state texture into colours on screen.
// Runs once per SCREEN pixel (not per cell). Each pixel works out which cell
// it falls in and whether it sits in the gap between cells.
// Palettes, zoom/pan, trails and glow will be added here later.

precision highp float;
precision highp int;

uniform sampler2D u_state;    // the grid, one texel per cell
uniform float u_cellPx;       // cell size in device pixels
uniform float u_gapPx;        // gap between cells in device pixels (0 = no gap)
uniform float u_canvasHeight; // canvas height in device pixels

out vec4 outColor;

void main() {
  // gl_FragCoord has (0, 0) at the BOTTOM-left of the canvas, but our grid
  // has row 0 at the TOP (like the CPU version), so flip y.
  vec2 px = vec2(gl_FragCoord.x, u_canvasHeight - gl_FragCoord.y);

  ivec2 cell = ivec2(floor(px / u_cellPx));
  ivec2 size = textureSize(u_state, 0);

  // The window is rarely a whole number of cells; leave the leftover strip
  // on the right/bottom black.
  if (cell.x >= size.x || cell.y >= size.y) {
    outColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }

  // Position inside the cell, from 0 to u_cellPx. Half the gap is taken off
  // each side, which leaves a full gap between neighbouring cells.
  vec2 inCell = px - vec2(cell) * u_cellPx;
  float halfGap = u_gapPx * 0.5;
  bool inGap = any(lessThan(inCell, vec2(halfGap))) ||
               any(greaterThanEqual(inCell, vec2(u_cellPx - halfGap)));

  float alive = texelFetch(u_state, cell, 0).r;
  float brightness = inGap ? 0.0 : alive;
  outColor = vec4(vec3(brightness), 1.0); // white cells on black
}
