export type SpeciesId =
  | 'black-cat'
  | 'orange-cat'
  | 'brown-dog'
  | 'pug'
  | 'dachshund'
  | 'hamster'
  | 'rabbit';

export type ClipId =
  | 'idle'
  | 'walk'
  | 'run'
  | 'sit'
  | 'loading'
  | 'lie-down'
  | 'sleep'
  | 'wake-up'
  | 'left-paw'
  | 'right-paw'
  | 'both-paws'
  | 'spin-fall'
  | 'purr-turn'
  | 'stretch'
  | 'meow'
  | 'roll';

export type ActionId =
  | 'move'
  | 'left'
  | 'right'
  | 'both'
  | 'drag'
  | 'load'
  | 'scroll'
  | 'volume'
  | 'gentle'
  | 'hard'
  | 'rest';

export type EyeStyle = 'open' | 'blink' | 'squint' | 'happy' | 'sleep' | 'dizzy' | 'wide';

export interface Vec2 {
  x: number;
  y: number;
}

export interface Vec3 {
  x: number; // +x forward (toward nose)
  y: number; // +y up (ground = 0)
  z: number; // +z animal's right, -z animal's left
}

export interface LegJoints {
  root: Vec3;   // shoulder or hip
  mid: Vec3;    // elbow or knee
  lower: Vec3;  // wrist or ankle
  paw: Vec3;    // paw tip
}

export interface RigPose {
  // 4 spine joints: pelvis -> midBack -> chest -> neck
  spine: [Vec3, Vec3, Vec3, Vec3];
  // Head center & orientation offsets
  head: Vec3;
  headYaw: number;
  headPitch: number;
  headRoll: number;
  // Whole-body transform (used for Spin & Fall, Roll, Purr)
  bodyRoll: number;
  bodyPitch: number;
  bodyYawOffset: number;
  bodyOffset: Vec3;
  // Ears: [base, tip] for left (-z) and right (+z)
  leftEar: [Vec3, Vec3];
  rightEar: [Vec3, Vec3];
  // 4 articulated legs (4 joints each)
  frontLeft: LegJoints;
  frontRight: LegJoints;
  backLeft: LegJoints;
  backRight: LegJoints;
  // 12-joint flexible tail spline
  tail: Vec3[];
  // Expressions & VFX
  eyeStyle: EyeStyle;
  mouthOpen: number;      // 0..1
  pawSwatSide: 'none' | 'left' | 'right' | 'both';
  pawSwatPhase: number;   // 0..1
  loadingPhase: number;   // >= 0 when active, -1 when off
  meowBubble: number;     // 0..1 intensity
  purrPhase: number;      // >= 0 when active, -1 when off
  dizzyPhase: number;     // >= 0 when active, -1 when off
  sleepZzzPhase: number;  // >= 0 when active, -1 when off
  rollCompact: number;    // 0..1 curls body into rolling ball
  rollSpin: number;       // rotation angle when rolling
  shadowScale: number;    // multiplier for ground shadow
}

export interface ClipMeta {
  id: ClipId;
  label: string;
  stripFrames: number;
  totalFrames: number;
  durationSec: number;
  loop: boolean;
}

export interface CustomColors {
  enabled: boolean;
  primary: string;
  secondary: string;
  eye: string;
  accent: string;
}

export interface PetConfig {
  species: SpeciesId;
  soundEnabled: boolean;
  volume: number;            // 0..1
  scale: number;             // 0.5..2.0
  followSpeed: number;       // 0.5..2.0
  idleSleepSec: number;      // 1.5..10
  overlayEnabled: boolean;
  paused: boolean;
  hideSystemCursor: boolean; // true = replace system cursor with crisp dot + pet
  showHotspotDot: boolean;
  reactClicks: boolean;
  reactScroll: boolean;
  reactBusyCursor: boolean;
  reactSystemVolume: boolean;
  launchAtStartup: boolean;
  customColors: CustomColors;
}

export interface GlobalInputEvent {
  kind:
    | 'move'
    | 'left_down'
    | 'left_up'
    | 'right_down'
    | 'right_up'
    | 'middle_down'
    | 'middle_up'
    | 'wheel'
    | 'busy'
    | 'volume';
  x: number;
  y: number;
  delta?: number;
  busy?: boolean;
  volume?: number;
  muted?: boolean;
}

export const DEFAULT_PET_CONFIG: PetConfig = {
  species: 'black-cat',
  soundEnabled: true,
  volume: 0.72,
  scale: 1.0,
  followSpeed: 1.0,
  idleSleepSec: 2.6,
  overlayEnabled: true,
  paused: false,
  hideSystemCursor: false,
  showHotspotDot: true,
  reactClicks: true,
  reactScroll: true,
  reactBusyCursor: true,
  reactSystemVolume: true,
  launchAtStartup: false,
  customColors: {
    enabled: false,
    primary: '#e87d28',
    secondary: '#b54c12',
    eye: '#e9b53a',
    accent: '#f4a99e',
  },
};
