// WebGL2 helpers: getting a context, compiling shaders (with readable error
// messages), creating state textures + framebuffers, and running a shader
// "pass" over a whole texture or the screen.
//
// Nothing in here knows about a specific rule (Life, Lenia, ...). Rules are
// just shader programs that read some textures and write others.

/**
 * An error we want to show to the user as-is (compile errors, missing WebGL2, ...).
 * For shader compile errors, `log` is the driver's raw error log, so callers
 * (the Neural rule editor) can format it their own way.
 */
export class GLError extends Error {
  readonly log?: string;
  constructor(message: string, log?: string) {
    super(message);
    this.log = log;
  }
}

export function getWebGL2(canvas: HTMLCanvasElement): WebGL2RenderingContext {
  const gl = canvas.getContext('webgl2', {
    antialias: false, // we draw crisp cells ourselves; no smoothing wanted
    alpha: false, // the page behind the canvas never shows through
    depth: false, // no 3D, so no depth buffer
    stencil: false,
  });
  if (!gl) throw new GLError('This browser or GPU does not support WebGL2.');
  return gl;
}

// --- Shaders and programs ---------------------------------------------------

/**
 * Turn a GPU compile log into something readable: each error message plus
 * the source line it points at (with one line of context either side).
 * Logs look like "ERROR: 0:12: 'foo' : undeclared identifier", where 12 is
 * the line number in the shader source.
 */
export function formatCompileError(name: string, log: string, source: string): string {
  const lines = source.split('\n').map((l) => l.replace(/\r$/, ''));
  const out = [`Shader compile error in ${name}:`];
  for (const message of log.split('\n').map((s) => s.trim()).filter(Boolean)) {
    out.push('', message);
    const match = /^(?:ERROR|WARNING):\s*\d+:(\d+):/.exec(message);
    if (!match) continue;
    const bad = Number(match[1]);
    for (let n = Math.max(1, bad - 1); n <= Math.min(lines.length, bad + 1); n++) {
      const marker = n === bad ? '>' : ' ';
      out.push(`${marker} ${String(n).padStart(4)} | ${lines[n - 1]}`);
    }
  }
  return out.join('\n');
}

function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string,
  name: string,
): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new GLError(`Could not create shader ${name} (WebGL context lost?).`);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) {
    const log = gl.getShaderInfoLog(shader) ?? '(no log)';
    gl.deleteShader(shader);
    throw new GLError(formatCompileError(name, log, source), log);
  }
  return shader;
}

/**
 * A linked shader program: a vertex shader (where to draw) plus a fragment
 * shader (what colour/value each pixel gets).
 *
 * Uniforms are the program's input settings: values set from TypeScript that
 * are the same for every pixel in one draw (e.g. cell size). Looking up a
 * uniform's location is slowish, so we cache them by name.
 */
export class Program {
  readonly program: WebGLProgram;
  private readonly gl: WebGL2RenderingContext;
  private readonly locations = new Map<string, WebGLUniformLocation | null>();

  constructor(gl: WebGL2RenderingContext, vertexSource: string, fragmentSource: string, name: string) {
    this.gl = gl;
    const vs = compileShader(gl, gl.VERTEX_SHADER, vertexSource, `${name} (vertex)`);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource, name);
    const program = gl.createProgram();
    if (!program) throw new GLError(`Could not create program ${name} (WebGL context lost?).`);
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    // Once linked, the program keeps what it needs; the shader objects can go.
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
      const log = gl.getProgramInfoLog(program) ?? '(no log)';
      gl.deleteProgram(program);
      throw new GLError(`Shader link error in ${name}:\n${log}`);
    }
    this.program = program;
  }

  /** Location of a uniform; null if the shader doesn't use it (then setting it is a no-op). */
  loc(name: string): WebGLUniformLocation | null {
    if (!this.locations.has(name)) {
      this.locations.set(name, this.gl.getUniformLocation(this.program, name));
    }
    return this.locations.get(name) ?? null;
  }

  // These must be called while this program is in use (inside runPass's setUniforms).
  setInt(name: string, value: number): void {
    this.gl.uniform1i(this.loc(name), value);
  }
  setFloat(name: string, value: number): void {
    this.gl.uniform1f(this.loc(name), value);
  }
  setVec2(name: string, x: number, y: number): void {
    this.gl.uniform2f(this.loc(name), x, y);
  }
  /** A `uniform float name[n]` array, e.g. the Neural rule's 9 filter weights. */
  setFloatArray(name: string, values: number[]): void {
    this.gl.uniform1fv(this.loc(name), values);
  }

  delete(): void {
    this.gl.deleteProgram(this.program);
  }
}

// --- Textures and state buffers ---------------------------------------------

/** How a texture stores each pixel: GPU-side format plus the upload format/type. */
export interface TextureSpec {
  internalFormat: number;
  format: number;
  type: number;
}

/** One byte per pixel (red channel only). Shaders read it as 0.0 .. 1.0. Used by Life. */
export function r8Spec(gl: WebGL2RenderingContext): TextureSpec {
  return { internalFormat: gl.R8, format: gl.RED, type: gl.UNSIGNED_BYTE };
}

/** Four bytes per pixel (RGBA). The only format WebGL2 guarantees we can read back. */
export function rgba8Spec(gl: WebGL2RenderingContext): TextureSpec {
  return { internalFormat: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE };
}

/** One 32-bit float per pixel (red only). Used for Lenia's kernel weights (read-only, never rendered into). */
export function r32fSpec(gl: WebGL2RenderingContext): TextureSpec {
  return { internalFormat: gl.R32F, format: gl.RED, type: gl.FLOAT };
}

/** True if this GPU can render (write) into textures of this format. */
function canRenderTo(gl: WebGL2RenderingContext, spec: TextureSpec): boolean {
  const texture = createTexture(gl, 1, 1, spec);
  const framebuffer = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.deleteFramebuffer(framebuffer);
  gl.deleteTexture(texture);
  return ok;
}

/**
 * A float texture format we can render into, for rules whose cells hold
 * fractional values (Lenia, Neural). WebGL2 can always *read* float
 * textures, but *writing* them needs the EXT_color_buffer_float extension
 * (getExtension also switches it on). Try 32-bit floats first, then 16-bit
 * (less precise, but enough for most patterns), and only then give up.
 * Uploads always use Float32Array data; the GPU converts it for 16-bit.
 */
export function floatStateSpec(gl: WebGL2RenderingContext): TextureSpec {
  const full = gl.getExtension('EXT_color_buffer_float');
  const half = full ?? gl.getExtension('EXT_color_buffer_half_float');
  const rgba32f = { internalFormat: gl.RGBA32F, format: gl.RGBA, type: gl.FLOAT };
  const rgba16f = { internalFormat: gl.RGBA16F, format: gl.RGBA, type: gl.FLOAT };
  if (full && canRenderTo(gl, rgba32f)) return rgba32f;
  if (half && canRenderTo(gl, rgba16f)) return rgba16f;
  throw new GLError(
    "This GPU can't render into float textures (EXT_color_buffer_float), " +
      'which Lenia needs. Game of Life still works.',
  );
}

/**
 * Create a texture: an image stored on the GPU. For us, one pixel = one cell.
 * `data` is the initial contents row by row (row 0 first); null = all zeros.
 */
export function createTexture(
  gl: WebGL2RenderingContext,
  width: number,
  height: number,
  spec: TextureSpec,
  data: ArrayBufferView | null = null,
): WebGLTexture {
  const texture = gl.createTexture();
  if (!texture) throw new GLError('Could not create a texture (WebGL context lost?).');
  gl.bindTexture(gl.TEXTURE_2D, texture);
  // By default WebGL expects each uploaded row to start on a 4-byte boundary.
  // Our R8 rows are `width` bytes long, so tell it rows are tightly packed.
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, spec.internalFormat, width, height, 0, spec.format, spec.type, data);
  // NEAREST: reading between pixels gives the nearest pixel, never a blend.
  // Cells are on or off, so blending would be wrong.
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  // REPEAT: reading past an edge wraps to the other side (a torus).
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  return texture;
}

/**
 * Switch a texture to LINEAR filtering: reading between pixels blends the
 * nearest four. Only for display-only textures that should look smooth when
 * stretched (the glow). Cell states always stay NEAREST.
 */
export function setLinearFiltering(gl: WebGL2RenderingContext, texture: WebGLTexture): void {
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
}

/**
 * The full state of the grid at one moment: one or more textures of the same
 * size, plus a framebuffer that lets a shader write into all of them at once.
 *
 * Life needs just one R8 texture. Later rules can ask for several (e.g. four
 * RGBA textures for 16 channels per cell), written together in one pass.
 */
export interface StateBuffer {
  width: number;
  height: number;
  textures: WebGLTexture[];
  /** A framebuffer is a render target: drawing goes into its textures instead of the screen. */
  framebuffer: WebGLFramebuffer;
}

export function createStateBuffer(
  gl: WebGL2RenderingContext,
  width: number,
  height: number,
  specs: TextureSpec[],
  data: (ArrayBufferView | null)[] = [],
): StateBuffer {
  const textures = specs.map((spec, i) => createTexture(gl, width, height, spec, data[i] ?? null));
  const framebuffer = gl.createFramebuffer();
  if (!framebuffer) throw new GLError('Could not create a framebuffer (WebGL context lost?).');
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  textures.forEach((texture, i) => {
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, texture, 0);
  });
  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  const buffer = { width, height, textures, framebuffer };
  if (status !== gl.FRAMEBUFFER_COMPLETE && !gl.isContextLost()) {
    deleteStateBuffer(gl, buffer);
    throw new GLError(
      `Framebuffer incomplete (status 0x${status.toString(16)}): ` +
        `this GPU can't render into the requested texture format.`,
    );
  }
  return buffer;
}

export function deleteStateBuffer(gl: WebGL2RenderingContext, buffer: StateBuffer): void {
  gl.deleteFramebuffer(buffer.framebuffer);
  buffer.textures.forEach((t) => gl.deleteTexture(t));
}

// --- Running a pass ---------------------------------------------------------

/**
 * Run `program` once for every pixel of `target` (a StateBuffer, or the
 * screen if null).
 *
 * `inputs` maps sampler uniform names in the shader to textures, e.g.
 * { u_state: current.textures[0] }. `setUniforms` sets any other uniforms.
 *
 * How "every pixel" works: we draw one triangle big enough to cover the whole
 * target (see fullscreen.vert). The GPU then runs the fragment shader once
 * per covered pixel, all in parallel.
 */
export function runPass(
  gl: WebGL2RenderingContext,
  program: Program,
  target: StateBuffer | null,
  inputs: Record<string, WebGLTexture>,
  setUniforms?: () => void,
): void {
  if (target) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    gl.viewport(0, 0, target.width, target.height);
    // Shader output 0 goes to texture 0, output 1 to texture 1, ...
    gl.drawBuffers(target.textures.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
  } else {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
  }

  gl.useProgram(program.program);

  // Textures are handed to a shader through numbered "texture units".
  // Bind input i to unit i and tell the sampler uniform which unit to use.
  let unit = 0;
  for (const [name, texture] of Object.entries(inputs)) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    program.setInt(name, unit);
    unit++;
  }

  setUniforms?.();

  // 3 vertices = 1 triangle. No vertex buffers needed: the vertex shader
  // computes the corners from the vertex number.
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

/**
 * Read texture 0 of `buffer` back to the CPU as RGBA bytes (4 per pixel,
 * row 0 first). Only use this on RGBA8 buffers: RGBA / UNSIGNED_BYTE is the
 * only readback format WebGL2 guarantees. To read an R8 state, copy it into
 * an RGBA8 buffer first (see copy.frag).
 *
 * Slow-ish (the CPU waits for the GPU), so use it for tests and occasional
 * checks, never every frame.
 */
export function readPixelsRGBA(gl: WebGL2RenderingContext, buffer: StateBuffer): Uint8Array {
  const pixels = new Uint8Array(buffer.width * buffer.height * 4);
  gl.bindFramebuffer(gl.FRAMEBUFFER, buffer.framebuffer);
  gl.readBuffer(gl.COLOR_ATTACHMENT0);
  gl.readPixels(0, 0, buffer.width, buffer.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return pixels;
}
