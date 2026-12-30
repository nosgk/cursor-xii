export type BuiltInSpeciesId =
  | 'black-cat'
  | 'orange-cat'
  | 'calico-cat'
  | 'golden-shaded-cat'
  | 'mainecoon'
  | 'siamese'
  | 'brown-dog'
  | 'pug'
  | 'dachshund'
  | 'golden-retriever'
  | 'jumping-spider'
  | 'tarantula'
  | 'black-widow'
  | 'hamster'
  | 'mouse'
  | 'rabbit'
  | 'fox'
  | 'redpanda'
  | 'crab'
  | 'silver-cat'
  | 'blue-cat'
  | 'cream-cat'
  | 'mocha-cat'
  | 'ivory-cat';

export type SpeciesId = BuiltInSpeciesId | (string & {});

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

export type HotkeyActionId =
  | 'move'
  | 'click'
  | 'drag'
  | 'scroll'
  | 'shake'
  | 'purr'
  | 'rest'
  | 'meow'
  | 'busy';

export const HOTKEY_ACTIONS: readonly HotkeyActionId[] = [
  'move',
  'click',
  'drag',
  'scroll',
  'shake',
  'purr',
  'rest',
  'meow',
  'busy',
] as const;

export interface CustomColors {
  enabled: boolean;
  primary: string;
  secondary: string;
  eye: string;
  accent: string;
}

export type PointerStyle = 'system' | 'dot' | 'laser' | 'paw' | 'fish';

export type RenderLook = 'lit' | 'flat';

export type PointerDotDiameter = 4 | 6 | 8;

export type CursorHintValue = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11;

export interface PetConfig {
  species: SpeciesId;
  soundEnabled: boolean;
  volume: number;             // 0..1
  scale: number;              // 0.5..2.0
  opacity: number;            // 0.25..1.0
  followSpeed: number;        // 0.5..2.0 (2.0 = instant follow)
  pointerGap: number;         // 0..60 px cursor clearance in desktop overlay
  idleSleepSec: number;       // 2..60 seconds before lying down & sleeping
  overlayEnabled: boolean;
  paused: boolean;
  hideSystemCursor: boolean;  // false = System pointer, true = custom pointer (dot/laser/paw/fish)
  pointerStyle: PointerStyle; // 'system' | 'dot' | 'laser' | 'paw' | 'fish'
  dotDiameter: number;        // 4 (Small) | 6 (Medium) | 8 (Large)
  pointerFeedback: boolean;   // click rebound, link hover/mouse, text caret, zoom lens, resize/move/cross/no
  hidePointerOnIdle: boolean; // hide pointer after 1s inactivity & let cat catch/scoop dot
  keepControlsClear: boolean; // keep cat clear of pointer, titlebar strip, window buttons, taskbar & text line
  lowPowerMode: boolean;      // cap overlay animation at 30 FPS & enable aggressive deep-sleep idle pause
  dragYarn: boolean;          // show 70%-opacity rolling 3D yarn ball while dragging on desktop
  idleGrooming: boolean;      // play sitting lick-paw & ear-scratch grooming animations when sleep delay >= 5s
  speechlessReaction: boolean;// sit with deadpan eyes & '...' when pointer outruns pet continuously for 2s
  showHotspotDot: boolean;
  reactClicks: boolean;
  reactScroll: boolean;
  reactBusyCursor: boolean;
  reactSystemVolume: boolean;
  launchAtStartup: boolean;
  customColors: CustomColors;

  // --- P0 / P1 / P2 absorbed & enhanced settings ---
  hideOnScreenshot: boolean;         // SetWindowDisplayAffinity(WDA_EXCLUDEFROMCAPTURE) on Win10 2004+
  panelCursorComposite: boolean;     // Composite pet onto Windows arrow over Taskbar/Start Menu without UAC
  renderLook: RenderLook;            // 'lit' (soft 3D shading) | 'flat' (classic flat comic)
  outlineWidth: number;              // 0..6.2 sticker outline thickness (default 3.1)
  stripesEnabled: boolean | null;    // null = species default, true/false = override cat stripes
  stripeColor: string | null;        // optional custom stripe colour hex
  pointerColor: string | null;       // optional custom colour for dot/paw/fish pointer (null = match coat)
  pointerScale: number;              // 0.7..1.5 pointer mark scale multiplier
  keepOnTextCursor: boolean;         // stay visible above/below I-beam text cursor instead of hiding
  pounceCatchup: boolean;            // agile forward pounce/lunge animation when mouse flicks quickly
  toggleHotkey: string;              // global toggle shortcut (default 'Ctrl+Alt+P')
  globalShortcutsEnabled: boolean;   // enable global action hotkeys
  actionHotkeys: Partial<Record<HotkeyActionId, string>>;
  disabledActions: HotkeyActionId[]; // fine-grained per-action reaction mute (includes 'move' -> moveOff)
  middleMenuEnabled: boolean;        // 1000ms middle-mouse-button native quick menu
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
    | 'volume'
    | 'cursor_hint'
    | 'surface'
    | 'app_stage'
    | 'main_window'
    | 'drag_payload'
    | 'metrics'
    | 'elevated_window'
    | 'bounds';
  x: number;
  y: number;
  delta?: number;
  deltaX?: number;
  busy?: boolean;
  volume?: number;
  muted?: boolean;
  cursorHint?: CursorHintValue;
  surfaceCovered?: boolean;
  inAppStage?: boolean;
  mainWindowActive?: boolean;
  dragPayload?: boolean;
  monitorRect?: [number, number, number, number];
  taskbarInsets?: [number, number, number, number];
  elevated?: boolean;
  overlayBounds?: [number, number, number, number, number];
}

export const DEFAULT_PET_CONFIG: PetConfig = {
  species: 'black-cat',
  soundEnabled: true,
  volume: 0.72,
  scale: 1.0,
  opacity: 1.0,
  followSpeed: 1.0,
  pointerGap: 0,
  idleSleepSec: 5.0,
  overlayEnabled: true,
  paused: false,
  hideSystemCursor: false,
  pointerStyle: 'system',
  dotDiameter: 6,
  pointerFeedback: true,
  hidePointerOnIdle: true,
  keepControlsClear: true,
  lowPowerMode: false,
  dragYarn: true,
  idleGrooming: true,
  speechlessReaction: true,
  showHotspotDot: true,
  reactClicks: true,
  reactScroll: true,
  reactBusyCursor: true,
  reactSystemVolume: true,
  launchAtStartup: false,
  customColors: {
    enabled: false,
    primary: '#ee8e35',
    secondary: '#c55f14',
    eye: '#eab73c',
    accent: '#a32a38',
  },
  hideOnScreenshot: false,
  panelCursorComposite: true,
  renderLook: 'lit',
  outlineWidth: 3.1,
  stripesEnabled: null,
  stripeColor: null,
  pointerColor: null,
  pointerScale: 1.0,
  keepOnTextCursor: false,
  pounceCatchup: true,
  toggleHotkey: 'Ctrl+Alt+P',
  globalShortcutsEnabled: true,
  actionHotkeys: {},
  disabledActions: [],
  middleMenuEnabled: true,
};
