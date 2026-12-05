#version 300 es
// Game of Life rule. The GPU runs main() once per cell, all cells in parallel.
// Reads the current state from u_state, outputs this cell's next state.
//
// State: R8 texture, red channel 1.0 = alive, 0.0 = dead.
// Same rules as cpuLife.ts: live cell with 2 or 3 neighbours survives,
// dead cell with exactly 3 neighbours is born, everything else dies.

precision highp float;
precision highp int;

uniform sampler2D u_state; // the current generation

out vec4 outState; // the next generation (only .r is stored in an R8 texture)

// 1 if the cell at `pos` is alive, else 0. Wraps around the edges.
int cellAt(ivec2 pos, ivec2 size) {
  // texelFetch reads one exact pixel by integer coordinate (no filtering),
  // and ignores the texture's REPEAT setting, so we wrap with modulo.
  // Adding `size` first keeps -1 from going negative, like the CPU version.
  ivec2 wrapped = (pos + size) % size;
  return texelFetch(u_state, wrapped, 0).r > 0.5 ? 1 : 0;
}

void main() {
  ivec2 size = textureSize(u_state, 0);
  // gl_FragCoord is this pixel's position, e.g. (5.5, 3.5) for cell (5, 3).
  ivec2 pos = ivec2(gl_FragCoord.xy);

  int neighbours = 0;
  for (int dy = -1; dy <= 1; dy++) {
    for (int dx = -1; dx <= 1; dx++) {
      if (dx == 0 && dy == 0) continue; // skip the cell itself
      neighbours += cellAt(pos + ivec2(dx, dy), size);
    }
  }

  bool alive = cellAt(pos, size) == 1;
  bool nextAlive = neighbours == 3 || (alive && neighbours == 2);
  outState = vec4(nextAlive ? 1.0 : 0.0, 0.0, 0.0, 1.0);
}
