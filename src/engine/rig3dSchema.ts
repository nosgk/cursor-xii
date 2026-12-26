/**
 * Declarative 3D Skeletal Pet Model Schema (`kind: "rig3d"`).
 *
 * Designed to match Cursor XII's built-in 3D isometric cat skeleton (`CatPose` / `CatRig.solve`)
 * so both built-in 3D pets (like Maliketh the Black Blade) and user / AI-created `.zip` pets
 * rotate smoothly in 360° 3D, support all 16 skeletal animation clips, cast real 3D ground shadows,
 * render with cel-shading + thick cartoon outlines + `#F6F6F3` paper-sticker halos, and show
 * accurate 3D skeletons under `Show bones`.
 *
 * Coordinate convention (identical to CatRig):
 * - +Z: pet forward
 * - +X: pet's LEFT
 * - +Y: up (floor is y = 0; standing pet is ~100 units tall)
 */

export type Vec3Tuple = [number, number, number];

export type Rig3DBoneName =
  | 'root'
  | 'pelvis'
  | 'spine'
  | 'chest'
  | 'neck'
  | 'head'
  | 'earL'
  | 'earR'
  | 'legFL_upper'
  | 'legFL_lower'
  | 'legFL_paw'
  | 'legFR_upper'
  | 'legFR_lower'
  | 'legFR_paw'
  | 'legBL_upper'
  | 'legBL_lower'
  | 'legBL_paw'
  | 'legBR_upper'
  | 'legBR_lower'
  | 'legBR_paw'
  | 'tail'
  | 'weapon';

export type Rig3DStateTag =
  | 'idle'
  | 'walk'
  | 'run'
  | 'sit'
  | 'lieDown'
  | 'sleep'
  | 'wake'
  | 'pawLeft'
  | 'pawRight'
  | 'pawBoth'
  | 'stretch'
  | 'loading'
  | 'roll'
  | 'meow'
  | 'purr360'
  | 'spinFall';

export interface Rig3DMaterialSpec {
  fill: string;
  shade?: string;
  highlight?: string;
  outline?: string;
  trim?: string;
  doubleSided?: boolean;
  unlit?: boolean;
}

export interface Rig3DSkeletonSpec {
  /** Global visual scale multiplier (default 1.0). */
  scale?: number;
  /** Hide default procedural body anatomy (set true when replacing entire body with custom OBJ/GLB meshes). */
  hideDefaultBody?: boolean;
  /** Torso radii: [pelvis, mid, chest, neck]. */
  torsoRadii?: [number, number, number, number];
  /** Torso width/height stretch ratio [widthScale, heightScale]. */
  torsoScale?: [number, number];
  /** Head skull ellipsoid radii [rx, ry, rz] in head-local units. */
  skull?: Vec3Tuple;
  /** Optional protruding canine/vulpine/dragon snout attached to head. */
  snout?: {
    offset: Vec3Tuple;
    radius: Vec3Tuple;
    material?: string;
    noseColor?: string;
    noseRadius?: number;
    noseOffset?: Vec3Tuple;
  };
  /** Ear geometry style & scaling. */
  earStyle?: 'cat' | 'wolf' | 'round' | 'floppy' | 'none';
  earScale?: Vec3Tuple;
  earMaterial?: string;
  earInnerMaterial?: string;
  earTrimMaterial?: string;
  /** Front leg radii [hip, knee, ankle] & back leg radii [hip, knee, ankle]. */
  legFrontRadii?: [number, number, number];
  legBackRadii?: [number, number, number];
  /** Paw proportions [width, height, length]. */
  pawRadii?: Vec3Tuple;
  pawMaterial?: string;
  pawPadColor?: string;
  showToes?: boolean;
  /** Tail style along the 12-segment 3D spline. */
  tailStyle?: 'taper' | 'fluffy' | 'tied-plume' | 'bob' | 'none';
  tailRadii?: [number, number];
  tailMaterial?: string;
  tailTipMaterial?: string;
  tailBand?: {
    /** Normalized position along tail (0..1), e.g. 0.72. */
    at: number;
    width: number;
    material: string;
    trimMaterial?: string;
  };
  /** Cartoon ink outline & paper-sticker border styling. */
  outlineWidth?: number;
  outlineColor?: string;
  stickerColor?: string;
  stickerWidth?: number;
}

export interface Rig3DFaceSpec {
  /** Eye rendering mode on the 3D skull. */
  eyes: 'classic' | 'visor-hidden' | 'almond' | 'dot' | 'none';
  eyeColor?: string;
  lidColor?: string;
  pupilColor?: string | null;
  eyeAz?: number;
  eyeEl?: number;
  eyeR?: number;
  blushColor?: string;
  /** Render openable 3D mouth on snout/skull. */
  mouth?: boolean;
  fangs?: boolean;
  mouthColor?: string;
  tongueColor?: string;
  /** Forehead loading spinner colors [newest, oldest]. */
  spinnerColors?: [string, string];
  /** Hand-drawn comic speech bubble strings. */
  speech?: {
    loud: string;
    soft: string;
  };
}

export interface Rig3DPartBase {
  id?: string;
  bone: Rig3DBoneName;
  material: string;
  shade?: string;
  trim?: string;
  outline?: boolean;
  outlineScale?: number;
  depthBias?: number;
  /** Mirror symmetrically across X (left <-> right) automatically. */
  mirrorX?: boolean;
  /** Restrict visibility to specific animation states (omit = always visible). */
  visibleWhen?: Rig3DStateTag[];
  /** Hide during specific animation states (e.g. ['roll']). */
  hiddenWhen?: Rig3DStateTag[];
}

export interface Rig3DEllipsoidPart extends Rig3DPartBase {
  type: 'ellipsoid';
  pos: Vec3Tuple;
  radius: Vec3Tuple;
  rot?: Vec3Tuple;
}

export interface Rig3DCapsulePart extends Rig3DPartBase {
  type: 'capsule';
  from: Vec3Tuple;
  to: Vec3Tuple;
  r0: number;
  r1: number;
}

/** 3D curved tapered spike / fur tuft / mane cluster / horn / crest. */
export interface Rig3DTuftPart extends Rig3DPartBase {
  type: 'tuft';
  pos: Vec3Tuple;
  dir: Vec3Tuple;
  length: number;
  width: number;
  thickness?: number;
  /** Upward/backward curl amount (radians-like bend along length). */
  curve?: number;
  /** Optional sway amplitude driven by gait / motion phase. */
  sway?: number;
}

/** 3D armor cuff, collar, stripe, or ring wrapped cleanly around a limb/torso/tail bone. */
export interface Rig3DBandPart extends Rig3DPartBase {
  type: 'band';
  /** Position along the bone segment (0..1). */
  t: number;
  /** Radius multiplier relative to bone radius (default 1.07). */
  radiusScale?: number;
  /** Explicit radius override (bone-local units). */
  radius?: number;
  /** Band length along bone axis. */
  width: number;
  /** Optional gold/accent border stripes along top & bottom edges of the band. */
  trimWidth?: number;
}

/** 3D curved fluttering armor tasset / cloth ribbon / cape strip with gentle motion sway. */
export interface Rig3DRibbonPart extends Rig3DPartBase {
  type: 'ribbon';
  /** Spine control points in bone-local 3D space (at least 2 points). */
  points: Vec3Tuple[];
  /** Half-width at each spine point. */
  widths: number[];
  /** Reference up/normal vector for ribbon cross-section (default [0, 1, 0]). */
  up?: Vec3Tuple;
  /** Scalloped / wavy gold trim along the outer edge. */
  scallop?: number;
  sway?: number;
  doubleSided?: boolean;
}

/** Inline 3D polygon / triangle mesh with automatic silhouette & crease cartoon outlining. */
export interface Rig3DMeshPart extends Rig3DPartBase {
  type: 'mesh';
  vertices: Vec3Tuple[];
  faces: number[][];
  /** Explicit vertex-index pairs to render as bright gold/accent trim edges. */
  trimEdges?: [number, number][];
  doubleSided?: boolean;
  pos?: Vec3Tuple;
  rot?: Vec3Tuple;
  scale?: number | Vec3Tuple;
}

/** Reference to an external `.obj` or `.glb` 3D mesh file stored inside the same `.zip` archive. */
export interface Rig3DMeshFilePart extends Rig3DPartBase {
  type: 'meshFile';
  file: string;
  pos?: Vec3Tuple;
  rot?: Vec3Tuple;
  scale?: number | Vec3Tuple;
  doubleSided?: boolean;
}

export type Rig3DPrimitive =
  | Rig3DEllipsoidPart
  | Rig3DCapsulePart
  | Rig3DTuftPart
  | Rig3DBandPart
  | Rig3DRibbonPart
  | Rig3DMeshPart
  | Rig3DMeshFilePart;

export interface Rig3DWeaponSpec {
  /** Where the weapon stays by default: slung on back, held in paw, floating, or none. */
  defaultMount: 'back' | 'pawRight' | 'pawLeft' | 'none';
  /** Unsheathe into the striking paw during pawLeft/pawRight/pawBoth attacks. */
  drawOnAttack?: boolean;
  /** Drop onto the 3D floor beside the pet during these states (e.g. sleep, lieDown, spinFall). */
  dropOnStates?: Rig3DStateTag[];
  /** Hide during roll so rolling stays a clean furry ball. */
  hideOnRoll?: boolean;
  /** Transform when slung on the back (chest-local space). */
  backTransform?: {
    pos: Vec3Tuple;
    rot: Vec3Tuple;
    scale?: number;
  };
  /** Transform when held in paw (paw-local space). */
  pawTransform?: {
    pos: Vec3Tuple;
    rot: Vec3Tuple;
    scale?: number;
  };
  /** Root-local floor placement offset [x, y, z] & yaw when dropped on ground. */
  floorTransform?: {
    pos: Vec3Tuple;
    yaw?: number;
    pitch?: number;
    roll?: number;
    scale?: number;
  };
  /** Weapon 3D geometry parts (defined in weapon-local space, +Y = along blade from hilt to tip). */
  parts: Rig3DPrimitive[];
}

export interface Rig3DFxTheme {
  style: 'classic' | 'destined-death' | 'holy-gold' | 'frost' | 'sakura' | 'custom';
  primary?: string;
  secondary?: string;
  accent?: string;
}

/**
 * Blender-authored CatRig-native Analytical SDF + Vector Z-Buffer model specification.
 * Uses the exact same 3D ellipsoid projection, 2D SDF smooth-min fusion, Marching Squares
 * contours, analytical `depthAt` occlusion, surface-locked armor bands, and internal rim lines
 * as the built-in `CatRig` cats — completely eliminating mesh clipping and Painter's depth flips.
 */
export interface SdfManePlumeSpec {
  id: string;
  bone: 'head' | 'neck' | 'chest';
  pos: Vec3Tuple;
  dir: Vec3Tuple;
  length: number;
  /** Ellipsoid cross-section radii [base, mid, tip]. */
  radii: [number, number, number];
  /** Upward/downward curl along plume length. */
  curve: number;
  mirrorX?: boolean;
}

export interface SdfRigSpec {
  /** Metadata provenance (e.g. exported from Blender CatRig SDF prototype). */
  source?: string;
  scale?: number;
  skull: Vec3Tuple;
  snout?: {
    pos: Vec3Tuple;
    radius: Vec3Tuple;
    nosePos: Vec3Tuple;
    noseRadius: number;
    noseColor?: string;
  };
  torso: {
    /** [standing, sitting] radii for pelvis, mid, chest, neck */
    rp: [number, number];
    rm: [number, number];
    rc: [number, number];
    rn: [number, number];
  };
  legs: {
    front: [number, number, number];
    back: [number, number, number];
    backSit: [number, number, number];
    paw: Vec3Tuple;
    pawPadColor?: string;
  };
  ears: {
    base: Vec3Tuple;
    tip: Vec3Tuple;
    widthBase: number;
    thicknessBase: number;
    material?: string;
    trim?: string;
  };
  mane: SdfManePlumeSpec[];
  tail: {
    style: 'tied-plume' | 'fluffy' | 'taper';
    bandAt: number;
    baseR: number;
    swellR: number;
    pinch: number;
    bandMaterial?: string;
    bandTrim?: string;
  };
  ribbons?: {
    points: Vec3Tuple[];
    widths: number[];
    material?: string;
    trim?: string;
  };
  armorStyle?: 'maliketh' | 'none';
  weapon?: {
    style: 'black-blade' | 'none';
    backSpineT: number;
    backOffset: Vec3Tuple;
    backUpBoost: Vec3Tuple;
    backAxis: Vec3Tuple;
    scale: number;
    sleepFloorPos: Vec3Tuple;
    sleepDir: Vec3Tuple;
  };
  palette: {
    fur: string;
    furShade: string;
    outline: string;
    sticker: string;
    rim: string;
    armor: string;
    armorShade: string;
    gold: string;
    goldHighlight: string;
    blade: string;
    bladeShade: string;
    crimson: string;
    blush: string;
    mouth: string;
    tongue: string;
  };
}

export interface Rig3DModelSpec {
  skeleton: Rig3DSkeletonSpec;
  materials: Record<string, Rig3DMaterialSpec>;
  face?: Rig3DFaceSpec;
  parts: Rig3DPrimitive[];
  weapon?: Rig3DWeaponSpec;
  fxTheme?: Rig3DFxTheme;
  /** Optional CatRig-native Analytical SDF + Vector Z-Buffer rig definition. */
  sdfRig?: SdfRigSpec;
}

export const RIG3D_BONE_NAMES: readonly Rig3DBoneName[] = [
  'root',
  'pelvis',
  'spine',
  'chest',
  'neck',
  'head',
  'earL',
  'earR',
  'legFL_upper',
  'legFL_lower',
  'legFL_paw',
  'legFR_upper',
  'legFR_lower',
  'legFR_paw',
  'legBL_upper',
  'legBL_lower',
  'legBL_paw',
  'legBR_upper',
  'legBR_lower',
  'legBR_paw',
  'tail',
  'weapon',
];
