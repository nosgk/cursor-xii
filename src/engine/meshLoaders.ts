/**
 * Zero-dependency 3D mesh loaders for Wavefront `.obj` (+ `.mtl`) and binary glTF 2.0 `.glb`.
 *
 * Allows users and external 3D tools (Blender, Blockbench, MagicaVoxel, Tripo3D, Meshy, etc.)
 * to package real 3D meshes inside a `.zip` file and have Cursor XII automatically parse,
 * normalize, bind to 3D skeleton bones, and render them with cel-shading + thick cartoon ink
 * outlines + `#F6F6F3` paper-sticker borders.
 */

import type { Rig3DBoneName, Rig3DMaterialSpec } from './rig3dSchema';

export interface CompiledMesh3D {
  name: string;
  bone: Rig3DBoneName;
  /** Flat XYZ vertex buffer: length = vertexCount * 3 */
  vertices: Float32Array;
  /** Flat triangle index buffer: length = triCount * 3 */
  triangles: Uint32Array;
  /** Material index per triangle (length = triCount) */
  faceMaterials: Uint16Array;
  materials: Rig3DMaterialSpec[];
  /** Explicit vertex index pairs [i0, i1, ...] to render as bright gold/accent trim edges */
  trimEdges?: Uint32Array;
  doubleSided?: boolean;
  depthBias?: number;
  outlineScale?: number;
}

const MAX_TRIANGLES_PER_MESH = 12000;

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function rgbFloatToHex(r: number, g: number, b: number): string {
  const rr = clampByte(r * 255);
  const gg = clampByte(g * 255);
  const bb = clampByte(b * 255);
  return `#${((1 << 24) | (rr << 16) | (gg << 8) | bb).toString(16).slice(1)}`;
}

export function shadeHex(hex: string, factor: number, warmShift = 0): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return '#6e6a6d';
  const v = parseInt(m[1], 16);
  const r = clampByte(((v >> 16) & 255) * factor + warmShift * 10);
  const g = clampByte(((v >> 8) & 255) * factor);
  const b = clampByte((v & 255) * factor + warmShift * 4);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

function makeCelMaterial(fill: string, doubleSided = false): Rig3DMaterialSpec {
  return {
    fill,
    shade: shadeHex(fill, 0.78, 0.4),
    highlight: shadeHex(fill, 1.12, 0),
    outline: '#242226',
    doubleSided,
  };
}

/**
 * Infers which 3D skeleton bone a mesh file or glTF node belongs to based on its name.
 */
export function inferBoneFromMeshName(name: string): Rig3DBoneName {
  const n = name.toLowerCase().replace(/[^a-z0-9]+/g, '_');

  if (/(sword|blade|weapon|staff|hammer|axe|prop|wand|spear|knife)/.test(n)) return 'weapon';
  if (/(ear_?l|left_?ear|l_?ear)/.test(n)) return 'earL';
  if (/(ear_?r|right_?ear|r_?ear)/.test(n)) return 'earR';
  if (/(tail|plume)/.test(n)) return 'tail';
  if (/(head|skull|helm|helmet|face|snout|muzzle|hat|crown|mane|hair|horn|mask)/.test(n)) return 'head';
  if (/(neck|collar|scarf)/.test(n)) return 'neck';
  if (/(chest|cuirass|torso|upper_?body|cape|wing|back|armor|body)/.test(n)) return 'chest';
  if (/(pelvis|hip|waist|skirt|butt|belly|tummy|tasset)/.test(n)) return 'pelvis';
  if (/(spine|mid)/.test(n)) return 'spine';

  const isFront = /(front|fl|fr|arm|hand|fore|f_)/.test(n);
  const isBack = /(back|hind|bl|br|thigh|rear|b_)/.test(n);
  const isLeft = /(^|_)l($|_)|left|fl|bl/.test(n);
  const isRight = /(^|_)r($|_)|right|fr|br/.test(n);
  const isPaw = /(paw|foot|hand|claw|hoof|shoe)/.test(n);
  const isLower = /(lower|shin|calf|forearm|wrist|bracer|ankle)/.test(n);

  if ((isFront || isBack) && (isLeft || isRight)) {
    const prefix = isFront ? (isLeft ? 'legFL' : 'legFR') : isLeft ? 'legBL' : 'legBR';
    if (isPaw) return `${prefix}_paw` as Rig3DBoneName;
    if (isLower) return `${prefix}_lower` as Rig3DBoneName;
    return `${prefix}_upper` as Rig3DBoneName;
  }

  return 'chest';
}

/**
 * Parse Wavefront `.mtl` material library into a map of material name -> cel material spec.
 */
export function parseMtlLibrary(mtlText: string): Record<string, Rig3DMaterialSpec> {
  const out: Record<string, Rig3DMaterialSpec> = {};
  let current: string | null = null;

  for (const rawLine of mtlText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line.split(/\s+/);
    const cmd = parts[0];
    if (cmd === 'newmtl' && parts[1]) {
      current = parts.slice(1).join(' ');
      if (!out[current]) out[current] = makeCelMaterial('#dcd8d4');
    } else if (cmd === 'Kd' && current && parts.length >= 4) {
      const r = Number(parts[1]);
      const g = Number(parts[2]);
      const b = Number(parts[3]);
      if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
        out[current] = makeCelMaterial(rgbFloatToHex(r, g, b));
      }
    }
  }
  return out;
}

/**
 * Parse Wavefront `.obj` text into one or more `CompiledMesh3D` parts (split by `o`/`g` groups).
 */
export function parseObjMesh(
  objText: string,
  mtlLib: Record<string, Rig3DMaterialSpec> = {},
  defaultName = 'mesh'
): CompiledMesh3D[] {
  const allVerts: number[] = [];

  interface GroupBucket {
    name: string;
    tris: number[];
    faceMats: number[];
    matMap: Map<string, number>;
    materials: Rig3DMaterialSpec[];
  }

  const groups: GroupBucket[] = [];
  let activeGroup: GroupBucket | null = null;
  let activeMatName = 'default';

  const getGroup = (name: string): GroupBucket => {
    let g = groups.find((x) => x.name === name);
    if (!g) {
      g = {
        name,
        tris: [],
        faceMats: [],
        matMap: new Map(),
        materials: [],
      };
      groups.push(g);
    }
    return g;
  };

  const getMatIndex = (g: GroupBucket, matName: string): number => {
    const existing = g.matMap.get(matName);
    if (existing !== undefined) return existing;
    const idx = g.materials.length;
    g.materials.push(mtlLib[matName] ? { ...mtlLib[matName] } : makeCelMaterial('#eae5df'));
    g.matMap.set(matName, idx);
    return idx;
  };

  let totalTris = 0;

  for (const rawLine of objText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line.split(/\s+/);
    const cmd = parts[0];

    if (cmd === 'v' && parts.length >= 4) {
      const x = Number(parts[1]);
      const y = Number(parts[2]);
      const z = Number(parts[3]);
      allVerts.push(Number.isFinite(x) ? x : 0, Number.isFinite(y) ? y : 0, Number.isFinite(z) ? z : 0);
    } else if ((cmd === 'o' || cmd === 'g') && parts[1]) {
      activeGroup = getGroup(parts.slice(1).join('_'));
    } else if (cmd === 'usemtl' && parts[1]) {
      activeMatName = parts.slice(1).join(' ');
    } else if (cmd === 'f' && parts.length >= 4) {
      if (!activeGroup) activeGroup = getGroup(defaultName);
      const vCount = allVerts.length / 3;
      const faceIdx: number[] = [];
      for (let i = 1; i < parts.length; i++) {
        const token = parts[i].split('/')[0];
        let idx = parseInt(token, 10);
        if (!Number.isFinite(idx)) continue;
        if (idx < 0) idx = vCount + idx;
        else idx = idx - 1;
        if (idx >= 0 && idx < vCount) faceIdx.push(idx);
      }
      if (faceIdx.length < 3) continue;
      const matIdx = getMatIndex(activeGroup, activeMatName);
      for (let i = 1; i < faceIdx.length - 1; i++) {
        if (totalTris >= MAX_TRIANGLES_PER_MESH) break;
        activeGroup.tris.push(faceIdx[0], faceIdx[i], faceIdx[i + 1]);
        activeGroup.faceMats.push(matIdx);
        totalTris++;
      }
    }
  }

  const results: CompiledMesh3D[] = [];
  for (const g of groups) {
    if (g.tris.length === 0) continue;
    // Compact vertices referenced by this group
    const remap = new Map<number, number>();
    const compactVerts: number[] = [];
    const compactTris = new Uint32Array(g.tris.length);
    for (let i = 0; i < g.tris.length; i++) {
      const orig = g.tris[i];
      let next = remap.get(orig);
      if (next === undefined) {
        next = compactVerts.length / 3;
        remap.set(orig, next);
        compactVerts.push(allVerts[orig * 3], allVerts[orig * 3 + 1], allVerts[orig * 3 + 2]);
      }
      compactTris[i] = next;
    }

    results.push({
      name: g.name,
      bone: inferBoneFromMeshName(g.name === defaultName ? defaultName : g.name),
      vertices: new Float32Array(compactVerts),
      triangles: compactTris,
      faceMaterials: new Uint16Array(g.faceMats),
      materials: g.materials.length > 0 ? g.materials : [makeCelMaterial('#eae5df')],
      doubleSided: false,
    });
  }

  return results;
}

// ==================== Binary glTF 2.0 (.glb) Parser ====================

interface GlTFJson {
  scenes?: Array<{ nodes?: number[] }>;
  scene?: number;
  nodes?: Array<{
    name?: string;
    mesh?: number;
    children?: number[];
    matrix?: number[];
    translation?: [number, number, number];
    rotation?: [number, number, number, number];
    scale?: [number, number, number];
  }>;
  meshes?: Array<{
    name?: string;
    primitives: Array<{
      attributes?: Record<string, number>;
      indices?: number;
      material?: number;
      mode?: number;
    }>;
  }>;
  materials?: Array<{
    name?: string;
    doubleSided?: boolean;
    pbrMetallicRoughness?: {
      baseColorFactor?: [number, number, number, number];
    };
  }>;
  accessors?: Array<{
    bufferView?: number;
    byteOffset?: number;
    componentType: number;
    count: number;
    type: string;
  }>;
  bufferViews?: Array<{
    buffer: number;
    byteOffset?: number;
    byteLength: number;
    byteStride?: number;
  }>;
}

type Mat4 = Float64Array;

function mat4Identity(): Mat4 {
  const m = new Float64Array(16);
  m[0] = m[5] = m[10] = m[15] = 1;
  return m;
}

function mat4Mul(a: Mat4, b: Mat4): Mat4 {
  const out = new Float64Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      out[c * 4 + r] =
        a[0 * 4 + r] * b[c * 4 + 0] +
        a[1 * 4 + r] * b[c * 4 + 1] +
        a[2 * 4 + r] * b[c * 4 + 2] +
        a[3 * 4 + r] * b[c * 4 + 3];
    }
  }
  return out;
}

function mat4FromTRS(
  t: [number, number, number] = [0, 0, 0],
  q: [number, number, number, number] = [0, 0, 0, 1],
  s: [number, number, number] = [1, 1, 1]
): Mat4 {
  const [x, y, z, w] = q;
  const x2 = x + x, y2 = y + y, z2 = z + z;
  const xx = x * x2, xy = x * y2, xz = x * z2;
  const yy = y * y2, yz = y * z2, zz = z * z2;
  const wx = w * x2, wy = w * y2, wz = w * z2;
  const [sx, sy, sz] = s;
  const out = new Float64Array(16);
  out[0] = (1 - (yy + zz)) * sx;
  out[1] = (xy + wz) * sx;
  out[2] = (xz - wy) * sx;
  out[3] = 0;
  out[4] = (xy - wz) * sy;
  out[5] = (1 - (xx + zz)) * sy;
  out[6] = (yz + wx) * sy;
  out[7] = 0;
  out[8] = (xz + wy) * sz;
  out[9] = (yz - wx) * sz;
  out[10] = (1 - (xx + yy)) * sz;
  out[11] = 0;
  out[12] = t[0];
  out[13] = t[1];
  out[14] = t[2];
  out[15] = 1;
  return out;
}

function transformPointMat4(m: Mat4, x: number, y: number, z: number): [number, number, number] {
  return [
    m[0] * x + m[4] * y + m[8] * z + m[12],
    m[1] * x + m[5] * y + m[9] * z + m[13],
    m[2] * x + m[6] * y + m[10] * z + m[14],
  ];
}

function readGltfAccessorScalar(
  json: GlTFJson,
  bin: DataView,
  accessorIdx: number
): number[] | null {
  const acc = json.accessors?.[accessorIdx];
  if (!acc || acc.bufferView === undefined) return null;
  const bv = json.bufferViews?.[acc.bufferView];
  if (!bv) return null;
  const baseOffset = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  const compSize =
    acc.componentType === 5121 ? 1 : acc.componentType === 5123 ? 2 : acc.componentType === 5125 ? 4 : 0;
  if (!compSize) return null;
  const stride = bv.byteStride || compSize;
  const out: number[] = new Array(acc.count);
  for (let i = 0; i < acc.count; i++) {
    const off = baseOffset + i * stride;
    if (off + compSize > bin.byteLength) return null;
    if (acc.componentType === 5121) out[i] = bin.getUint8(off);
    else if (acc.componentType === 5123) out[i] = bin.getUint16(off, true);
    else out[i] = bin.getUint32(off, true);
  }
  return out;
}

function readGltfAccessorVec3(
  json: GlTFJson,
  bin: DataView,
  accessorIdx: number
): Float32Array | null {
  const acc = json.accessors?.[accessorIdx];
  if (!acc || acc.bufferView === undefined || acc.componentType !== 5126 || acc.type !== 'VEC3') {
    return null;
  }
  const bv = json.bufferViews?.[acc.bufferView];
  if (!bv) return null;
  const baseOffset = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  const stride = bv.byteStride || 12;
  const out = new Float32Array(acc.count * 3);
  for (let i = 0; i < acc.count; i++) {
    const off = baseOffset + i * stride;
    if (off + 12 > bin.byteLength) return null;
    out[i * 3] = bin.getFloat32(off, true);
    out[i * 3 + 1] = bin.getFloat32(off + 4, true);
    out[i * 3 + 2] = bin.getFloat32(off + 8, true);
  }
  return out;
}

/**
 * Parse a binary glTF 2.0 (`.glb`) buffer into `CompiledMesh3D[]` parts with transforms & materials.
 */
export function parseGlbMesh(bytes: Uint8Array, defaultName = 'glb_mesh'): CompiledMesh3D[] {
  if (bytes.byteLength < 20) return [];
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = dv.getUint32(0, true);
  const version = dv.getUint32(4, true);
  if (magic !== 0x46546c67 || version !== 2) {
    throw new Error('不是有效的 glTF 2.0 (.glb) 二进制文件');
  }

  let offset = 12;
  let jsonChunk: Uint8Array | null = null;
  let binChunk: Uint8Array | null = null;

  while (offset + 8 <= bytes.byteLength) {
    const chunkLen = dv.getUint32(offset, true);
    const chunkType = dv.getUint32(offset + 4, true);
    offset += 8;
    if (offset + chunkLen > bytes.byteLength) break;
    const slice = bytes.subarray(offset, offset + chunkLen);
    if (chunkType === 0x4e4f534a) jsonChunk = slice;
    else if (chunkType === 0x004e4942) binChunk = slice;
    offset += chunkLen;
  }

  if (!jsonChunk || !binChunk) {
    throw new Error('.glb 缺少 JSON 或 BIN 几何数据块');
  }

  const json = JSON.parse(new TextDecoder('utf-8').decode(jsonChunk)) as GlTFJson;
  const binView = new DataView(binChunk.buffer, binChunk.byteOffset, binChunk.byteLength);
  const results: CompiledMesh3D[] = [];
  let totalTris = 0;

  const gltfMats: Rig3DMaterialSpec[] = (json.materials ?? []).map((m) => {
    const f = m.pbrMetallicRoughness?.baseColorFactor;
    const hex = f ? rgbFloatToHex(f[0], f[1], f[2]) : '#e6e0da';
    return makeCelMaterial(hex, Boolean(m.doubleSided));
  });

  const emitMesh = (meshIdx: number, nodeName: string, worldMat: Mat4) => {
    const mesh = json.meshes?.[meshIdx];
    if (!mesh) return;
    const partName = nodeName || mesh.name || defaultName;
    const verts: number[] = [];
    const tris: number[] = [];
    const faceMats: number[] = [];
    const materials: Rig3DMaterialSpec[] = [];
    const matIndexMap = new Map<number, number>();
    let doubleSided = false;

    for (const prim of mesh.primitives) {
      if (prim.mode !== undefined && prim.mode !== 4) continue; // TRIANGLES only
      const posIdx = prim.attributes?.POSITION;
      if (posIdx === undefined) continue;
      const pos = readGltfAccessorVec3(json, binView, posIdx);
      if (!pos) continue;

      const baseVert = verts.length / 3;
      const vCount = pos.length / 3;
      for (let i = 0; i < vCount; i++) {
        const [x, y, z] = transformPointMat4(worldMat, pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
        verts.push(x, y, z);
      }

      const mKey = prim.material ?? -1;
      let localMatIdx = matIndexMap.get(mKey);
      if (localMatIdx === undefined) {
        localMatIdx = materials.length;
        const spec = mKey >= 0 && gltfMats[mKey] ? { ...gltfMats[mKey] } : makeCelMaterial('#e6e0da');
        if (spec.doubleSided) doubleSided = true;
        materials.push(spec);
        matIndexMap.set(mKey, localMatIdx);
      }

      const rawIndices =
        prim.indices !== undefined
          ? readGltfAccessorScalar(json, binView, prim.indices)
          : Array.from({ length: vCount }, (_, k) => k);
      if (!rawIndices) continue;

      for (let i = 0; i + 2 < rawIndices.length; i += 3) {
        if (totalTris >= MAX_TRIANGLES_PER_MESH) break;
        tris.push(baseVert + rawIndices[i], baseVert + rawIndices[i + 1], baseVert + rawIndices[i + 2]);
        faceMats.push(localMatIdx);
        totalTris++;
      }
    }

    if (tris.length > 0) {
      results.push({
        name: partName,
        bone: inferBoneFromMeshName(partName),
        vertices: new Float32Array(verts),
        triangles: new Uint32Array(tris),
        faceMaterials: new Uint16Array(faceMats),
        materials,
        doubleSided,
      });
    }
  };

  const visitNode = (nodeIdx: number, parentMat: Mat4) => {
    const node = json.nodes?.[nodeIdx];
    if (!node) return;
    const localMat =
      node.matrix && node.matrix.length === 16
        ? Float64Array.from(node.matrix)
        : mat4FromTRS(node.translation, node.rotation, node.scale);
    const worldMat = mat4Mul(parentMat, localMat);
    if (node.mesh !== undefined) {
      emitMesh(node.mesh, node.name || '', worldMat);
    }
    if (node.children) {
      for (const childIdx of node.children) visitNode(childIdx, worldMat);
    }
  };

  const sceneIdx = json.scene ?? 0;
  const rootNodes = json.scenes?.[sceneIdx]?.nodes;
  if (rootNodes && rootNodes.length > 0) {
    for (const ni of rootNodes) visitNode(ni, mat4Identity());
  } else if (json.nodes && json.nodes.length > 0) {
    visitNode(0, mat4Identity());
  } else if (json.meshes) {
    json.meshes.forEach((_, idx) => emitMesh(idx, defaultName, mat4Identity()));
  }

  return results;
}

/**
 * Normalize a standalone multi-part or single-mesh external model so it fits Cursor XII's
 * ~88-unit standing height centered cleanly above y = 0.
 */
export function normalizeExternalMeshes(meshes: CompiledMesh3D[], targetHeight = 84): void {
  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;

  for (const m of meshes) {
    const v = m.vertices;
    for (let i = 0; i < v.length; i += 3) {
      if (v[i] < minX) minX = v[i];
      if (v[i] > maxX) maxX = v[i];
      if (v[i + 1] < minY) minY = v[i + 1];
      if (v[i + 1] > maxY) maxY = v[i + 1];
      if (v[i + 2] < minZ) minZ = v[i + 2];
      if (v[i + 2] > maxZ) maxZ = v[i + 2];
    }
  }

  const spanX = maxX - minX;
  const spanY = maxY - minY;
  const spanZ = maxZ - minZ;
  const maxSpan = Math.max(spanX, spanY, spanZ);
  if (!Number.isFinite(maxSpan) || maxSpan < 1e-6) return;

  // If the model is already in ~30..160 CatRig units, keep its scale intact.
  const scale = maxSpan < 20 || maxSpan > 180 ? targetHeight / maxSpan : 1;
  const cx = (minX + maxX) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  const cy = meshes.length === 1 && meshes[0].bone === 'chest' ? minY + spanY * 0.34 : minY;

  for (const m of meshes) {
    const v = m.vertices;
    for (let i = 0; i < v.length; i += 3) {
      v[i] = (v[i] - cx) * scale;
      v[i + 1] = (v[i + 1] - cy) * scale;
      v[i + 2] = (v[i + 2] - cz) * scale;
    }
  }
}
