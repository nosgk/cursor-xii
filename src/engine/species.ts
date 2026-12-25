import type { CustomColors, SpeciesId } from './types';

export type EarType = 'pointed' | 'floppy' | 'folded' | 'round' | 'bunny';
export type TailType = 'cat' | 'dog' | 'curled' | 'stub' | 'cotton';
export type PatternType = 'solid-black' | 'tabby' | 'dog-cream' | 'pug-mask' | 'dachshund-tan' | 'hamster-belly' | 'rabbit-soft';

export interface SpeciesProfile {
  id: SpeciesId;
  name: string;
  shortName: string;
  speechWord: string;
  // Palette
  coat: string;
  coatShade: string;
  coatLight: string;
  stripeColor: string;
  innerEar: string;
  noseColor: string;
  bellyColor: string;
  muzzleColor: string;
  // Eye style
  eyeOuter: string;
  eyeInner: string;
  eyeRingOnly: boolean; // true for black cat golden ring eyes
  eyeHighlight: boolean;
  showNose: boolean;
  // Anatomy ratios
  spineScale: number;
  bodyRadius: number;
  headRadius: number;
  legScale: number;
  earType: EarType;
  earLength: number;
  earSpread: number;
  tailType: TailType;
  tailLength: number;
  tailThickness: number;
  muzzleLength: number;
  cheekPuff: number;
  pattern: PatternType;
  // Voice timbre
  voiceKind: 'cat' | 'dog' | 'pug' | 'hamster' | 'rabbit';
  voicePitch: number;
}

export const SPECIES_ORDER: SpeciesId[] = [
  'black-cat',
  'orange-cat',
  'brown-dog',
  'pug',
  'dachshund',
  'hamster',
  'rabbit',
];

export const SPECIES_PROFILES: Record<SpeciesId, SpeciesProfile> = {
  'black-cat': {
    id: 'black-cat',
    name: 'Black cat',
    shortName: 'Black cat',
    speechWord: 'MEOW!',
    coat: '#0a0a0b',
    coatShade: '#060607',
    coatLight: '#2c2c30',
    stripeColor: '#2d2d31',
    innerEar: '#1b1b1f',
    noseColor: '#2c2c30',
    bellyColor: '#0a0a0b',
    muzzleColor: '#0a0a0b',
    eyeOuter: '#e9b53a',
    eyeInner: '#080808',
    eyeRingOnly: true,
    eyeHighlight: false,
    showNose: false,
    spineScale: 1.0,
    bodyRadius: 1.0,
    headRadius: 1.0,
    legScale: 1.0,
    earType: 'pointed',
    earLength: 1.0,
    earSpread: 1.0,
    tailType: 'cat',
    tailLength: 1.0,
    tailThickness: 1.0,
    muzzleLength: 0.0,
    cheekPuff: 0.0,
    pattern: 'solid-black',
    voiceKind: 'cat',
    voicePitch: 1.0,
  },
  'orange-cat': {
    id: 'orange-cat',
    name: 'Orange striped cat',
    shortName: 'Orange cat',
    speechWord: 'MEOW!',
    coat: '#e8832a',
    coatShade: '#d9731f',
    coatLight: '#f39e4f',
    stripeColor: '#be5716',
    innerEar: '#cf641a',
    noseColor: '#a84710',
    bellyColor: '#f3a75d',
    muzzleColor: '#f09545',
    eyeOuter: '#ffffff',
    eyeInner: '#11100f',
    eyeRingOnly: false,
    eyeHighlight: false,
    showNose: false,
    spineScale: 1.0,
    bodyRadius: 1.0,
    headRadius: 1.0,
    legScale: 1.0,
    earType: 'pointed',
    earLength: 1.0,
    earSpread: 1.0,
    tailType: 'cat',
    tailLength: 1.0,
    tailThickness: 1.0,
    muzzleLength: 0.0,
    cheekPuff: 0.0,
    pattern: 'tabby',
    voiceKind: 'cat',
    voicePitch: 1.12,
  },
  'brown-dog': {
    id: 'brown-dog',
    name: 'Brown dog',
    shortName: 'Brown dog',
    speechWord: 'WOOF!',
    coat: '#b88d6b',
    coatShade: '#9a7050',
    coatLight: '#d3ad8d',
    stripeColor: '#8d6243',
    innerEar: '#8e6246',
    noseColor: '#2d201a',
    bellyColor: '#e4cfb9',
    muzzleColor: '#e6d3be',
    eyeOuter: '#ffffff',
    eyeInner: '#1b1411',
    eyeRingOnly: false,
    eyeHighlight: true,
    showNose: true,
    spineScale: 1.08,
    bodyRadius: 1.05,
    headRadius: 1.02,
    legScale: 1.02,
    earType: 'floppy',
    earLength: 1.05,
    earSpread: 1.15,
    tailType: 'dog',
    tailLength: 0.85,
    tailThickness: 1.15,
    muzzleLength: 0.14,
    cheekPuff: 0.04,
    pattern: 'dog-cream',
    voiceKind: 'dog',
    voicePitch: 0.94,
  },
  pug: {
    id: 'pug',
    name: 'Pug',
    shortName: 'Pug',
    speechWord: 'YIP!',
    coat: '#ddd0ba',
    coatShade: '#c3b39a',
    coatLight: '#ece2d0',
    stripeColor: '#413834',
    innerEar: '#2f2825',
    noseColor: '#1f1a18',
    bellyColor: '#ebe2d2',
    muzzleColor: '#3b332f',
    eyeOuter: '#ffffff',
    eyeInner: '#161311',
    eyeRingOnly: false,
    eyeHighlight: true,
    showNose: true,
    spineScale: 0.88,
    bodyRadius: 1.14,
    headRadius: 1.08,
    legScale: 0.86,
    earType: 'folded',
    earLength: 0.72,
    earSpread: 1.16,
    tailType: 'curled',
    tailLength: 0.62,
    tailThickness: 1.05,
    muzzleLength: 0.06,
    cheekPuff: 0.12,
    pattern: 'pug-mask',
    voiceKind: 'pug',
    voicePitch: 1.25,
  },
  dachshund: {
    id: 'dachshund',
    name: 'Dachshund',
    shortName: 'Dachshund',
    speechWord: 'ARF!',
    coat: '#634d42',
    coatShade: '#4b382f',
    coatLight: '#7b6154',
    stripeColor: '#48352c',
    innerEar: '#4d3a31',
    noseColor: '#1d1512',
    bellyColor: '#cf9358',
    muzzleColor: '#cf9358',
    eyeOuter: '#ffffff',
    eyeInner: '#171210',
    eyeRingOnly: false,
    eyeHighlight: true,
    showNose: true,
    spineScale: 1.46,
    bodyRadius: 0.9,
    headRadius: 0.92,
    legScale: 0.62,
    earType: 'floppy',
    earLength: 1.24,
    earSpread: 1.08,
    tailType: 'dog',
    tailLength: 0.86,
    tailThickness: 0.85,
    muzzleLength: 0.18,
    cheekPuff: 0.0,
    pattern: 'dachshund-tan',
    voiceKind: 'dog',
    voicePitch: 1.18,
  },
  hamster: {
    id: 'hamster',
    name: 'Golden hamster',
    shortName: 'Hamster',
    speechWord: 'SQUEAK!',
    coat: '#e8c186',
    coatShade: '#d2a566',
    coatLight: '#f4d9ad',
    stripeColor: '#c99857',
    innerEar: '#e9a79d',
    noseColor: '#d97f7c',
    bellyColor: '#fbf5ea',
    muzzleColor: '#fbf4e7',
    eyeOuter: '#ffffff',
    eyeInner: '#1a1410',
    eyeRingOnly: false,
    eyeHighlight: true,
    showNose: true,
    spineScale: 0.78,
    bodyRadius: 1.28,
    headRadius: 1.08,
    legScale: 0.54,
    earType: 'round',
    earLength: 0.52,
    earSpread: 1.15,
    tailType: 'stub',
    tailLength: 0.18,
    tailThickness: 1.15,
    muzzleLength: 0.04,
    cheekPuff: 0.24,
    pattern: 'hamster-belly',
    voiceKind: 'hamster',
    voicePitch: 1.55,
  },
  rabbit: {
    id: 'rabbit',
    name: 'Grey rabbit',
    shortName: 'Rabbit',
    speechWord: 'BOOP!',
    coat: '#aeb3ba',
    coatShade: '#9197a0',
    coatLight: '#c8ccd2',
    stripeColor: '#848b95',
    innerEar: '#e6b8bc',
    noseColor: '#d4868e',
    bellyColor: '#eceef1',
    muzzleColor: '#e9ecef',
    eyeOuter: '#ffffff',
    eyeInner: '#1a181c',
    eyeRingOnly: false,
    eyeHighlight: true,
    showNose: true,
    spineScale: 0.9,
    bodyRadius: 1.12,
    headRadius: 1.0,
    legScale: 0.86,
    earType: 'bunny',
    earLength: 1.88,
    earSpread: 0.88,
    tailType: 'cotton',
    tailLength: 0.24,
    tailThickness: 2.1,
    muzzleLength: 0.06,
    cheekPuff: 0.12,
    pattern: 'rabbit-soft',
    voiceKind: 'rabbit',
    voicePitch: 1.35,
  },
};

function darkenHex(hex: string, factor: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const r = Math.max(0, Math.min(255, Math.round(((n >> 16) & 255) * factor)));
  const g = Math.max(0, Math.min(255, Math.round(((n >> 8) & 255) * factor)));
  const b = Math.max(0, Math.min(255, Math.round((n & 255) * factor)));
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

function lightenHex(hex: string, amount: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const r = Math.min(255, Math.round(((n >> 16) & 255) + (255 - ((n >> 16) & 255)) * amount));
  const g = Math.min(255, Math.round(((n >> 8) & 255) + (255 - ((n >> 8) & 255)) * amount));
  const b = Math.min(255, Math.round((n & 255) + (255 - (n & 255)) * amount));
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

export function resolveSpecies(id: SpeciesId, custom?: CustomColors): SpeciesProfile {
  const base = SPECIES_PROFILES[id];
  if (!custom || !custom.enabled) return base;
  return {
    ...base,
    coat: custom.primary,
    coatShade: darkenHex(custom.primary, 0.82),
    coatLight: lightenHex(custom.primary, 0.24),
    stripeColor: custom.secondary,
    innerEar: custom.accent,
    eyeOuter: base.eyeRingOnly ? custom.eye : '#ffffff',
    eyeInner: base.eyeRingOnly ? '#080808' : custom.eye,
  };
}
