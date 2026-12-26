export type BuiltInSpeciesId =
  | 'black-cat'
  | 'orange-cat'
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
  followSpeed: number;       // 0.5..2.0 (2.0 = instant follow)
  pointerGap: number;        // 0..60 px cursor clearance in desktop overlay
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
  pointerGap: 0,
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
    primary: '#ee8e35',
    secondary: '#c55f14',
    eye: '#eab73c',
    accent: '#a32a38',
  },
};
