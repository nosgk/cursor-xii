/**
 * 3D Skeletal Model Definition: Maliketh, the Black Blade (玛利喀斯 · 黑剑大狗狗).
 *
 * Sculpted as a true 3D multi-material skeletal model (zero 2D PNG sprites!) directly driven
 * by Cursor XII's 3D skeleton (`CatPose` -> `CatRig.solve` -> `Rig3DRenderer`):
 * - Chunky fluffy white wolf-dog proportions with warm mauve-pink hand-drawn cel shadows
 * - Pointed V-nose charcoal-and-gold war helm with cheek guards & armored wolf ears
 * - Multi-tier spiky 3D white mane cascading from crown over neck and shoulders
 * - Scalloped charcoal-and-gold cuirass leaving the fluffy white belly adorably exposed
 * - Waist armor with twin fluttering gold-trimmed ribbons (ひらひら)
 * - Banded forearm bracers, chunky armored thighs with gold diamond knee guards, & pink toe-beans
 * - Lush fluffy white plume tail pinched near the tip by a black-and-gold tie ring
 * - 3D Black Blade slung diagonally on the back by default, unsheathed & swung with Destined Death
 *   black-red energy arcs on paw attacks, and dropped onto the 3D ground during sleep/spinFall!
 */

import type { Rig3DModelSpec, Rig3DPrimitive, Vec3Tuple } from './rig3dSchema';

/**
 * Verify outward normals for custom hand-sculpted meshes:
 * Coordinate frame: +X = pet left, +Y = up, +Z = forward.
 * Right-hand rule: (v1 - v0) x (v2 - v0) must point OUTWARD from the body.
 */
function buildHelmMesh(): Rig3DPrimitive {
  // Sculpted in head-local coordinates (skull radii ≈ [24.5, 19.5, 20.5], snout to z=+27.5)
  const vertices: Vec3Tuple[] = [
    [0, 25.5, 2.5],     // 0: crown central peak
    [0, 19.2, 18.2],    // 1: forehead crest ridge
    [0, 1.5, 31.2],     // 2: iconic pointed V-nose visor tip (hovers above nose!)
    [16.5, 11.5, 16.5], // 3: left brow flare
    [-16.5, 11.5, 16.5],// 4: right brow flare
    [25.2, 3.8, 7.2],   // 5: left side visor wing tip
    [-25.2, 3.8, 7.2],  // 6: right side visor wing tip
    [22.5, 15.8, 1.5],  // 7: left upper temple
    [-22.5, 15.8, 1.5], // 8: right upper temple
    [16.5, 17.5, -13.5],// 9: left rear crown
    [-16.5, 17.5, -13.5],// 10: right rear crown
    [0, 20.5, -15.5],   // 11: back center crown
    [9.5, 4.8, 22.8],   // 12: left snout bridge bevel
    [-9.5, 4.8, 22.8],  // 13: right snout bridge bevel
  ];

  // All triangles wound counter-clockwise when viewed from outside (+outward normal)
  const faces: number[][] = [
    // Pointed V-nose visor front (left & right slopes)
    [1, 3, 12],
    [1, 12, 2],
    [1, 2, 13],
    [1, 13, 4],
    // Side brow wings
    [3, 5, 12],
    [4, 13, 6],
    // Crown front-left & front-right
    [0, 7, 3],
    [0, 3, 1],
    [0, 1, 4],
    [0, 4, 8],
    // Temple flanks
    [7, 5, 3],
    [8, 4, 6],
    // Upper rear helmet dome
    [0, 9, 7],
    [0, 11, 9],
    [0, 8, 10],
    [0, 10, 11],
    // Side rear skirts
    [7, 9, 5],
    [8, 6, 10],
  ];

  const trimEdges: [number, number][] = [
    [11, 0],
    [0, 1],
    [1, 2],
    [2, 12],
    [12, 5],
    [2, 13],
    [13, 6],
    [5, 7],
    [7, 0],
    [6, 8],
    [8, 0],
  ];

  return {
    id: 'maliketh-helm',
    type: 'mesh',
    bone: 'head',
    material: 'armor',
    trim: 'gold',
    doubleSided: true,
    depthBias: 2.2,
    outlineScale: 0.96,
    vertices,
    faces,
    trimEdges,
  };
}

function buildCheekGuardMesh(): Rig3DPrimitive {
  // Left cheek guard (mirrored cleanly to right via mirrorX: true)
  const vertices: Vec3Tuple[] = [
    [22.2, 5.2, 10.5],  // 0: top-front
    [24.4, 4.5, 1.0],   // 1: top-back
    [22.8, -10.5, 4.2], // 2: bottom-back
    [20.2, -9.8, 12.2], // 3: bottom-front
  ];
  return {
    id: 'maliketh-cheek-guard',
    type: 'mesh',
    bone: 'head',
    material: 'armor',
    trim: 'gold',
    mirrorX: true,
    doubleSided: true,
    depthBias: 1.9,
    outlineScale: 0.85,
    vertices,
    faces: [[0, 3, 2, 1]],
    trimEdges: [
      [0, 3],
      [3, 2],
      [2, 1],
      [1, 0],
    ],
  };
}

function buildCuirassMesh(): Rig3DPrimitive {
  // Sculpted 3D chest cuirass wrapping chest & upper back with wavy scalloped lower gold hem
  // Leaving the lower/mid belly open so the fluffy white tummy shows cleanly!
  const rings = [
    // Ring 0: top collar opening (y slightly higher in back, lower in front chest)
    { yOff: 9.2, zShift: 5.5, rx: 14.5, rz: 13.0, wave: 0 },
    // Ring 1: broad chest & shoulders
    { yOff: 2.4, zShift: 3.5, rx: 18.8, rz: 16.8, wave: 0 },
    // Ring 2: wavy scalloped lower hem (dips on sides/back, arches gently over white belly in front!)
    { yOff: -5.2, zShift: 2.0, rx: 17.6, rz: 15.6, wave: 2.2 },
  ];

  const segs = 12;
  const vertices: Vec3Tuple[] = [];
  for (let ri = 0; ri < rings.length; ri++) {
    const rg = rings[ri];
    for (let i = 0; i < segs; i++) {
      const ang = (i / segs) * Math.PI * 2;
      const sx = Math.sin(ang); // +X left/right
      const cz = Math.cos(ang); // +Z front, -Z back
      const bellyArch = ri === 2 && cz > 0 ? cz * 4.4 : 0;
      const scallop = rg.wave ? Math.cos(ang * 6) * rg.wave : 0;
      const x = sx * rg.rx;
      const z = cz * rg.rz + rg.zShift;
      const y = rg.yOff + bellyArch + scallop - cz * 1.4;
      vertices.push([x, y, z]);
    }
  }

  const faces: number[][] = [];
  const trimEdges: [number, number][] = [];
  for (let ri = 0; ri < rings.length - 1; ri++) {
    const o0 = ri * segs;
    const o1 = (ri + 1) * segs;
    for (let i = 0; i < segs; i++) {
      const j = (i + 1) % segs;
      // Outward normal: (x = sin a, z = cos a). Moving a -> a+da goes (+cos a, -sin a), moving down goes -Y.
      // (next_i - cur) x (down - cur) = (+cos,0,-sin) x (0,-1,0) = (-sin, 0, -cos) = INWARD!
      // So reverse to [o0+i, o1+i, o1+j, o0+j] for OUTWARD normal (+sin, 0, +cos)!
      faces.push([o0 + i, o1 + i, o1 + j, o0 + j]);
    }
  }
  // Gold collar ring & wavy lower hem trim
  for (let i = 0; i < segs; i++) {
    const j = (i + 1) % segs;
    trimEdges.push([i, j]); // top collar gold
    trimEdges.push([segs + i, segs + j]); // mid chest gold line
    trimEdges.push([2 * segs + i, 2 * segs + j]); // wavy lower hem gold!
  }

  return {
    id: 'maliketh-cuirass',
    type: 'mesh',
    bone: 'chest',
    material: 'armor',
    trim: 'gold',
    doubleSided: false,
    depthBias: 1.3,
    outlineScale: 0.9,
    vertices,
    faces,
    trimEdges,
  };
}

function buildWaistVGuardMesh(): Rig3DPrimitive {
  // Iconic black-gold triangular waist/hip guard on pelvis
  const vertices: Vec3Tuple[] = [
    [13.5, 3.2, 11.5],  // 0: left top hip
    [0, 2.0, 17.8],     // 1: center front top
    [-13.5, 3.2, 11.5], // 2: right top hip
    [0, -10.5, 15.8],   // 3: lower V point
    [14.5, -2.8, 3.5],  // 4: left side wrap
    [-14.5, -2.8, 3.5], // 5: right side wrap
  ];
  return {
    id: 'maliketh-waist-guard',
    type: 'mesh',
    bone: 'pelvis',
    material: 'armor',
    trim: 'gold',
    doubleSided: true,
    depthBias: 1.4,
    outlineScale: 0.85,
    vertices,
    faces: [
      [0, 3, 1],
      [1, 3, 2],
      [0, 4, 3],
      [2, 3, 5],
    ],
    trimEdges: [
      [0, 1],
      [1, 2],
      [0, 3],
      [3, 2],
      [0, 4],
      [2, 5],
    ],
  };
}

function buildDiamondKneeGuardMesh(): Rig3DPrimitive {
  // Chunky gold-framed diamond knee plate on the front-outer thigh (mirrored left & right!)
  const vertices: Vec3Tuple[] = [
    [3.8, -5.2, 10.6],  // 0: center raised crest
    [2.8, 0.2, 9.2],    // 1: top corner
    [9.4, -5.8, 5.2],   // 2: outer corner
    [2.6, -11.4, 8.8],  // 3: bottom corner
    [-2.4, -5.6, 9.2],  // 4: inner corner
  ];
  return {
    id: 'maliketh-knee-diamond',
    type: 'mesh',
    bone: 'legBL_upper',
    material: 'armor',
    trim: 'gold',
    mirrorX: true,
    doubleSided: true,
    depthBias: 1.9,
    outlineScale: 0.82,
    vertices,
    faces: [
      [0, 1, 2],
      [0, 2, 3],
      [0, 3, 4],
      [0, 4, 1],
    ],
    trimEdges: [
      [1, 2],
      [2, 3],
      [3, 4],
      [4, 1],
    ],
  };
}

export const MALIKETH_3D_MODEL: Rig3DModelSpec = {
  skeleton: {
    scale: 1.04,
    torsoRadii: [17.4, 15.8, 17.4, 13.0],
    skull: [24.2, 19.2, 20.2],
    snout: {
      offset: [0, -5.2, 17.8],
      radius: [11.2, 8.2, 10.2],
      material: 'fur',
      noseColor: '#242226',
      noseRadius: 3.6,
      noseOffset: [0, -1.4, 27.6],
    },
    earStyle: 'wolf',
    earScale: [1.05, 0.94, 1.0],
    earMaterial: 'armor',
    earInnerMaterial: 'armorInner',
    earTrimMaterial: 'gold',
    legFrontRadii: [8.4, 7.2, 5.7],
    legBackRadii: [11.2, 8.8, 5.8],
    pawRadii: [7.6, 5.5, 8.6],
    pawMaterial: 'fur',
    pawPadColor: '#F4A6B3',
    showToes: true,
    tailStyle: 'tied-plume',
    tailRadii: [7.6, 3.0],
    tailMaterial: 'fur',
    tailBand: {
      at: 0.68,
      width: 4.8,
      material: 'armor',
      trimMaterial: 'gold',
    },
    outlineWidth: 2.0,
    outlineColor: '#242226',
    stickerColor: '#F6F6F3',
    stickerWidth: 3.0,
  },

  materials: {
    fur: {
      fill: '#FCF9F7',
      shade: '#DFCDD1',
      highlight: '#FFFFFF',
      outline: '#242226',
    },
    armor: {
      fill: '#3B3A3F',
      shade: '#252429',
      highlight: '#53515A',
      outline: '#1D1C20',
      trim: '#E8B840',
    },
    armorInner: {
      fill: '#2C2B30',
      shade: '#1B1A1F',
      outline: '#1D1C20',
      trim: '#E8B840',
    },
    gold: {
      fill: '#E8B840',
      shade: '#B98722',
      highlight: '#F8DA7A',
      outline: '#242226',
    },
    blade: {
      fill: '#343238',
      shade: '#1F1D23',
      highlight: '#4D4A55',
      outline: '#161519',
      trim: '#A82636',
    },
    bladeRune: {
      fill: '#B8293A',
      shade: '#821925',
      outline: '#161519',
      unlit: true,
    },
    crimson: {
      fill: '#D92638',
      shade: '#921625',
      highlight: '#FF6070',
      outline: '#1D1519',
      unlit: true,
    },
  },

  face: {
    eyes: 'visor-hidden',
    eyeColor: '#E8B840',
    lidColor: '#242226',
    blushColor: '#F396A5',
    mouth: true,
    fangs: true,
    mouthColor: '#691E2D',
    tongueColor: '#EF8996',
    spinnerColors: ['#FFF4C2', '#B98722'],
    speech: {
      loud: 'AWOO!',
      soft: 'WOOF',
    },
  },

  parts: [
    // ---- Iconic Black-Gold War Helm & Cheek Guards ----
    buildHelmMesh(),
    buildCheekGuardMesh(),

    // ---- Cute Fluffy Cheek Ruffs under Cheek Guards ----
    {
      id: 'cheek-ruff-upper',
      type: 'tuft',
      bone: 'head',
      material: 'fur',
      mirrorX: true,
      pos: [18.5, -9.0, 7.5],
      dir: [0.76, -0.25, -0.6],
      length: 14.5,
      width: 6.5,
      thickness: 4.5,
      curve: 0.16,
      depthBias: 0.9,
    },
    {
      id: 'cheek-ruff-lower',
      type: 'tuft',
      bone: 'head',
      material: 'fur',
      mirrorX: true,
      pos: [14.0, -14.2, 6.0],
      dir: [0.68, -0.45, -0.58],
      length: 12.5,
      width: 5.8,
      thickness: 4.2,
      curve: 0.12,
      depthBias: 0.8,
    },

    // ---- Multi-Tier Lush Spiky 3D White Mane (Signature Silhouette!) ----
    // Tier 1: Crown & Head Halo Spikes
    {
      id: 'mane-crown-center',
      type: 'tuft',
      bone: 'head',
      material: 'fur',
      pos: [0, 18.5, -5.5],
      dir: [0, 0.72, -0.69],
      length: 28.0,
      width: 12.2,
      thickness: 7.4,
      curve: -0.18,
      sway: 0.12,
      depthBias: -0.6,
    },
    {
      id: 'mane-crown-diag',
      type: 'tuft',
      bone: 'head',
      material: 'fur',
      mirrorX: true,
      pos: [11.5, 16.5, -4.5],
      dir: [0.46, 0.62, -0.63],
      length: 28.0,
      width: 11.4,
      thickness: 7.0,
      curve: -0.16,
      sway: 0.14,
      depthBias: -0.6,
    },
    {
      id: 'mane-side-high',
      type: 'tuft',
      bone: 'head',
      material: 'fur',
      mirrorX: true,
      pos: [19.5, 7.2, -3.5],
      dir: [0.7, 0.24, -0.67],
      length: 27.5,
      width: 11.5,
      thickness: 6.8,
      curve: -0.15,
      sway: 0.16,
      depthBias: -0.5,
    },
    {
      id: 'mane-side-low',
      type: 'tuft',
      bone: 'head',
      material: 'fur',
      mirrorX: true,
      pos: [18.2, -3.8, -4.0],
      dir: [0.66, -0.18, -0.73],
      length: 24.5,
      width: 10.4,
      thickness: 6.4,
      curve: -0.12,
      sway: 0.16,
      depthBias: -0.5,
    },
    // Tier 2: Neck Cascading Mane Plumes
    {
      id: 'mane-neck-center',
      type: 'tuft',
      bone: 'neck',
      material: 'fur',
      pos: [0, 11.0, -3.5],
      dir: [0, 0.26, -0.96],
      length: 30.0,
      width: 13.0,
      thickness: 7.6,
      curve: -0.2,
      sway: 0.22,
      depthBias: -0.3,
    },
    {
      id: 'mane-neck-side',
      type: 'tuft',
      bone: 'neck',
      material: 'fur',
      mirrorX: true,
      pos: [10.5, 7.8, -2.5],
      dir: [0.46, 0.14, -0.88],
      length: 27.5,
      width: 11.6,
      thickness: 7.0,
      curve: -0.18,
      sway: 0.22,
      depthBias: -0.3,
    },
    // Tier 3: Upper Back Cascading Mane Sweeps
    {
      id: 'mane-back-center',
      type: 'tuft',
      bone: 'chest',
      material: 'fur',
      pos: [0, 13.8, -1.5],
      dir: [0, 0.08, -0.99],
      length: 24.5,
      width: 12.2,
      thickness: 6.5,
      curve: -0.15,
      sway: 0.26,
      depthBias: 0.4,
    },
    {
      id: 'mane-back-side',
      type: 'tuft',
      bone: 'chest',
      material: 'fur',
      mirrorX: true,
      pos: [10.8, 10.6, -2.5],
      dir: [0.38, -0.06, -0.92],
      length: 22.5,
      width: 10.5,
      thickness: 6.0,
      curve: -0.14,
      sway: 0.26,
      depthBias: 0.4,
    },

    // ---- Chest Cuirass & Collar Armor (Leaving White Belly Exposed!) ----
    {
      id: 'collar-band',
      type: 'band',
      bone: 'neck',
      material: 'armor',
      trim: 'gold',
      t: 0.22,
      width: 5.4,
      radiusScale: 1.04,
      trimWidth: 1.35,
      depthBias: 0.5,
    },
    buildCuirassMesh(),

    // ---- Pelvis Waist Armor & Fluttering Black-Gold Hip Ribbons (ひらひら) ----
    {
      id: 'pelvis-belt',
      type: 'band',
      bone: 'pelvis',
      material: 'armor',
      trim: 'gold',
      t: 0.12,
      width: 6.8,
      radiusScale: 1.06,
      trimWidth: 1.35,
      depthBias: 0.4,
    },
    buildWaistVGuardMesh(),
    {
      id: 'waist-flutter-ribbon',
      type: 'ribbon',
      bone: 'pelvis',
      material: 'armor',
      trim: 'gold',
      mirrorX: true,
      points: [
        [14.2, 1.5, 4.0],
        [20.5, 3.2, -5.0],
        [22.2, 6.2, -16.5],
        [18.8, 10.2, -25.5],
      ],
      widths: [4.2, 5.4, 5.8, 3.2],
      up: [0, 1, 0],
      scallop: 1,
      sway: 3.4,
      doubleSided: true,
      depthBias: 1.1,
      hiddenWhen: ['roll'],
    },

    // ---- Four-Limb Black-Gold Bracers, Thigh Armor & Diamond Knee Plates ----
    // Front legs: bold charcoal forearm bracers with crisp gold trim
    {
      id: 'forearm-bracer-upper',
      type: 'band',
      bone: 'legFL_lower',
      material: 'armor',
      trim: 'gold',
      mirrorX: true,
      t: 0.28,
      width: 4.8,
      radiusScale: 1.12,
      trimWidth: 1.05,
    },
    {
      id: 'forearm-bracer-lower',
      type: 'band',
      bone: 'legFL_lower',
      material: 'armor',
      trim: 'gold',
      mirrorX: true,
      t: 0.72,
      width: 4.8,
      radiusScale: 1.13,
      trimWidth: 1.05,
    },
    {
      id: 'upperarm-cuff',
      type: 'band',
      bone: 'legFL_upper',
      material: 'armor',
      trim: 'gold',
      mirrorX: true,
      t: 0.62,
      width: 4.8,
      radiusScale: 1.08,
      trimWidth: 1.05,
    },
    // Hind legs: chunky charcoal thigh armor + iconic gold diamond knee guard + ankle greave
    {
      id: 'thigh-armor-upper',
      type: 'band',
      bone: 'legBL_upper',
      material: 'armor',
      trim: 'gold',
      mirrorX: true,
      t: 0.36,
      width: 6.2,
      radiusScale: 1.07,
      trimWidth: 1.15,
    },
    {
      id: 'thigh-armor-lower',
      type: 'band',
      bone: 'legBL_upper',
      material: 'armor',
      trim: 'gold',
      mirrorX: true,
      t: 0.78,
      width: 5.4,
      radiusScale: 1.08,
      trimWidth: 1.1,
    },
    buildDiamondKneeGuardMesh(),
    {
      id: 'shin-greave',
      type: 'band',
      bone: 'legBL_lower',
      material: 'armor',
      trim: 'gold',
      mirrorX: true,
      t: 0.52,
      width: 5.4,
      radiusScale: 1.12,
      trimWidth: 1.1,
    },
  ],

  fxTheme: {
    style: 'classic',
  },

  // ---- Crisp 2x-SSAA Skin-Textured WebGL2 MRT Maliketh (Converted directly from b008b10 Canine SDF Proportions) ----
  sdfRig: {
    source: 'b008b10 canine-anatomy converted to 2x-SSAA WebGL2 MRT skin-textured Maliketh v7',
    scale: 0.96,
    // Exact b008b10 canine cranium + elongated wolf muzzle + hinged lower jaw
    skull: [18.4, 16.0, 17.6],
    snout: {
      pos: [0.0, -3.2, 15.2],
      radius: [8.8, 6.4, 12.2],
      nosePos: [0.0, -1.2, 27.6],
      noseRadius: 2.5,
      noseColor: '#242226',
    },
    torso: {
      // Exact b008b10 canine proportions: muscular croup, slim tucked lumbar waist, deep ribcage, diagonal neck
      rp: [12.0, 15.4],
      rm: [10.4, 14.2],
      rc: [12.4, 14.4],
      rn: [9.4, 10.6],
    },
    legs: {
      // Forelimb (scapula->shoulder->elbow->wrist) & Digitigrade Wolf Hindlimb (hip->stifle->hock->metatarsus)
      front: [6.4, 5.2, 4.1],
      back: [8.8, 6.5, 4.3],
      backSit: [10.4, 7.6, 4.4],
      paw: [5.0, 3.6, 5.6],
      pawPadColor: '#F598AC',
    },
    ears: {
      // Sleek swept-back leaf-curved armored wolf ears perched on the upper-temple of the V-helm (crisp from 0°, -38° AND -90°!)
      base: [11.4, 11.2, 5.4],
      tip: [25.2, 21.8, -0.8],
      widthBase: 8.6,
      thicknessBase: 4.5,
      material: 'armor',
      trim: 'gold',
    },
    mane: [
      // Sweeping windswept white lion-wolf mane fused seamlessly into ONE fluffy cloud behind the helm, ears & upper spine!
      { id: 'mane_crown_top', bone: 'head', pos: [0.0, 12.8, -5.8], dir: [0.0, 0.72, -0.69], length: 28.5, radii: [11.6, 8.6, 2.0], curve: -0.22, mirrorX: false },
      { id: 'mane_crown_back', bone: 'head', pos: [0.0, 5.2, -7.2], dir: [0.0, 0.24, -0.97], length: 25.0, radii: [13.0, 9.6, 2.2], curve: -0.22, mirrorX: false },
      { id: 'mane_crown_diag', bone: 'head', pos: [8.0, 11.8, -6.5], dir: [0.54, 0.56, -0.63], length: 29.0, radii: [10.4, 7.8, 1.9], curve: -0.22, mirrorX: true },
      { id: 'mane_side_high', bone: 'head', pos: [12.4, 4.8, -6.2], dir: [0.74, 0.16, -0.65], length: 26.5, radii: [9.4, 7.0, 1.8], curve: -0.18, mirrorX: true },
      { id: 'mane_side_low', bone: 'head', pos: [11.6, -0.2, -6.0], dir: [0.68, -0.02, -0.73], length: 21.5, radii: [7.8, 5.8, 1.6], curve: -0.14, mirrorX: true },
      { id: 'mane_cheek_ruff', bone: 'head', pos: [11.0, -7.4, -0.5], dir: [0.78, -0.18, -0.60], length: 11.5, radii: [5.0, 3.6, 1.3], curve: 0.08, mirrorX: true },
      { id: 'mane_neck_top', bone: 'neck', pos: [0.0, 9.4, -4.0], dir: [0.0, 0.14, -0.99], length: 29.0, radii: [11.4, 8.4, 2.0], curve: -0.24, mirrorX: false },
      { id: 'mane_neck_side', bone: 'neck', pos: [7.2, 8.6, -4.0], dir: [0.44, 0.10, -0.89], length: 24.0, radii: [8.8, 6.4, 1.7], curve: -0.20, mirrorX: true },
      { id: 'mane_back_center', bone: 'chest', pos: [0.0, 9.0, -4.2], dir: [0.0, -0.04, -1.0], length: 23.5, radii: [9.6, 7.0, 1.8], curve: -0.20, mirrorX: false },
      { id: 'mane_back_side', bone: 'chest', pos: [6.4, 8.4, -4.0], dir: [0.32, -0.02, -0.95], length: 20.0, radii: [7.6, 5.5, 1.6], curve: -0.16, mirrorX: true },
    ],
    tail: {
      style: 'tied-plume',
      bandAt: 0.65,
      baseR: 3.3,
      swellR: 5.4,
      pinch: 0.70,
      bandMaterial: 'armor',
      bandTrim: 'gold',
    },
    ribbons: {
      // Iconic scalloped crescent back sash (ひらひら) curving clearly above & behind the waist/hips (Ref #4!)
      points: [
        [10.8, 1.6, 5.8],
        [14.4, 1.6, -3.0],
        [14.8, 4.6, -12.8],
        [9.8, 8.4, -19.8],
        [0.0, 9.8, -21.8],
      ],
      widths: [2.1, 3.1, 3.6, 3.4, 3.2],
      material: 'armor',
      trim: 'gold',
    },
    armorStyle: 'maliketh',
    palette: {
      fur: '#FCF9F7',
      furShade: '#DFCDD1',
      outline: '#242226',
      sticker: '#F6F6F3',
      rim: '#3A353B',
      armor: '#3C3B40',
      armorShade: '#28272C',
      gold: '#E5B742',
      goldHighlight: '#F7DB82',
      blade: '#343238',
      bladeShade: '#201E24',
      crimson: '#D62839',
      blush: '#F498AA',
      mouth: '#782232',
      tongue: '#F08A98',
    },
  },
};
