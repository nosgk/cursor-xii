/**
 * Crisp 2x-SSAA WebGL2 2-Pass MRT 3D Pet Renderer Core (`WebGLPetCore`).
 *
 * Combines Luo Xiaohei's hardware 24-bit Z-buffer MRT architecture with:
 *  - Procedural per-pixel **skin-texture armor** rendered analytically in Pass 1 via GLSL `fwidth()`
 *    (zero separate protruding armor blocks, zero armor-vs-body clipping, vector-sharp gold/ink edges!)
 *  - Exact **2x physical-pixel integer supersampling** + pixel-snapped `drawImage` compositing
 *    (eliminates double-bilinear blur completely!)
 *  - Clean Pass 2 comic ink silhouette (`#242226`), unified `#F6F6F3` paper-sticker border,
 *    and seamless anatomical joint fusion (head/body/mane/limbs melt smoothly at roots while
 *    drawing crisp comic overlap lines only where foreground 3D parts pass in front of background parts).
 */

export const CATRIG_ELEV = (22 * Math.PI) / 180;
export const SIN_E = Math.sin(CATRIG_ELEV);
export const COS_E = Math.cos(CATRIG_ELEV);
const TAU = Math.PI * 2;

export type Vec3 = [number, number, number];
export type Vec4 = [number, number, number, number];

export interface MatDef {
  base: [number, number, number];
  shade: [number, number, number];
  /** 0 = unlit flat, 1 = crisp 2-tone cel shaded */
  litMode: 0 | 1;
  /** 0 = decal (no post rim erosion), 1 = fur/body/skin, 2 = accessory (ear/sash) */
  matGroup: 0 | 1 | 2;
}

export interface SkinPalette {
  fur: [number, number, number];
  furShade: [number, number, number];
  armor: [number, number, number];
  armorShade: [number, number, number];
  gold: [number, number, number];
  ink: [number, number, number];
  blush: [number, number, number];
}

export interface EllipticalFrame {
  c: Vec3;
  x: Vec3;
  y: Vec3;
  z: Vec3;
  rx: number;
  ry: number;
  /** Optional longitudinal parameter (e.g. spine t) for procedural skin textures */
  u?: number;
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
layout(location=2) in vec4 aUV;
uniform float uSE;
uniform float uCE;
uniform float uCamW;
uniform float uCamH;
uniform float uUpOff;
out vec3 vN;
out float vDist;
out vec4 vUV;
void main() {
  float up = aP.y * uCE - aP.z * uSE - uUpOff;
  float camDepth = aP.z * uCE + aP.y * uSE;
  vDist = 500.0 - camDepth;
  vN = aN;
  vUV = aUV;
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
in vec4 vUV;

uniform float uSE;
uniform float uCE;
uniform vec3 uBase;
uniform vec3 uShade;
uniform float uLitMode;
uniform float uPartId;
uniform float uMatGroup;
uniform vec3 uFur;
uniform vec3 uFurShade;
uniform vec3 uArmor;
uniform vec3 uArmorShade;
uniform vec3 uGold;
uniform vec3 uInk;
uniform vec3 uBlush;
uniform float uSitUp;
uniform float uHappy;
uniform float uEmber;
uniform float uTime;

layout(location=0) out vec4 oC;
layout(location=1) out vec4 oM;

// Crisp fwidth-antialiased mask: returns 1 inside (d < 0), 0 outside (d > 0)
float aaMask(float d) {
  float fw = max(fwidth(d), 1e-4);
  return 1.0 - smoothstep(-fw * 0.85, fw * 0.85, d);
}

// Crisp fwidth-antialiased stroke band of half-width hw around d == 0
float aaStroke(float d, float hw) {
  float ad = abs(d) - hw;
  float fw = max(fwidth(d), 1e-4);
  return 1.0 - smoothstep(-fw * 0.85, fw * 0.85, ad);
}

// Reference-art Maliketh gothic V-hood visor lower rim profile
float helmRimEl(float az) {
  float a = abs(az);
  if (a < 0.56) {
    return mix(0.015, 0.255, pow(a / 0.56, 0.86));
  }
  if (a < 0.96) {
    float u = (a - 0.56) / (0.96 - 0.56);
    return mix(0.255, 0.305, u) - sin(u * 3.14159) * 0.025;
  }
  float u = clamp((a - 0.96) / (1.58 - 0.96), 0.0, 1.0);
  return mix(0.305, 0.78, u * u);
}

void main() {
  vec3 n = normalize(vN);
  if (!gl_FrontFacing) n = -n;
  vec3 L = normalize(vec3(-0.42, 0.76, 0.48));
  vec3 V = normalize(vec3(0.0, uSE, uCE));
  vec3 H = normalize(L + V);
  float ndl = dot(n, L);
  float ndv = max(0.0, dot(n, V));
  float fres = pow(1.0 - ndv, 2.55);
  float spec = pow(max(0.0, dot(n, H)), 18.0);

  // Clean hand-drawn matte 2-tone cel shading matching the illustrated reference art
  float litFur = smoothstep(-0.16, 0.34, ndl);
  float litArm = smoothstep(-0.12, 0.30, ndl);
  float emberPulse = (0.78 + 0.22 * sin(uTime * 3.4)) * uEmber;

  vec3 furCol = mix(uFurShade, uFur, litFur);
  furCol = mix(furCol, vec3(1.0, 0.992, 0.985), fres * 0.14 * smoothstep(-0.1, 0.6, n.y));

  vec3 armCol = mix(uArmorShade, uArmor, litArm);
  // Subtle matte iron rim lift (no plasticky neon glow)
  armCol += vec3(0.14, 0.13, 0.15) * (spec * 0.12 + fres * 0.18);

  vec3 goldCol = mix(uGold * 0.80, uGold * 1.12, smoothstep(-0.22, 0.34, ndl)) + vec3(1.0, 0.96, 0.80) * spec * 0.18;

  vec3 col = uLitMode > 0.5 ? mix(uShade, uBase, litFur) : uBase;
  float skinId = floor(vUV.x + 0.5);
  float outMatGroup = uMatGroup;

  // -------- SKIN 1: Torso & Neck (Curved Black-Gold Hip Skirt + Chest Gorget + Fluffy White Mane/Belly) --------
  if (skinId == 1.0) {
    float t = vUV.y;
    float cA = vUV.z; // +1 = ventral belly, -1 = dorsal back
    float sA = vUV.w; // +1 = left, -1 = right
    float ang = atan(sA, cA);
    float frontW = max(0.0, cA);
    float backW = max(0.0, -cA);
    float scallop = cos(ang * 6.0) * 0.042;
    float shoulderZone = exp(-pow((abs(sA) - 0.92) / 0.26, 2.0)) * (0.45 + 0.55 * frontW);

    // Chest gorget / upper collar armor (clean matte charcoal with crisp antique gold rim)
    float tLow = 0.64 + frontW * 0.04 + scallop + shoulderZone * 0.12;
    float tHigh = 1.08 + frontW * 0.12 - shoulderZone * 0.10;
    float dCuirass = max(tLow - t, t - tHigh);
    float mCuirass = aaMask(dCuirass);

    // Iconic curved hip/rump skirt armor sweeping boldly across back & flanks (from reference art!)
    float rumpArch = pow(backW, 0.85) * 0.16;
    float vDip = pow(frontW, 1.35) * 0.08;
    float tWLow = -0.06 - vDip;
    float tWHigh = 0.24 + rumpArch - vDip * 0.18;
    float dWaist = max(tWLow - t, t - tWHigh);
    float mWaist = aaMask(dWaist);

    col = furCol;

    if (mCuirass > 0.001 || abs(dCuirass) < 0.05) {
      vec3 cCol = armCol;
      float tMidGold = mix(tLow, tHigh, 0.36) - frontW * 0.04;
      cCol = mix(cCol, goldCol, aaStroke(t - tMidGold, 0.022));
      cCol = mix(cCol, goldCol, aaStroke(t - (tHigh - 0.032), 0.024));
      cCol = mix(cCol, goldCol, aaStroke(t - (tLow + 0.024), 0.018));
      col = mix(col, cCol, mCuirass);
      col = mix(col, uInk, aaStroke(dCuirass, 0.014) * 0.90);
    }

    if (mWaist > 0.001 || abs(dWaist) < 0.05) {
      vec3 wCol = armCol;
      // Double parallel curved antique-gold trim arcs sweeping across the rump armor!
      wCol = mix(wCol, goldCol, aaStroke(t - (tWHigh - 0.026), 0.021));
      wCol = mix(wCol, goldCol, aaStroke(t - mix(tWLow, tWHigh, 0.48), 0.018));
      wCol = mix(wCol, goldCol, aaStroke(t - (tWLow + 0.030), 0.018));
      col = mix(col, wCol, mWaist);
      col = mix(col, uInk, aaStroke(dWaist, 0.014) * 0.90);
    }
  }

  // -------- SKIN 2: Forelimb (Multi-Stripe Black-Gold Bracers Leaving Fluffy White Paws!) --------
  else if (skinId == 2.0) {
    float t = vUV.y;
    col = furCol;
    float dBracer = max(0.36 - t, t - 0.85);
    float mBracer = aaMask(dBracer);
    if (mBracer > 0.001 || abs(dBracer) < 0.05) {
      vec3 bCol = armCol;
      bCol = mix(bCol, goldCol, aaStroke(t - 0.415, 0.018));
      bCol = mix(bCol, goldCol, aaStroke(t - 0.545, 0.017));
      bCol = mix(bCol, goldCol, aaStroke(t - 0.680, 0.017));
      bCol = mix(bCol, goldCol, aaStroke(t - 0.805, 0.019));
      col = mix(col, bCol, mBracer);
      col = mix(col, uInk, aaStroke(dBracer, 0.013) * 0.90);
    }
  }

  // -------- SKIN 3: Hindlimb (Full Armored Charcoal Thigh & Greave with Gold Filigree!) --------
  else if (skinId == 3.0) {
    float t = vUV.y;
    float cA = vUV.z;
    float sA = vUV.w;
    col = furCol;

    float dLegArmor = max(0.05 - t, t - 0.87);
    float mLegArmor = aaMask(dLegArmor);
    if (mLegArmor > 0.001 || abs(dLegArmor) < 0.05) {
      vec3 aCol = armCol;
      // Flowing antique-gold thigh & shin trim bands matching the reference art
      aCol = mix(aCol, goldCol, aaStroke(t - 0.145, 0.017));
      aCol = mix(aCol, goldCol, aaStroke(t - 0.285, 0.017));
      aCol = mix(aCol, goldCol, aaStroke(t - 0.560, 0.016));
      aCol = mix(aCol, goldCol, aaStroke(t - 0.720, 0.016));
      aCol = mix(aCol, goldCol, aaStroke(t - 0.835, 0.019));
      // Subtle vertical gold side-trim filigree along outer shin
      float sideFiligree = aaStroke(abs(sA) - 0.72, 0.065) * smoothstep(0.18, 0.24, t) * (1.0 - smoothstep(0.80, 0.86, t));
      aCol = mix(aCol, goldCol, sideFiligree * 0.85);
      col = mix(col, aCol, mLegArmor);
      col = mix(col, uInk, aaStroke(dLegArmor, 0.013) * 0.90);
    }

    if (cA > 0.08) {
      float du = (t - 0.39) / 0.125;
      float dv = sA / 0.68;
      float dDia = abs(du) + abs(dv) - 1.0;
      float mDia = aaMask(dDia);
      if (mDia > 0.001 || abs(dDia) < 0.25) {
        vec3 dCol = armCol;
        dCol = mix(dCol, goldCol, aaStroke(dDia + 0.16, 0.16));
        col = mix(col, dCol, mDia);
        col = mix(col, uInk, aaStroke(dDia, 0.10) * 0.90);
      }
    }
  }

  // -------- SKIN 4: Tied-Plume Tail --------
  else if (skinId == 4.0) {
    float u = vUV.y;
    float bandAt = vUV.z - 0.030;
    col = furCol;
    float dBand = abs(u - bandAt) - 0.064;
    float mBand = aaMask(dBand);
    if (mBand > 0.001 || abs(dBand) < 0.04) {
      vec3 rCol = armCol;
      rCol = mix(rCol, goldCol, aaStroke(u - (bandAt - 0.038), 0.018));
      rCol = mix(rCol, goldCol, aaStroke(u - (bandAt + 0.038), 0.018));
      col = mix(col, rCol, mBand);
      col = mix(col, uInk, aaStroke(dBand, 0.013) * 0.88);
    }
  }

  // -------- SKIN 5: Gothic Kite V-Hood Visor + Cheek Guards + Visor Slit + Blush --------
  else if (skinId == 5.0) {
    vec3 lp = vUV.yzw;
    float rXZ = max(length(lp.xz), 1e-4);
    float az = atan(lp.x, lp.z);
    float el = atan(lp.y, rXZ);
    float aAz = abs(az);

    col = furCol;

    float rEl = helmRimEl(az);
    float dBack = (-lp.z - 4.0 + pow(aAz, 1.12) * 4.4 - max(0.0, lp.y - 6.0) * 0.24) * 0.062;
    float dHood = max(rEl - el, dBack);
    float dNoseCut = (lp.z - 25.8) * 0.085;
    dHood = max(dHood, dNoseCut);
    float mHood = aaMask(dHood);

    float cgTop = rEl - 0.052;
    float cgBot = -0.47;
    float cgU = clamp((cgTop - el) / max(0.01, cgTop - cgBot), 0.0, 1.0);
    float cgCenter = mix(0.76, 0.72, cgU);
    float cgHalf = mix(0.185, 0.036, cgU);
    float dCheek = max(abs(aAz - cgCenter) - cgHalf, max(cgBot - el, el - cgTop));
    dCheek = max(dCheek, (-lp.z - 0.2) * 0.085);
    float mCheek = aaMask(dCheek);

    if (mHood < 0.5 && mCheek < 0.5 && lp.z > 13.0) {
      float bx = abs(lp.x) - 6.6;
      float by = lp.y - (-1.4);
      if (abs(bx) < 3.6 && abs(by) < 2.2) {
        float slash = 0.0;
        for (int s = -1; s <= 1; s++) {
          float ox = bx - float(s) * 1.38;
          float dTick = abs(ox - by * 0.40) - 0.34;
          float dLen = abs(by) - 1.32;
          slash = max(slash, aaMask(max(dTick, dLen)));
        }
        col = mix(col, uBlush, slash * mix(0.75, 0.95, uHappy));
      }
    }

    if (mHood > 0.001 || abs(dHood) < 0.09) {
      vec3 hCol = armCol;
      float goldRim = aaStroke(dHood + 0.037, 0.028);
      hCol = mix(hCol, goldCol, goldRim);
      float centerCrest = aaStroke(lp.x, 0.65) * smoothstep(-3.8, 1.5, lp.z);
      hCol = mix(hCol, goldCol, centerCrest);
      // Cute dark horizontal visor slit line across the brow (exact detail from reference art!)
      float slitX = abs(abs(lp.x) - 6.2) - 2.4;
      float slitY = abs(lp.y - 3.6) - 0.55;
      float mSlit = aaMask(max(slitX, slitY)) * smoothstep(10.0, 15.0, lp.z);
      hCol = mix(hCol, uInk * 0.6, mSlit * 0.85);

      col = mix(col, hCol, mHood);
      col = mix(col, uInk, aaStroke(dHood, 0.018) * 0.92);
    }

    if (mCheek > 0.001 || abs(dCheek) < 0.08) {
      vec3 cCol = armCol;
      float cgGold = aaStroke(dCheek + 0.030, 0.024);
      cCol = mix(cCol, goldCol, cgGold);
      col = mix(col, cCol, mCheek);
      col = mix(col, uInk, aaStroke(dCheek, 0.017) * 0.92);
    }
  }

  // -------- SKIN 6: Pointed Charcoal-Gold Armored Wolf Ears (Reference Art!) --------
  else if (skinId == 6.0) {
    float vTip = vUV.y;
    float uEdge = vUV.z;
    float isFront = vUV.w;
    col = armCol;
    float dRim = min(1.0 - abs(uEdge), 1.0 - vTip * 0.92);
    float mGold = aaMask(dRim - 0.17);
    col = mix(col, goldCol, mGold);
    if (isFront > 0.05) {
      float dInner = length(vec2(uEdge / 0.52, (vTip - 0.36) / 0.34)) - 1.0;
      vec3 innerCol = mix(uArmorShade * 0.72, uBlush * 0.62, 0.24);
      col = mix(col, innerCol, aaMask(dInner));
    }
  }

  // -------- SKIN 7: Short Rear Armored Tasset Strips (above fluffy tail) --------
  else if (skinId == 7.0) {
    float uAlong = vUV.y;
    float vAcross = abs(vUV.z);
    col = armCol;
    float mGold = aaMask(min(1.0 - vAcross, 1.0 - uAlong * 0.88) - 0.20);
    col = mix(col, goldCol, mGold);
  }

  oC = vec4(col, 1.0);
  float zs = clamp((vDist - 320.0) / 360.0, 0.0, 0.9999) * 255.0;
  oM = vec4(uPartId / 32.0, floor(zs) / 255.0, fract(zs), outMatGroup / 8.0);
}`;

const VS_POST = `#version 300 es
precision highp float;
out vec2 vU;
void main() {
  vec2 p = vec2((gl_VertexID & 1) * 4 - 1, (gl_VertexID & 2) * 2 - 1);
  vU = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}`;

// Fast (~10x fewer taps than old 256-tap border!) Destined Death Ember Rim + Obsidian Shadow Aura:
// Replaces the flat "black edge + white paper sticker border" with an atmospheric dark-fantasy edge
// that stays crisp and high-contrast on BOTH bright white windows and dark wallpapers/IDEs!
const FS_POST = `#version 300 es
precision highp float;
in vec2 vU;
uniform sampler2D uCT;
uniform sampler2D uMT;
uniform vec2 uTx;
uniform float uSs;
uniform float uInkPx;
uniform float uStickPx;
uniform float uInnerPx;
uniform float uRimOn;
uniform float uStickerOn;
uniform vec3 uInkCol;
uniform vec3 uStickCol;
uniform float uAuraMode;
uniform float uEmber;
uniform float uTime;
out vec4 fC;

float dZ(vec4 m) {
  return 320.0 + (m.g + m.b / 255.0) * 360.0;
}

bool isSeamlessFurJoint(float a, float b) {
  if ((a == 2.0 && (b == 1.0 || (b >= 3.0 && b <= 8.0))) ||
      (b == 2.0 && (a == 1.0 || (a >= 3.0 && a <= 8.0)))) return true;
  if ((a == 1.0 && b == 8.0) || (b == 1.0 && a == 8.0)) return true;
  return false;
}

// Evaluate one exact FBO subpixel (color + internal 3D overlap crease ink + outer crisp black ink)
vec4 evalSubpixel(vec2 uv) {
  vec4 c = texture(uCT, uv);
  vec4 m = texture(uMT, uv);

  if (c.a > 0.5) {
    float id = floor(m.r * 32.0 + 0.5);
    float mg = floor(m.a * 8.0 + 0.5);
    float z = dZ(m);

    if (mg < 0.5 || uRimOn < 0.5) {
      return c;
    }

    float ink = 0.0;
    float rd = max(1.0, uInnerPx);
    const vec2 OFF[8] = vec2[8](
      vec2(1.0, 0.0), vec2(-1.0, 0.0), vec2(0.0, 1.0), vec2(0.0, -1.0),
      vec2(0.707, 0.707), vec2(-0.707, 0.707), vec2(0.707, -0.707), vec2(-0.707, -0.707)
    );
    for (int k = 0; k < 8; k++) {
      vec2 u2 = uv + OFF[k] * uTx * rd;
      vec4 c2 = texture(uCT, u2);
      if (c2.a < 0.5) continue;
      vec4 m2 = texture(uMT, u2);
      float nid = floor(m2.r * 32.0 + 0.5);
      float nmg = floor(m2.a * 8.0 + 0.5);
      if (nmg < 0.5 || nid == id) continue;

      float dz = dZ(m2) - z;
      bool joint = isSeamlessFurJoint(id, nid);
      bool acc = (mg == 2.0 || nmg == 2.0);
      float th = acc ? 0.9 : (joint ? (uAuraMode > 1.5 ? 10.0 : 12.5) : (uAuraMode > 1.5 ? 2.6 : 3.2));
      float rp = acc ? 1.8 : (joint ? 4.8 : 2.8);
      float zf = clamp((dz - th) / rp, 0.0, 1.0);
      ink = max(ink, zf);
    }

    float creaseStrength = uAuraMode > 1.5 ? 0.84 : (uAuraMode > 0.5 ? 0.58 : 0.88);
    vec3 creaseCol = uAuraMode > 1.5 ? uInkCol : (uAuraMode > 0.5 ? vec3(0.11, 0.08, 0.12) : uInkCol);
    c.rgb = mix(c.rgb, creaseCol, ink * creaseStrength);
    return c;
  }

  // Outside opaque silhouette:
  if (uAuraMode > 1.5) {
    // Crisp Pure Black Comic Outline (黑边轮廓) — fast SDF contour
    if (uStickerOn < 0.5) {
      return vec4(0.0);
    }
    float inkW = max(1.25, uInkPx);
    float anyHit = 0.0;
    for (int k = 0; k < 8; k++) {
      float a = float(k) * 0.7853982;
      vec2 dir = vec2(cos(a), sin(a)) * uTx;
      anyHit = max(anyHit, texture(uCT, uv + dir * (inkW + 0.75)).a);
      if ((k & 1) == 0) {
        anyHit = max(anyHit, texture(uCT, uv + dir * (inkW * 0.48)).a);
      }
    }
    if (anyHit < 0.05) {
      return vec4(0.0);
    }
    float minD = inkW + 1.5;
    for (int r = 1; r <= 3; r++) {
      float rad = (inkW + 0.45) * (float(r) * 0.3333333);
      if (rad >= minD) break;
      for (int k = 0; k < 12; k++) {
        float a = float(k) * 0.5235988 + float(r) * 0.13;
        if (texture(uCT, uv + vec2(cos(a), sin(a)) * rad * uTx).a > 0.5) {
          minD = rad;
          break;
        }
      }
    }
    if (minD > inkW + 0.6) {
      return vec4(0.0);
    }
    float alpha = 1.0 - smoothstep(inkW - 0.55, inkW + 0.45, minD);
    return vec4(uInkCol, alpha);
  }

  if (uAuraMode > 0.5) {
    float haloW = max(2.2, uInkPx + uStickPx * 1.35);
    float nearMask = 0.0;
    for (int k = 0; k < 8; k++) {
      float a = float(k) * 0.7853982;
      vec2 dir = vec2(cos(a), sin(a)) * uTx;
      nearMask = max(nearMask, texture(uCT, uv + dir * haloW).a);
      nearMask = max(nearMask, texture(uCT, uv + dir * (haloW * 0.42)).a);
    }
    if (nearMask < 0.05) {
      return vec4(0.0);
    }
    float minD = haloW + 1.5;
    float softSum = 0.0;
    for (int r = 1; r <= 4; r++) {
      float rad = haloW * (float(r) * 0.25);
      for (int k = 0; k < 12; k++) {
        float a = float(k) * 0.5235988 + float(r) * 0.13;
        float hit = texture(uCT, uv + vec2(cos(a), sin(a)) * rad * uTx).a;
        softSum += hit * (1.2 - float(r) * 0.22);
        if (hit > 0.5 && rad < minD) minD = rad;
      }
    }
    float dNorm = clamp(minD / haloW, 0.0, 1.0);
    float blurGlow = clamp(softSum / 14.0, 0.0, 1.0);
    float edgeMask = 1.0 - smoothstep(0.10, 0.30, dNorm);
    float rimBand = smoothstep(0.08, 0.26, dNorm) * (1.0 - smoothstep(0.32, 0.68, dNorm));
    float shadowHalo = (1.0 - smoothstep(0.18, 1.0, dNorm)) * blurGlow;
    float wave = 0.5 + 0.5 * sin(uTime * 2.8 + uv.x * 11.0 - uv.y * 9.0);
    float emberAmt = clamp(uEmber, 0.22, 1.0);
    vec3 obsidian = vec3(0.075, 0.055, 0.085);
    vec3 antiqueGold = vec3(0.86, 0.67, 0.28);
    vec3 crimsonEmber = vec3(0.76, 0.13, 0.22);
    vec3 rimCol = mix(crimsonEmber, antiqueGold, clamp(uv.y * 0.85 + 0.15 - emberAmt * 0.25, 0.0, 1.0));
    rimCol = mix(rimCol, crimsonEmber * 1.25, wave * 0.35 * emberAmt);
    float outA = clamp(edgeMask * 0.82 + rimBand * (0.48 + 0.36 * emberAmt) + shadowHalo * 0.38, 0.0, 0.94);
    vec3 outCol = mix(obsidian, rimCol, clamp(rimBand * (0.72 + 0.28 * emberAmt) / max(0.001, outA), 0.0, 1.0));
    return vec4(outCol, outA);
  }

  float inkW = max(1.0, uInkPx);
  float stickW = uStickerOn > 0.5 ? max(0.0, uStickPx) : 0.0;
  float totalW = inkW + stickW;
  float anyHit = 0.0;
  for (int k = 0; k < 8; k++) {
    float a = float(k) * 0.7853982;
    vec2 dir = vec2(cos(a), sin(a)) * uTx;
    anyHit = max(anyHit, texture(uCT, uv + dir * totalW).a);
    anyHit = max(anyHit, texture(uCT, uv + dir * (totalW * 0.5)).a);
  }
  if (anyHit < 0.05) {
    return vec4(0.0);
  }
  float minD = totalW + 1.5;
  for (int r = 1; r <= 4; r++) {
    float rad = totalW * (float(r) * 0.25);
    if (rad >= minD) break;
    for (int k = 0; k < 16; k++) {
      float a = float(k) * 0.3926991;
      if (texture(uCT, uv + vec2(cos(a), sin(a)) * rad * uTx).a > 0.5) {
        minD = rad;
        break;
      }
    }
  }
  if (minD > totalW + 0.5) {
    return vec4(0.0);
  }
  if (stickW > 0.05) {
    float inkBlend = 1.0 - smoothstep(inkW - 0.5, inkW + 0.5, minD);
    vec3 col = mix(uStickCol, uInkCol, inkBlend);
    float alpha = 1.0 - smoothstep(totalW - 0.55, totalW + 0.45, minD);
    return vec4(col, alpha);
  } else {
    float alpha = 1.0 - smoothstep(inkW - 0.5, inkW + 0.5, minD);
    return vec4(uInkCol, alpha);
  }
}

void main() {
  if (uSs < 1.5) {
    fC = evalSubpixel(vU);
    return;
  }
  // True in-shader 2x2 SSAA resolve directly to 1x physical pixels (ZERO Canvas2D bilinear blur!)
  vec2 h = uTx * 0.5;
  vec4 s0 = evalSubpixel(vU + vec2(-h.x, -h.y));
  vec4 s1 = evalSubpixel(vU + vec2( h.x, -h.y));
  vec4 s2 = evalSubpixel(vU + vec2(-h.x,  h.y));
  vec4 s3 = evalSubpixel(vU + vec2( h.x,  h.y));
  float aSum = s0.a + s1.a + s2.a + s3.a;
  if (aSum < 0.001) {
    fC = vec4(0.0);
    return;
  }
  vec3 rgb = (s0.rgb * s0.a + s1.rgb * s1.a + s2.rgb * s2.a + s3.rgb * s3.a) / aSum;
  fC = vec4(rgb, aSum * 0.25);
}`;

// ==================== WebGL2 Engine & Procedural 3D Primitives ====================

const MAX_VERTS = 36000;
const ZERO_UV: Vec4 = [0, 0, 0, 0];
const CLEAR_ZERO = new Float32Array([0, 0, 0, 0]);

export class WebGLPetEngine {
  private glCanvas: HTMLCanvasElement | null = null;
  private gl: WebGL2RenderingContext | null = null;
  private initAttempted = false;
  private prog3d: WebGLProgram | null = null;
  private progPost: WebGLProgram | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private vboPos: WebGLBuffer | null = null;
  private vboNrm: WebGLBuffer | null = null;
  private vboUV: WebGLBuffer | null = null;
  private u3: Record<string, WebGLUniformLocation | null> = {};
  private uP: Record<string, WebGLUniformLocation | null> = {};
  private fboCache = new Map<string, FboTarget>();

  private posBuf = new Float32Array(MAX_VERTS * 3);
  private nrmBuf = new Float32Array(MAX_VERTS * 3);
  private uvBuf = new Float32Array(MAX_VERTS * 4);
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

    // NEAREST on both color & meta inside the 2x SSAA FBO preserves razor-sharp fwidth() borders!
    const texColor = makeTex(gl.NEAREST);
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

  private getOrMakeFbo(gl: WebGL2RenderingContext, w: number, h: number): FboTarget {
    const key = `${w}x${h}`;
    const existing = this.fboCache.get(key);
    if (existing) return existing;
    // Keep up to 2 exact-sized FBOs to bound GPU VRAM usage cleanly across windows
    if (this.fboCache.size >= 2) {
      const oldestKey = this.fboCache.keys().next().value!;
      const old = this.fboCache.get(oldestKey)!;
      gl.deleteFramebuffer(old.fb);
      gl.deleteTexture(old.texColor);
      gl.deleteTexture(old.texMeta);
      gl.deleteRenderbuffer(old.rbDepth);
      this.fboCache.delete(oldestKey);
    }
    const created = this.makeFbo(gl, w, h);
    this.fboCache.set(key, created);
    return created;
  }

  /** Releases cached MRT FBOs and shrinks the offscreen WebGL canvas when idle/hidden. */
  releaseGpuMemory(): void {
    const gl = this.gl;
    if (gl && !gl.isContextLost()) {
      for (const fbo of this.fboCache.values()) {
        gl.deleteFramebuffer(fbo.fb);
        gl.deleteTexture(fbo.texColor);
        gl.deleteTexture(fbo.texMeta);
        gl.deleteRenderbuffer(fbo.rbDepth);
      }
      this.fboCache.clear();
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    } else {
      this.fboCache.clear();
    }
    if (this.glCanvas && (this.glCanvas.width > 1 || this.glCanvas.height > 1)) {
      this.glCanvas.width = 1;
      this.glCanvas.height = 1;
    }
  }

  ensureReady(): boolean {
    if (this.gl && !this.gl.isContextLost()) return true;
    if (this.gl && this.gl.isContextLost()) {
      // Discard FBO/program handles belonging to the lost context before rebuilding
      this.fboCache.clear();
      this.gl = null;
      this.glCanvas = null;
      this.prog3d = null;
      this.progPost = null;
      this.vao = null;
      this.vboPos = null;
      this.vboNrm = null;
      this.vboUV = null;
      this.initAttempted = false;
    }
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

    for (const name of [
      'uSE', 'uCE', 'uCamW', 'uCamH', 'uUpOff',
      'uBase', 'uShade', 'uLitMode', 'uPartId', 'uMatGroup',
      'uFur', 'uFurShade', 'uArmor', 'uArmorShade', 'uGold', 'uInk', 'uBlush',
      'uSitUp', 'uHappy', 'uEmber', 'uTime',
    ]) {
      this.u3[name] = gl.getUniformLocation(prog3d, name);
    }
    for (const name of [
      'uCT', 'uMT', 'uTx', 'uSs', 'uInkPx', 'uStickPx', 'uInnerPx',
      'uRimOn', 'uStickerOn', 'uInkCol', 'uStickCol', 'uAuraMode', 'uEmber', 'uTime',
    ]) {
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

    this.vboUV = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vboUV);
    gl.bufferData(gl.ARRAY_BUFFER, this.uvBuf.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 0, 0);

    gl.bindVertexArray(null);
    return true;
  }

  beginFrame(): void {
    this.vCount = 0;
    this.batches.length = 0;
  }

  pushTri(
    a: Vec3, b: Vec3, c: Vec3,
    na: Vec3, nb: Vec3, nc: Vec3,
    uva: Vec4 = ZERO_UV, uvb: Vec4 = ZERO_UV, uvc: Vec4 = ZERO_UV
  ): void {
    if (this.vCount + 3 > MAX_VERTS) return;
    const o3 = this.vCount * 3;
    const o4 = this.vCount * 4;
    const p = this.posBuf;
    const n = this.nrmBuf;
    const u = this.uvBuf;
    p[o3] = a[0]; p[o3 + 1] = a[1]; p[o3 + 2] = a[2];
    p[o3 + 3] = b[0]; p[o3 + 4] = b[1]; p[o3 + 5] = b[2];
    p[o3 + 6] = c[0]; p[o3 + 7] = c[1]; p[o3 + 8] = c[2];
    n[o3] = na[0]; n[o3 + 1] = na[1]; n[o3 + 2] = na[2];
    n[o3 + 3] = nb[0]; n[o3 + 4] = nb[1]; n[o3 + 5] = nb[2];
    n[o3 + 6] = nc[0]; n[o3 + 7] = nc[1]; n[o3 + 8] = nc[2];
    u[o4] = uva[0]; u[o4 + 1] = uva[1]; u[o4 + 2] = uva[2]; u[o4 + 3] = uva[3];
    u[o4 + 4] = uvb[0]; u[o4 + 5] = uvb[1]; u[o4 + 6] = uvb[2]; u[o4 + 7] = uvb[3];
    u[o4 + 8] = uvc[0]; u[o4 + 9] = uvc[1]; u[o4 + 10] = uvc[2]; u[o4 + 11] = uvc[3];
    this.vCount += 3;
  }

  pushQuad(
    a: Vec3, b: Vec3, c: Vec3, d: Vec3,
    na: Vec3, nb: Vec3, nc: Vec3, nd: Vec3,
    uva: Vec4 = ZERO_UV, uvb: Vec4 = ZERO_UV, uvc: Vec4 = ZERO_UV, uvd: Vec4 = ZERO_UV
  ): void {
    this.pushTri(a, b, c, na, nb, nc, uva, uvb, uvc);
    this.pushTri(a, c, d, na, nc, nd, uva, uvc, uvd);
  }

  pushFlatQuad(a: Vec3, b: Vec3, c: Vec3, d: Vec3, uv: Vec4 = ZERO_UV): void {
    const fn = v3Nrm(v3Cross(v3Sub(b, a), v3Sub(c, a)), [0, 1, 0]);
    this.pushQuad(a, b, c, d, fn, fn, fn, fn, uv, uv, uv, uv);
  }

  record(mat: MatDef, partId: number, build: () => void): void {
    const start = this.vCount;
    build();
    if (this.vCount > start) {
      this.batches.push({ start, count: this.vCount - start, mat, partId });
    }
  }

  // ==================== High-Level 3D Skin-Textured Solid Primitives ====================

  /**
   * Smooth Catmull-Rom + Parallel-Transport swept tube with optional procedural skin UV mapping!
   * When `uvFn(uAlong, cosAng, sinAng)` is provided, passes seamless 360° anatomical coordinates
   * oriented against an optional reference direction `refDir` (e.g. front-outer stifle direction!).
   */
  addTube(
    pts: Vec3[],
    radii: number[],
    mat: MatDef,
    partId: number,
    seg = 16,
    sub = 3,
    options: {
      capStart?: boolean;
      capEnd?: boolean;
      uStart?: number;
      uEnd?: number;
      uKeys?: number[];
      refDir?: Vec3;
      uvFn?: (uAlong: number, cosAng: number, sinAng: number) => Vec4;
    } = {}
  ): void {
    if (pts.length < 2) return;
    const capStart = options.capStart !== false;
    const capEnd = options.capEnd !== false;
    const uKeys = options.uKeys && options.uKeys.length === pts.length ? options.uKeys : null;
    const uStart = uKeys ? uKeys[0] : (options.uStart ?? 0);
    const uEnd = uKeys ? uKeys[uKeys.length - 1] : (options.uEnd ?? 1);
    const uvFn = options.uvFn;

    this.record(mat, partId, () => {
      const P: Vec3[] = [];
      const R: number[] = [];
      const U: number[] = [];
      const totalSegs = pts.length - 1;
      for (let i = 0; i < totalSegs; i++) {
        const a = pts[Math.max(0, i - 1)];
        const b = pts[i];
        const c = pts[i + 1];
        const d = pts[Math.min(pts.length - 1, i + 2)];
        const uk0 = uKeys ? uKeys[i] : uStart + (uEnd - uStart) * (i / totalSegs);
        const uk1 = uKeys ? uKeys[i + 1] : uStart + (uEnd - uStart) * ((i + 1) / totalSegs);
        for (let k = 0; k < sub; k++) {
          const t = k / sub;
          const t2 = t * t;
          const t3 = t2 * t;
          P.push([
            0.5 * (2 * b[0] + (c[0] - a[0]) * t + (2 * a[0] - 5 * b[0] + 4 * c[0] - d[0]) * t2 + (3 * b[0] - a[0] - 3 * c[0] + d[0]) * t3),
            0.5 * (2 * b[1] + (c[1] - a[1]) * t + (2 * a[1] - 5 * b[1] + 4 * c[1] - d[1]) * t2 + (3 * b[1] - a[1] - 3 * c[1] + d[1]) * t3),
            0.5 * (2 * b[2] + (c[2] - a[2]) * t + (2 * a[2] - 5 * b[2] + 4 * c[2] - d[2]) * t2 + (3 * b[2] - a[2] - 3 * c[2] + d[2]) * t3),
          ]);
          const sm = t2 * (3 - 2 * t);
          R.push(radii[i] * (1 - sm) + radii[i + 1] * sm);
          U.push(uk0 + (uk1 - uk0) * t);
        }
      }
      P.push(pts[pts.length - 1]);
      R.push(radii[radii.length - 1]);
      U.push(uEnd);

      const T: Vec3[] = P.map((_, i) => v3Nrm(v3Sub(P[Math.min(P.length - 1, i + 1)], P[Math.max(0, i - 1)]), [0, 1, 0]));
      const rings: Array<[Vec3, Vec3, number, number]> = [];
      if (capStart) {
        for (let j = 1; j <= 3; j++) {
          const a = (j * Math.PI) / 8;
          rings.push([v3AddScaled(P[0], T[0], -R[0] * Math.cos(a)), T[0], R[0] * Math.sin(a), uStart]);
        }
      }
      for (let i = 0; i < P.length; i++) rings.push([P[i], T[i], R[i], U[i]]);
      if (capEnd) {
        const last = P.length - 1;
        for (let j = 1; j <= 3; j++) {
          const a = (j * Math.PI) / 8;
          rings.push([v3AddScaled(P[last], T[last], R[last] * Math.sin(a)), T[last], R[last] * Math.cos(a), uEnd]);
        }
      }

      let n: Vec3;
      if (options.refDir) {
        const proj = v3AddScaled(options.refDir, T[0], -v3Dot(options.refDir, T[0]));
        n = v3Len(proj) > 1e-4 ? v3Nrm(proj) : v3Ortho(T[0]);
      } else {
        n = v3Ortho(T[0]);
      }
      let prev = T[0];
      const grid: Vec3[][] = [];
      const nGrid: Vec3[][] = [];
      const uvGrid: Vec4[][] = [];

      for (const [c, t, r, uVal] of rings) {
        if (options.refDir) {
          const proj = v3AddScaled(options.refDir, t, -v3Dot(options.refDir, t));
          if (v3Len(proj) > 0.12) {
            n = v3Nrm(proj);
          } else {
            const dd = Math.max(-1, Math.min(1, v3Dot(prev, t)));
            if (dd < 0.9999) {
              const ax = v3Cross(prev, t);
              if (v3Len(ax) > 1e-5) n = v3RotAxis(n, v3Nrm(ax), Math.acos(dd));
            }
            n = v3Nrm(v3AddScaled(n, t, -v3Dot(n, t)), v3Ortho(t));
          }
        } else {
          const dd = Math.max(-1, Math.min(1, v3Dot(prev, t)));
          if (dd < 0.9999) {
            const ax = v3Cross(prev, t);
            if (v3Len(ax) > 1e-5) n = v3RotAxis(n, v3Nrm(ax), Math.acos(dd));
          }
          n = v3Nrm(v3AddScaled(n, t, -v3Dot(n, t)), v3Ortho(t));
        }
        prev = t;
        const b = v3Cross(t, n);
        const row: Vec3[] = [];
        const nRow: Vec3[] = [];
        const uRow: Vec4[] = [];
        for (let k = 0; k < seg; k++) {
          const a = (TAU * k) / seg;
          const ca = Math.cos(a);
          const sa = Math.sin(a);
          const dr: Vec3 = [n[0] * ca + b[0] * sa, n[1] * ca + b[1] * sa, n[2] * ca + b[2] * sa];
          row.push([c[0] + dr[0] * r, c[1] + dr[1] * r, c[2] + dr[2] * r]);
          nRow.push(dr);
          uRow.push(uvFn ? uvFn(uVal, ca, sa) : ZERO_UV);
        }
        grid.push(row);
        nGrid.push(nRow);
        uvGrid.push(uRow);
      }

      for (let i = 0; i < grid.length - 1; i++) {
        for (let k = 0; k < seg; k++) {
          const k2 = (k + 1) % seg;
          this.pushQuad(
            grid[i][k], grid[i][k2], grid[i + 1][k2], grid[i + 1][k],
            nGrid[i][k], nGrid[i][k2], nGrid[i + 1][k2], nGrid[i + 1][k],
            uvGrid[i][k], uvGrid[i][k2], uvGrid[i + 1][k2], uvGrid[i + 1][k]
          );
        }
      }

      if (capStart) {
        const pS = v3AddScaled(P[0], T[0], -R[0]);
        const nS = v3Mul(T[0], -1);
        const uvS = uvFn ? uvFn(uStart, 0, 0) : ZERO_UV;
        for (let k = 0; k < seg; k++) {
          const k2 = (k + 1) % seg;
          this.pushTri(pS, grid[0][k2], grid[0][k], nS, nGrid[0][k2], nGrid[0][k], uvS, uvGrid[0][k2], uvGrid[0][k]);
        }
      }
      if (capEnd) {
        const lastP = P.length - 1;
        const pE = v3AddScaled(P[lastP], T[lastP], R[lastP]);
        const nE = T[lastP];
        const la = grid.length - 1;
        const uvE = uvFn ? uvFn(uEnd, 0, 0) : ZERO_UV;
        for (let k = 0; k < seg; k++) {
          const k2 = (k + 1) % seg;
          this.pushTri(pE, grid[la][k], grid[la][k2], nE, nGrid[la][k], nGrid[la][k2], uvE, uvGrid[la][k], uvGrid[la][k2]);
        }
      }
    });
  }

  /**
   * Sweeps oriented elliptical cross-sections (e.g. canine torso/neck with flush chest/waist armor skin!)
   * Angle convention: `ang = 0` is along `-y` (ventral belly/sternum), `ang = +π/2` is along `+x` (left flank).
   */
  addEllipticalLoft(
    frames: EllipticalFrame[],
    mat: MatDef,
    partId: number,
    seg = 22,
    capStart = true,
    capEnd = true,
    uvFn?: (uVal: number, cosAng: number, sinAng: number) => Vec4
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
            x: f0.x, y: f0.y, z: f0.z,
            rx: f0.rx * s, ry: f0.ry * s,
            u: (f0.u ?? 0) - 0.08 * Math.cos(a),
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
            x: fL.x, y: fL.y, z: fL.z,
            rx: fL.rx * s, ry: fL.ry * s,
            u: (fL.u ?? 1) + 0.08 * Math.sin(a),
          });
        }
      }

      const grid: Vec3[][] = [];
      const nGrid: Vec3[][] = [];
      const uvGrid: Vec4[][] = [];

      for (const rf of rings) {
        const row: Vec3[] = [];
        const nRow: Vec3[] = [];
        const uRow: Vec4[] = [];
        const irx = 1 / Math.max(0.2, rf.rx);
        const iry = 1 / Math.max(0.2, rf.ry);
        const uVal = rf.u ?? 0;
        for (let k = 0; k < seg; k++) {
          const ang = (TAU * k) / seg;
          const ca = Math.cos(ang); // +1 = ventral (-y), -1 = dorsal (+y)
          const sa = Math.sin(ang); // +1 = left (+x), -1 = right (-x)
          const p: Vec3 = [
            rf.c[0] + rf.x[0] * sa * rf.rx - rf.y[0] * ca * rf.ry,
            rf.c[1] + rf.x[1] * sa * rf.rx - rf.y[1] * ca * rf.ry,
            rf.c[2] + rf.x[2] * sa * rf.rx - rf.y[2] * ca * rf.ry,
          ];
          const n = v3Nrm([
            rf.x[0] * sa * irx - rf.y[0] * ca * iry,
            rf.x[1] * sa * irx - rf.y[1] * ca * iry,
            rf.x[2] * sa * irx - rf.y[2] * ca * iry,
          ]);
          row.push(p);
          nRow.push(n);
          uRow.push(uvFn ? uvFn(uVal, ca, sa) : ZERO_UV);
        }
        grid.push(row);
        nGrid.push(nRow);
        uvGrid.push(uRow);
      }

      for (let i = 0; i < grid.length - 1; i++) {
        for (let k = 0; k < seg; k++) {
          const k2 = (k + 1) % seg;
          this.pushQuad(
            grid[i][k], grid[i][k2], grid[i + 1][k2], grid[i + 1][k],
            nGrid[i][k], nGrid[i][k2], nGrid[i + 1][k2], nGrid[i + 1][k],
            uvGrid[i][k], uvGrid[i][k2], uvGrid[i + 1][k2], uvGrid[i + 1][k]
          );
        }
      }

      if (capStart && (f0.rx > 0.25 || f0.ry > 0.25)) {
        const rCap = (f0.rx + f0.ry) * 0.48;
        const pS = v3AddScaled(f0.c, f0.z, -rCap);
        const nS = v3Mul(f0.z, -1);
        const uvS = uvFn ? uvFn((f0.u ?? 0) - 0.1, 0, 0) : ZERO_UV;
        for (let k = 0; k < seg; k++) {
          const k2 = (k + 1) % seg;
          this.pushTri(pS, grid[0][k2], grid[0][k], nS, nGrid[0][k2], nGrid[0][k], uvS, uvGrid[0][k2], uvGrid[0][k]);
        }
      }
      if (capEnd && (fL.rx > 0.25 || fL.ry > 0.25)) {
        const rCap = (fL.rx + fL.ry) * 0.48;
        const pE = v3AddScaled(fL.c, fL.z, rCap);
        const nE = fL.z;
        const la = grid.length - 1;
        const uvE = uvFn ? uvFn((fL.u ?? 1) + 0.1, 0, 0) : ZERO_UV;
        for (let k = 0; k < seg; k++) {
          const k2 = (k + 1) % seg;
          this.pushTri(pE, grid[la][k], grid[la][k2], nE, nGrid[la][k], nGrid[la][k2], uvE, uvGrid[la][k], uvGrid[la][k2]);
        }
      }
    });
  }

  /**
   * Smooth 3D ellipsoid with optional custom shape function and optional per-vertex procedural skin UV callback.
   */
  addEllipsoid(
    toWorld: (local: Vec3) => Vec3,
    center: Vec3,
    radii: Vec3,
    mat: MatDef,
    partId: number,
    options: {
      shapeFn?: (dx: number, dy: number, dz: number) => Vec3;
      uvFn?: (localPt: Vec3) => Vec4;
      n?: number;
    } = {}
  ): void {
    const n = options.n ?? 24;
    const shapeFn = options.shapeFn;
    const uvFn = options.uvFn;
    this.record(mat, partId, () => {
      const rows = n >> 1;
      const w0 = toWorld(center);
      const grid: Vec3[][] = [];
      const nGrid: Vec3[][] = [];
      const uvGrid: Vec4[][] = [];
      for (let i = 0; i <= rows; i++) {
        const el = (Math.PI * i) / rows - Math.PI * 0.5;
        const ce = Math.cos(el);
        const se = Math.sin(el);
        const row: Vec3[] = [];
        const nRow: Vec3[] = [];
        const uRow: Vec4[] = [];
        for (let j = 0; j < n; j++) {
          const az = (TAU * j) / n;
          let d: Vec3 = [ce * Math.sin(az), se, ce * Math.cos(az)];
          if (shapeFn) d = shapeFn(d[0], d[1], d[2]);
          const lp: Vec3 = [center[0] + d[0] * radii[0], center[1] + d[1] * radii[1], center[2] + d[2] * radii[2]];
          const wp = toWorld(lp);
          row.push(wp);
          nRow.push(v3Nrm(v3Sub(wp, w0), [0, 1, 0]));
          uRow.push(uvFn ? uvFn(lp) : ZERO_UV);
        }
        grid.push(row);
        nGrid.push(nRow);
        uvGrid.push(uRow);
      }
      for (let i = 0; i < rows; i++) {
        for (let j = 0; j < n; j++) {
          const j2 = (j + 1) % n;
          this.pushQuad(
            grid[i][j], grid[i][j2], grid[i + 1][j2], grid[i + 1][j],
            nGrid[i][j], nGrid[i][j2], nGrid[i + 1][j2], nGrid[i + 1][j],
            uvGrid[i][j], uvGrid[i][j2], uvGrid[i + 1][j2], uvGrid[i + 1][j]
          );
        }
      }
    });
  }

  /**
   * Sleek thin 3D ribbon (`ひらひら`) with flush procedural gold hem border (`skinId = 7`, ZERO bulky tubes!).
   */
  addSkinRibbon(
    spinePts: Vec3[],
    halfWidths: number[],
    halfThick: number,
    upRef: Vec3,
    scallopAmp: number,
    scallopCycles: number,
    mat: MatDef,
    partId: number
  ): void {
    const n = spinePts.length;
    if (n < 2) return;

    const topA: Vec3[] = [];
    const topB: Vec3[] = [];
    const botA: Vec3[] = [];
    const botB: Vec3[] = [];
    const nF: Vec3[] = [];
    const nO: Vec3[] = [];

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
      const ht = halfThick * (0.65 + 0.35 * env);

      const pOut = v3AddScaled(spinePts[i], widthDir, wOut);
      const pIn = v3AddScaled(spinePts[i], widthDir, -wIn);

      topA.push(v3AddScaled(pOut, thickDir, ht));
      botA.push(v3AddScaled(pOut, thickDir, -ht));
      topB.push(v3AddScaled(pIn, thickDir, ht));
      botB.push(v3AddScaled(pIn, thickDir, -ht));
      nF.push(thickDir);
      nO.push(widthDir);
    }

    this.record(mat, partId, () => {
      for (let i = 0; i < n - 1; i++) {
        const u0 = i / (n - 1);
        const u1 = (i + 1) / (n - 1);
        const uvOut0: Vec4 = [7, u0, 1, 0];
        const uvIn0: Vec4 = [7, u0, -1, 0];
        const uvOut1: Vec4 = [7, u1, 1, 0];
        const uvIn1: Vec4 = [7, u1, -1, 0];
        const nB0 = v3Mul(nF[i], -1);
        const nB1 = v3Mul(nF[i + 1], -1);
        const nI0 = v3Mul(nO[i], -1);
        const nI1 = v3Mul(nO[i + 1], -1);

        this.pushQuad(topA[i], topB[i], topB[i + 1], topA[i + 1], nF[i], nF[i], nF[i + 1], nF[i + 1], uvOut0, uvIn0, uvIn1, uvOut1);
        this.pushQuad(botB[i], botA[i], botA[i + 1], botB[i + 1], nB0, nB0, nB1, nB1, uvIn0, uvOut0, uvOut1, uvIn1);
        this.pushQuad(botA[i], topA[i], topA[i + 1], botA[i + 1], nO[i], nO[i], nO[i + 1], nO[i + 1], uvOut0, uvOut0, uvOut1, uvOut1);
        this.pushQuad(topB[i], botB[i], botB[i + 1], topB[i + 1], nI0, nI0, nI1, nI1, uvIn0, uvIn0, uvIn1, uvIn1);
      }
      this.pushFlatQuad(topA[0], botA[0], botB[0], topB[0], [7, 0, 1, 0]);
      this.pushFlatQuad(topB[n - 1], botB[n - 1], botA[n - 1], topA[n - 1], [7, 1, 1, 0]);
    });
  }

  /**
   * Flush WebGL2 2-Pass MRT pipeline at EXACT 2x physical-pixel supersampling and
   * blit cleanly onto the target 2D canvas with pixel-snapped destination coordinates!
   */
  flushTo2D(
    ctx: CanvasRenderingContext2D,
    ox: number,
    oy: number,
    scale: number,
    camW: number,
    camH: number,
    upOff: number,
    skinPal: SkinPalette,
    opts: {
      sitUp?: number;
      happy?: number;
      outline?: boolean;
      rim?: boolean;
      inkWidth?: number;
      stickerWidth?: number;
      inkColor?: string;
      stickerColor?: string;
      auraMode?: 'destined-death' | 'black-ink' | 'sticker';
      ember?: number;
      timeSec?: number;
    } = {}
  ): void {
    const gl = this.gl;
    const glC = this.glCanvas;
    if (!gl || !glC || !this.prog3d || !this.progPost || !this.vao) return;

    const m = ctx.getTransform ? ctx.getTransform() : { a: 1, b: 0 };
    const dpr = Math.hypot(m.a, m.b) || 1;
    const dW = camW * scale;
    const dH = camH * scale;

    // Exact physical pixel dimensions on target 2D canvas.
    // On HiDPI screens (dpr >= 1.35), 1:1 physical pixels are already supersampled; reserve 2x SSAA for 1x displays & small icons!
    const physW = Math.max(48, Math.min(768, Math.round(dW * dpr)));
    const physH = Math.max(48, Math.min(768, Math.round(dH * dpr)));
    const ss = dpr < 1.35 && physW <= 420 && physH <= 420 ? 2 : 1;
    const W = physW * ss;
    const H = physH * ss;
    const ember = opts.ember ?? 0.35;
    const timeSec = opts.timeSec ?? 0;
    const useAura = opts.auraMode === 'black-ink' ? 2 : opts.auraMode === 'destined-death' ? 1 : 0;

    const fbo = this.getOrMakeFbo(gl, W, H);
    if (glC.width < physW || glC.height < physH) {
      glC.width = Math.max(glC.width, physW);
      glC.height = Math.max(glC.height, physH);
    }

    // ---- Pass 1: 3D Geometry + Procedural fwidth() Skin-Texture Armor ----
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo.fb);
    gl.disable(gl.SCISSOR_TEST);
    gl.viewport(0, 0, W, H);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.clearDepth(1.0);
    gl.clearBufferfv(gl.COLOR, 0, CLEAR_ZERO);
    gl.clearBufferfv(gl.COLOR, 1, CLEAR_ZERO);
    gl.clear(gl.DEPTH_BUFFER_BIT);

    gl.useProgram(this.prog3d);
    gl.uniform1f(this.u3.uSE, SIN_E);
    gl.uniform1f(this.u3.uCE, COS_E);
    gl.uniform1f(this.u3.uCamW, camW);
    gl.uniform1f(this.u3.uCamH, camH);
    gl.uniform1f(this.u3.uUpOff, upOff);
    gl.uniform3fv(this.u3.uFur, skinPal.fur);
    gl.uniform3fv(this.u3.uFurShade, skinPal.furShade);
    gl.uniform3fv(this.u3.uArmor, skinPal.armor);
    gl.uniform3fv(this.u3.uArmorShade, skinPal.armorShade);
    gl.uniform3fv(this.u3.uGold, skinPal.gold);
    gl.uniform3fv(this.u3.uInk, skinPal.ink);
    gl.uniform3fv(this.u3.uBlush, skinPal.blush);
    gl.uniform1f(this.u3.uSitUp, opts.sitUp ?? 0);
    gl.uniform1f(this.u3.uHappy, opts.happy ?? 0);
    gl.uniform1f(this.u3.uEmber, ember);
    gl.uniform1f(this.u3.uTime, timeSec);

    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vboPos);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.posBuf.subarray(0, this.vCount * 3));
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vboNrm);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.nrmBuf.subarray(0, this.vCount * 3));
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vboUV);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.uvBuf.subarray(0, this.vCount * 4));

    for (const b of this.batches) {
      const mt = b.mat;
      gl.uniform3fv(this.u3.uBase, mt.base);
      gl.uniform3fv(this.u3.uShade, mt.shade);
      gl.uniform1f(this.u3.uLitMode, mt.litMode);
      gl.uniform1f(this.u3.uPartId, b.partId);
      gl.uniform1f(this.u3.uMatGroup, mt.matGroup);
      gl.drawArrays(gl.TRIANGLES, b.start, b.count);
    }
    gl.bindVertexArray(null);

    // ---- Pass 2: In-Shader 2x2 SSAA Resolve directly at 1:1 physical pixels (physW x physH) ----
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const y0 = glC.height - physH;
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0, y0, physW, physH);
    gl.viewport(0, y0, physW, physH);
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
    gl.uniform1f(this.uP.uSs, ss);

    const pxPerWorld = W / camW;
    const inkWorld = opts.inkWidth ?? 1.4;
    const stickWorld = opts.stickerWidth ?? 2.4;
    gl.uniform1f(this.uP.uInkPx, Math.max(1.25 * ss, inkWorld * pxPerWorld));
    gl.uniform1f(this.uP.uStickPx, Math.max(1.4 * ss, stickWorld * pxPerWorld));
    gl.uniform1f(this.uP.uInnerPx, Math.max(1.0 * ss, inkWorld * 0.65 * pxPerWorld));
    gl.uniform1f(this.uP.uRimOn, opts.rim === false ? 0 : 1);
    gl.uniform1f(this.uP.uStickerOn, opts.outline === false ? 0 : 1);
    gl.uniform3fv(this.uP.uInkCol, hexToRgb01(opts.inkColor ?? '#1C1A20'));
    gl.uniform3fv(this.uP.uStickCol, hexToRgb01(opts.stickerColor ?? '#F6F6F3'));
    gl.uniform1f(this.uP.uAuraMode, useAura);
    gl.uniform1f(this.uP.uEmber, ember);
    gl.uniform1f(this.uP.uTime, timeSec);

    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.SCISSOR_TEST);

    // 1:1 BIT-EXACT physical-pixel blit (accounts for any prior ctx.translate -> ZERO Canvas2D blur!)
    const tx = typeof (m as DOMMatrix).e === 'number' ? (m as DOMMatrix).e : 0;
    const ty = typeof (m as DOMMatrix).f === 'number' ? (m as DOMMatrix).f : 0;
    const destX = (Math.round((ox - dW * 0.5) * dpr + tx) - tx) / dpr;
    const destY = (Math.round((oy - (dH * 0.5 + upOff * scale)) * dpr + ty) - ty) / dpr;
    const destW = physW / dpr;
    const destH = physH / dpr;
    const prevSmooth = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(glC, 0, 0, physW, physH, destX, destY, destW, destH);
    ctx.imageSmoothingEnabled = prevSmooth;
  }
}

export const sharedWebGLPetEngine = new WebGLPetEngine();
