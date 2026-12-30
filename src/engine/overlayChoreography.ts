import {
  CatClips,
  CatController,
  CatPose,
  CatRig,
  drawPet,
  getAnimalNameForCoat,
  isRig3DAnimal,
  syncActiveAnimal,
  type CatClipName,
  type CatControllerInstance,
  type CatFrame,
  type CatPoseData,
} from './catRuntime';
import {
  IdleGroomScheduler,
  SpeechlessTracker,
  drawEarScratchWink,
  drawSpeechlessOverlay,
} from './idleBehaviors';
import {
  DeepSleepInteractionController,
  IdlePlayController,
  LivingMotionLayer,
  PettingVariantController,
  PoseTransitionSmoother,
  SleepVariantController,
  SwitchEntranceController,
  applyOrganicPouncePose,
  drawHappyTongueBlep,
} from './petBehaviors';
import type { CursorHintValue, CustomColors, PointerStyle, SpeciesId } from './types';

const TAU = Math.PI * 2;
const FLOOR_DEPTH = Math.sin(CatRig.ELEVATION);
const LEGS = ['legFL', 'legFR', 'legBL', 'legBR'] as const;
type LegKey = (typeof LEGS)[number];

const limit = (x: number, lo: number, hi: number): number => (x < lo ? lo : x > hi ? hi : x);
const ease = (t: number): number => {
  const u = limit(t, 0, 1);
  return u * u * (3 - 2 * u);
};

export interface OverlayAudioCallbacks {
  onHit?: (ev: { side: 'left' | 'right' | 'both'; x: number; y: number }) => void;
  onMeow?: (ev: { loud: number }) => void;
  onState?: (ev: { state: string; prev: string }) => void;
}

export interface SleepMarksPlacement {
  visible: boolean;
  x: number;
  y: number;
  scale: number;
  side: number;
  opacity: number;
}

export interface CatchBallState {
  key: 'legFL' | 'legFR';
  side: number;
  rear: number;
  pin: CatPoseData;
  pinX: number;
  pinY: number;
  fromX: number;
  fromY: number;
  r: number;
  pitch: number;
  height: number;
  extra: number;
  step: number;
  shiftX: number;
  shiftY: number;
  x: number;
  y: number;
  radius: number;
  opacity: number;
  behind: number;
  pose: CatPoseData;
}

export interface OldBallRect {
  x: number;
  y: number;
  size: number;
}

interface TrailState {
  x: number;
  y: number;
  quiet: number;
  mix: number;
  side?: number;
}

interface SprintState {
  distance: number;
  age: number;
  ux: number;
  uy: number;
  speed: number;
  slow: number;
}

interface CoastState {
  x: number;
  y: number;
  dx: number;
  dy: number;
  side: number;
  heading: number;
  turn: number;
  passX: number;
  passY: number;
  endX: number;
  endY: number;
  time: number;
  duration: number;
  startX: number;
  startY: number;
  arcY: number;
  arcX: number;
  ux: number;
  uy: number;
  lift: number;
  head: number;
  braking?: boolean;
  pivot: number;
  look: number;
}

interface AttentionState {
  vx: number;
  vy: number;
  ear: number;
  focus: number;
  brake: number;
  run: number;
  cool: number;
  look: number;
  pitch: number;
  side?: boolean;
}

interface FootContact {
  u: number;
  v: number;
  lift: number;
}

interface TrotFootState {
  x: number;
  z: number;
  down: boolean;
  early?: boolean;
  offX?: number;
  offZ?: number;
}

interface TrotState {
  x: number;
  y: number;
  yaw: number;
  phase: number;
  mix: number;
  feet: Partial<Record<LegKey, TrotFootState>> | null;
  speed: number;
  svx?: number;
  svz?: number;
  sturn?: number;
  dragLegs?: Partial<Record<'legBL' | 'legBR', { x: number; z: number; y: number; curl: number }>>;
}

interface SearchState {
  start: number;
  path: number;
  base: CatPoseData;
  curled: boolean;
  side: number;
  key: 'legFL' | 'legFR';
  chasing?: number;
  reach?: boolean;
  pat: number;
  last?: CatPoseData;
}

interface EntryState {
  side: number;
  distance: number;
  release?: number;
}

export interface OrbitState {
  angle: number;
  radius: number;
  side: number;
  weight: number;
  vx: number;
  vy: number;
  omega: number;
  still: number;
  steps: number;
  phase: number;
  body: {
    x: number;
    y: number;
    vx: number;
    vy: number;
    rise?: number;
    stepX: number;
    stepY: number;
  };
  baseX: number;
  baseY: number;
  excursion: number;
  gentle: boolean;
  trail?: TrailState;
  restYaw?: number;
  lookSide?: number;
  heading?: number;
  reflect?: number;
  lean?: number;
  curve?: number;
  bend: number;
  settle?: number;
  watch: number;
  beat: number;
  watchUntil: number;
  turnTime: number;
  extreme: number;
  priorTip: number;
  direction: number;
  turnY: number;
  watchX: number;
  watchY: number;
  waitX: number;
  waitY: number;
  sprint: SprintState | null;
  coast: CoastState | null;
  landed: number;
  plant: { x: number; side: number } | null;
  pickup: { dx: number; dy: number; side: number } | null;
  rail: number;
  railYaw: number;
  recover: number;
  lastHead: number;
  approachHead?: CatPoseData['head'];
  contacts: Partial<Record<LegKey, FootContact>> | null;
  attention: AttentionState | null;
  trot: TrotState | null;
  entry: EntryState | null;
  link: boolean;
  noticeAt: number | null;
  belowText: boolean | null;
  textShift: number;
  topStripShiftX?: number;
  topStripShiftY?: number;
  guarding: boolean;
  coverSide: number;
  coveredPose: CatPoseData | null;
  rest?: { kind: number; start: number };
  quickRise: number;
  search: SearchState | null;
}

interface ReleasePawState extends CatchBallState {
  start: number;
}

interface CatControllerTune {
  faceAfter: number;
  wakePx: number;
  runWakePx: number;
  fastWake: number;
  sleepAfter: number;
  runOn: number;
  runOff: number;
}

interface CatControllerFacts {
  sitAt: number;
}

export interface OverlayPaintInput {
  /** Chased screen coordinate X (in logical CSS pixels). */
  screenX: number;
  /** Chased screen coordinate Y (in logical CSS pixels). */
  screenY: number;
  /** Canvas coordinate X where the chased position maps (defaults to screenX). */
  anchorCanvasX?: number;
  /** Canvas coordinate Y where the chased position maps (defaults to screenY). */
  anchorCanvasY?: number;
  /** Canvas coordinate X where the real pointer hotspot sits (defaults to anchorCanvasX). */
  hotspotCanvasX?: number;
  /** Canvas coordinate Y where the real pointer hotspot sits (defaults to anchorCanvasY). */
  hotspotCanvasY?: number;
  /** Click press trigger: 0=none, 1=left, 2=right, 3=both. */
  hit?: 0 | 1 | 2 | 3;
  /** Reset controller and choreography state. */
  reset?: boolean;
  /** Active species ID (built-in cat coat, Maliketh, or imported custom 3D pet). */
  species: SpeciesId;
  /** Resolved CatRig coat key (for cats) or species ID. */
  coatKey: string;
  /** Optional custom color palette for built-in cats. */
  customColors?: CustomColors;
  /** Visual scale multiplier. */
  scale: number;
  /** User-configured pointer gap in px (0..60). */
  distance: number;
  /** Whether a mouse drag is currently active. */
  drag: boolean;
  /** Horizontal scroll impulse for this frame. */
  scrollX?: number;
  /** Vertical scroll impulse for this frame. */
  scrollY?: number;
  /** One-shot action clip trigger (e.g. 'meow', 'loading'). */
  action?: '' | CatClipName;
  /** Edge hint for drag turning (-1 near left edge, +1 near right edge, 0 otherwise). */
  edge?: -1 | 0 | 1;
  /** Distances from chased pointer to monitor edges: [left, right, top, bottom]. */
  margins?: [number, number, number, number] | null;
  /** Keep controls clear (window buttons, taskbar/Dock, text line, system arrow halo). */
  clear?: boolean;
  /** Also steer clear of Windows top-right window buttons when `clear` is enabled. */
  clearTopRight?: boolean;
  /** True when our dot (or idle-hidden ball) owns the pointer visuals instead of native arrow. */
  dotVisible?: boolean;
  /** Seconds since pointer hid after 1s inactivity; < 0 when pointer is active/visible. */
  idleAge?: number;
  /** Configured black dot diameter in px (4..8). */
  diameter?: number;
  /** Entrance animation clock in seconds when returning from yielded system surface; < 0 if inactive. */
  entry?: number;
  /** Reserved taskbar/Dock edge strip: [left, right, bottom] or null when not near taskbar. */
  dock?: [number, number, number] | null;
  /** Contextual cursor hint (0=plain, 1=link, 2=zoomIn, 3=zoomOut, 4..7=resize, 8=text). */
  hint?: CursorHintValue;
  /** Reduced motion preference. */
  reducedMotion?: boolean;
  /** Optional timestamp in ms (defaults to performance.now()). */
  nowMs?: number;
  /** Optional viewport clamp passed to CatRig FX bubbles. */
  viewBounds?: [number, number, number, number];
  /** If true, uses composited external SVG Zzz marks and suppresses canvas Zzz drawing. */
  useExternalSleepMarks?: boolean;
  /** Optional canvas opacity (e.g. pet opacity setting * post-system-surface fade-in). */
  opacity?: number;
  /** Pointer visual style so caught idle dot matches 'dot' or 'laser'. */
  pointerStyle?: PointerStyle;
  /** Configurable sleep delay in seconds (defaults to CatController built-in when omitted). */
  idleSleepSec?: number;
  /** Enable sitting paw-lick & ear-scratch grooming when idleSleepSec >= 5 (PR #3). */
  idleGrooming?: boolean;
  /** Enable sustained deadpan speechless ('...') reaction when outrun for 2s (PR #3). */
  speechlessReaction?: boolean;
  /** Keep cat silhouette clear of top 44px window titlebar/tab-bar strip when `clear` is on (PR #15). */
  clearTopStrip?: boolean;
  /** Keep pet visible above/below I-beam text cursor even in Windows system pointer mode (P1-5). */
  keepOnTextCursor?: boolean;
  /** Stalking crouch anticipation intensity (0..1) during brief pause after a rapid cursor flick. */
  pounceCharge?: number;
  /** Forward pounce / lunge intensity (0..1) when leaping to the stopped cursor position. */
  pounceIntensity?: number;
  /** Normalized progress (0..1) through the active parabolic pounce leap. */
  pouncePhase?: number;
  /** Unit vector X of pounce leap direction. */
  pounceDirX?: number;
  /** Unit vector Y of pounce leap direction. */
  pounceDirY?: number;
  /** Per-action muted reaction IDs (`move`, `rest`, `shake`, `purr`, etc.). */
  disabledActions?: readonly string[];
  /** Appearance overrides synced into CatRig before drawing. */
  appearance?: {
    renderLook?: 'lit' | 'flat';
    outlineWidth?: number;
    stripesEnabled?: boolean | null;
    stripeColor?: string | null;
  };
  /** Optional viewport dimensions for idle wool-ball bounds & entrance trajectory. */
  viewportWidth?: number;
  viewportHeight?: number;
  /** Enable multiple sleep pose variants (curled ball, belly-up, sprawl, classic). */
  sleepVariants?: boolean;
  /** Enable multiple petting variants (tongue wiggle, belly rub, nuzzle-knead, classic). */
  pettingVariants?: boolean;
  /** Enable probabilistic idle self-play / wool-ball play before sleeping. */
  idlePlay?: boolean;
  /** Enable lifelike organic breathing, blinking, ear radar, turn banking & spring tail (defaults true). */
  livingMotion?: boolean;
  /** Raw primary mouse button state (used to drag a deeply sleeping pet or detect clicks even when paw-slap is muted). */
  pointerPressed?: boolean;
  /** True on the frame a primary button down occurred (covers fast single-frame click pulses in deep sleep). */
  pointerClick?: boolean;
}

export interface OverlayPaintResult {
  state: string;
  rawState: string;
  x: number;
  y: number;
  scale: number;
  pose: CatPoseData;
  sleepMarks: SleepMarksPlacement;
  sleeping: boolean;
  deepSleeping: boolean;
  deepSleepDragging?: boolean;
  deepSleepHovering?: boolean;
  deepSleepAnimating?: boolean;
  deepSleepClickCount?: number;
  deepSleepPetProgress?: number;
  ballActive: boolean;
  groomingActive: boolean;
  speechlessActive: boolean;
  idlePlayActive: boolean;
  entranceActive: boolean;
  idleBallPos?: { x: number; y: number } | null;
}

/**
 * Returns the projected midpoint between the two front paws in rig-local units.
 */
export function projectedPawMidpoint(pose: CatPoseData): { x: number; y: number } {
  const sk = CatRig.solve(pose);
  const l = CatRig.project(sk.legFL.foot);
  const r = CatRig.project(sk.legFR.foot);
  return { x: (l.x + r.x) * 0.5, y: (l.y + r.y) * 0.5 };
}

/**
 * Reflects resting poses cleanly for right-facing pets while keeping markings & Zzz upright.
 */
export function restPose(p: CatPoseData, weight: number): CatPoseData {
  if (weight < 0.001) return p;
  const q: CatPoseData = {
    ...p,
    chest: { ...p.chest, x: -p.chest.x, roll: -p.chest.roll },
    pelvis: { ...p.pelvis, x: -p.pelvis.x, roll: -p.pelvis.roll },
    head: { ...p.head, x: -p.head.x, roll: -p.head.roll, yaw: -p.head.yaw },
    tail: { ...p.tail, side: -p.tail.side, curlSide: -p.tail.curlSide },
    eyes: { ...p.eyes, lookX: -p.eyes.lookX },
    earL: { ...p.earR },
    earR: { ...p.earL },
    legFL: { ...p.legFR, x: -p.legFR.x },
    legFR: { ...p.legFL, x: -p.legFL.x },
    legBL: { ...p.legBR, x: -p.legBR.x },
    legBR: { ...p.legBL, x: -p.legBL.x },
  };
  return weight > 0.999 ? q : CatPose.lerp(p, q, weight);
}

/**
 * Computes resting yaw from approach vector, adding a small side offset in rear views
 * so the pointer dot stays clear of ears and tail.
 */
export function viewYaw(dx: number, dy: number, side: number): number {
  const yaw = Math.atan2(dx, dy);
  const angle = yaw - 0.14 * Math.sin(yaw);
  const back = ease((Math.abs(yaw) - 2.1) / 0.81);
  return CatPose.wrap(angle + CatPose.wrap(side * 2.74 - angle) * back);
}

/**
 * Computes screen-space footprint of the final resting stance around the pointer.
 */
export function stanceOffset(yaw: number, span: number, scale: number): { x: number; y: number } {
  const depth = Math.cos(yaw);
  const clearance = 12 * scale * ease((-depth - 0.56) / 0.34);
  return {
    x: -Math.sin(yaw) * span * (0.86 + 0.28 * Math.max(0, -depth) ** 3) - Math.sign(yaw) * clearance,
    y: 7 * scale - depth * span * (0.5 + 0.32 * Math.max(0, -depth)),
  };
}

/**
 * Renders the pet while applying PR #1's profile skull & ear-overlap adjustment for CatRig cats,
 * restoring `CatRig.DIM.skull` strictly in `finally`.
 */
export function drawPetWithProfileFix(
  ctx: CanvasRenderingContext2D,
  pose: CatPoseData,
  opts: {
    x: number;
    y: number;
    scale: number;
    species: SpeciesId;
    coatKey: string;
    customColors?: CustomColors;
    clip?: string;
    fx?: boolean;
    view?: [number, number, number, number];
  }
): void {
  const isCustomRig3d = isRig3DAnimal(opts.species);
  const animalName = getAnimalNameForCoat(opts.coatKey);
  const isCatAnimal =
    !isCustomRig3d && (animalName === 'cat' || animalName === 'calicoCat' || animalName === 'goldenCat');
  if (!isCatAnimal) {
    drawPet(ctx, pose, {
      x: opts.x,
      y: opts.y,
      scale: opts.scale,
      species: opts.species,
      customColors: opts.customColors,
      coat: opts.coatKey,
      clip: opts.clip,
      shadow: true,
      outline: true,
      rim: true,
      fx: opts.fx ?? true,
      view: opts.view,
    });
    return;
  }

  let drawPose = pose;
  const skull = (CatRig.ANIMALS[animalName]?.dim.skull ?? CatRig.ANIMALS.cat.dim.skull) as number[];
  const yaw = pose.root.yaw + pose.head.yaw;
  const s = Math.sin(yaw);
  const side = s * s;
  const tip = 0.21 * side * s * limit((Math.cos(yaw) + 0.19) / 0.21, 0, 1);
  if (Math.abs(tip) > 0.001) {
    drawPose = {
      ...pose,
      earL: { ...pose.earL, pitch: pose.earL.pitch - tip },
      earR: { ...pose.earR, pitch: pose.earR.pitch + tip },
    };
  }
  const origHeight = skull[1];
  const origDepth = skull[2];
  skull[1] = origHeight + 1.7 * side;
  skull[2] = origDepth + 3.3 * side;
  try {
    drawPet(ctx, drawPose, {
      x: opts.x,
      y: opts.y,
      scale: opts.scale,
      species: opts.species,
      customColors: opts.customColors,
      coat: opts.coatKey,
      clip: opts.clip,
      shadow: true,
      outline: true,
      rim: true,
      fx: opts.fx ?? true,
      view: opts.view,
    });
  } finally {
    skull[1] = origHeight;
    skull[2] = origDepth;
  }
}

/**
 * Full stateful overlay choreography engine ported from `0xlau/CatCursor` PR #1 (`Resources/overlay.js`)
 * and enriched with `SpaceX-Vision/CatCursor` PR #3 (idle grooming & speechless reaction) & PR #15
 * (44px top titlebar strip clearance & matching red laser caught dot).
 */
export class OverlayChoreography {
  cat: CatControllerInstance | null = null;
  catFrame: CatFrame | null = null;
  orbit: OrbitState | null = null;
  catchBall: CatchBallState | null = null;
  oldBall: OldBallRect | null = null;

  private px = 0;
  private py = 0;
  private worldX = 100000;
  private worldY = 100000;
  private lastNow = 0;
  private dragging = false;
  private pull = 0;
  private facing = -Math.PI / 4;
  private gap = 0;
  private releasePaw: ReleasePawState | null = null;
  private nextRest = 0;
  private haloGrad: CanvasGradient | null = null;
  private haloCtx: CanvasRenderingContext2D | null = null;
  private loadingActive = false;
  private dragPushPhase = 0;
  private pounceCrouch = 0;
  private pounceAir = 0;
  private pounceLand = 0;
  private rawShake = new CatController.Shake();
  private lastRawShakeX = Number.NaN;
  private lastRawShakeY = Number.NaN;
  private rawShakeHardCooldown = 0;
  private rawShakeSoftCooldown = 0;
  private readonly groomScheduler = new IdleGroomScheduler();
  private readonly speechless = new SpeechlessTracker();
  private readonly sleepVariants = new SleepVariantController();
  private readonly pettingVariants = new PettingVariantController();
  private readonly switchEntrance = new SwitchEntranceController();
  private readonly idlePlay = new IdlePlayController();
  private readonly poseSmoother = new PoseTransitionSmoother();
  private readonly livingMotion = new LivingMotionLayer();
  private readonly deepSleep = new DeepSleepInteractionController();
  private wakeAnchor: { x: number; y: number } | null = null;
  private wakeReleaseTimer = 0;
  private dizzyAnchor: { x: number; y: number } | null = null;
  private dizzyReleaseTimer = 0;
  private lastDrawX = Number.NaN;
  private lastDrawY = Number.NaN;

  constructor(private audioCallbacks: OverlayAudioCallbacks = {}) {}

  reset(): void {
    this.cat = null;
    this.catFrame = null;
    this.orbit = null;
    this.catchBall = null;
    this.oldBall = null;
    this.releasePaw = null;
    this.dragging = false;
    this.pull = 0;
    this.loadingActive = false;
    this.dragPushPhase = 0;
    this.pounceCrouch = 0;
    this.pounceAir = 0;
    this.pounceLand = 0;
    this.rawShake.reset();
    this.lastRawShakeX = Number.NaN;
    this.lastRawShakeY = Number.NaN;
    this.rawShakeHardCooldown = 0;
    this.rawShakeSoftCooldown = 0;
    this.groomScheduler.reset();
    this.speechless.reset();
    this.sleepVariants.reset();
    this.pettingVariants.reset();
    this.switchEntrance.cancel();
    this.idlePlay.reset();
    this.poseSmoother.reset();
    this.livingMotion.reset();
    this.deepSleep.reset();
    this.wakeAnchor = null;
    this.wakeReleaseTimer = 0;
    this.dizzyAnchor = null;
    this.dizzyReleaseTimer = 0;
    this.lastDrawX = Number.NaN;
    this.lastDrawY = Number.NaN;
  }

  /** Starts the far-to-near Z-shaped pet-switch entrance & affectionate greeting. */
  triggerSwitchEntrance(
    targetX: number,
    targetY: number,
    viewW: number,
    viewH: number,
    scale: number,
    reducedMotion = false
  ): void {
    this.groomScheduler.cancel();
    this.idlePlay.onUserInterrupt();
    this.speechless.reset();
    this.sleepVariants.reset();
    this.pettingVariants.reset();
    this.poseSmoother.reset();
    this.deepSleep.reset();
    this.catchBall = null;
    this.releasePaw = null;
    this.wakeAnchor = null;
    this.wakeReleaseTimer = 0;
    this.dizzyAnchor = null;
    this.dizzyReleaseTimer = 0;
    this.switchEntrance.start(targetX, targetY, viewW, viewH, scale, reducedMotion);
  }

  setLoading(busy: boolean): void {
    this.loadingActive = busy;
    this.cat?.setLoading(busy);
  }

  meow(loud: number): void {
    this.cat?.meow(loud);
  }

  private createController(
    x: number,
    y: number,
    scale: number,
    reducedMotion: boolean,
    heading?: number,
    nowMs?: number
  ): CatControllerInstance {
    const opts: Parameters<typeof CatController.create>[0] = {
      x,
      y,
      scale,
      reducedMotion,
    };
    if (heading !== undefined && Number.isFinite(heading)) {
      opts.heading = heading;
    }
    if (nowMs !== undefined && Number.isFinite(nowMs)) {
      opts.now = nowMs;
    }
    const ctrl = CatController.create(opts);
    const tune = ctrl._?.TUNE as unknown as CatControllerTune | undefined;
    if (tune) {
      // The overlay places the feet and turns the body. A second hidden walk to
      // the controller's default portrait angle would delay lying down.
      tune.faceAfter = Infinity;
      // Keep full wake stretch for a tiny nudge, but get up promptly on continued movement.
      tune.runWakePx = 10;
      // A stop may leave up to 2.5 units of travel in the controller's anchor.
      // Lowering it further would wake the cat mid-scoop at rest.
      tune.wakePx = 2.5;
      // Keep the lowest chase setting above running threshold even at larger scales.
      tune.runOn = Math.min(235, 277.5 / Math.max(0.5, scale));
      tune.runOff = 155;
    }
    if (this.audioCallbacks.onHit) ctrl.on('hit', this.audioCallbacks.onHit);
    if (this.audioCallbacks.onMeow) ctrl.on('meow', this.audioCallbacks.onMeow);
    if (this.audioCallbacks.onState) ctrl.on('state', this.audioCallbacks.onState);
    if (this.loadingActive) ctrl.setLoading(true);
    return ctrl;
  }

  private approach(
    o: OrbitState,
    x: number,
    y: number,
    travel: number,
    scale: number,
    dt: number,
    velocity: number,
    blocked: boolean
  ): void {
    const a = o.trail ?? (o.trail = { x, y, quiet: 0, mix: 0 });
    if (blocked || (!travel && a.quiet > 0.12)) {
      a.x = x;
      a.y = y;
    }
    a.quiet = travel ? 0 : a.quiet + dt;
    const dx = x - a.x;
    const dy = y - a.y;
    const d = Math.hypot(dx, dy);
    const length = Math.max(14, 21 * scale);
    if (!blocked && travel && d >= length * 0.8) {
      if (Math.abs(dx) > 0.24 * d) a.side = Math.sign(dx);
      else if (a.side == null) a.side = -o.side;
      o.restYaw = viewYaw(dx, dy, a.side);
      if (d > length) {
        a.x = x - (dx * length) / d;
        a.y = y - (dy * length) / d;
      }
    }
    const mix = blocked || o.restYaw == null ? 0 : 1 - ease((velocity - 30) / 135);
    a.mix += (mix - a.mix) * (1 - Math.exp(-dt / (mix > a.mix ? 0.065 : 0.042)));
    if (Math.abs(mix - a.mix) < 0.001) a.mix = mix;
  }

  private updateCoast(
    o: OrbitState,
    x: number,
    y: number,
    mx: number,
    my: number,
    speed: number,
    dt: number,
    scale: number,
    span: number,
    lift: number,
    margins: [number, number, number, number] | null,
    cancel: boolean
  ): void {
    if (cancel || o.watch > 0.1 || o.bend > 0.28) {
      o.sprint = null;
      o.coast = null;
      return;
    }
    if (o.coast) {
      const a = o.coast;
      a.time += dt;
      if (Math.hypot(x - a.x, y - a.y) < 2 && a.time < a.duration + 0.42) return;
      o.coast = null;
    }
    let r = o.sprint;
    if (speed >= 680) {
      const travel = speed * dt;
      const ux = mx / travel;
      const uy = my / travel;
      if (!r || ux * r.ux + uy * r.uy < 0.88) {
        r = o.sprint = { distance: 0, age: 0, ux, uy, speed, slow: 0 };
      }
      r.ux = ux;
      r.uy = uy;
      r.speed = speed;
      r.distance += travel;
      r.age += dt;
      r.slow = 0;
      return;
    }
    if (!r) return;
    r.slow += dt;
    if (r.slow > 0.078 || mx * r.ux + my * r.uy < -1.5) {
      o.sprint = null;
      return;
    }
    if (o.still < 0.024) return;
    o.sprint = null;
    if (r.distance < Math.max(72, 105 * scale) || r.age < 0.046) return;

    const b = o.body;
    const dx = b.x - x;
    const dy = b.y - y;
    const side = Math.abs(r.ux) > 0.24 ? Math.sign(r.ux) : o.side;
    const along = dx * r.ux + (dy - lift) * r.uy;
    if (along > -12 * scale) return;

    const restYaw = viewYaw(-r.ux, -r.uy, -side);
    const { x: endX, y: endY } = stanceOffset(restYaw, span, scale);
    if (margins) {
      const [left, right, top, bottom] = margins;
      if (
        (side > 0 ? right : left) < Math.abs(endX) + 46 * scale ||
        top < Math.max(104 * scale, 86 * scale - endY) ||
        bottom < Math.max(75 * scale, endY + 35 * scale) ||
        (left < 210 && top < 162)
      ) {
        return;
      }
    }

    const power = limit((r.speed - 680) / 900, 0, 1);
    const passX = endX + side * scale * (2 + 6 * power) * Math.abs(r.ux);
    const passY = endY + scale * r.uy * (r.uy > 0 ? 15 : 11);
    const duration = limit(Math.hypot(dx - passX, dy - passY) / (440 + power * 145), 0.19, 0.32);
    const strideX = passX - dx;
    const strideY = passY - dy;
    const easeIn = (d: number, step: number) =>
      Math.abs(d) < 3 ? 0 : d * limit(((step / dt) * duration) / d, 1.25, 2.15);
    const arc = Math.abs(r.ux) * Math.min(scale * 29, Math.max(0, scale * 14 + dy * 0.45));
    const diagonal = limit(-r.uy * 1.55, 0, 1);
    const startX = easeIn(strideX, b.stepX);
    const startY = easeIn(strideY, b.stepY);
    const heading = o.heading ?? Math.atan2(r.ux, r.uy / FLOOR_DEPTH);
    const turn = CatPose.wrap(restYaw - heading);
    o.restYaw = restYaw;
    o.coast = {
      x,
      y,
      dx,
      dy,
      side,
      heading,
      turn,
      passX,
      passY,
      endX,
      endY,
      time: dt,
      duration,
      startX,
      startY,
      arcY: arc * (1 - diagonal * 1.65),
      arcX: side * arc * 0.57 * diagonal,
      ux: r.ux,
      uy: r.uy,
      lift,
      head: o.lastHead ?? 0,
      pivot: 0,
      look: 0,
    };
    o.landed = 0;
    o.plant = null;
  }

  private coastBody(o: OrbitState, dt: number): void {
    const a = o.coast!;
    const b = o.body;
    const t = limit(a.time / a.duration, 0, 1);
    const e = t * t * (3 - 2 * t);
    const tangent = t * (1 - t) * (1 - t);
    const settle = limit((a.time - a.duration - 0.045) / 0.245, 0, 1);
    const back = settle * settle * (3 - 2 * settle);
    const arc = 16 * t * t * (1 - t) * (1 - t);
    const x = a.x + a.dx + (a.passX - a.dx) * e + a.startX * tangent + a.arcX * arc + (a.endX - a.passX) * back;
    const y = a.y + a.dy + (a.passY - a.dy) * e + a.startY * tangent - a.arcY * arc + (a.endY - a.passY) * back;
    b.stepX = x - b.x;
    b.stepY = y - b.y;
    b.vx = b.stepX / dt;
    b.vy = b.stepY / dt;
    b.x = x;
    b.y = y;

    a.braking = t < 1 && (x - a.x) * a.ux + (y - a.y - a.lift) * a.uy > 0;
    if ((a.braking || t >= 1) && !o.landed) {
      o.angle = Math.atan2(a.endY - a.lift, a.endX);
      o.side = a.side;
      o.omega = 0;
      o.landed = a.side;
    }
    const pivot = limit((a.time - a.duration + 0.015) / 0.29, 0, 1);
    a.pivot = pivot * pivot * (3 - 2 * pivot);
    const look = limit((a.time - a.duration + 0.058) / 0.13, 0, 1);
    a.look = look * look * (3 - 2 * look);
  }

  private glance(o: OrbitState, p: CatPoseData): CatPoseData {
    const a = o.coast!;
    const lead = limit(a.turn, -0.86, 0.86) * a.look * (1 - a.pivot);
    const fade = limit((a.time - a.duration - 0.265) / 0.12, 0, 1);
    const yaw = a.head * (1 - limit(a.time / 0.12, 0, 1)) + lead;
    return {
      ...p,
      head: { ...p.head, yaw: yaw + (p.head.yaw - yaw) * fade },
      eyes: {
        ...p.eyes,
        lookX: p.eyes.lookX + (Math.sign(a.turn) * a.look - p.eyes.lookX) * (1 - a.pivot),
      },
    };
  }

  private facePointer(
    o: OrbitState,
    p: CatPoseData,
    dx: number,
    scale: number,
    state: string,
    dt: number,
    drag: boolean,
    reducedMotion: boolean
  ): CatPoseData {
    const resting = state === 'sit' || state === 'lieDown' || state === 'sleep' || state === 'loading' || state === 'wake';
    const walking = state === 'walk' || state === 'run' || state === 'idle';
    const standing = walking && (o.still > 0.075 || o.gentle);
    const aim = (resting || standing || ((o.watch > 0.25 || (o.trail?.mix ?? 0) > 0.7) && walking)) && !drag;
    if (Math.abs(dx) > 6 * scale) o.lookSide = -Math.sign(dx);

    const rest = reducedMotion ? null : (o.restYaw ?? null);
    const bearing = o.rail > 0.5 ? o.railYaw : rest;
    const side =
      bearing != null && Math.abs(Math.sin(bearing)) > 0.13
        ? Math.sign(bearing)
        : (o.lookSide ?? -o.side);

    let turn = aim ? (rest ?? side * 1.13) : p.root.yaw;
    if (walking && !aim && !drag && !reducedMotion) {
      const body = o.body;
      const weight = o.bend * 0.72;
      const k = weight / dt;
      const pathBearing = Math.atan2(
        o.vx * (1 - weight) + k * body.stepX,
        (o.vy * (1 - weight) + k * body.stepY) / 0.375
      );
      const steer = limit((Math.hypot(o.vx, o.vy) - 35) / 150, 0, 0.64);
      turn += CatPose.wrap(pathBearing - turn) * Math.max(steer, o.bend);
    }
    if (o.landed && state.startsWith('paw')) turn = -o.landed * Math.abs(CatPose.wrap(turn));
    if (aim && o.rail) turn += CatPose.wrap(o.railYaw - turn) * o.rail;

    const current = o.heading ?? p.root.yaw;
    const delta = CatPose.wrap(turn - current);
    const limitStep = (aim ? 9.5 : walking ? 11 + 2 * o.bend : 18) * Math.min(0.024, dt);
    const special = state === 'spinFall' || state === 'roll' || state === 'purr360';
    const next = aim || walking ? delta * (1 - Math.exp(-dt / (aim ? 0.068 : 0.062))) : delta;
    o.heading =
      drag || special ? p.root.yaw : CatPose.wrap(current + limit(next, -limitStep, limitStep));
    if (aim && Math.abs(delta) < 0.0001) o.heading = turn;
    if (o.coast) o.heading = CatPose.wrap(o.coast.heading + o.coast.turn * o.coast.pivot);

    // Only mirror pose on resting or settled standing (never flip left/right legs mid-walk!)
    const quietAim = resting || (standing && Math.hypot(o.vx, o.vy) < 22);
    const mirror = o.coast ? (o.coast.side < 0 ? o.coast.pivot : 0) : quietAim && side > 0 ? 1 : 0;
    o.reflect = (o.reflect || 0) + (mirror - (o.reflect || 0)) * (1 - Math.exp(-dt / 0.095));
    if (drag || special) o.reflect = 0;

    const q = restPose(p, o.reflect);
    const front = ease((Math.cos(o.heading) - 0.62) / 0.38);
    if (front && resting) {
      return {
        ...q,
        root: { ...q.root, yaw: o.heading },
        head: {
          ...q.head,
          yaw: q.head.yaw * (1 - 0.77 * front),
          roll: q.head.roll * (1 - 0.52 * front),
        },
      };
    }
    return { ...q, root: { ...q.root, yaw: o.heading } };
  }

  private followBody(
    o: OrbitState,
    tx: number,
    ty: number,
    dt: number,
    scale: number,
    state: string,
    direct: boolean,
    skipBudgetClamp = false
  ): void {
    const b = o.body;
    const oldX = b.x;
    const oldY = b.y;
    const distance = Math.hypot(tx - b.x, ty - b.y);
    const resting = state === 'sit' || state === 'lieDown' || state === 'sleep' || state === 'wake';
    if (resting) b.rise = 0;
    else b.rise = Math.min(1, (b.rise ?? 1) + dt / 0.23);

    // Never teleport across the screen even when `direct` (e.g. starting a drag far away):
    // only snap directly if already close (<= 145 * scale) or explicitly reducedMotion.
    if (direct && distance <= 145 * scale) {
      b.x = tx;
      b.y = ty;
      b.vx = 0;
      b.vy = 0;
    } else if (
      state === 'wake' ||
      (resting && distance < 118 * scale) ||
      (distance < 2.6 && Math.hypot(b.vx, b.vy) < 1)
    ) {
      b.vx = 0;
      b.vy = 0;
    } else {
      const fast = limit((distance / scale - 52) / 112, 0, 1) * (1 - 0.48 * o.bend);
      const chasing = limit((Math.hypot(o.vx, o.vy) - 125) / 365, 0, 1);
      const rate = direct
        ? 36
        : state.startsWith('paw')
          ? 42
          : 13.5 + 7 * b.rise + fast * (10 + 38 * b.rise) + chasing * 12 * b.rise;
      const decay = Math.exp(-dt * rate);

      const dx = b.x - tx;
      const cx = b.vx + rate * dx;
      let nextX = tx + (dx + cx * dt) * decay;
      let nextVx = (b.vx - rate * cx * dt) * decay;

      const dy = b.y - ty;
      const cy = b.vy + rate * dy;
      let nextY = ty + (dy + cy * dt) * decay;
      let nextVy = (b.vy - rate * cy * dt) * decay;

      // Enforce physical sprint speed ceiling so fast cursor jumps or flicks NEVER teleport in 1 frame!
      const stepDx = nextX - oldX;
      const stepDy = nextY - oldY;
      const stepDist = Math.hypot(stepDx, stepDy);
      const maxSpeed = direct
        ? Math.max(1500, 1850 * scale)
        : this.pounceAir > 0.08
          ? Math.max(1450, 1850 * scale)
          : skipBudgetClamp
            ? Math.max(820, 1080 * scale)
            : Math.max(960, 1380 * scale);
      const maxStep = maxSpeed * Math.max(dt, 1 / 240);
      if (stepDist > maxStep && stepDist > 1e-4) {
        const k = maxStep / stepDist;
        nextX = oldX + stepDx * k;
        nextY = oldY + stepDy * k;
        nextVx = (stepDx * k) / Math.max(dt, 1 / 240);
        nextVy = (stepDy * k) / Math.max(dt, 1 / 240);
      }

      b.x = nextX;
      b.y = nextY;
      b.vx = nextVx;
      b.vy = nextVy;
    }

    b.stepX = b.x - oldX;
    b.stepY = b.y - oldY;
  }

  private shortSteps(
    o: OrbitState,
    p: CatPoseData,
    state: string,
    dt: number,
    scale: number,
    drag: boolean,
    reducedMotion: boolean
  ): CatPoseData {
    const b = o.body;
    const yaw = p.root.yaw;
    const stride = (b.stepX * Math.sin(yaw) + (b.stepY * Math.cos(yaw)) / 0.375) / scale;
    const speed = Math.abs(stride) / dt;
    const enabled = !drag && !reducedMotion && (state === 'idle' || state === 'walk' || state === 'run');
    const strength =
      enabled && (o.gentle || o.still > 0.045) && speed >= 14
        ? limit((speed - 10) / 36, 0, 1) * limit((290 - speed) / 100, 0, 1)
        : 0;
    o.steps += (strength - o.steps) * (1 - Math.exp(-dt / (strength > o.steps ? 0.06 : 0.085)));
    if (!enabled) o.steps = 0;

    const hold =
      enabled &&
      o.still < 0.18 &&
      (o.excursion < 4 || o.watch > 0.2) &&
      Math.hypot(b.stepX, b.stepY) < dt * 12 &&
      Math.abs(o.omega) < 1;
    o.settle = enabled ? (o.settle || 0) + ((hold ? 1 : 0) - (o.settle || 0)) * (1 - Math.exp(-dt / 0.05)) : 0;
    if (o.steps < 0.005 && o.settle < 0.005) return p;

    o.phase = (o.phase + limit(stride / 40, -dt * 4.5, dt * 4.5) + 1) % 1;
    const gait = CatClips.clips.walk.pose(o.phase);
    const quiet = o.settle > 0.005 ? CatClips.clips.idle.pose(0) : null;
    const q: CatPoseData = { ...p };

    for (const key of LEGS) {
      const src = p[key];
      const gLeg = gait[key];
      const qLeg = quiet ? quiet[key] : null;
      const leg = {
        x: src.x + (gLeg.x - src.x) * o.steps,
        y: src.y + (gLeg.y - src.y) * o.steps,
        z: src.z + (gLeg.z - src.z) * o.steps,
        curl: src.curl + (gLeg.curl - src.curl) * o.steps,
      };
      if (qLeg) {
        leg.x += (qLeg.x - leg.x) * o.settle;
        leg.y += (qLeg.y - leg.y) * o.settle;
        leg.z += (qLeg.z - leg.z) * o.settle;
        leg.curl += (qLeg.curl - leg.curl) * o.settle;
      }
      q[key] = leg;
    }
    for (const key of ['chest', 'pelvis'] as const) {
      const w = o.steps * 0.55;
      const src = p[key];
      const gPart = gait[key];
      q[key] = {
        x: src.x + (gPart.x - src.x) * w,
        y: src.y + (gPart.y - src.y) * w,
        z: src.z + (gPart.z - src.z) * w,
        roll: src.roll + (gPart.roll - src.roll) * w,
      };
    }
    return q;
  }

  private attention(
    o: OrbitState,
    p: CatPoseData,
    state: string,
    scale: number,
    dt: number,
    dx: number,
    dy: number,
    speed: number
  ): CatPoseData {
    const running = state === 'run';
    const a =
      o.attention ??
      (o.attention = { vx: 0, vy: 0, ear: 0, focus: 0, brake: 0, run: 0, cool: 0, look: 0, pitch: 0 });
    const speed0 = Math.hypot(a.vx, a.vy);
    const reversal = o.vx * a.vx + o.vy * a.vy < -0.28 * speed * speed0;
    a.cool -= dt;
    if (a.cool <= 0 && speed0 > 8 && speed > 8 && reversal) {
      a.ear = 1;
      a.side = o.vx > 0;
      a.cool = 0.55;
    }
    const follow = 1 - Math.exp(-dt / 0.085);
    a.vx += (o.vx - a.vx) * follow;
    a.vy += (o.vy - a.vy) * follow;
    a.ear *= Math.exp(-dt / 0.15);
    a.brake += (limit((speed0 - speed - 85) / 370, 0, 1) - a.brake) * (1 - Math.exp(-dt / 0.054));
    a.run += ((running ? limit(speed / 470, 0, 1) : 0) - a.run) * follow;

    const target = Math.atan2(-dx + o.vx * 0.036, (7 * scale - dy) / FLOOR_DEPTH + o.vy * 0.04);
    const angle = CatPose.wrap(target - p.root.yaw);
    const close = limit(1 - speed / 260, 0, 1);
    const engaged = Math.max(o.watch, limit(speed / 24, 0, 1) * close);
    a.focus += (engaged - a.focus) * (1 - Math.exp(-dt / (engaged > a.focus ? 0.04 : 0.23)));
    a.look += (limit(angle, -0.64, 0.64) - a.look) * (1 - Math.exp(-dt / 0.048));
    a.pitch += (limit((dy / scale + 14) / 65, -0.36, 0.4) - a.pitch) * follow;

    const focus = a.focus;
    if (focus + a.ear + a.run + a.brake < 0.005) return p;

    const brake = a.brake;
    const stalk = state === 'sit' ? 0 : o.watch;
    const twitch = Math.sin(o.beat) * stalk;
    const earKey = a.side ? 'earL' : 'earR';
    return {
      ...p,
      head: {
        ...p.head,
        yaw: p.head.yaw * (1 - 0.7 * focus) + a.look * focus,
        pitch: p.head.pitch + a.pitch * focus + 0.085 * brake,
        y: p.head.y - 3.1 * brake - 1.4 * focus - 5.2 * stalk,
        z: p.head.z + 2.4 * stalk,
        roll: p.head.roll + 0.085 * a.ear * (a.side ? 1 : -1),
      },
      chest: {
        ...p.chest,
        y: p.chest.y - 2.3 * brake - 1.1 * focus - 4.8 * stalk,
      },
      eyes: {
        ...p.eyes,
        lookX: limit(p.eyes.lookX * (1 - focus) + a.look * 1.5 * focus, -1, 1),
      },
      earL: {
        pitch: p.earL.pitch + 0.17 * a.run,
        splay: p.earL.splay + (earKey === 'earL' ? 0.32 : 0.07) * a.ear,
      },
      earR: {
        pitch: p.earR.pitch + 0.17 * a.run,
        splay: p.earR.splay + (earKey === 'earR' ? 0.32 : 0.07) * a.ear,
      },
      tail: {
        ...p.tail,
        curlUp: p.tail.curlUp + 0.24 * brake + 0.16 * a.ear + 0.18 * twitch,
        curlSide: p.tail.curlSide + 0.38 * twitch,
      },
    };
  }

  private groundPaws(
    o: OrbitState,
    p: CatPoseData,
    walking: boolean,
    x: number,
    y: number,
    scale: number
  ): CatPoseData {
    if (!walking || p.root.y > 2 || Math.abs(p.root.roll) > 0.1) {
      o.contacts = null;
      return p;
    }
    const c = Math.cos(p.root.yaw);
    const s = Math.sin(p.root.yaw);
    const feet = o.contacts ?? (o.contacts = {});
    let out = p;
    for (const key of LEGS) {
      const l = p[key];
      const f = feet[key];
      const u = x + scale * (c * l.x + s * l.z);
      const v = y + 0.375 * scale * (c * l.z - s * l.x);
      if (!f) {
        feet[key] = { u, v, lift: l.y };
        continue;
      }
      if (l.y < 1.1 && f.lift < 1.1) {
        const du = (f.u - u) / scale;
        const dv = (f.v - v) / (0.375 * scale);
        const weight = limit(1 - l.y / 1.1, 0, 1) * Math.min(0.86, 5.5 / Math.max(0.01, Math.hypot(du, dv)));
        if (out === p) out = { ...p };
        out[key] = {
          ...l,
          x: l.x + weight * (c * du - s * dv),
          z: l.z + weight * (s * du + c * dv),
        };
        f.u = u + (f.u - u) * weight;
        f.v = v + (f.v - v) * weight;
      } else {
        f.u = u;
        f.v = v;
      }
      f.lift = l.y;
    }
    return out;
  }

  private cornerSteps(
    o: OrbitState,
    p: CatPoseData,
    x: number,
    y: number,
    scale: number,
    dt: number,
    drag: boolean,
    walking: boolean,
    swat: boolean,
    reducedMotion: boolean
  ): CatPoseData {
    if (reducedMotion || (!walking && !drag && !swat)) {
      o.trot = null;
      return p;
    }
    const yaw = p.root.yaw;
    const t = o.trot ?? (o.trot = { x, y, yaw, phase: 0.025, mix: 0, feet: null, speed: 0 });
    if (swat && !drag) {
      t.x = x;
      t.y = y;
      t.yaw = yaw;
      t.mix = 0;
      t.feet = null;
      t.speed = 0;
      return p;
    }
    const turn = CatPose.wrap(yaw - t.yaw);
    const dx = (x - t.x) / scale;
    const dz = (y - t.y) / (FLOOR_DEPTH * scale);
    t.x = x;
    t.y = y;
    t.yaw = yaw;

    const turning = o.bend > 0.2 || (Math.abs(turn) > dt * 10.5 && o.still < 0.05 && !o.plant);
    const active = drag || Boolean(o.coast) || (turning && o.watch < 0.12 && !o.gentle);
    if (!active && !t.mix) return p;

    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const lateral = c * dx - s * dz;
    const forward = s * dx + c * dz;
    const safeDt = Math.max(dt, 1 / 240);
    const velAlpha = 1 - Math.exp(-safeDt / (drag ? 0.065 : 0.045));
    const rawLatVel = limit(lateral / safeDt, -1100, 1100);
    const rawFwdVel = limit(forward / safeDt, -1100, 1100);
    const rawTurnVel = limit(turn / safeDt, -14, 14);
    t.svx = (t.svx ?? rawLatVel) + (rawLatVel - (t.svx ?? rawLatVel)) * velAlpha;
    t.svz = (t.svz ?? rawFwdVel) + (rawFwdVel - (t.svz ?? rawFwdVel)) * velAlpha;
    t.sturn = (t.sturn ?? rawTurnVel) + (rawTurnVel - (t.sturn ?? rawTurnVel)) * velAlpha;

    const distance = Math.hypot(lateral - (drag ? 20 * turn : 0), forward, turn * (drag ? 11 : 19));
    const speed = drag
      ? Math.hypot(t.svx - 20 * t.sturn, t.svz, t.sturn * 11)
      : distance / safeDt;
    const blend = 1 - Math.exp(-safeDt / (active ? 0.055 : 0.08));
    t.mix += ((active ? 1 : 0) - t.mix) * blend;
    if (t.mix < 0.01 && !active) {
      t.feet = null;
      t.dragLegs = undefined;
      t.speed = 0;
      t.mix = 0;
      return p;
    }

    t.feet ??= {};
    t.speed += (Math.min(2000, speed) - t.speed) * (1 - Math.exp(-safeDt / 0.055));
    const length = drag ? 42 + 18 * limit(t.speed / 220, 0, 1) : 80;
    const rate = drag
      ? t.speed > 10
        ? limit(t.speed / length, 0, 4.8)
        : 0
      : limit(((t.speed + speed) * 0.5) / length, 0, o.coast?.braking ? 5.5 : 6.1);
    const step = Math.min(drag ? 0.16 : 0.23, safeDt * rate);
    t.phase = (t.phase + step) % 1;

    const stride = limit(Math.max(speed, t.speed) / Math.max(rate, 0.1), 0, 225);
    const duty = drag ? 0.52 : limit(41 / Math.max(1, stride), 0.22, 0.46);
    const strength = drag
      ? ease((t.speed - 12) / 95)
      : limit(Math.max(t.speed, 0.45 * speed) / 90, 0, 1);
    const weight = t.mix;

    const q: CatPoseData = { ...p };
    const pulse = Math.cos((t.phase - duty * 0.5) * TAU);
    const bob = (1 - pulse * pulse) * strength;
    const bank = limit(-t.sturn * 0.011, -0.13, 0.13);
    const hip = drag ? -21 : -16;
    const hips = p.pelvis;
    q.pelvis = {
      ...hips,
      y: hips.y + weight * ((drag ? 30 : 26) + 3 * bob - hips.y),
      roll: hips.roll + weight * (pulse * 0.065 * strength + bank * 0.6 - hips.roll),
    };
    if (!drag) {
      q.pelvis.z += weight * (hip - hips.z);
      q.chest = {
        ...p.chest,
        y: p.chest.y + weight * (27 + 3.5 * bob - p.chest.y),
        z: p.chest.z + weight * (14 - p.chest.z),
        roll: p.chest.roll + weight * (bank - p.chest.roll),
      };
      q.head = { ...p.head, y: p.head.y + weight * (47 + 3 * bob - p.head.y) };
      q.root = { ...p.root, y: p.root.y * (1 - weight) };
    }

    // For yarn/payload pushing (`drag`), drive the two hind legs with a strictly C1-continuous
    // periodic alternating stride from smoothed local velocity (zero discrete state-flip teleports!).
    if (drag) {
      t.dragLegs ??= {};
      const legAlpha = 1 - Math.exp(-safeDt / 0.028);
      for (const i of [2, 3] as const) {
        const key = LEGS[i] as 'legBL' | 'legBR';
        const leg = p[key];
        const side = i === 2 ? 1 : -1;
        const ax = side * 9;
        const az = hip;
        const legPhase = (t.phase + (i === 3 ? 0.5 : 0)) % 1;

        const lvx = t.svx + t.sturn * az;
        const lvz = t.svz - t.sturn * ax;
        const lvLen = Math.hypot(lvx, lvz);
        const amp = limit(lvLen * 0.085, 0, 15.5) * strength;
        const leadX = lvLen > 1 ? limit((lvx / lvLen) * amp, -9.5, 9.5) : 0;
        const leadZ = lvLen > 1 ? limit((lvz / lvLen) * amp, -15.5, 15.5) : 0;

        let targetX: number;
        let targetZ: number;
        let targetY: number;
        let targetCurl: number;
        if (legPhase < duty) {
          const u = legPhase / duty;
          const sweep = 1 - 2 * u;
          targetX = ax + leadX * sweep;
          targetZ = az + leadZ * sweep;
          targetY = 0;
          targetCurl = 0;
        } else {
          const u = limit((legPhase - duty) / (1 - duty), 0, 1);
          const a = u * u * (3 - 2 * u);
          const sweep = 2 * a - 1;
          const wave = Math.sin(Math.PI * u);
          targetX = ax + leadX * sweep;
          targetZ = az + leadZ * sweep;
          targetY = wave * strength * 8.2;
          targetCurl = 0.52 * wave * strength;
        }

        const prev = t.dragLegs[key] ?? (t.dragLegs[key] = { x: leg.x, z: leg.z, y: leg.y, curl: leg.curl });
        prev.x += (targetX - prev.x) * legAlpha;
        prev.z += (targetZ - prev.z) * legAlpha;
        prev.y += (targetY - prev.y) * legAlpha;
        prev.curl += (targetCurl - prev.curl) * legAlpha;

        q[key] = {
          ...leg,
          x: leg.x + (prev.x - leg.x) * weight,
          z: leg.z + (prev.z - leg.z) * weight,
          y: Math.max(0, leg.y + (prev.y - leg.y) * weight),
          curl: limit(leg.curl + (prev.curl - leg.curl) * weight, 0, 1),
        };
      }
      return q;
    }

    t.dragLegs = undefined;
    const cosT = Math.cos(turn);
    const sinT = Math.sin(turn);
    const stagger = limit(Math.abs(t.sturn) * 0.005, 0, 0.055);
    const smoothLat = t.svx * safeDt;
    const smoothFwd = t.svz * safeDt;

    for (let i = 0; i < 4; i++) {
      const key = LEGS[i];
      const leg = p[key];
      const side = i % 2 ? -1 : 1;
      const ax = side * (i < 2 ? 8 : 9);
      const az = i < 2 ? 19 : hip;
      const phase = (t.phase + (i === 0 || i === 3 ? 0.5 : 0) + (i < 2 ? stagger : 0)) % 1;
      const f = t.feet[key] ?? (t.feet[key] = { x: ax, z: az, down: false });
      const vx = smoothLat + ax * (1 - cosT) + az * sinT;
      const vz = smoothFwd + az * (1 - cosT) - ax * sinT;
      const cap = Math.min(duty / (2 * Math.max(step, 0.001)), 20 / Math.max(0.01, Math.hypot(vx, vz)));
      const leadX = limit(vx * cap, -12, 12);
      const leadZ = vz * cap;

      let lx: number;
      let lz: number;
      let lift = 0;
      let curl = 0;

      if (phase >= duty) f.early = false;
      let onGround = phase < duty && !f.early;
      if (onGround) {
        if (f.down) {
          lx = f.x * cosT - f.z * sinT - lateral;
          lz = f.x * sinT + f.z * cosT - forward;
          if (Math.abs(lx - ax) > 14 || Math.abs(lz - az) > 22) {
            onGround = false;
            f.early = true;
            lift = limit(Math.hypot(lx - ax, lz - az) - 18, 1, 5);
            curl = lift * 0.05;
          }
        } else {
          lx = ax + leadX * (1 - (2 * phase) / duty);
          lz = az + leadZ * (1 - (2 * phase) / duty);
        }
      } else {
        const u = limit((phase - duty) / (1 - duty), 0, 1);
        const wave = Math.sin(Math.PI * u);
        const a = u * u * (3 - 2 * u);
        const path = 2 * a - 1 - ((2 * (1 - duty)) / duty) * u * (1 - u) * (1 - 2 * u);
        lx = ax + leadX * path;
        lz = az + leadZ * path;
        if (f.down) {
          f.offX = f.x * cosT - f.z * sinT - lateral - lx;
          f.offZ = f.x * sinT + f.z * cosT - forward - lz;
        }
        const carry = limit(1 - u * 2, 0, 1) ** 2;
        lx += (f.offX || 0) * carry;
        lz += (f.offZ || 0) * carry;
        lift = f.early ? 2 : wave * strength * 12;
        curl = 0.66 * wave * strength;
      }

      f.down = onGround;
      f.x = ax + limit(lx - ax, -14, 14);
      f.z = az + limit(lz - az, -23, 23);
      q[key] = {
        ...leg,
        x: leg.x + (f.x - leg.x) * weight,
        z: leg.z + (f.z - leg.z) * weight,
        y: leg.y + (lift - leg.y) * weight,
        curl: leg.curl + (curl - leg.curl) * weight,
      };
    }

    return q;
  }

  /**
   * 1-second idle dot pin, paw scoop, and roll underneath the belly into sleep.
   */
  private gather(
    o: OrbitState,
    p: CatPoseData,
    age: number,
    diameter: number,
    fromX: number,
    fromY: number,
    x: number,
    y: number,
    scale: number,
    blocked: boolean,
    reducedMotion: boolean
  ): CatPoseData {
    if (age < 0 || reducedMotion || blocked) {
      this.catchBall = null;
      return p;
    }
    if (!this.catchBall) {
      const side = (o.reflect ?? 0) > 0.5 ? -1 : 1;
      const key: 'legFL' | 'legFR' = side > 0 ? 'legFL' : 'legFR';
      const clip = CatClips.clips[side > 0 ? 'pawLeft' : 'pawRight'].pose(0.55, p.root.yaw);
      const rear = Math.max(0, -Math.cos(p.root.yaw));
      const pin: CatPoseData = {
        ...p,
        root: { ...p.root, yaw: p.root.yaw + side * 0.16 * rear },
        head: { ...clip.head, pitch: 0.32, yaw: side * 0.12, z: 23, y: 46 },
        chest: { ...clip.chest, y: 23, z: 21 },
        [key]: { ...clip[key], x: side * (3 + rear * 5), y: 10, z: 47, curl: 0.14 },
      };
      const pad = CatRig.project(CatRig.solve(pin)[key].foot);
      const pinX = fromX - pad.x * scale;
      const pinY = fromY - pad.y * scale - 1.2 * scale;
      const step = Math.hypot(pinX - x, pinY - y) / scale;
      const last = o.approachHead ?? p.head;
      this.catchBall = {
        key,
        side,
        rear,
        pin,
        pinX,
        pinY,
        fromX,
        fromY,
        r: diameter * 0.5,
        pitch: last.pitch,
        height: last.y,
        extra: limit((step - 22) / 425, 0, 0.24),
        step,
        shiftX: 0,
        shiftY: 0,
        x: fromX,
        y: fromY,
        radius: diameter * 0.5,
        opacity: 1,
        behind: 0,
        pose: p,
      };
    }

    const b = this.catchBall;
    const t = age - b.extra;
    if (t >= 0.78) {
      this.catchBall = null;
      return p;
    }

    const lift = ease(t / 0.14) * (1 - ease((t - 0.14) / 0.095));
    const extend = ease(t / 0.235);
    const scoop = ease((t - 0.38) / 0.285);
    const settle = ease((t - 0.62) / 0.16);
    const lean = extend * (1 - scoop);
    const close = ease(age / (b.extra + 0.235)) * (1 - scoop);
    b.shiftX = (b.pinX - x) * close;
    b.shiftY = (b.pinY - y) * close;

    let workPose = p;
    if (b.extra > 0) {
      const weight = limit(b.extra / 0.09, 0, 1) * ease(age / 0.08) * (1 - ease((t - 0.01) / 0.2));
      if (weight > 0) {
        const walk = CatClips.clips.walk.pose((b.step * close) / CatClips.strideLength.walk);
        const nextPose: CatPoseData = { ...workPose };
        for (const k of LEGS) {
          nextPose[k] = {
            x: workPose[k].x + (walk[k].x - workPose[k].x) * weight,
            y: workPose[k].y + (walk[k].y - workPose[k].y) * weight,
            z: workPose[k].z + (walk[k].z - workPose[k].z) * weight,
            curl: workPose[k].curl + (walk[k].curl - workPose[k].curl) * weight,
          };
        }
        workPose = nextPose;
      }
    }

    const key = b.key;
    const lerped = CatPose.lerp(workPose, b.pin, lean);
    const q: CatPoseData = {
      ...workPose,
      head: { ...lerped.head },
      chest: { ...lerped.chest },
      root: { ...lerped.root },
      [key]: { ...lerped[key] },
    };

    const focus = 1 - ease(age / 0.175);
    q.head.pitch += focus * (b.pitch - workPose.head.pitch);
    q.head.y += focus * (b.height - workPose.head.y);
    q[key].y += lift * 13;
    q[key].curl += lift * 0.32;

    const curl = scoop * (1 - settle);
    q[key].z -= curl * 10;
    q[key].x *= 1 - curl * 0.68;
    q[key].curl += curl * 0.42;
    q.head.pitch += 0.13 * curl;
    q.head.y -= 4 * extend * (1 - scoop);
    if (t > 0.38) {
      q.head.y = Math.min(q.head.y, 42 - 13 * scoop);
      q.chest.y = Math.min(q.chest.y, 23 - 10 * scoop);
    }
    q.eyes = { ...workPose.eyes, lookY: workPose.eyes.lookY - 0.62 * lean };

    // 145 ms pin before rolling the ball underneath the cat
    const roll = ease((t - 0.417) / 0.265);
    b.x = b.fromX + (x - b.fromX) * roll;
    b.y = b.fromY + (y - b.fromY) * roll;
    b.radius = b.r;
    const occlusion =
      0.52 * ease((t - 0.19) / 0.055) * (1 - ease((t - 0.39) / 0.095)) +
      0.98 * ease((t - 0.525) / 0.11);
    b.opacity =
      (1 - limit(occlusion + ease((t - 0.63) / 0.02), 0, 1)) *
      (1 - ease((b.rear - 0.24) / 0.48) * ease((t - 0.39) / 0.08));
    b.behind = (1 - b.opacity) * (1 - ease((t - 0.695) / 0.085));

    if (t >= 0.64 && !o.guarding) {
      o.guarding = true;
      o.coverSide = b.side;
      o.rest = { kind: this.nextRest, start: b.extra + 0.64 };
      this.nextRest = (this.nextRest + 1) % 3;
    }
    b.pose = q;
    return q;
  }

  private drawBall(
    ctx: CanvasRenderingContext2D,
    b: CatchBallState,
    opacity = b.opacity,
    isLaser = false
  ): void {
    if (opacity <= 0) return;
    const r = b.radius;
    ctx.save();
    ctx.globalAlpha *= opacity;
    if (isLaser) {
      const glowR = r * 2.8 + 3;
      const grad = ctx.createRadialGradient(b.x, b.y, r * 0.3, b.x, b.y, glowR);
      grad.addColorStop(0, 'rgba(255, 18, 36, 0.8)');
      grad.addColorStop(1, 'rgba(255, 18, 36, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(b.x, b.y, glowR, 0, TAU);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(b.x, b.y, r + 0.9, 0, TAU);
      ctx.fill();

      ctx.fillStyle = '#ff1224';
      ctx.beginPath();
      ctx.arc(b.x, b.y, r, 0, TAU);
      ctx.fill();

      ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.beginPath();
      ctx.arc(b.x, b.y, Math.max(0.9, r * 0.4), 0, TAU);
      ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.beginPath();
      ctx.arc(b.x, b.y, r + 0.5, 0, TAU);
      ctx.arc(b.x, b.y, Math.max(0.1, r - 0.25), 0, TAU, true);
      ctx.fill('evenodd');
      ctx.fillStyle = '#000000';
      ctx.beginPath();
      ctx.arc(b.x, b.y, r, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
    this.oldBall = {
      x: Math.floor(b.x - r - 2),
      y: Math.floor(b.y - r - 2),
      size: Math.ceil(2 * r) + 6,
    };
  }

  private advanceCat(
    dt: number,
    now: number,
    age: number,
    travel: number,
    interrupt: boolean,
    reducedMotion: boolean,
    customSleepSec?: number
  ): CatFrame {
    const cat = this.cat!;
    const b = this.catchBall;
    const api = cat._ as unknown as { TUNE?: CatControllerTune; facts?: CatControllerFacts } | undefined;
    const fold = Boolean(b && age >= 0 && cat.state === 'sit');
    const wake = Boolean(this.orbit?.guarding && age < 0 && travel > 0);
    const rising = Boolean(this.orbit?.quickRise && cat.state === 'wake');
    const suspendSleep =
      this.groomScheduler.isSuspendingSleep ||
      this.speechless.isActive ||
      this.idlePlay.isSuspendingSleep ||
      this.switchEntrance.isActive;
    const hasCustomSleep = typeof customSleepSec === 'number' && Number.isFinite(customSleepSec);
    if (this.orbit && !rising) this.orbit.quickRise = 0;

    if (
      !api?.TUNE ||
      !api?.facts ||
      (interrupt && !suspendSleep && !hasCustomSleep) ||
      (!fold && !wake && !rising && !suspendSleep && !hasCustomSleep)
    ) {
      return cat.update(dt, now);
    }
    const t = api.TUNE;
    const facts = api.facts;
    const { sleepAfter, wakePx, runWakePx, fastWake } = t;
    const sitAt = facts.sitAt;
    try {
      if (suspendSleep) {
        t.sleepAfter = Infinity;
      } else if (hasCustomSleep && !fold) {
        t.sleepAfter = limit(customSleepSec!, 1.5, 60);
      }
      if (!interrupt && !reducedMotion) {
        if (fold && b) {
          const elapsed = age - b.extra - 0.34;
          t.sleepAfter = elapsed < 0 ? Infinity : 0;
          facts.sitAt = 0.505 + limit(elapsed / CatClips.clips.lieDown.duration, 0, 0.18);
        }
        if (wake && this.orbit) {
          t.wakePx = 0.05;
          t.runWakePx = 0.05;
          this.orbit.quickRise = 0.27;
        }
        if ((wake || rising) && this.orbit) {
          if (travel / Math.max(dt, 1 / 120) > 360 || travel > 10) {
            this.orbit.quickRise = 0.14;
          }
          t.fastWake = this.orbit.quickRise;
        }
      }
      return cat.update(dt, now);
    } finally {
      t.sleepAfter = sleepAfter;
      t.wakePx = wakePx;
      t.runWakePx = runWakePx;
      t.fastWake = fastWake;
      facts.sitAt = sitAt;
    }
  }

  private settleWithBall(o: OrbitState, p: CatPoseData, age: number, state: string): CatPoseData {
    const rest = o.rest;
    if (!rest) return p;
    const t = age - rest.start;
    const side = o.coverSide;
    const ear: 'earL' | 'earR' = side > 0 ? 'earL' : 'earR';
    const other: 'earL' | 'earR' = side > 0 ? 'earR' : 'earL';
    const pulse = (v: number, up: number, down: number) => ease(v / up) * (1 - ease((v - up) / down));

    if (t >= 0 && t < 0.7 && state === 'lieDown') {
      const press = pulse(t, 0.24, 0.39);
      const tuck = pulse(t - 0.12, 0.28, 0.3);
      switch (rest.kind) {
        case 0:
          return {
            ...p,
            head: {
              ...p.head,
              x: p.head.x + side * 3.7 * press,
              roll: p.head.roll + side * 0.2 * press,
              yaw: p.head.yaw - side * 0.18 * tuck,
              pitch: p.head.pitch + 0.14 * press,
              y: p.head.y - 2.1 * press,
            },
          };
        case 1:
          return {
            ...p,
            [ear]: {
              splay: p[ear].splay + 0.46 * press,
              pitch: p[ear].pitch + 0.29 * press,
            },
            [other]: {
              ...p[other],
              splay: p[other].splay + 0.32 * tuck,
            },
            eyes: { ...p.eyes, open: p.eyes.open * (1 - press) },
            head: { ...p.head, pitch: p.head.pitch + 0.19 * tuck },
          };
        case 2:
          return {
            ...p,
            tail: {
              ...p.tail,
              side: p.tail.side + side * (0.36 * press - 0.18 * tuck),
              curlSide: p.tail.curlSide + side * (0.54 * tuck - 0.35 * press),
            },
            head: { ...p.head, roll: p.head.roll - side * 0.12 * press },
          };
      }
    }

    if (state !== 'sleep') return p;
    const dream = t - 6 - rest.kind * 2;
    if (dream < 0 || dream % 17 >= 1.25) return p;
    const flick = pulse(dream % 17, 0.38, 0.87);
    if ((Math.floor(dream / 17) + rest.kind) % 2 === 0) {
      return {
        ...p,
        [ear]: {
          pitch: p[ear].pitch + 0.36 * flick,
          splay: p[ear].splay + 0.28 * flick,
        },
      };
    }
    return {
      ...p,
      tail: { ...p.tail, curlSide: p.tail.curlSide - side * 0.33 * flick },
    };
  }

  private findBall(
    o: OrbitState,
    p: CatPoseData,
    state: string,
    now: number,
    dx: number,
    dy: number,
    scale: number,
    speed: number,
    travel: number,
    age: number,
    cancel: boolean
  ): CatPoseData {
    if (cancel) {
      o.guarding = false;
      o.search = null;
      o.coveredPose = null;
      return p;
    }
    if (o.guarding && age >= 0) {
      o.coveredPose = p;
      return p;
    }
    if (o.guarding && age < 0) {
      o.guarding = false;
      const base = o.coveredPose || p;
      o.coveredPose = null;
      const nearLeft = o.coverSide > 0;
      o.search = {
        start: now,
        path: 0,
        base,
        curled: base.head.y < 33,
        side: nearLeft ? -1 : 1,
        key: nearLeft ? 'legFL' : 'legFR',
        pat: 0,
      };
    }
    const s = o.search;
    if (!s) return p;
    const t = (now - s.start) / 1000;
    s.path += travel;
    if (
      t > 0.9 ||
      age >= 0 ||
      !(
        state === 'idle' ||
        state === 'walk' ||
        state === 'run' ||
        state === 'wake' ||
        state === 'sit' ||
        state === 'lieDown' ||
        state === 'sleep'
      )
    ) {
      o.search = null;
      return p;
    }
    if (speed > 360 || travel > 10 || s.path > 49 * scale || state === 'run') {
      if (!s.last) {
        o.search = null;
        return p;
      }
      s.chasing ??= now;
    }
    if (s.chasing != null) {
      const back = ease((now - s.chasing + 10) / 95);
      if (back >= 1) {
        o.search = null;
        return p;
      }
      s.pat = 0;
      const chase = CatPose.lerp(s.last!, p, back);
      chase.root.yaw = p.root.yaw;
      return chase;
    }

    const target = Math.atan2(-dx, (7 * scale - dy) / FLOOR_DEPTH);
    const angle = limit(CatPose.wrap(target - p.root.yaw), -0.52, 0.52);
    const gaze = limit(Math.sin(p.root.yaw) * 0.5 + angle * 1.4, -1, 1);
    const bell = (v: number, w: number) => Math.sin(Math.PI * limit(v / w, 0, 1)) ** 2;
    const scan = bell(t - 0.17, 0.49);

    let q: CatPoseData = {
      ...p,
      head: {
        ...p.head,
        yaw: p.head.yaw + angle * 0.7 * scan,
        pitch: p.head.pitch + 0.15 * scan,
        y: p.head.y + 1.3 * scan,
      },
      eyes: {
        ...p.eyes,
        lookX: limit(p.eyes.lookX + gaze * scan, -1, 1),
      },
    };

    if (s.curled && t < 0.5) {
      const open = ease(t / 0.095);
      const down = ease((t - 0.045) / 0.122);
      const up = ease((t - 0.195) / 0.305);
      const peek = restPose(CatClips.clips.wake.pose(0.15), s.side > 0 ? 1 : 0);
      peek.root.yaw = s.base.root.yaw;
      peek.head.pitch = 0.05 + 0.46 * down;
      peek.head.y = 24 - 4 * down;
      peek.head.z = 21 - 5 * down;
      peek.head.yaw = -s.side * (0.6 + 0.33 * down) * (0.38 + 0.62 * Math.abs(Math.sin(s.base.root.yaw)));
      peek.eyes.open = 0.78;
      peek.eyes.lookY = -0.92 * down;
      peek.eyes.lookX = -s.side * 0.45 * down;

      const low = CatPose.lerp(s.base, peek, open);
      low.eyes.lookX += (gaze - low.eyes.lookX) * ease((t - 0.185) / 0.115);
      low.eyes.lookY *= 1 - ease((t - 0.19) / 0.1);
      low.fx.zzz = 0;
      q = CatPose.lerp(low, q, up);
      o.heading = CatPose.wrap(q.root.yaw);
    }

    const delay = s.curled ? 0.49 : 0.14;
    const near = Math.hypot(dx, dy - 7 * scale) < 90 * scale;
    if (s.reach == null && t >= delay) {
      s.reach = near && s.path > 6 && state !== 'wake';
    }
    const a = (s.pat = s.reach ? bell(t - delay, 0.33) : 0);
    const leg = q[s.key];
    if (a) {
      q = {
        ...q,
        chest: { ...q.chest, y: q.chest.y - 4 * a, z: q.chest.z + 3 * a },
        head: { ...q.head, pitch: q.head.pitch + 0.14 * a, y: q.head.y - 5 * a, z: q.head.z + 3 * a },
        [s.key]: {
          ...leg,
          x: leg.x + limit(angle * 28 - leg.x, -12, 12) * a,
          y: leg.y + 5 * a,
          z: leg.z + 23 * a,
          curl: leg.curl + 0.2 * a,
        },
      };
    }
    s.last = q;
    return q;
  }

  /**
   * Advances simulation by one frame and renders the pet + idle ball + optional native-arrow cutout.
   */
  paint(ctx: CanvasRenderingContext2D | null, input: OverlayPaintInput): OverlayPaintResult {
    const now = input.nowMs ?? performance.now();
    const {
      screenX,
      screenY,
      hit: rawHit = 0,
      reset = false,
      species,
      coatKey,
      customColors,
      scale,
      distance,
      drag: rawDrag,
      scrollX: rawScrollX = 0,
      scrollY: rawScrollY = 0,
      action: rawAction = '',
      edge = 0,
      margins = null,
      clear = false,
      clearTopRight = false,
      dotVisible = false,
      idleAge = -1,
      diameter = 6,
      entry = -1,
      dock = null,
      hint = 0,
      reducedMotion = false,
      viewBounds,
      useExternalSleepMarks = false,
      opacity = 1,
      pointerStyle = 'dot',
      idleSleepSec,
      idleGrooming = false,
      speechlessReaction = false,
      clearTopStrip = false,
      keepOnTextCursor = false,
      pounceCharge = 0,
      pounceIntensity = 0,
      pouncePhase = 0,
      pounceDirX = 1,
      pounceDirY = 0,
      disabledActions = [],
      appearance,
      viewportWidth = 1440,
      viewportHeight = 900,
      sleepVariants = false,
      pettingVariants = true,
      idlePlay = false,
      livingMotion = true,
      pointerPressed = false,
      pointerClick,
    } = input;

    let hit = rawHit;
    let drag = rawDrag;
    let scrollX = rawScrollX;
    let scrollY = rawScrollY;
    let action = rawAction;

    syncActiveAnimal(species, customColors, appearance);
    const moveDisabled = disabledActions.includes('move');
    const restDisabled = disabledActions.includes('rest');
    (CatController.TUNE as Record<string, unknown>).moveOff = moveDisabled;

    const anchorCanvasX = input.anchorCanvasX ?? screenX;
    const anchorCanvasY = input.anchorCanvasY ?? screenY;
    const hotspotCanvasX = input.hotspotCanvasX ?? anchorCanvasX;
    const hotspotCanvasY = input.hotspotCanvasY ?? anchorCanvasY;

    if (reset || !this.cat) {
      this.px = screenX;
      this.py = screenY;
      this.worldX = 100000;
      this.worldY = 100000;
      this.cat = this.createController(this.worldX, this.worldY, scale, reducedMotion, undefined, now);
      this.orbit = null;
      this.catFrame = null;
      this.catchBall = null;
      this.oldBall = null;
      this.releasePaw = null;
      this.lastNow = now - 16;
      this.dragging = false;
      this.pull = 0;
      this.gap = distance;
      this.groomScheduler.reset();
      this.speechless.reset();
      this.sleepVariants.reset();
      this.pettingVariants.reset();
      this.idlePlay.reset();
      this.poseSmoother.reset();
      this.livingMotion.reset();
      this.deepSleep.reset();
      this.wakeAnchor = null;
      this.wakeReleaseTimer = 0;
      this.dizzyAnchor = null;
      this.dizzyReleaseTimer = 0;
      this.lastDrawX = Number.NaN;
      this.lastDrawY = Number.NaN;
      this.rawShake.reset();
      this.lastRawShakeX = hotspotCanvasX;
      this.lastRawShakeY = hotspotCanvasY;
    }

    const elapsed = limit((now - this.lastNow) / 1000, 0.001, 0.15);
    const dt = Math.min(elapsed, 0.05);
    if (this.catFrame?.state === 'sleep' && elapsed > 0.05) {
      for (let t = elapsed - dt; t > 0.0001; t -= 0.05) {
        this.cat.update(Math.min(0.05, t), now - Math.max(dt, t) * 1000);
      }
    }
    this.lastNow = now;

    // Deep-sleep interaction guard: normal mouse movement/scroll/off-pet clicks do NOT wake the pet;
    // requires 4 clicks ON the pet or continuous petting ON the pet, and allows free drag to ANY position!
    const wasDeepSleeping =
      !reset &&
      !action &&
      !restDisabled &&
      !this.switchEntrance.isActive &&
      this.cat.state === 'sleep' &&
      this.sleepVariants.isDeepSleeping;
    const sleepPetX = Number.isFinite(this.lastDrawX)
      ? this.lastDrawX
      : (this.orbit?.body.x ?? anchorCanvasX);
    const sleepPetY = Number.isFinite(this.lastDrawY)
      ? this.lastDrawY
      : (this.orbit?.body.y ?? anchorCanvasY);
    const deepSleepRes = wasDeepSleeping
      ? this.deepSleep.step({
          active: true,
          dt,
          nowMs: now,
          petX: sleepPetX,
          petY: sleepPetY,
          pointerX: hotspotCanvasX,
          pointerY: hotspotCanvasY,
          pointerPressed,
          pointerClick: pointerClick ?? hit === 1,
          scale,
          boundsW: viewportWidth,
          boundsH: viewportHeight,
        })
      : (this.deepSleep.isLocked && this.deepSleep.reset(), null);

    const deepSleepLocked = Boolean(deepSleepRes?.locked);
    const deepSleepWakeReason = deepSleepRes?.wakeReason ?? null;
    if (deepSleepRes?.pokeTriggered && deepSleepLocked) {
      this.audioCallbacks.onHit?.({ side: 'left', x: deepSleepRes.x, y: deepSleepRes.y });
    }

    let mx = screenX - this.px;
    let my = screenY - this.py;
    this.px = screenX;
    this.py = screenY;
    let travel = Math.hypot(mx, my);

    if (deepSleepLocked || deepSleepWakeReason !== null) {
      mx = 0;
      my = 0;
      travel = 0;
      drag = false;
      hit = 0;
      scrollX = 0;
      scrollY = 0;
      action = '';
      this.rawShake.reset();
      this.lastRawShakeX = hotspotCanvasX;
      this.lastRawShakeY = hotspotCanvasY;
      this.pounceCrouch = 0;
      this.pounceAir = 0;
      if (this.dragging) {
        this.cat.drop();
        this.dragging = false;
      }
      if (deepSleepRes) {
        const wakeBodyX = screenX + (deepSleepRes.x - anchorCanvasX);
        const wakeBodyY = screenY + (deepSleepRes.y - anchorCanvasY);
        this.wakeAnchor = { x: wakeBodyX, y: wakeBodyY };
        if (this.orbit) {
          this.orbit.body.x = wakeBodyX;
          this.orbit.body.y = wakeBodyY;
          this.orbit.body.vx = 0;
          this.orbit.body.vy = 0;
          this.orbit.body.stepX = 0;
          this.orbit.body.stepY = 0;
          if (deepSleepRes.dragging || deepSleepWakeReason !== null) {
            this.orbit.guarding = false;
            this.orbit.search = null;
          }
        }
        if (deepSleepRes.dragging || deepSleepWakeReason !== null) {
          this.catchBall = null;
          this.releasePaw = null;
        }
      }
      if (deepSleepWakeReason !== null) {
        this.cat.trigger('wake');
        if (deepSleepWakeReason === 'petting') {
          this.audioCallbacks.onMeow?.({ loud: 0.26 });
        }
      }
    }

    const wasDizzy = !reset && !action && this.cat.state === 'spinFall';
    if (wasDizzy) {
      mx = 0;
      my = 0;
      travel = 0;
      drag = false;
      hit = 0;
      scrollX = 0;
      scrollY = 0;
      this.pounceCrouch = 0;
      this.pounceAir = 0;
      if (this.dragging) {
        this.cat.drop();
        this.dragging = false;
      }
    }

    if (speechlessReaction && travel > 0.01) {
      this.speechless.recordPointer(screenX, screenY, now);
    }
    const ratio = Math.min(1, Math.min(74, 2300 * dt) / Math.max(0.001, travel));
    this.worldX += mx * ratio;
    this.worldY += my * ratio;
    const x = this.worldX;
    const y = this.worldY;
    this.cat.setScale(scale);
    this.cat.setReducedMotion(reducedMotion);

    const tune = this.cat._?.TUNE as unknown as CatControllerTune | undefined;
    if (tune) {
      tune.runOn = Math.min(235, 277.5 / Math.max(0.5, scale));
    }

    if (drag && !this.dragging) {
      if (!this.pull) {
        this.facing = this.orbit?.heading ?? this.catFrame?.pose.root.yaw ?? -Math.PI / 4;
      }
      if (this.orbit && (this.orbit.coast || this.orbit.landed)) {
        this.orbit.pickup = {
          dx: this.orbit.body.x - screenX,
          dy: this.orbit.body.y - screenY,
          side: this.orbit.landed,
        };
      }
      if (!this.cat.grab({ height: 2, dy: 0 })) {
        this.cat = this.createController(x, y, scale, reducedMotion, this.facing, now);
        this.cat.grab({ height: 2, dy: 0 });
      }
    }
    if (!drag && this.dragging) {
      this.cat.drop();
    }
    this.dragging = drag;

    if (travel) this.cat.pointerMove(x, y, now);
    // Feed raw system pointer coordinates into a dedicated Shake recognizer so rapid/gentle
    // back-and-forth shaking or circular spinning ALWAYS triggers spinFall (晕晕) and purr360 (抚摸)
    // even when SpeedFollower is in pause/pounce or slow follow mode!
    let triggeredShakeClip: CatClipName | '' = '';
    if (!deepSleepLocked && deepSleepWakeReason === null && !wasDizzy && !drag && !hit && !action && !reducedMotion) {
      if (hotspotCanvasX !== this.lastRawShakeX || hotspotCanvasY !== this.lastRawShakeY) {
        this.lastRawShakeX = hotspotCanvasX;
        this.lastRawShakeY = hotspotCanvasY;
        if (this.rawShake.add(hotspotCanvasX, hotspotCanvasY, now)) {
          const rd = this.rawShake.read(now);
          if (
            rd.kind === 'hard' &&
            !disabledActions.includes('shake') &&
            now >= this.rawShakeHardCooldown &&
            this.cat.state !== 'spinFall'
          ) {
            triggeredShakeClip = 'spinFall';
            this.rawShake.reset();
            this.rawShakeHardCooldown = now + 4500;
            this.pounceCrouch = 0;
            this.pounceAir = 0;
          } else if (
            rd.kind === 'soft' &&
            !disabledActions.includes('purr') &&
            now >= this.rawShakeSoftCooldown &&
            this.cat.state !== 'spinFall' &&
            this.cat.state !== 'purr360'
          ) {
            triggeredShakeClip = 'purr360';
            this.rawShake.reset();
            this.rawShakeSoftCooldown = now + 1800;
            this.pounceCrouch = 0;
            this.pounceAir = 0;
          }
        }
      }
    } else if (drag || hit || action || wasDizzy) {
      this.rawShake.reset();
    }

    if (!drag) {
      if (hit) {
        const sides = ['', 'left', 'right', 'both'] as const;
        const side = sides[hit];
        if (side) this.cat.press(side, x, y, now);
      }
      if (scrollX || scrollY) this.cat.scroll(scrollX, scrollY, now);
      if (action) this.cat.trigger(action);
      else if (triggeredShakeClip) this.cat.trigger(triggeredShakeClip);
    }

    const interrupt = Boolean(hit || drag || scrollX || scrollY || action || triggeredShakeClip);
    const c = (this.catFrame = this.advanceCat(
      dt,
      now,
      idleAge,
      travel,
      interrupt,
      reducedMotion,
      idleSleepSec
    ));

    this.pull = reducedMotion ? (drag ? 1 : 0) : limit(this.pull + dt * (drag ? 12 : -6), 0, 1);
    const w = this.pull * this.pull * (3 - 2 * this.pull);
    if (!w && this.orbit) this.orbit.pickup = null;

    const interaction = Boolean(hit || c.state.startsWith('paw'));
    this.gap += ((interaction ? 0 : distance) - this.gap) * (1 - Math.exp(-dt / 0.065));

    const rawX = c.x - x;
    const rawY = c.y - y;
    const lift = 38 * scale;
    const span = 55 * scale + 4 + this.gap;
    const moving = travel / dt;

    if (!this.orbit) {
      const arriving = entry >= 0 && !reducedMotion;
      const side = arriving && margins && margins[1] < span + 145 * scale && margins[0] > margins[1] ? -1 : 1;
      const angle = Math.atan2(-0.62, side);
      this.orbit = {
        angle,
        radius: span,
        side,
        weight: 1,
        vx: 0,
        vy: 0,
        omega: 0,
        still: 0,
        steps: 0,
        phase: 0,
        body: {
          x: screenX + Math.cos(angle) * span,
          y: screenY + Math.sin(angle) * span + lift,
          vx: 0,
          vy: 0,
          stepX: 0,
          stepY: 0,
        },
        baseX: screenX,
        baseY: screenY,
        excursion: 0,
        gentle: true,
        bend: 0,
        watch: 0,
        beat: 0,
        watchUntil: 0,
        turnTime: -1000,
        extreme: screenX,
        priorTip: screenX,
        direction: 0,
        turnY: screenY,
        watchX: screenX,
        watchY: screenY,
        waitX: screenX,
        waitY: screenY,
        sprint: null,
        coast: null,
        landed: 0,
        plant: null,
        pickup: null,
        rail: 0,
        railYaw: 0,
        recover: 0,
        lastHead: 0,
        contacts: null,
        attention: null,
        trot: null,
        entry: null,
        link: false,
        noticeAt: null,
        belowText: null,
        textShift: 0,
        guarding: false,
        coverSide: 1,
        coveredPose: null,
        quickRise: 0,
        search: null,
      };
    }

    const o = this.orbit;
    if (reset && entry >= 0 && !reducedMotion) {
      o.heading = -1.13 * o.side;
      o.entry = {
        side: o.side,
        distance: Math.max(
          0,
          Math.min(
            106 * scale,
            230 - 70 * scale - span * 0.85,
            (margins?.[o.side === 1 ? 1 : 0] ?? 1000) - span * 0.85 - 66 * scale
          )
        ),
      };
    }

    const cancel = Boolean(drag || interaction || reducedMotion || scrollX || scrollY || action);
    if (cancel) {
      o.watch = 0;
      o.beat = 0;
      o.watchUntil = 0;
      o.turnTime = -1000;
      o.extreme = screenX;
      o.direction = 0;
      o.turnY = screenY;
    }
    if (!o.direction && Math.abs(screenX - o.extreme) > 4) {
      o.direction = Math.sign(screenX - o.extreme);
    }
    const reversal = (o.extreme - screenX) * o.direction;
    if (reversal < 0) o.extreme = screenX;
    const playRange = Math.max(36, 85 * scale);
    if (reversal > 6) {
      if (
        now - o.turnTime < 420 &&
        Math.abs(screenY - o.turnY) < 20 &&
        Math.abs(o.extreme - o.priorTip) < playRange &&
        Math.abs(o.extreme - o.priorTip) > 10
      ) {
        o.watchUntil = now + 360;
        o.watchX = (o.extreme + o.priorTip) * 0.5;
        o.watchY = screenY;
        if (o.watch < 0.12) {
          o.waitX = o.body.x;
          o.waitY = o.body.y;
        }
      }
      o.turnTime = now;
      o.priorTip = o.extreme;
      o.turnY = screenY;
      o.extreme = screenX;
      o.direction *= -1;
    }
    if (
      o.watchUntil > now &&
      (travel > playRange || Math.hypot(screenX - o.watchX, screenY - o.watchY) > playRange)
    ) {
      o.watchUntil = 0;
    }
    const alert =
      now < o.watchUntil &&
      !(
        c.state === 'sleep' ||
        c.state === 'wake' ||
        c.state === 'lieDown' ||
        c.state === 'roll' ||
        c.state === 'spinFall'
      );
    o.watch += ((alert ? 1 : 0) - o.watch) * (1 - Math.exp(-dt / (alert ? 0.056 : 0.045)));
    o.beat = (o.beat + dt * 22) % TAU;

    const oldVX = o.vx;
    const oldVY = o.vy;
    const alpha = 1 - Math.exp(-dt / 0.052);
    o.vx += ((mx * ratio) / dt - o.vx) * alpha;
    o.vy += ((my * ratio) / dt - o.vy) * alpha;
    const velocity = Math.hypot(o.vx, o.vy);

    const cross = oldVX * o.vy - oldVY * o.vx;
    const dotV = oldVX * o.vx + oldVY * o.vy;
    const arc =
      !drag && !interaction && !reducedMotion && velocity > 130 && dotV > 0 && o.watch < 0.05
        ? limit(Math.atan2(cross, dotV) / dt, -14, 14)
        : 0;
    o.curve = (o.curve || 0) + (arc - (o.curve || 0)) * (1 - Math.exp(-dt / 0.085));
    const bend = limit((Math.abs(o.curve) - 1.8) / 2.6, 0, 1);
    o.bend = (o.bend || 0) + (bend - (o.bend || 0)) * (1 - Math.exp(-dt / (bend > o.bend ? 0.055 : 0.095)));
    o.still = moving > 24 ? 0 : o.still + dt;

    const separation = o.body.x - screenX;
    if (separation * o.side < -Math.max(6, 15 * scale)) o.side = -o.side;

    const reach = Math.hypot(screenX - o.baseX, screenY - o.baseY);
    o.excursion = Math.max(o.excursion, reach);
    const vertical = velocity > 0 ? Math.abs(o.vy) / velocity : 0;
    const intent = limit((o.excursion - 10 * scale) / (29 * scale), 0, 1);
    if (o.still > 0.1) {
      o.baseX = screenX;
      o.baseY = screenY;
      o.excursion = 0;
    }
    const along = vertical < 0.35;
    o.gentle = (velocity < 195 || intent < 0.7) && along;

    this.approach(o, screenX, screenY, travel, scale, dt, velocity, cancel || o.watch > 0.12);

    const rest = Math.atan2(-0.62, o.side);
    let desired = o.restYaw == null || reducedMotion ? rest : o.angle;
    if (velocity > 24 && o.still < 0.05) {
      const bias = o.vy < 0 ? 0.98 : 0.42;
      const sideBias = limit(1 - Math.abs(o.vx) / (velocity * 0.42), 0, 1);
      const angle = Math.atan2(-o.vy, -o.vx + o.side * bias * sideBias * vertical ** 3 * velocity);
      const drive = along ? limit((velocity - 130) / 165, 0, 1) : 1;
      const entering = along && o.vx * o.side > 0 && o.excursion < span;
      if (!entering) desired = rest + CatPose.wrap(angle - rest) * intent * drive;
    }

    const frameDt = Math.min(dt, 0.022);
    const steps = Math.ceil(frameDt * 180);
    const h = frameDt / steps;
    const rate = o.still > 0.05 ? 20 : 25;
    const maxRate = Math.min(9.8, (480 * scale) / 0.641 / Math.max(o.radius, 1));
    for (let k = 0; k < steps; k++) {
      const diff = CatPose.wrap(desired - o.angle);
      o.omega = limit(o.omega + (rate * rate * diff - 2 * rate * o.omega) * h, -maxRate, maxRate);
      o.angle = CatPose.wrap(o.angle + o.omega * h);
    }

    const stretch = Math.min(15 * scale, velocity * 0.018) * intent;
    o.radius += (span + stretch - o.radius) * (1 - Math.exp(-dt / 0.055));

    const goal = interaction || reducedMotion ? 0 : 1;
    o.weight += (goal - o.weight) * (1 - Math.exp(-dt / (goal ? 0.085 : 0.029)));
    if (moving > 55 || drag || reducedMotion || (o.landed && o.landed !== o.side)) o.landed = 0;

    const reachX = interaction && o.landed ? o.landed * Math.abs(rawX) : rawX;
    let dx = reachX + (Math.cos(o.angle) * o.radius - reachX) * o.weight;
    let dy = rawY + (Math.sin(o.angle) * o.radius + lift - rawY) * o.weight;

    if (drag || interaction || !along || o.still > 0.09) o.plant = null;
    if (along && vertical < 0.2 && o.vx * o.side > 6 && !o.plant && !drag && !interaction) {
      o.plant = { x: o.body.x, side: o.side };
    }
    if (o.plant) {
      const s = o.plant.side;
      const offset = (o.plant.x - screenX) * s;
      if (offset > span || offset < -span || o.vx * s < -30) {
        o.plant = null;
      } else {
        const clearFactor = limit(1 - Math.abs(offset) / (0.85 * span), 0, 1);
        const strength = limit((span - offset) / (0.35 * span), 0, 1);
        dx += (offset * s - dx) * strength;
        dy -= clearFactor * clearFactor * scale * 20;
      }
    }

    if (along && !o.plant && dx * o.side < 0 && !drag && !interaction && o.gentle) {
      dx = o.side * Math.abs(dx);
    }
    if (o.bend > 0.01 && o.watch < 0.05 && !drag && !interaction && !reducedMotion) {
      const lag = Math.min(0.043, o.radius / Math.max(1, velocity));
      const inside = limit(o.curve * 0.0058, -0.052, 0.052) * limit((velocity - 155) / 310, 0, 1);
      dx += (-o.vx * lag - o.vy * inside - dx) * o.bend;
      dy += (lift - o.vy * lag + o.vx * inside - dy) * o.bend;
    }
    if (o.trail && o.trail.mix && o.restYaw != null && !cancel && !o.plant) {
      const stand = stanceOffset(o.restYaw, span, scale);
      dx += (stand.x - dx) * o.trail.mix;
      dy += (stand.y - dy) * o.trail.mix;
    }
    if (o.watch > 0.005 && !drag && !interaction && !reducedMotion) {
      dx += (o.waitX - screenX - dx) * o.watch;
      dy += (o.waitY - screenY - dy) * o.watch;
    }

    // Walk along the outside of the Taskbar / Dock band
    let railX = 0;
    let railY = 0;
    let rail = 0;
    let look = 0;
    if (clear && dock && margins && !w) {
      const [dLeft, dRight, dBottom] = dock;
      const side = dLeft > 0 ? 1 : dRight > 0 ? -1 : 0;
      const space = side > 0 ? margins[0] - dLeft : side < 0 ? margins[1] - dRight : margins[3] - dBottom;
      rail = ease(1 - space / (68 * scale + this.gap));
      if (side) {
        railX = side * (54 * scale + 6 - space);
        dx += side * Math.max(0, (railX - dx) * side) * rail;
        look = -side * 1.4;
      } else {
        railY = space - 17 * scale - 3;
        dy += Math.min(0, railY - dy) * rail;
        look = Math.atan2(-dx, Math.max(12 * scale, -dy / FLOOR_DEPTH));
      }
    }
    o.rail = rail;
    o.railYaw = look;

    const walking = c.state === 'idle' || c.state === 'walk' || c.state === 'run';
    const coasting = Boolean(o.coast);
    this.updateCoast(
      o,
      screenX,
      screenY,
      mx,
      my,
      moving,
      dt,
      scale,
      span,
      lift,
      margins,
      cancel || !walking || w > 0 || rail > 0.12
    );
    if (coasting && !o.coast) o.recover = 0.12;
    if (deepSleepLocked && deepSleepRes) {
      const lockBodyX = screenX + (deepSleepRes.x - anchorCanvasX);
      const lockBodyY = screenY + (deepSleepRes.y - anchorCanvasY);
      this.wakeAnchor = { x: lockBodyX, y: lockBodyY };
      this.wakeReleaseTimer = 0;
      this.dizzyAnchor = null;
      this.dizzyReleaseTimer = 0;
      o.body.x = lockBodyX;
      o.body.y = lockBodyY;
      o.body.vx = 0;
      o.body.vy = 0;
      o.body.stepX = 0;
      o.body.stepY = 0;
      o.body.rise = 0;
    } else if (c.state === 'spinFall') {
      // Dizzy pet tumbles & recovers strictly IN PLACE — moving the mouse must NEVER drag it along!
      if (!this.dizzyAnchor) {
        const curCanvasX = Number.isFinite(this.lastDrawX)
          ? this.lastDrawX
          : anchorCanvasX + (o.body.x - screenX);
        const curCanvasY = Number.isFinite(this.lastDrawY)
          ? this.lastDrawY
          : anchorCanvasY + (o.body.y - screenY);
        this.dizzyAnchor = { x: curCanvasX, y: curCanvasY };
      }
      const lockBodyX = screenX + (this.dizzyAnchor.x - anchorCanvasX);
      const lockBodyY = screenY + (this.dizzyAnchor.y - anchorCanvasY);
      o.body.x = lockBodyX;
      o.body.y = lockBodyY;
      o.body.vx = 0;
      o.body.vy = 0;
      o.body.stepX = 0;
      o.body.stepY = 0;
      o.body.rise = 0;
      o.coast = null;
      o.sprint = null;
      this.dizzyReleaseTimer = 0.45;
    } else if (c.state === 'wake' && !drag) {
      if (!this.wakeAnchor) {
        this.wakeAnchor = { x: o.body.x, y: o.body.y };
      }
      this.dizzyAnchor = null;
      o.body.x = this.wakeAnchor.x;
      o.body.y = this.wakeAnchor.y;
      o.body.vx = 0;
      o.body.vy = 0;
      o.body.stepX = 0;
      o.body.stepY = 0;
      o.body.rise = 0;
      this.wakeReleaseTimer = 0.38;
    } else {
      this.dizzyAnchor = null;
      if (this.dizzyReleaseTimer > 0) {
        this.dizzyReleaseTimer = Math.max(0, this.dizzyReleaseTimer - dt);
      }
      if (c.state === 'sleep' || c.state === 'lieDown') {
        if (!this.wakeAnchor) {
          this.wakeAnchor = { x: o.body.x, y: o.body.y };
        }
        this.wakeReleaseTimer = 0;
      } else {
        this.wakeAnchor = null;
      }
      if (this.wakeReleaseTimer > 0) {
        this.wakeReleaseTimer = Math.max(0, this.wakeReleaseTimer - dt);
      }
      if (o.coast) {
        this.coastBody(o, dt);
      } else {
        this.followBody(
          o,
          screenX + dx,
          screenY + dy,
          dt,
          scale,
          c.state,
          drag || w > 0 || reducedMotion,
          this.wakeReleaseTimer > 0 || this.dizzyReleaseTimer > 0
        );
      }
    }

    dx = o.body.x - screenX;
    dy = o.body.y - screenY;
    if (margins) {
      const [left, right, top, bottom] = margins;
      const pad = 40 * scale;
      dx = limit(dx, pad - left, right - pad);
      dy = limit(dy, pad + lift - top, bottom - pad + lift);
      if (rail && railX) dx += (railX > 0 ? Math.max(0, railX - dx) : Math.min(0, railX - dx)) * rail;
      if (rail && railY) dy += Math.min(0, railY - dy) * rail;
    }

    // Window controls corner avoidance (top-left macOS/app controls, plus top-right Win11 close/min/max)
    const cornerL = clear && margins ? ease((210 - margins[0]) / 95) * ease((162 - margins[2]) / 78) : 0;
    const cornerR =
      clear && clearTopRight && margins ? ease((210 - margins[1]) / 95) * ease((162 - margins[2]) / 78) : 0;
    const safeX = Math.max(54 * scale + 12, span * 0.8);
    const safeY = Math.max(105 * scale + 24, span + lift);
    if (cornerL > 0) {
      dx += (Math.max(dx, safeX) - dx) * cornerL;
      dy += (Math.max(dy, safeY) - dy) * cornerL;
    }
    if (cornerR > 0) {
      dx += (Math.min(dx, -safeX) - dx) * cornerR;
      dy += (Math.max(dy, safeY) - dy) * cornerR;
    }

    // Full top 44px titlebar/tab-bar safety strip clearance — smoothly eased (zero vertical snap!)
    let targetTopShiftY = 0;
    let targetTopShiftX = 0;
    if (clear && clearTopStrip && margins && !drag && !interaction) {
      const topStripMinDy = 44 + 78 * scale - margins[2];
      if (dy < topStripMinDy) {
        targetTopShiftY = topStripMinDy - dy;
        const needX = 14 + 34 * scale;
        if (Math.abs(dx) < needX && topStripMinDy < 24 * scale) {
          targetTopShiftX = (dx >= 0 ? 1 : -1) * needX - dx;
        }
      }
    }
    const stripBlend = reset || reducedMotion ? 1 : 1 - Math.exp(-dt / 0.05);
    o.topStripShiftY = (o.topStripShiftY ?? 0) + (targetTopShiftY - (o.topStripShiftY ?? 0)) * stripBlend;
    o.topStripShiftX = (o.topStripShiftX ?? 0) + (targetTopShiftX - (o.topStripShiftX ?? 0)) * stripBlend;
    if (Math.abs(o.topStripShiftY) < 0.05) o.topStripShiftY = 0;
    if (Math.abs(o.topStripShiftX) < 0.05) o.topStripShiftX = 0;
    dx += o.topStripShiftX;
    dy += o.topStripShiftY;

    let pose: CatPoseData = c.pose;
    const lead = walking && !drag && !reducedMotion ? limit(-o.omega * 0.015, -0.2, 0.2) : 0;
    o.lean = (o.lean || 0) + (lead - (o.lean || 0)) * (1 - Math.exp(-dt / 0.075));
    if (walking && !drag) pose = { ...pose, root: { ...pose.root, yaw: pose.root.yaw + o.lean } };

    pose = this.facePointer(o, pose, dx, scale, c.state, dt, drag, reducedMotion);
    pose = this.shortSteps(o, pose, c.state, dt, scale, drag, reducedMotion);
    if (!reducedMotion && !drag && (walking || c.state === 'sit')) {
      pose = this.attention(o, pose, c.state, scale, dt, dx, dy, velocity);
      if ((o.trot?.mix ?? 0) > 0.97) o.contacts = null;
      else pose = this.groundPaws(o, pose, walking, screenX + dx, screenY + dy, scale);
    } else {
      o.contacts = null;
      o.attention = null;
    }

    if (w > 0) {
      if (!reducedMotion && moving > 14) {
        this.dragPushPhase = (this.dragPushPhase + dt * limit(moving / 185, 0.55, 1.85)) % 1;
      } else if (!drag) {
        this.dragPushPhase = 0;
      }
      const reachPose = CatClips.stretchAt(reducedMotion ? 0 : this.dragPushPhase, 2);
      const yaw = pose.root.yaw;
      const grip = o.pickup;
      if (grip && moving > 55) grip.side = 0;
      const targetYaw =
        edge && edge * Math.sin(yaw) < 0.35
          ? edge * 0.88
          : grip?.side
            ? -grip.side * Math.abs(CatPose.wrap(yaw))
            : yaw;
      const turn = CatPose.wrap(targetYaw - this.facing);
      this.facing += limit(turn, -dt * 13, dt * 13);
      if (grip && drag) {
        dx = grip.dx;
        dy = grip.dy;
        o.heading = CatPose.wrap(this.facing);
      }
      const pushEffort = reducedMotion ? 0 : ease((moving - 16) / 260) * w;
      pose = {
        ...pose,
        root: {
          ...pose.root,
          yaw: grip && drag ? (o.heading ?? this.facing) : yaw + CatPose.wrap(this.facing - yaw) * w,
        },
        chest: {
          ...pose.chest,
          z: pose.chest.z + 1.6 * pushEffort,
          y: pose.chest.y - 0.9 * pushEffort,
        },
        head: {
          ...pose.head,
          z: pose.head.z + 1.1 * pushEffort,
          pitch: pose.head.pitch + 0.08 * pushEffort,
        },
        tail: {
          ...pose.tail,
          lift: pose.tail.lift + 0.14 * pushEffort,
          curlUp: pose.tail.curlUp + 0.16 * pushEffort,
        },
      };
      const pushBeat = pushEffort * Math.sin(this.dragPushPhase * TAU);
      for (const key of ['legFL', 'legFR'] as const) {
        const leg = { ...pose[key] };
        leg.x += (reachPose[key].x - leg.x) * w;
        leg.y += (reachPose[key].y - leg.y) * w;
        leg.z += (reachPose[key].z - leg.z) * w;
        leg.curl += (reachPose[key].curl - leg.curl) * w;
        if (pushEffort > 0.01) {
          const pawAlt = key === 'legFL' ? 1 : -1;
          leg.y = Math.max(0, leg.y + pawAlt * pushBeat * 1.45);
          leg.z += pawAlt * pushBeat * 1.35;
          leg.curl = limit(leg.curl + Math.max(0, pawAlt * pushBeat) * 0.22, 0, 1);
        }
        pose[key] = leg;
      }
      const anchor = projectedPawMidpoint(pose);
      dx = dx * (1 - w) - anchor.x * scale * w;
      dy = dy * (1 - w) - anchor.y * scale * w;
    } else if (this.dragPushPhase !== 0) {
      this.dragPushPhase = 0;
    }

    if (drag && w > 0.999 && !reducedMotion) {
      o.body.x = screenX + dx;
      o.body.y = screenY + dy;
      if (Math.abs(dx) > 6 * scale) o.side = Math.sign(dx);
      o.angle = Math.atan2(dy - lift, dx);
      o.omega = 0;
    }
    if (w > 0 && cornerL > 0) {
      dx += (Math.max(dx, safeX) - dx) * cornerL;
      dy += (Math.max(dy, safeY) - dy) * cornerL;
    }
    if (w > 0 && cornerR > 0) {
      dx += (Math.min(dx, -safeX) - dx) * cornerR;
      dy += (Math.max(dy, safeY) - dy) * cornerR;
    }

    pose = this.cornerSteps(o, pose, screenX + dx, screenY + dy, scale, dt, w > 0, walking, interaction, reducedMotion);

    if (o.coast) {
      pose = this.glance(o, pose);
    } else if (o.recover > 0) {
      const delta = CatPose.wrap(pose.head.yaw - o.lastHead);
      pose = { ...pose, head: { ...pose.head, yaw: o.lastHead + limit(delta, -dt * 7, dt * 7) } };
      o.recover -= dt;
    }

    // Stride-driven entrance after returning from a yielded system prompt / overlay
    if (o.entry) {
      const a = o.entry;
      if (entry < 0 || entry >= 0.865 || cancel || idleAge >= 0) {
        o.entry = null;
      } else {
        const brake = (lo: number, hi: number) =>
          entry < lo ? 0 : entry > hi ? entry - (lo + hi) * 0.5 : (entry - lo) ** 2 / (2 * (hi - lo));
        const u = limit((entry - 0.68 * brake(0.24, 0.42) - 0.32 * brake(0.72, 0.865)) / 0.478, 0, 1);
        const units = a.distance / scale;
        const covered = units * u;
        const slow = ease((entry - 0.275) / 0.165);
        const bound = CatClips.clips.run.pose((0.935 + covered / CatClips.strideLength.run) % 1);
        const walk = CatClips.clips.walk.pose((1.17 - (units - covered) / CatClips.strideLength.walk + 3) % 1);
        const step = CatPose.lerp(bound, walk, slow);
        step.root.yaw = (-1.39 + 0.26 * slow) * a.side;
        step.head.pitch = 0.1 + 0.19 * u;
        step.head.yaw = -0.08 * a.side;
        step.head.y -= 5 * u;
        step.eyes.lookX = -0.6 * a.side;
        step.eyes.lookY = -0.68 * u;
        if (travel > 0.1 && a.release == null) a.release = entry;
        const follow = a.release == null ? 1 : 1 - ease((entry - a.release) / 0.16);
        const weight = follow * (1 - ease((entry - 0.715) / 0.15)) * limit(units / 28, 0, 1);
        const aim = follow * ease((entry - 0.68) / 0.16);
        pose = {
          ...pose,
          head: { ...pose.head, pitch: pose.head.pitch + 0.25 * aim, y: pose.head.y - 5 * aim },
          eyes: { ...pose.eyes, lookY: pose.eyes.lookY - 0.55 * aim },
        };
        pose = CatPose.lerp(pose, step, weight);
        dx += a.side * a.distance * (1 - u) * follow;
        if (!follow) o.entry = null;
      }
    }

    // One-shot link hover glance
    if (hint === 1 && !o.link && walking && !cancel) o.noticeAt = now;
    o.link = hint === 1;
    if (cancel || !walking || !o.link) o.noticeAt = null;
    if (o.noticeAt != null && now - o.noticeAt < 410) {
      const u = (now - o.noticeAt) / 410;
      const notice = ease(u / 0.28) * (1 - ease((u - 0.28) / 0.72));
      const ear: 'earL' | 'earR' = dx > 0 ? 'earL' : 'earR';
      pose = {
        ...pose,
        head: { ...pose.head, pitch: pose.head.pitch + 0.115 * notice, y: pose.head.y - 2.6 * notice },
        [ear]: { ...pose[ear], splay: pose[ear].splay + 0.14 * notice },
      };
    }

    if (idleAge < 0) o.approachHead = pose.head;
    o.lastHead = pose.head.yaw;

    let cx = anchorCanvasX + dx;
    let cy = anchorCanvasY + dy;

    // Text line clearance: keep pet cleanly above/below I-beam text cursor in both custom & system pointer modes
    const textAvoidActive = hint === 8 && idleAge < 0 && (clear || keepOnTextCursor);
    if (textAvoidActive) {
      const top = margins?.[2] ?? Infinity;
      const room = 116 * scale + 14;
      if (o.belowText == null || top < room || top > room + 44) o.belowText = top < room;
      const relY = cy - hotspotCanvasY;
      const correction = o.belowText ? Math.max(0, 101 * scale + 12 - relY) : Math.min(0, -21 * scale - 12 - relY);
      const proximity = 1 - ease((Math.abs(cx - hotspotCanvasX) - 58 * scale - 14) / (18 * scale));
      const target = correction * proximity;
      const blend = reset || reducedMotion ? 1 : 1 - Math.exp(-dt / 0.038);
      o.textShift = (o.textShift || 0) + (target - (o.textShift || 0)) * blend;
    } else if (o.textShift) {
      o.belowText = null;
      o.textShift *= reducedMotion ? 0 : Math.exp(-dt / 0.058);
      if (Math.abs(o.textShift) < 0.05) o.textShift = 0;
    }
    cy += o.textShift || 0;

    // During deep sleep (including free drag to any corner/edge), dizzy tumble (`spinFall`),
    // or in-place wake from a dragged spot, honor the exact anchored position without margin/corner/top-strip snaps!
    if (deepSleepLocked && deepSleepRes) {
      cx = deepSleepRes.x;
      cy = deepSleepRes.y;
      o.topStripShiftX = 0;
      o.topStripShiftY = 0;
      o.textShift = 0;
    } else if (c.state === 'spinFall' && this.dizzyAnchor) {
      cx = this.dizzyAnchor.x;
      cy = this.dizzyAnchor.y;
      o.topStripShiftX = 0;
      o.topStripShiftY = 0;
      o.textShift = 0;
    } else if (c.state === 'wake' && this.wakeAnchor && !drag) {
      cx = anchorCanvasX + (this.wakeAnchor.x - screenX);
      cy = anchorCanvasY + (this.wakeAnchor.y - screenY);
      o.topStripShiftX = 0;
      o.topStripShiftY = 0;
      o.textShift = 0;
    }

    // Fast-mouse Anticipation Crouch (brief pause locking onto mouse) -> Parabolic Forward Pounce!
    const pounceEligible =
      !reducedMotion &&
      !drag &&
      !interaction &&
      !moveDisabled &&
      !deepSleepLocked &&
      (walking || c.state === 'sit' || c.state === 'wake');

    const targetCrouch = pounceEligible && pounceCharge > 0.02 ? limit(pounceCharge, 0, 1) : 0;
    this.pounceCrouch +=
      (targetCrouch - this.pounceCrouch) *
      (1 - Math.exp(-dt / (targetCrouch > this.pounceCrouch ? 0.048 : 0.075)));
    if (this.pounceCrouch < 0.008) this.pounceCrouch = 0;

    const prevAir = this.pounceAir;
    const targetAir = pounceEligible && pounceIntensity > 0.02 ? limit(pounceIntensity, 0, 1) : 0;
    this.pounceAir +=
      (targetAir - this.pounceAir) *
      (1 - Math.exp(-dt / (targetAir > this.pounceAir ? 0.036 : 0.085)));
    if (this.pounceAir < 0.008) this.pounceAir = 0;

    // Trigger a snappy landing cushion squash as the pet finishes its pounce arc
    if (prevAir > 0.25 && this.pounceAir <= 0.25 && targetAir < 0.15 && !reducedMotion) {
      this.pounceLand = Math.max(this.pounceLand, limit(prevAir * 1.15, 0.35, 1.0));
    }
    if (this.pounceLand > 0) {
      this.pounceLand = Math.max(0, this.pounceLand - dt * 5.2);
    }

    pose = applyOrganicPouncePose(pose, {
      crouch: this.pounceCrouch,
      air: this.pounceAir,
      phase: pouncePhase,
      land: this.pounceLand,
      dirX: pounceDirX,
      dirY: pounceDirY,
      nowMs: now,
    });

    // If 'rest' action is explicitly disabled, wake up instead of sitting/sleeping automatically
    if (restDisabled && !action && (c.state === 'sit' || c.state === 'lieDown' || c.state === 'sleep')) {
      this.cat.trigger('idle');
    }

    // Clear previous ball tracking on each frame; only populated if drawBall paints this frame
    this.oldBall = null;

    // Smooth release when a dot catch is interrupted by a gentle nudge
    if (this.catchBall && idleAge < 0 && !deepSleepLocked) {
      this.releasePaw = { start: now, ...this.catchBall };
    }
    if (this.releasePaw) {
      const a = this.releasePaw;
      const amount = limit((now - a.start) / 95, 0, 1);
      if (
        amount >= 1 ||
        reset ||
        drag ||
        hit ||
        action ||
        scrollX ||
        scrollY ||
        reducedMotion ||
        idleAge >= 0 ||
        moving > 320
      ) {
        this.releasePaw = null;
      } else {
        const rem = (1 - amount) ** 2;
        cx += a.shiftX * rem;
        cy += a.shiftY * rem;
        const blended = CatPose.lerp(a.pose, pose, 1 - rem);
        pose = {
          ...pose,
          head: blended.head,
          chest: blended.chest,
          root: blended.root,
          [a.key]: blended[a.key],
        };
      }
    }

    const deferGatherForIdlePlay =
      idlePlay &&
      !reducedMotion &&
      !restDisabled &&
      !this.catchBall &&
      !o.guarding &&
      (this.idlePlay.isActive ||
        this.idlePlay.isInPostPlayRest ||
        this.idlePlay.pendingForcedSleep ||
        !this.idlePlay.hasDecidedForCurrentIdle);

    if (
      !deepSleepLocked &&
      !this.switchEntrance.isActive &&
      !deferGatherForIdlePlay &&
      ((idleAge >= 0 && idleAge <= 0.08) || this.catchBall)
    ) {
      const settled = walking && o.still > 0.14 && Math.hypot(o.body.vx, o.body.vy) < 15;
      const resting = c.state === 'sit' || c.state === 'idle' || Boolean(this.catchBall && c.state === 'lieDown');
      const blocked =
        Boolean(reset || drag || hit || scrollX || scrollY || action || o.coast) ||
        (!settled && !resting) ||
        Math.hypot(hotspotCanvasX - anchorCanvasX, hotspotCanvasY - anchorCanvasY) > 3;
      pose = this.gather(
        o,
        pose,
        idleAge,
        diameter,
        hotspotCanvasX,
        hotspotCanvasY,
        cx,
        cy,
        scale,
        blocked,
        reducedMotion
      );
      if (this.catchBall) {
        cx += this.catchBall.shiftX;
        cy += this.catchBall.shiftY;
      }
    }

    if (!deepSleepRes?.dragging && o.guarding && idleAge >= 0 && !cancel) {
      pose = this.settleWithBall(o, pose, idleAge, c.state);
    }
    if (!deepSleepLocked && (o.guarding || o.search)) {
      pose = this.findBall(o, pose, c.state, now, dx, dy, scale, moving, travel, idleAge, cancel);
    }

    let renderScale = scale;
    let renderOpacity = opacity;
    let drawClip = c.state;
    let tongueOut = 0;
    let sourceKey = 'ctrl';
    let entranceActive = false;

    // 1. Pet-switch Z-run entrance + affectionate greeting (overrides normal layers until finished or interrupted)
    if (this.switchEntrance.isActive) {
      const ent = this.switchEntrance.update(dt, species, {
        targetX: cx,
        targetY: cy,
        interrupted: Boolean(interrupt || reducedMotion),
      });
      if (ent.justArrived) {
        this.audioCallbacks.onMeow?.({ loud: 0.42 });
      }
      if (ent.active && ent.pose) {
        entranceActive = true;
        cx = ent.x;
        cy = ent.y;
        renderScale = scale * ent.scaleMultiplier;
        renderOpacity = opacity * ent.alpha;
        pose = ent.pose;
        tongueOut = ent.tongueOut;
        drawClip = ent.phase === 'run' ? 'run' : 'sit';
        sourceKey = `entrance:${ent.phase}`;
        o.body.x = cx;
        o.body.y = cy;
      }
    }

    // 2. SpaceX-Vision PR #3: sustained speechless ('...') when outrun (paused while agile pounce or entrance is active)
    const speechlessRes = entranceActive
      ? { active: false, pose: null as CatPoseData | null, eyes: 0, dots: null as [number, number, number] | null }
      : this.speechless.update(
          now,
          hotspotCanvasX,
          hotspotCanvasY,
          cx,
          cy,
          c.state,
          pose,
          {
            enabled: speechlessReaction && !reducedMotion && this.pounceAir < 0.15 && this.pounceCrouch < 0.15,
            dragging: drag,
            interrupted: interrupt,
          }
        );

    // 3. Probabilistic idle play before sleep (3.5s stillness -> play -> 2.5s calm rest -> MUST sleep!)
    const idlePlayRes = this.idlePlay.update({
      dt,
      state: c.state,
      basePose: pose,
      petX: cx,
      petY: cy,
      scale,
      species,
      idleSleepSec: typeof idleSleepSec === 'number' && Number.isFinite(idleSleepSec) ? idleSleepSec : 5.0,
      boundsW: viewportWidth,
      boundsH: viewportHeight,
      enabled:
        idlePlay &&
        !entranceActive &&
        !speechlessRes.active &&
        !restDisabled &&
        !this.catchBall &&
        !o.guarding &&
        !o.search &&
        !drag,
      interrupted: Boolean(interrupt || travel > 1.2),
      reducedMotion,
    });

    if (idlePlayRes.batHitSide) {
      this.audioCallbacks.onHit?.({ side: idlePlayRes.batHitSide, x: cx, y: cy });
    }
    if (idlePlayRes.requestImmediateSleep && !restDisabled) {
      this.groomScheduler.cancel();
      this.cat.trigger('lieDown');
    }

    // 4. Sitting idle grooming (when not in entrance, speechless, or idle play / post-play rest)
    let groomRes = {
      active: false,
      suspendsSleep: false,
      pose: null as CatPoseData | null,
      squintAmount: 0,
      kind: null as 'lickPaw' | 'earScratch' | null,
    };
    if (
      entranceActive ||
      speechlessRes.active ||
      idlePlayRes.active ||
      idlePlayRes.suspendsSleep ||
      this.idlePlay.pendingForcedSleep
    ) {
      this.groomScheduler.cancel();
    } else if (
      idleGrooming &&
      !reducedMotion &&
      !this.catchBall &&
      !o.guarding &&
      !o.search &&
      typeof idleSleepSec === 'number' &&
      idleSleepSec >= 5
    ) {
      groomRes = this.groomScheduler.update(
        now,
        c.state,
        pose,
        idleSleepSec,
        true,
        Boolean(interrupt || travel > 0.5)
      );
    } else if (this.groomScheduler.isSuspendingSleep) {
      this.groomScheduler.cancel();
    }

    // 5. Petting ("抚摸") variants & Sleep variants + Deep-sleep ("ZZZ") gating
    const petRes =
      !entranceActive && pettingVariants
        ? this.pettingVariants.update(c.state, pose, dt, species, reducedMotion)
        : { active: false, variant: 'classicSpin' as const, pose, tongueOut: 0 };

    const sleepDt = c.state === 'sleep' ? elapsed : dt;
    const sleepRes = this.sleepVariants.update(
      c.state,
      pose,
      sleepDt,
      species,
      reducedMotion || !sleepVariants
    );

    if (entranceActive) {
      // Pose already set from switchEntrance
    } else if (speechlessRes.active && speechlessRes.pose) {
      pose = speechlessRes.pose;
      sourceKey = 'speechless';
    } else if (idlePlayRes.active && idlePlayRes.pose) {
      pose = idlePlayRes.pose;
      tongueOut = Math.max(tongueOut, idlePlayRes.tongueOut);
      drawClip = idlePlayRes.kind === 'ballBatFly' ? 'pawLeft' : 'sit';
      sourceKey = `idlePlay:${idlePlayRes.kind}`;
    } else if (groomRes.active && groomRes.pose) {
      pose = groomRes.pose;
      sourceKey = 'groom';
    } else if (petRes.active) {
      pose = petRes.pose;
      tongueOut = Math.max(tongueOut, petRes.tongueOut);
      sourceKey = `petting:${petRes.variant}`;
    } else if (c.state === 'lieDown' || c.state === 'sleep' || c.state === 'wake') {
      pose = sleepRes.pose;
      if (deepSleepLocked && c.state === 'sleep') {
        pose = this.deepSleep.applyPoseFeedback(pose, species);
      }
      sourceKey = c.state === 'wake' ? 'sleep:wake' : `sleep:${sleepRes.variant}`;
    }

    // 6. Living procedural micro-life layer (dynamic breathing, aperiodic blinking, ear radar,
    //    curious head-tilt, turn banking, braking settle, and secondary spring tail)
    if (livingMotion && !reducedMotion && !drag && w <= 0.001) {
      const muteLiving =
        entranceActive ||
        speechlessRes.active ||
        idlePlayRes.active ||
        groomRes.active ||
        petRes.active ||
        Boolean(deepSleepRes?.dragging) ||
        Boolean(o.entry) ||
        Boolean(o.search) ||
        Boolean(this.catchBall) ||
        this.pounceAir > 0.12 ||
        this.pounceCrouch > 0.25;
      pose = this.livingMotion.apply(pose, {
        dt,
        state: c.state,
        petX: cx,
        petY: cy,
        pointerX: hotspotCanvasX,
        pointerY: hotspotCanvasY,
        scale: renderScale,
        species,
        reducedMotion,
        suppressed: muteLiving,
        extraExertion: this.pounceAir > 0.05 ? 0.88 : idlePlayRes.active ? 0.65 : 0,
        drowsyHint: idlePlayRes.inPostPlayRest ? 0.72 : 0,
      });
    }

    // Unified C2 quintic pose transition smoother across behavioral layers when enhanced behaviors are active
    const useEnhancedSmoothing =
      !reducedMotion && (sleepVariants || idlePlay || entranceActive || petRes.active);
    if (useEnhancedSmoothing) {
      pose = this.poseSmoother.apply(pose, sourceKey, dt, reducedMotion);
    }

    // Compute composited sleep-marks placement (ONLY visible once deep sleep ramps pose.fx.zzz > 0.01!)
    const showSleepMarks =
      useExternalSleepMarks &&
      !reducedMotion &&
      !entranceActive &&
      !speechlessRes.active &&
      !idlePlayRes.active &&
      !groomRes.active &&
      pose.fx.zzz > 0.01 &&
      (c.state === 'lieDown' || c.state === 'sleep' || c.state === 'wake');
    let sleepMarks: SleepMarksPlacement = {
      visible: false,
      x: 0,
      y: 0,
      scale: renderScale,
      side: Math.sign(pose.root.yaw) || 1,
      opacity: 0,
    };
    let renderPose = pose;
    if (showSleepMarks) {
      const head = CatRig.project(CatRig.solve(pose).head);
      sleepMarks = {
        visible: true,
        x: cx + head.x * renderScale,
        y: cy + head.y * renderScale,
        scale: renderScale,
        side: Math.sign(pose.root.yaw) || 1,
        opacity: pose.fx.zzz * renderOpacity,
      };
      renderPose = { ...pose, fx: { ...pose.fx, zzz: 0 } };
    }

    const idleBall = idlePlayRes.ball;
    const idleBallAlpha = idlePlayRes.ballAlpha;
    const idleBallInFront =
      idleBall !== null &&
      idleBallAlpha > 0.01 &&
      (idlePlayRes.kind === 'ballHugRoll' || idleBall.floorY >= cy - 2);

    const isLaserDot = pointerStyle === 'laser';
    if (ctx) {
      ctx.save();
      if (renderOpacity < 0.999) ctx.globalAlpha = limit(renderOpacity, 0, 1);

      // Back ball layer (as ball rolls under paw/belly)
      if (this.catchBall) this.drawBall(ctx, this.catchBall, this.catchBall.behind, isLaserDot);
      if (idleBall && idleBallAlpha > 0.01 && !idleBallInFront) {
        idleBall.render(ctx, idleBallAlpha);
      }

      // Subtle aerodynamic wind-streaks trailing behind the pet during a fast pounce leap!
      if (!entranceActive && this.pounceAir > 0.34 && !reducedMotion) {
        const streakAlpha = limit((this.pounceAir - 0.34) * 0.72, 0, 0.42);
        const dirLen = Math.hypot(pounceDirX, pounceDirY) || 1;
        const ux = pounceDirX / dirLen;
        const uy = pounceDirY / dirLen;
        const pxPerp = -uy;
        const pyPerp = ux;
        ctx.save();
        ctx.strokeStyle = `rgba(255, 255, 255, ${streakAlpha.toFixed(3)})`;
        ctx.lineCap = 'round';
        for (const [lat, back, len] of [
          [-16, 26, 30],
          [0, 34, 42],
          [16, 24, 28],
        ]) {
          const sx = cx - ux * back * renderScale + pxPerp * lat * renderScale;
          const sy = cy - 18 * renderScale - uy * back * renderScale + pyPerp * lat * renderScale;
          ctx.lineWidth = Math.max(1.2, 2.1 * renderScale);
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(sx - ux * len * renderScale * this.pounceAir, sy - uy * len * renderScale * this.pounceAir);
          ctx.stroke();
        }
        ctx.restore();
      }

      drawPetWithProfileFix(ctx, renderPose, {
        x: cx,
        y: cy,
        scale: renderScale,
        species,
        coatKey,
        customColors,
        clip: drawClip,
        fx: true,
        view: viewBounds,
      });

      if (tongueOut > 0.05 && !isRig3DAnimal(species)) {
        drawHappyTongueBlep(ctx, renderPose, cx, cy, renderScale, tongueOut, coatKey);
      }
      if (groomRes.squintAmount > 0.05 && !isRig3DAnimal(species)) {
        drawEarScratchWink(ctx, renderPose, cx, cy, renderScale, groomRes.squintAmount, coatKey);
      }
      if (speechlessRes.active) {
        drawSpeechlessOverlay(
          ctx,
          renderPose,
          cx,
          cy,
          renderScale,
          isRig3DAnimal(species) ? 0 : speechlessRes.eyes,
          speechlessRes.dots,
          now,
          coatKey
        );
      }

      // Front ball layers
      if (this.catchBall) this.drawBall(ctx, this.catchBall, this.catchBall.opacity, isLaserDot);
      if (idleBall && idleBallAlpha > 0.01 && idleBallInFront) {
        idleBall.render(ctx, idleBallAlpha);
      }

      // Native system pointer cutout halo (only when system pointer is shown, never for text line or dot mode)
      if (clear && !dotVisible && hint !== 8 && Number.isFinite(hotspotCanvasX) && Number.isFinite(hotspotCanvasY)) {
        ctx.save();
        ctx.globalCompositeOperation = 'destination-out';
        ctx.translate(hotspotCanvasX, hotspotCanvasY);
        if (!this.haloGrad || this.haloCtx !== ctx) {
          this.haloGrad = ctx.createRadialGradient(0, 0, 12, 0, 0, 20);
          this.haloGrad.addColorStop(0, '#000000');
          this.haloGrad.addColorStop(1, 'rgba(0,0,0,0)');
          this.haloCtx = ctx;
        }
        ctx.fillStyle = this.haloGrad;
        ctx.fillRect(-21, -21, 42, 42);
        ctx.restore();
      }

      ctx.restore();
    }

    this.lastDrawX = cx;
    this.lastDrawY = cy;

    return {
      state: drag ? 'stretch' : entranceActive ? drawClip : speechlessRes.active ? 'sit' : c.state,
      rawState: c.state,
      x: cx,
      y: cy,
      scale: renderScale,
      pose,
      sleepMarks,
      sleeping:
        c.state === 'sleep' &&
        !entranceActive &&
        !speechlessRes.active &&
        !idlePlayRes.active &&
        !groomRes.active,
      deepSleeping:
        c.state === 'sleep' &&
        sleepRes.isDeepSleeping &&
        !entranceActive &&
        !speechlessRes.active &&
        !idlePlayRes.active &&
        !groomRes.active,
      deepSleepDragging: Boolean(deepSleepRes?.dragging),
      deepSleepHovering: Boolean(deepSleepRes?.hoveringPet),
      deepSleepAnimating: Boolean(deepSleepRes?.animatingFeedback),
      deepSleepClickCount: deepSleepRes?.clickCount ?? 0,
      deepSleepPetProgress: deepSleepRes?.petProgress ?? 0,
      ballActive: Boolean(this.catchBall) || Boolean(idleBall && idleBallAlpha > 0.01),
      groomingActive: groomRes.active,
      speechlessActive: speechlessRes.active,
      idlePlayActive: idlePlayRes.active,
      entranceActive,
      idleBallPos: idleBall && idleBallAlpha > 0.01 ? { x: idleBall.screenX, y: idleBall.floorY } : null,
    };
  }
}
