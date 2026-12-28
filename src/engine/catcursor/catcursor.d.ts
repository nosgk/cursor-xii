export interface CatRootPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  squash: number;
  pivotY: number;
}

export interface CatJointPose {
  x: number;
  y: number;
  z: number;
  roll: number;
}

export interface CatHeadPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
}

export interface CatEarPose {
  pitch: number;
  splay: number;
}

export interface CatLegPose {
  x: number;
  y: number;
  z: number;
  curl: number;
}

export interface CatTailPose {
  lift: number;
  side: number;
  curlUp: number;
  curlSide: number;
  wave: number;
  phase: number;
  ground: number;
}

export interface CatEyesPose {
  open: number;
  lookX: number;
  lookY: number;
  happy: number;
  dizzy: number;
  phase: number;
}

export interface CatMouthPose {
  open: number;
}

export interface CatSpinnerPose {
  alpha: number;
  phase: number;
}

export interface CatShadowPose {
  scale: number;
  alpha: number;
}

export interface CatFxPose {
  zzz: number;
  hearts: number;
  stars: number;
  impactL: number;
  impactR: number;
  purr: number;
  meow: number;
  loud: number;
  boil: number;
  phase: number;
}

export interface CatPoseData {
  root: CatRootPose;
  pelvis: CatJointPose;
  chest: CatJointPose;
  head: CatHeadPose;
  earL: CatEarPose;
  earR: CatEarPose;
  legFL: CatLegPose;
  legFR: CatLegPose;
  legBL: CatLegPose;
  legBR: CatLegPose;
  tail: CatTailPose;
  eyes: CatEyesPose;
  mouth: CatMouthPose;
  spinner: CatSpinnerPose;
  shadow: CatShadowPose;
  fx: CatFxPose;
}

export interface CatPoseApi {
  empty(): CatPoseData;
  clone(p: CatPoseData): CatPoseData;
  merge(target: CatPoseData, patch: Record<string, Record<string, number>>): CatPoseData;
  lerp(a: CatPoseData, b: CatPoseData, t: number): CatPoseData;
  wrap(a: number): number;
  lerpAngle(a: number, b: number, t: number): number;
  ANGLES: Record<string, number>;
}

export interface CatCoatSpec {
  label: string;
  animal?: string;
  colour?: string;
  fur: string;
  rim: string;
  eye: string;
  lid: string;
  pupil: string | null;
  spin: [[number, number, number], [number, number, number]];
  stripe: string | null;
  mouth: string;
  tongue?: string;
  nose?: string;
  ear?: string;
  tan?: string;
  cream?: string;
  pink?: string;
  light?: string;
}

export interface CatAnimalSpec {
  kind?: string;
  scale?: number;
  badge?: [number, number, number];
  bubble?: number;
  room?: Record<string, [number, number]>;
  word?: string;
  dim: Record<string, number | number[]>;
  coats?: Record<string, CatCoatSpec>;
  [key: string]: unknown;
}

export interface CatVec3 {
  x: number;
  y: number;
  z: number;
}

export interface CatSolvedLeg {
  hip: CatVec3;
  knee: CatVec3;
  paw: CatVec3;
  toe: CatVec3;
  foot: CatVec3;
  dir: CatVec3;
  _front: boolean;
  _side: number;
}

export interface CatSkeleton {
  pelvis: CatVec3;
  spine: CatVec3;
  chest: CatVec3;
  neck: CatVec3;
  head: CatVec3;
  headAxes: { x: CatVec3; y: CatVec3; z: CatVec3 };
  earL: { base: CatVec3; tip: CatVec3 };
  earR: { base: CatVec3; tip: CatVec3 };
  legFL: CatSolvedLeg;
  legFR: CatSolvedLeg;
  legBL: CatSolvedLeg;
  legBR: CatSolvedLeg;
  tail: CatVec3[];
  _: Record<string, unknown>;
}

export interface CatDrawOptions {
  x?: number;
  y?: number;
  scale?: number;
  coat?: string;
  look?: 'flat' | 'lit';
  light?: boolean;
  shadow?: boolean;
  outline?: boolean;
  rim?: boolean;
  fx?: boolean;
  debug?: boolean;
  view?: [number, number, number, number];
  layer?: 'front' | 'back';
}

export interface CatRigApi {
  solve(pose: CatPoseData): CatSkeleton;
  draw(ctx: CanvasRenderingContext2D, pose: CatPoseData, opts?: CatDrawOptions): CatSkeleton;
  drawFx(ctx: CanvasRenderingContext2D, pose: CatPoseData, opts?: CatDrawOptions, sk?: CatSkeleton): void;
  project(p: CatVec3): { x: number; y: number; depth: number };
  addAnimal(name: string, spec: Record<string, unknown>): CatAnimalSpec;
  addLit(name: string, spec: Record<string, unknown>): void;
  LIT: Record<string, unknown>;
  ANIMALS: Record<string, CatAnimalSpec>;
  look: 'flat' | 'lit';
  detail: number;
  readonly animal: string;
  DIM: Record<string, number | number[]>;
  COLORS: { ink: string; sticker: string; rim: string; amber: string; grey: string; shadow: string };
  COATS: Record<string, CatCoatSpec>;
  ELEVATION: number;
  coat: string;
  canine?: Record<string, unknown>;
  softPaint?: Record<string, unknown>;
  spider?: (name: string, spec: Record<string, unknown>) => unknown;
  dye?: (animal: string, hex: string) => void;
  eyes?: ((map: Record<string, string | null | undefined>) => void) & {
    usual?: (coat: string) => string;
  };
  SPECIES_COATS?: Record<string, string[]>;
  SPECIES_GROUPS?: Record<string, string[]>;
  setMalikethDrawHint?: (
    hint: {
      ctx?: CanvasRenderingContext2D;
      x?: number;
      y?: number;
      scale?: number;
      clip?: string;
      phase?: number;
    } | null
  ) => void;
}

export type CatClipName =
  | 'idle'
  | 'walk'
  | 'run'
  | 'sit'
  | 'loading'
  | 'lieDown'
  | 'sleep'
  | 'wake'
  | 'pawLeft'
  | 'pawRight'
  | 'pawBoth'
  | 'spinFall'
  | 'purr360'
  | 'stretch'
  | 'meow'
  | 'roll';

export interface CatClipDef {
  label: string;
  duration: number;
  loop: boolean;
  frames: number;
  pose(t: number, heading?: number): CatPoseData;
  next?: CatClipName;
  strideLength?: number;
  hit?: number;
  reach?: { x: number; z: number };
}

export interface CatClipsApi {
  animal: string;
  own: Record<string, Record<string, unknown>>;
  tools?: Record<string, unknown>;
  canine?: { moves(name: string, opts: Record<string, unknown>): void };
  clips: Record<CatClipName, CatClipDef>;
  scream(p: CatPoseData, e: number, loud: number, clock: number): CatPoseData;
  meowAt(t: number): number;
  MEOW: { up: number; down: number; end: number };
  stretchAt(t: number, h: number): CatPoseData;
  names: CatClipName[];
  strideLength: { walk: number; run: number };
}

export interface CatControllerOptions {
  x?: number;
  y?: number;
  scale?: number;
  heading?: number;
  width?: number;
  height?: number;
  reducedMotion?: boolean;
  now?: number;
}

export interface CatFrame {
  pose: CatPoseData;
  x: number;
  y: number;
  scale: number;
  state: string;
  hotspot: { x: number; y: number };
  grip: { x: number; y: number; g: number; on: boolean } | null;
  away: number;
}

export interface CatControllerInstance {
  pointerMove(x: number, y: number, tMs?: number): void;
  pointerLeave(): void;
  press(side: 'left' | 'right' | 'both', x?: number, y?: number, tMs?: number): void;
  scroll(dx: number, dy: number, tMs?: number): void;
  meow(loud?: number): void;
  grab(opts?: { height?: number; dy?: number; until?: number }): boolean;
  drop(): void;
  trigger(clipName: CatClipName): void;
  update(dtSec: number, tMs?: number): CatFrame;
  setLoading(on: boolean): void;
  setBounds(w: number, h: number): void;
  setScale(s: number): void;
  setReducedMotion(on: boolean): void;
  on(event: 'state', fn: (ev: { state: string; prev: string }) => void): () => void;
  on(event: 'hit', fn: (ev: { side: 'left' | 'right' | 'both'; x: number; y: number }) => void): () => void;
  on(event: 'meow', fn: (ev: { loud: number }) => void): () => void;
  attach(target?: EventTarget, options?: { touchLift?: number }): () => void;
  readonly state: string;
  readonly _: {
    TUNE: Record<string, unknown>;
    facts: Record<string, unknown>;
    readonly feet: Record<string, unknown>;
    readonly root: { x: number; z: number };
    readonly yaw: number;
    readonly gait: string;
    readonly hold: number;
    readonly speed: number;
  };
}

export interface CatControllerApi {
  create(opts?: CatControllerOptions): CatControllerInstance;
  Shake: new () => {
    reset(): void;
    add(x: number, y: number, t: number): boolean;
    read(t: number): { kind: 'hard' | 'soft' | null; n: number; x: number; y: number; len: number };
  };
  TUNE: Record<string, unknown>;
}

declare global {
  interface Window {
    CatPose?: CatPoseApi;
    CatRig?: CatRigApi;
    CatClips?: CatClipsApi;
    CatController?: CatControllerApi;
  }
}

declare module './pose.js' {
  const CatPose: CatPoseApi;
  export default CatPose;
}
declare module './rig.js' {
  const CatRig: CatRigApi;
  export default CatRig;
}
declare module './clips.js' {
  const CatClips: CatClipsApi;
  export default CatClips;
}
declare module './controller.js' {
  const CatController: CatControllerApi;
  export default CatController;
}
