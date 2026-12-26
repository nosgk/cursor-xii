/**
 * Real-Time WebGL2 2-Pass MRT 3D Pet Renderer Core (`WebGLPetCore`).
 *
 * Architecture inspired by the Luo Xiaohei CatCursor WebGL2 pipeline and upgraded for
 * comic-outlined multi-material 3D characters:
 *  - Pass 1 (3D Geometry Rasterization):
 *      Exact CatRig 22° elevation orthographic projection into an offscreen WebGL2 FBO with:
 *        * DEPTH_COMPONENT24 hardware per-pixel Z-buffer (100% eliminates painter's clipping!)
 *        * COLOR_ATTACHMENT0: crisp 2-tone / metallic cel-shaded RGBA color
 *        * COLOR_ATTACHMENT1: per-pixel G-Buffer (partId, 16-bit linear depth, materialGroup)
 *  - Pass 2 (Screen-Space Post-Process):
 *      * Crisp comic ink lines (`#242226`) along 3D depth overlaps and fur-vs-armor boundaries
 *        with seamless joint fusion at anatomical sockets (shoulders, hips, neck, mane roots)
 *      * Uniform anti-aliased outer comic ink silhouette + `#F6F6F3` paper-sticker border
 *  - Zero-GC pre-allocated dynamic VBO batching composited directly onto any 2D Canvas via `drawImage`.
 */

export const CATRIG_ELEV = (22 * Math.PI) / 180;
export const SIN_E = Math.sin(CATRIG_ELEV);
export const COS_E = Math.cos(CATRIG_ELEV);
const TAU = Math.PI * 2;

export type Vec3 = [number, number, number];

export interface MatDef {
  base: [number, number, number];
  shade: [number, number, number];
  spec?: [number, number, number];
  /** 0 = unlit flat, 1 = 2-tone cel shaded, 2 = cel + metallic highlight */
  litMode: 0 | 1 | 2;
  /**
   * 0 = facial / unlit decal (no interior ink erosion)
   * 1 = fur
   * 2 = gold trim / gold guard (keeps vivid gold uncluttered, ink drawn on neighboring fur)
   * 3 = charcoal armor
   * 4 = obsidian blade / weapon
   */
  matGroup: 0 | 1 | 2 | 3 | 4;
}

export interface EllipticalFrame {
  c: Vec3;
  x: Vec3;
  y: Vec3;
  z: Vec3;
  rx: number;
  ry: number;
}

interface DrawBatch {
  start: number;
  count: number;
  mat: MatDef;
  partId: number;
}

interface FboTarget {
  fb: WebGLFramebuffer;
  texColor: WebGLTexture;
  texMeta: WebGLTexture;
  rbDepth: WebGLRenderbuffer;
  w: number;
  h: number;
}

export function hexToRgb01(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [0.95, 0.94, 0.93];
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

// ==================== Fast Tuple Vector Math ====================

export const v3Add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const v3Sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const v3Mul = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
export const v3AddScaled = (a: Vec3, b: Vec3, s: number): Vec3 => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
export const v3Dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const v3Cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const v3Len = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
export const v3Nrm = (a: Vec3, fb: Vec3 = [0, 1, 0]): Vec3 => {
  const l = v3Len(a);
  return l > 1e-6 ? [a[0] / l, a[1] / l, a[2] / l] : fb;
};
export const v3Lerp = (a: Vec3, b: Vec3, t: number): Vec3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

export function v3RotAxis(v: Vec3, ax: Vec3, ang: number): Vec3 {
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  const d = v3Dot(v, ax) * (1 - c);
  const cr = v3Cross(ax, v);
  return [v[0] * c + cr[0] * s + ax[0] * d, v[1] * c + cr[1] * s + ax[1] * d, v[2] * c + cr[2] * s + ax[2] * d];
}

export function v3Ortho(t: Vec3): Vec3 {
  return v3Nrm(v3Cross(t, Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
}

// ==================== WebGL2 Shaders ====================

const VS_3D = `#version 300 es
precision highp float;
layout(location=0) in vec3 aP;
layout(location=1) in vec3 aN;
uniform float uSE;
uniform float uCE;
uniform float uCamW;
uniform float uCamH;
uniform float uUpOff;
out vec3 vN;
out float vDist;
void main() {
  float up = aP.y * uCE - aP.z * uSE - uUpOff;
  float camDepth = aP.z * uCE + aP.y * uSE;
  vDist = 500.0 - camDepth;
  vN = aN;
  gl_Position = vec4(
    aP.x / (uCamW * 0.5),
    up / (uCamH * 0.5),
    (vDist - 500.0) / 360.0,
    1.0
  );
}`;

const FS_3D = `#version 300 es
precision highp float;
in vec3 vN;
in float vDist;
uniform vec3 uBase;
uniform vec3 uShade;
uniform vec3 uSpec;
uniform float uLitMode;
uniform float uPartId;
uniform float uMatGroup;
layout(location=0) out vec4 oC;
layout(location=1) out vec4 oM;
void main() {
  vec3 n = normalize(vN);
  if (!gl_FrontFacing) n = -n;
  vec3 L = normalize(vec3(-0.36, 0.78, 0.51));
  float ndl = dot(n, L);
  vec3 col = uBase;
  if (uLitMode > 0.5) {
    float lit = smoothstep(0.05, 0.16, ndl);
    col = mix(uShade, uBase, lit);
    if (uLitMode > 1.5) {
      float hi = smoothstep(0.70, 0.80, ndl);
      col = mix(col, uSpec, hi * 0.70);
    }
  }
  oC = vec4(col, 1.0);
  float zs = clamp((vDist - 320.0) / 360.0, 0.0, 0.9999) * 255.0;
  oM = vec4(uPartId / 32.0, floor(zs) / 255.0, fract(zs), uMatGroup / 8.0);
}`;

const VS_POST = `#version 300 es
precision highp float;
out vec2 vU;
void main() {
  vec2 p = vec2((gl_VertexID & 1) * 4 - 1, (gl_VertexID & 2) * 2 - 1);
  vU = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}`;

const FS_POST = `#version 300 es
precision highp float;
in vec2 vU;
uniform sampler2D uCT;
uniform sampler2D uMT;
uniform vec2 uTx;
uniform float uInkPx;
uniform float uStickPx;
uniform float uInnerPx;
uniform float uRimOn;
uniform float uStickerOn;
uniform vec3 uInkCol;
uniform vec3 uStickCol;
out vec4 fC;

float dZ(vec4 m) {
  return 320.0 + (m.g + m.b / 255.0) * 360.0;
}

bool isSeamlessFurJoint(float a, float b) {
  // Body(2) <-> Head(1), Legs(3..6), Tail(7), Mane(8,9)
  if ((a == 2.0 && (b == 1.0 || (b >= 3.0 && b <= 9.0))) ||
      (b == 2.0 && (a == 1.0 || (a >= 3.0 && a <= 9.0)))) return true;
  // Head(1) <-> Mane(8,9)
  if ((a == 1.0 && (b == 8.0 || b == 9.0)) ||
      (b == 1.0 && (a == 8.0 || a == 9.0))) return true;
  return false;
}

void main() {
  vec4 c = texture(uCT, vU);
  vec4 m = texture(uMT, vU);

  if (c.a > 0.5) {
    float id = floor(m.r * 32.0 + 0.5);
    float mg = floor(m.a * 8.0 + 0.5);
    float z = dZ(m);

    // Unlit facial decals (nose, blush, fangs, crimson rune, paw pads) stay crisp with zero ink erosion
    if (mg < 0.5 || uRimOn < 0.5) {
      fC = c;
      return;
    }

    float ink = 0.0;
    float rd = max(0.85, uInnerPx);

    for (int ky = -2; ky <= 2; ky++) {
      for (int kx = -2; kx <= 2; kx++) {
        if (kx == 0 && ky == 0) continue;
        float dist = length(vec2(float(kx), float(ky)));
        if (dist > 2.1) continue;
        vec2 u2 = vU + vec2(float(kx), float(ky)) * uTx * (rd * 0.58);
        vec4 c2 = texture(uCT, u2);
        if (c2.a < 0.5) continue;
        vec4 m2 = texture(uMT, u2);
        float nid = floor(m2.r * 32.0 + 0.5);
        float nmg = floor(m2.a * 8.0 + 0.5);
        if (nmg < 0.5) continue;
        float dz = dZ(m2) - z;
        float w = dist <= 1.45 ? 1.0 : 0.55;

        // 1. Fur pixel bordering armor / gold trim / blade -> crisp comic ink right outside armor/gold!
        if (mg == 1.0 && (nmg == 2.0 || nmg == 3.0 || nmg == 4.0)) {
          if (dz < 4.5) {
            ink = max(ink, w * 0.96);
          }
          continue;
        }

        // 2. Armor or blade pixel bordering another distinct armor/blade/ear/weapon part across depth
        if (nid != id) {
          // Do not outline gold trim vs its own parent charcoal armor (they share partId anyway),
          // and keep seamless fur joints invisible unless clearly overlapping in depth!
          if (mg == 1.0 && nmg == 1.0) {
            bool joint = isSeamlessFurJoint(id, nid);
            bool manePair = (id == 8.0 && nid == 9.0) || (id == 9.0 && nid == 8.0);
            float th = joint ? 9.5 : (manePair ? 5.2 : 1.7);
            float rp = joint ? 4.8 : (manePair ? 3.5 : 2.2);
            float zf = clamp((dz - th) / rp, 0.0, 1.0);
            ink = max(ink, zf * w * (manePair ? 0.72 : 0.92));
          } else {
            // Armor/gold/weapon overlapping fur or another armor piece in front of background
            float th = 1.6;
            float zf = clamp((dz - th) / 2.2, 0.0, 1.0);
            ink = max(ink, zf * w * 0.95);
          }
        }
      }
    }

    c.rgb = mix(c.rgb, uInkCol, ink * 0.90);
    fC = c;
    return;
  }

  // Outside opaque character: coarse reject -> smooth radial distance for outer comic ink + sticker border!
  float inkW = max(0.8, uInkPx);
  float stickW = uStickerOn > 0.5 ? max(0.0, uStickPx) : 0.0;
  float totalW = inkW + stickW;

  // Fast coarse reject (12 angles x 2 rings) skips ~85% of transparent pixels immediately
  float anyHit = 0.0;
  for (int k = 0; k < 12; k++) {
    float a = float(k) * 0.5235988;
    vec2 dir = vec2(cos(a), sin(a)) * uTx;
    anyHit = max(anyHit, texture(uCT, vU + dir * totalW).a);
    anyHit = max(anyHit, texture(uCT, vU + dir * (totalW * 0.52)).a);
  }
  if (anyHit < 0.05) {
    fC = vec4(0.0);
    return;
  }

  // Fine smooth radial search for uniform comic ink edge + unified paper-sticker halo
  float minD = totalW + 2.0;
  const int RINGS = 6;
  const int ANGS = 24;
  for (int r = 1; r <= RINGS; r++) {
    float frac = float(r) / float(RINGS);
    float rad = totalW * frac;
    if (rad >= minD) break;
    for (int k = 0; k < ANGS; k++) {
      float a = float(k) * 0.2617994;
      vec2 off = vec2(cos(a), sin(a)) * rad * uTx;
      if (texture(uCT, vU + off).a > 0.5) {
        minD = rad;
        break;
      }
    }
  }

  if (minD > totalW + 0.5) {
    fC = vec4(0.0);
    return;
  }

  // Refine distance slightly inside the hit ring for crisp sub-pixel AA
  float stepD = totalW / float(RINGS);
  float probeD = max(0.35, minD - stepD * 0.5);
  for (int k = 0; k < 16; k++) {
    float a = float(k) * 0.3926991;
    if (texture(uCT, vU + vec2(cos(a), sin(a)) * probeD * uTx).a > 0.5) {
      minD = probeD;
      break;
    }
  }

  if (stickW > 0.05) {
    float inkBlend = 1.0 - smoothstep(inkW - 0.65, inkW + 0.55, minD);
    vec3 col = mix(uStickCol, uInkCol, inkBlend);
    float alpha = 1.0 - smoothstep(totalW - 0.75, totalW + 0.45, minD);
    fC = vec4(col, alpha);
  } else {
    float alpha = 1.0 - smoothstep(inkW - 0.65, inkW + 0.45, minD);
    fC = vec4(uInkCol, alpha);
  }
}`;

// ==================== WebGL2 Context & Geometry Builder ====================

const MAX_VERTS = 84000;

export class WebGLPetEngine {
  private glCanvas: HTMLCanvasElement | null = null;
  private gl: WebGL2RenderingContext | null = null;
  private initAttempted = false;
  private prog3d: WebGLProgram | null = null;
  private progPost: WebGLProgram | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private vboPos: WebGLBuffer | null = null;
  private vboNrm: WebGLBuffer | null = null;
  private u3: Record<string, WebGLUniformLocation | null> = {};
  private uP: Record<string, WebGLUniformLocation | null> = {};
  private fboLive: FboTarget | null = null;
  private fboThumb: FboTarget | null = null;

  private posBuf = new Float32Array(MAX_VERTS * 3);
  private nrmBuf = new Float32Array(MAX_VERTS * 3);
  private vCount = 0;
  private batches: DrawBatch[] = [];

  private compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
    const sh = gl.createShader(type);
    if (!sh) return null;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      console.error('[WebGLPetEngine] Shader compile error:', gl.getShaderInfoLog(sh));
      gl.deleteShader(sh);
      return null;
    }
    return sh;
  }

  private createProgram(gl: WebGL2RenderingContext, vsSrc: string, fsSrc: string): WebGLProgram | null {
    const vs = this.compileShader(gl, gl.VERTEX_SHADER, vsSrc);
    const fs = this.compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
    if (!vs || !fs) return null;
    const prog = gl.createProgram();
    if (!prog) return null;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.error('[WebGLPetEngine] Program link error:', gl.getProgramInfoLog(prog));
      gl.deleteProgram(prog);
      return null;
    }
    return prog;
  }

  private makeFbo(gl: WebGL2RenderingContext, w: number, h: number): FboTarget {
    const fb = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);

    const makeTex = (filter: number) => {
      const tex = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return tex;
    };

    const texColor = makeTex(gl.LINEAR);
    const texMeta = makeTex(gl.NEAREST);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texColor, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, texMeta, 0);

    const rbDepth = gl.createRenderbuffer()!;
    gl.bindRenderbuffer(gl.RENDERBUFFER, rbDepth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rbDepth);

    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { fb, texColor, texMeta, rbDepth, w, h };
  }

  private freeFbo(gl: WebGL2RenderingContext, target: FboTarget | null): void {
    if (!target) return;
    gl.deleteFramebuffer(target.fb);
    gl.deleteTexture(target.texColor);
    gl.deleteTexture(target.texMeta);
    gl.deleteRenderbuffer(target.rbDepth);
  }

  ensureReady(): boolean {
    if (this.gl && !this.gl.isContextLost()) return true;
    if (this.initAttempted && !this.gl) return false;
    if (typeof document === 'undefined') return false;
    this.initAttempted = true;

    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: false,
      antialias: false,
      depth: false,
      stencil: false,
    });
    if (!gl) return false;

    const prog3d = this.createProgram(gl, VS_3D, FS_3D);
    const progPost = this.createProgram(gl, VS_POST, FS_POST);
    if (!prog3d || !progPost) return false;

    this.glCanvas = canvas;
    this.gl = gl;
    this.prog3d = prog3d;
    this.progPost = progPost;

    for (const name of ['uSE', 'uCE', 'uCamW', 'uCamH', 'uUpOff', 'uBase', 'uShade', 'uSpec', 'uLitMode', 'uPartId', 'uMatGroup']) {
      this.u3[name] = gl.getUniformLocation(prog3d, name);
    }
    for (const name of ['uCT', 'uMT', 'uTx', 'uInkPx', 'uStickPx', 'uInnerPx', 'uRimOn', 'uStickerOn', 'uInkCol', 'uStickCol']) {
      this.uP[name] = gl.getUniformLocation(progPost, name);
    }

    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);

    this.vboPos = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vboPos);
    gl.bufferData(gl.ARRAY_BUFFER, this.posBuf.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

    this.vboNrm = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vboNrm);
    gl.bufferData(gl.ARRAY_BUFFER, this.nrmBuf.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);

    gl.bindVertexArray(null);
    this.fboThumb = this.makeFbo(gl, 256, 256);
    return true;
  }

  beginFrame(): void {
    this.vCount = 0;
    this.batches.length = 0;
  }

  pushTri(a: Vec3, b: Vec3, c: Vec3, na: Vec3, nb: Vec3, nc: Vec3): void {
    if (this.vCount + 3 > MAX_VERTS) return;
    const o = this.vCount * 3;
    const p = this.posBuf;
    const n = this.nrmBuf;
    p[o] = a[0]; p[o + 1] = a[1]; p[o + 2] = a[2];
    p[o + 3] = b[0]; p[o + 4] = b[1]; p[o + 5] = b[2];
    p[o + 6] = c[0]; p[o + 7] = c[1]; p[o + 8] = c[2];
    n[o] = na[0]; n[o + 1] = na[1]; n[o + 2] = na[2];
    n[o + 3] = nb[0]; n[o + 4] = nb[1]; n[o + 5] = nb[2];
    n[o + 6] = nc[0]; n[o + 7] = nc[1]; n[o + 8] = nc[2];
    this.vCount += 3;
  }

  pushFlatTri(a: Vec3, b: Vec3, c: Vec3): void {
    const fn = v3Nrm(v3Cross(v3Sub(b, a), v3Sub(c, a)), [0, 1, 0]);
    this.pushTri(a, b, c, fn, fn, fn);
  }

  pushQuad(a: Vec3, b: Vec3, c: Vec3, d: Vec3, na: Vec3, nb: Vec3, nc: Vec3, nd: Vec3): void {
    this.pushTri(a, b, c, na, nb, nc);
    this.pushTri(a, c, d, na, nc, nd);
  }

  pushFlatQuad(a: Vec3, b: Vec3, c: Vec3, d: Vec3): void {
    const fn = v3Nrm(v3Cross(v3Sub(b, a), v3Sub(c, a)), [0, 1, 0]);
    this.pushQuad(a, b, c, d, fn, fn, fn, fn);
  }

  record(mat: MatDef, partId: number, build: () => void): void {
    const start = this.vCount;
    build();
    if (this.vCount > start) {
      this.batches.push({ start, count: this.vCount - start, mat, partId });
    }
  }

  // ==================== High-Level 3D Procedural Solid Primitives ====================

  /**
   * Smooth Catmull-Rom + Parallel-Transport (Bishop frame) swept solid circular tube
   * with hemispherical end caps (zero twist, zero open seams).
   */
  addTube(
    pts: Vec3[],
    radii: number[],
    mat: MatDef,
    partId: number,
    seg = 16,
    sub = 3,
    capStart = true,
    capEnd = true
  ): void {
    if (pts.length < 2) return;
    this.record(mat, partId, () => {
      const P: Vec3[] = [];
      const R: number[] = [];
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[Math.max(0, i - 1)];
        const b = pts[i];
        const c = pts[i + 1];
        const d = pts[Math.min(pts.length - 1, i + 2)];
        for (let k = 0; k < sub; k++) {
          const t = k / sub;
          const t2 = t * t;
          const t3 = t2 * t;
          P.push([
            0.5 * (2 * b[0] + (c[0] - a[0]) * t + (2 * a[0] - 5 * b[0] + 4 * c[0] - d[0]) * t2 + (3 * b[0] - a[0] - 3 * c[0] + d[0]) * t3),
            0.5 * (2 * b[1] + (c[1] - a[1]) * t + (2 * a[1] - 5 * b[1] + 4 * c[1] - d[1]) * t2 + (3 * b[1] - a[1] - 3 * c[1] + d[1]) * t3),
            0.5 * (2 * b[2] + (c[2] - a[2]) * t + (2 * a[2] - 5 * b[2] + 4 * c[2] - d[2]) * t2 + (3 * b[2] - a[2] - 3 * c[2] + d[2]) * t3),
          ]);
          const u = t2 * (3 - 2 * t);
          R.push(radii[i] * (1 - u) + radii[i + 1] * u);
        }
      }
      P.push(pts[pts.length - 1]);
      R.push(radii[radii.length - 1]);

      const T: Vec3[] = P.map((_, i) => v3Nrm(v3Sub(P[Math.min(P.length - 1, i + 1)], P[Math.max(0, i - 1)]), [0, 1, 0]));
      const rings: Array<[Vec3, Vec3, number]> = [];
      if (capStart) {
        for (let j = 1; j <= 3; j++) {
          const a = (j * Math.PI) / 8;
          rings.push([v3AddScaled(P[0], T[0], -R[0] * Math.cos(a)), T[0], R[0] * Math.sin(a)]);
        }
      }
      for (let i = 0; i < P.length; i++) rings.push([P[i], T[i], R[i]]);
      if (capEnd) {
        const last = P.length - 1;
        for (let j = 1; j <= 3; j++) {
          const a = (j * Math.PI) / 8;
          rings.push([v3AddScaled(P[last], T[last], R[last] * Math.sin(a)), T[last], R[last] * Math.cos(a)]);
        }
      }

      let n = v3Ortho(T[0]);
      let prev = T[0];
      const grid: Vec3[][] = [];
      const nGrid: Vec3[][] = [];

      for (const [c, t, r] of rings) {
        const dd = Math.max(-1, Math.min(1, v3Dot(prev, t)));
        if (dd < 0.9999) {
          const ax = v3Cross(prev, t);
          if (v3Len(ax) > 1e-5) n = v3RotAxis(n, v3Nrm(ax), Math.acos(dd));
        }
        n = v3Nrm(v3AddScaled(n, t, -v3Dot(n, t)), v3Ortho(t));
        prev = t;
        const b = v3Cross(t, n);
        const row: Vec3[] = [];
        const nRow: Vec3[] = [];
        for (let k = 0; k < seg; k++) {
          const a = (TAU * k) / seg;
          const ca = Math.cos(a);
          const sa = Math.sin(a);
          const dr: Vec3 = [n[0] * ca + b[0] * sa, n[1] * ca + b[1] * sa, n[2] * ca + b[2] * sa];
          row.push([c[0] + dr[0] * r, c[1] + dr[1] * r, c[2] + dr[2] * r]);
          nRow.push(dr);
        }
        grid.push(row);
        nGrid.push(nRow);
      }

      for (let i = 0; i < grid.length - 1; i++) {
        for (let k = 0; k < seg; k++) {
          const k2 = (k + 1) % seg;
          this.pushQuad(
            grid[i][k], grid[i][k2], grid[i + 1][k2], grid[i + 1][k],
            nGrid[i][k], nGrid[i][k2], nGrid[i + 1][k2], nGrid[i + 1][k]
          );
        }
      }

      if (capStart) {
        const pS = v3AddScaled(P[0], T[0], -R[0]);
        const nS = v3Mul(T[0], -1);
        for (let k = 0; k < seg; k++) {
          const k2 = (k + 1) % seg;
          this.pushTri(pS, grid[0][k2], grid[0][k], nS, nGrid[0][k2], nGrid[0][k]);
        }
      }
      if (capEnd) {
        const lastP = P.length - 1;
        const pE = v3AddScaled(P[lastP], T[lastP], R[lastP]);
        const nE = T[lastP];
        const la = grid.length - 1;
        for (let k = 0; k < seg; k++) {
          const k2 = (k + 1) % seg;
          this.pushTri(pE, grid[la][k], grid[la][k2], nE, nGrid[la][k], nGrid[la][k2]);
        }
      }
    });
  }

  /**
   * Sweeps oriented elliptical cross-sections (e.g. deep ribcage -> tucked canine waist, or 3D mane locks)
   * with optional hemispherical start/end caps.
   */
  addEllipticalLoft(
    frames: EllipticalFrame[],
    mat: MatDef,
    partId: number,
    seg = 18,
    capStart = true,
    capEnd = true
  ): void {
    if (frames.length < 2) return;
    this.record(mat, partId, () => {
      const rings: EllipticalFrame[] = [];
      const f0 = frames[0];
      if (capStart && (f0.rx > 0.25 || f0.ry > 0.25)) {
        const rCap = (f0.rx + f0.ry) * 0.48;
        for (let j = 1; j <= 3; j++) {
          const a = (j * Math.PI) / 8;
          const s = Math.sin(a);
          rings.push({
            c: v3AddScaled(f0.c, f0.z, -rCap * Math.cos(a)),
            x: f0.x,
            y: f0.y,
            z: f0.z,
            rx: f0.rx * s,
            ry: f0.ry * s,
          });
        }
      }
      for (const f of frames) rings.push(f);
      const fL = frames[frames.length - 1];
      if (capEnd && (fL.rx > 0.25 || fL.ry > 0.25)) {
        const rCap = (fL.rx + fL.ry) * 0.48;
        for (let j = 1; j <= 3; j++) {
          const a = (j * Math.PI) / 8;
          const s = Math.cos(a);
          rings.push({
            c: v3AddScaled(fL.c, fL.z, rCap * Math.sin(a)),
            x: fL.x,
            y: fL.y,
            z: fL.z,
            rx: fL.rx * s,
            ry: fL.ry * s,
          });
        }
      }

      const grid: Vec3[][] = [];
      const nGrid: Vec3[][] = [];
      for (const rf of rings) {
        const row: Vec3[] = [];
        const nRow: Vec3[] = [];
        const irx = 1 / Math.max(0.2, rf.rx);
        const iry = 1 / Math.max(0.2, rf.ry);
        for (let k = 0; k < seg; k++) {
          const a = (TAU * k) / seg;
          const ca = Math.cos(a);
          const sa = Math.sin(a);
          const p: Vec3 = [
            rf.c[0] + rf.x[0] * ca * rf.rx + rf.y[0] * sa * rf.ry,
            rf.c[1] + rf.x[1] * ca * rf.rx + rf.y[1] * sa * rf.ry,
            rf.c[2] + rf.x[2] * ca * rf.rx + rf.y[2] * sa * rf.ry,
          ];
          const n = v3Nrm([
            rf.x[0] * ca * irx + rf.y[0] * sa * iry,
            rf.x[1] * ca * irx + rf.y[1] * sa * iry,
            rf.x[2] * ca * irx + rf.y[2] * sa * iry,
          ]);
          row.push(p);
          nRow.push(n);
        }
        grid.push(row);
        nGrid.push(nRow);
      }

      for (let i = 0; i < grid.length - 1; i++) {
        for (let k = 0; k < seg; k++) {
          const k2 = (k + 1) % seg;
          this.pushQuad(
            grid[i][k], grid[i][k2], grid[i + 1][k2], grid[i + 1][k],
            nGrid[i][k], nGrid[i][k2], nGrid[i + 1][k2], nGrid[i + 1][k]
          );
        }
      }

      if (capStart && (f0.rx > 0.25 || f0.ry > 0.25)) {
        const rCap = (f0.rx + f0.ry) * 0.48;
        const pS = v3AddScaled(f0.c, f0.z, -rCap);
        const nS = v3Mul(f0.z, -1);
        for (let k = 0; k < seg; k++) {
          const k2 = (k + 1) % seg;
          this.pushTri(pS, grid[0][k2], grid[0][k], nS, nGrid[0][k2], nGrid[0][k]);
        }
      }
      if (capEnd && (fL.rx > 0.25 || fL.ry > 0.25)) {
        const rCap = (fL.rx + fL.ry) * 0.48;
        const pE = v3AddScaled(fL.c, fL.z, rCap);
        const nE = fL.z;
        const la = grid.length - 1;
        for (let k = 0; k < seg; k++) {
          const k2 = (k + 1) % seg;
          this.pushTri(pE, grid[la][k], grid[la][k2], nE, nGrid[la][k], nGrid[la][k2]);
        }
      }
    });
  }

  /**
   * Smooth 3D ellipsoid or custom-shaped sphere mapped through a local-to-world transform.
   */
  addEllipsoid(
    toWorld: (local: Vec3) => Vec3,
    center: Vec3,
    radii: Vec3,
    mat: MatDef,
    partId: number,
    shapeFn?: (x: number, y: number, z: number) => Vec3,
    n = 22
  ): void {
    this.record(mat, partId, () => {
      const rows = n >> 1;
      const w0 = toWorld(center);
      const grid: Vec3[][] = [];
      const nGrid: Vec3[][] = [];
      for (let i = 0; i <= rows; i++) {
        const el = (Math.PI * i) / rows - Math.PI * 0.5;
        const ce = Math.cos(el);
        const se = Math.sin(el);
        const row: Vec3[] = [];
        const nRow: Vec3[] = [];
        for (let j = 0; j < n; j++) {
          const az = (TAU * j) / n;
          let d: Vec3 = [ce * Math.sin(az), se, ce * Math.cos(az)];
          if (shapeFn) d = shapeFn(d[0], d[1], d[2]);
          const wp = toWorld([center[0] + d[0] * radii[0], center[1] + d[1] * radii[1], center[2] + d[2] * radii[2]]);
          row.push(wp);
          nRow.push(v3Nrm(v3Sub(wp, w0), [0, 1, 0]));
        }
        grid.push(row);
        nGrid.push(nRow);
      }
      for (let i = 0; i < rows; i++) {
        for (let j = 0; j < n; j++) {
          const j2 = (j + 1) % n;
          this.pushQuad(
            grid[i][j], grid[i][j2], grid[i + 1][j2], grid[i + 1][j],
            nGrid[i][j], nGrid[i][j2], nGrid[i + 1][j2], nGrid[i + 1][j]
          );
        }
      }
    });
  }

  /**
   * Closed thick-walled 3D armor cuff / bracer / thigh plate / tail ring wrapped strictly
   * coaxially around segment `a -> b`, plus optional raised coaxial gold trim stripes!
   */
  addCoaxialArmorCuff(
    a: Vec3,
    b: Vec3,
    rBoneA: number,
    rBoneB: number,
    t0: number,
    t1: number,
    outerClearance: number,
    matArmor: MatDef,
    partId: number,
    matGold?: MatDef,
    goldStripes: number[] = [],
    seg = 16
  ): void {
    const axis = v3Sub(b, a);
    const L = v3Len(axis);
    if (L < 1e-3) return;
    const z = v3Mul(axis, 1 / L);
    const x = v3Ortho(z);
    const y = v3Cross(z, x);

    const p0 = v3Lerp(a, b, t0);
    const p1 = v3Lerp(a, b, t1);
    const r0Out = rBoneA + (rBoneB - rBoneA) * t0 + outerClearance;
    const r1Out = rBoneA + (rBoneB - rBoneA) * t1 + outerClearance;
    const r0In = Math.max(0.4, rBoneA + (rBoneB - rBoneA) * t0 - 0.5);
    const r1In = Math.max(0.4, rBoneA + (rBoneB - rBoneA) * t1 - 0.5);

    const ringPts = (center: Vec3, rad: number): [Vec3[], Vec3[]] => {
      const pts: Vec3[] = [];
      const nrms: Vec3[] = [];
      for (let k = 0; k < seg; k++) {
        const ang = (TAU * k) / seg;
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        const n: Vec3 = [x[0] * ca + y[0] * sa, x[1] * ca + y[1] * sa, x[2] * ca + y[2] * sa];
        pts.push(v3AddScaled(center, n, rad));
        nrms.push(n);
      }
      return [pts, nrms];
    };

    this.record(matArmor, partId, () => {
      const [out0, n0] = ringPts(p0, r0Out);
      const [out1, n1] = ringPts(p1, r1Out);
      const [in0] = ringPts(p0, r0In);
      const [in1] = ringPts(p1, r1In);
      const nTop = v3Mul(z, -1);
      const nBot = z;
      for (let k = 0; k < seg; k++) {
        const k2 = (k + 1) % seg;
        // Outer sleeve wall
        this.pushQuad(out0[k], out0[k2], out1[k2], out1[k], n0[k], n0[k2], n1[k2], n1[k]);
        // Closed top & bottom rim caps so cuffs look like real thick forged armor
        this.pushQuad(in0[k], in0[k2], out0[k2], out0[k], nTop, nTop, nTop, nTop);
        this.pushQuad(out1[k], out1[k2], in1[k2], in1[k], nBot, nBot, nBot, nBot);
      }
    });

    if (matGold && goldStripes.length > 0) {
      const bandHalf = Math.max(0.48, L * (t1 - t0) * 0.085);
      this.record(matGold, partId, () => {
        for (const sFrac of goldStripes) {
          const tc = t0 + (t1 - t0) * sFrac;
          const cMid = v3Lerp(a, b, tc);
          const cA = v3AddScaled(cMid, z, -bandHalf);
          const cB = v3AddScaled(cMid, z, bandHalf);
          const rBase = rBoneA + (rBoneB - rBoneA) * tc + outerClearance + 0.34;
          const [g0, gn0] = ringPts(cA, rBase);
          const [g1, gn1] = ringPts(cB, rBase);
          for (let k = 0; k < seg; k++) {
            const k2 = (k + 1) % seg;
            this.pushQuad(g0[k], g0[k2], g1[k2], g1[k], gn0[k], gn0[k2], gn1[k2], gn1[k]);
          }
        }
      });
    }
  }

  /**
   * True 3D thick sculpted sash ribbon (`ひらひら`) with top, bottom, and side walls +
   * raised 3D gold scalloped hem strip along the outer border!
   */
  addThickRibbon(
    spinePts: Vec3[],
    halfWidths: number[],
    halfThick: number,
    upRef: Vec3,
    scallopAmp: number,
    scallopCycles: number,
    matBody: MatDef,
    partId: number,
    matGold?: MatDef
  ): void {
    const n = spinePts.length;
    if (n < 2) return;

    const topA: Vec3[] = [];
    const topB: Vec3[] = [];
    const botA: Vec3[] = [];
    const botB: Vec3[] = [];
    const upVecs: Vec3[] = [];
    const outVecs: Vec3[] = [];

    for (let i = 0; i < n; i++) {
      const u = i / (n - 1);
      const tDir = v3Nrm(v3Sub(spinePts[Math.min(n - 1, i + 1)], spinePts[Math.max(0, i - 1)]), [1, 0, 0]);
      let widthDir = v3Nrm(v3AddScaled(upRef, tDir, -v3Dot(upRef, tDir)), v3Ortho(tDir));
      const thickDir = v3Nrm(v3Cross(tDir, widthDir), [0, 0, 1]);
      widthDir = v3Nrm(v3Cross(thickDir, tDir), widthDir);

      const env = Math.sin(u * Math.PI);
      const sc = scallopAmp > 0 ? Math.abs(Math.sin(u * Math.PI * scallopCycles)) * scallopAmp * env : 0;
      const wOut = halfWidths[i] + sc;
      const wIn = halfWidths[i] * 0.85;
      const ht = halfThick * (0.6 + 0.4 * env);

      const pOut = v3AddScaled(spinePts[i], widthDir, wOut);
      const pIn = v3AddScaled(spinePts[i], widthDir, -wIn);

      topA.push(v3AddScaled(pOut, thickDir, ht));
      botA.push(v3AddScaled(pOut, thickDir, -ht));
      topB.push(v3AddScaled(pIn, thickDir, ht));
      botB.push(v3AddScaled(pIn, thickDir, -ht));
      upVecs.push(thickDir);
      outVecs.push(widthDir);
    }

    this.record(matBody, partId, () => {
      for (let i = 0; i < n - 1; i++) {
        const nF0 = upVecs[i];
        const nF1 = upVecs[i + 1];
        const nB0 = v3Mul(nF0, -1);
        const nB1 = v3Mul(nF1, -1);
        const nO0 = outVecs[i];
        const nO1 = outVecs[i + 1];
        const nI0 = v3Mul(nO0, -1);
        const nI1 = v3Mul(nO1, -1);

        // Front & back faces
        this.pushQuad(topA[i], topB[i], topB[i + 1], topA[i + 1], nF0, nF0, nF1, nF1);
        this.pushQuad(botB[i], botA[i], botA[i + 1], botB[i + 1], nB0, nB0, nB1, nB1);
        // Outer & inner side walls
        this.pushQuad(botA[i], topA[i], topA[i + 1], botA[i + 1], nO0, nO0, nO1, nO1);
        this.pushQuad(topB[i], botB[i], botB[i + 1], topB[i + 1], nI0, nI0, nI1, nI1);
      }
      // End caps
      this.pushFlatQuad(topA[0], botA[0], botB[0], topB[0]);
      this.pushFlatQuad(topB[n - 1], botB[n - 1], botA[n - 1], topA[n - 1]);
    });

    // Raised 3D gold hem running cleanly along BOTH outer and inner scalloped edges!
    if (matGold) {
      const trimR = Math.max(0.85, halfThick * 1.05);
      const outerEdge = spinePts.map((c, i) => {
        const u = i / (n - 1);
        const env = Math.sin(u * Math.PI);
        const sc = scallopAmp > 0 ? Math.abs(Math.sin(u * Math.PI * scallopCycles)) * scallopAmp * env : 0;
        return v3AddScaled(c, outVecs[i], halfWidths[i] + sc + 0.15);
      });
      const innerEdge = spinePts.map((c, i) => v3AddScaled(c, outVecs[i], -(halfWidths[i] * 0.85 + 0.1)));
      this.addTube(outerEdge, outerEdge.map(() => trimR), matGold, partId, 8, 1, true, true);
      this.addTube(innerEdge, innerEdge.map(() => trimR * 0.72), matGold, partId, 8, 1, true, true);
    }
  }

  /**
   * Flush WebGL2 2-Pass MRT pipeline and composite directly onto the target 2D canvas at `(ox, oy, scale)`.
   */
  flushTo2D(
    ctx: CanvasRenderingContext2D,
    ox: number,
    oy: number,
    scale: number,
    camW: number,
    camH: number,
    upOff: number,
    opts: {
      isLive?: boolean;
      outline?: boolean;
      rim?: boolean;
      inkWidth?: number;
      stickerWidth?: number;
      inkColor?: string;
      stickerColor?: string;
    } = {}
  ): void {
    const gl = this.gl;
    const glC = this.glCanvas;
    if (!gl || !glC || !this.prog3d || !this.progPost || !this.vao) return;

    let effPx = scale;
    if (ctx.getTransform) {
      const m = ctx.getTransform();
      effPx *= Math.hypot(m.a, m.b) || 1;
    }

    // Choose crisp supersampled FBO resolution (256x256 fixed thumb for small buttons, dynamic for live/viewer)
    let fbo: FboTarget;
    if (opts.isLive === false && effPx < 1.05 && this.fboThumb) {
      fbo = this.fboThumb;
    } else {
      const ss = effPx > 2.2 ? 1.25 : 1.75;
      const pw = Math.max(160, Math.min(1152, Math.round(camW * effPx * ss)));
      const ph = Math.max(160, Math.min(960, Math.round(camH * effPx * ss)));
      if (!this.fboLive || Math.abs(this.fboLive.w - pw) > 12 || Math.abs(this.fboLive.h - ph) > 12) {
        this.freeFbo(gl, this.fboLive);
        this.fboLive = this.makeFbo(gl, pw, ph);
      }
      fbo = this.fboLive;
    }

    const W = fbo.w;
    const H = fbo.h;
    if (glC.width < W || glC.height < H) {
      glC.width = Math.max(glC.width, W);
      glC.height = Math.max(glC.height, H);
    }

    // ---- Pass 1: 3D Rasterization into MRT FBO + 24-bit Z-Buffer ----
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo.fb);
    gl.disable(gl.SCISSOR_TEST);
    gl.viewport(0, 0, W, H);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.clearDepth(1.0);
    gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
    gl.clearBufferfv(gl.COLOR, 1, [0, 0, 0, 0]);
    gl.clear(gl.DEPTH_BUFFER_BIT);

    gl.useProgram(this.prog3d);
    gl.uniform1f(this.u3.uSE, SIN_E);
    gl.uniform1f(this.u3.uCE, COS_E);
    gl.uniform1f(this.u3.uCamW, camW);
    gl.uniform1f(this.u3.uCamH, camH);
    gl.uniform1f(this.u3.uUpOff, upOff);

    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vboPos);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.posBuf.subarray(0, this.vCount * 3));
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vboNrm);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.nrmBuf.subarray(0, this.vCount * 3));

    for (const b of this.batches) {
      const m = b.mat;
      gl.uniform3fv(this.u3.uBase, m.base);
      gl.uniform3fv(this.u3.uShade, m.shade);
      gl.uniform3fv(this.u3.uSpec, m.spec ?? m.base);
      gl.uniform1f(this.u3.uLitMode, m.litMode);
      gl.uniform1f(this.u3.uPartId, b.partId);
      gl.uniform1f(this.u3.uMatGroup, m.matGroup);
      gl.drawArrays(gl.TRIANGLES, b.start, b.count);
    }
    gl.bindVertexArray(null);

    // ---- Pass 2: Screen-Space Comic Ink + Paper-Sticker Post-Process ----
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const y0 = glC.height - H;
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0, y0, W, H);
    gl.viewport(0, y0, W, H);
    gl.disable(gl.DEPTH_TEST);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.useProgram(this.progPost);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, fbo.texColor);
    gl.uniform1i(this.uP.uCT, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, fbo.texMeta);
    gl.uniform1i(this.uP.uMT, 1);
    gl.uniform2f(this.uP.uTx, 1 / W, 1 / H);

    // Convert world-unit widths cleanly to FBO pixel units
    const pxPerWorld = W / camW;
    const inkWorld = opts.inkWidth ?? 1.95;
    const stickWorld = opts.stickerWidth ?? 2.85;
    gl.uniform1f(this.uP.uInkPx, Math.max(1.1, inkWorld * pxPerWorld));
    gl.uniform1f(this.uP.uStickPx, Math.max(1.4, stickWorld * pxPerWorld));
    gl.uniform1f(this.uP.uInnerPx, Math.max(0.95, inkWorld * 0.78 * pxPerWorld));
    gl.uniform1f(this.uP.uRimOn, opts.rim === false ? 0 : 1);
    gl.uniform1f(this.uP.uStickerOn, opts.outline === false ? 0 : 1);
    gl.uniform3fv(this.uP.uInkCol, hexToRgb01(opts.inkColor ?? '#242226'));
    gl.uniform3fv(this.uP.uStickCol, hexToRgb01(opts.stickerColor ?? '#F6F6F3'));

    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.SCISSOR_TEST);

    // Blit WebGL2 output directly onto the 2D canvas at exact orthographic alignment
    const dW = camW * scale;
    const dH = camH * scale;
    ctx.drawImage(glC, 0, 0, W, H, ox - dW * 0.5, oy - (dH * 0.5 + upOff * scale), dW, dH);
  }
}

export const sharedWebGLPetEngine = new WebGLPetEngine();
