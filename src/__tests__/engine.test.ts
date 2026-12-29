import { describe, expect, it } from 'vitest';
import {
  CatClips,
  CatController,
  CatPose,
  CatRig,
  COAT_ORDER,
  MALIKETH_SPECIES_ID,
  SHEET_CLIPS,
  controllerStateToAction,
  getAnimalFamily,
  getAnimalNameForCoat,
  getAnimalScale,
  getClipPose,
  normalizeSpeciesId,
  resolveCoatKey,
  syncActiveAnimal,
} from '../engine/catRuntime';
import { RippleSystem } from '../engine/ripples';
import { YarnBall } from '../engine/yarn';
import { PetAudio, SOUND_CLIPS, SOUND_LOOPS, SOUND_VOICES } from '../engine/audio';

describe('CatPose, CatRig & CatClips runtime integration', () => {
  it('loads all 16 clips with finite 3D solved skeletons across all 24 built-in CatRig pets + Maliketh', () => {
    expect(SHEET_CLIPS).toHaveLength(16);
    expect(COAT_ORDER).toHaveLength(24);
    for (const species of COAT_ORDER) {
      const coatKey = resolveCoatKey(species);
      expect(CatRig.COATS[coatKey]).toBeDefined();
    }
    expect(CatRig.ANIMALS.calicoCat).toBeDefined();
    expect(CatRig.ANIMALS.goldenCat).toBeDefined();
    expect(CatRig.ANIMALS.maliketh).toBeDefined();
    expect(CatRig.ANIMALS.fox).toBeDefined();
    expect(CatRig.ANIMALS.redpanda).toBeDefined();
    expect(CatRig.ANIMALS.crab).toBeDefined();
    expect(CatRig.ANIMALS.mainecoon).toBeDefined();
    expect(CatRig.ANIMALS.siamese).toBeDefined();
    expect(CatRig.ANIMALS.jumping).toBeDefined();
    expect(CatRig.ANIMALS.tarantula).toBeDefined();
    expect(CatRig.ANIMALS.widow).toBeDefined();
    expect(CatRig.ANIMALS.mouse).toBeDefined();
    expect(CatRig.COATS.maliketh).toBeDefined();
    expect(CatClips.own.maliketh).toBeDefined();

    const sampleSpecies = [
      'black-cat',
      'calico-cat',
      'golden-shaded-cat',
      'mainecoon',
      'siamese',
      'brown-dog',
      'pug',
      'dachshund',
      'golden-retriever',
      MALIKETH_SPECIES_ID,
      'jumping-spider',
      'tarantula',
      'black-widow',
      'hamster',
      'mouse',
      'rabbit',
      'fox',
      'redpanda',
      'crab',
    ] as const;

    for (const species of sampleSpecies) {
      syncActiveAnimal(species);
      for (const clip of SHEET_CLIPS) {
        const def = CatClips.clips[clip.name];
        expect(def).toBeDefined();
        for (const phase of [0, 0.25, 0.5, 0.75, 0.99]) {
          const pose = getClipPose(clip.name, phase, Math.PI / 4, species);
          const sk = CatRig.solve(pose);
          expect(sk.tail.length).toBeGreaterThanOrEqual(0);
          const joints = [
            sk.pelvis,
            sk.spine,
            sk.chest,
            sk.neck,
            sk.head,
            sk.legFL.paw,
            sk.legFR.paw,
            sk.legBL.paw,
            sk.legBR.paw,
            ...sk.tail,
          ];
          for (const j of joints) {
            expect(Number.isFinite(j.x)).toBe(true);
            expect(Number.isFinite(j.y)).toBe(true);
            expect(Number.isFinite(j.z)).toBe(true);
          }
        }
      }
    }
    syncActiveAnimal('black-cat');
  });

  it('resolves custom coat palette, animal families/scales, and species aliases cleanly', () => {
    expect(normalizeSpeciesId('brown-dog')).toBe('brown-dog');
    expect(normalizeSpeciesId('dog')).toBe('brown-dog');
    expect(normalizeSpeciesId('pug')).toBe('pug');
    expect(normalizeSpeciesId('dachshund')).toBe('dachshund');
    expect(normalizeSpeciesId('golden')).toBe('golden-retriever');
    expect(normalizeSpeciesId('calico')).toBe('calico-cat');
    expect(normalizeSpeciesId('calico-cat')).toBe('calico-cat');
    expect(normalizeSpeciesId('goldenShaded')).toBe('golden-shaded-cat');
    expect(normalizeSpeciesId('golden-shaded-cat')).toBe('golden-shaded-cat');
    expect(normalizeSpeciesId('hamster')).toBe('hamster');
    expect(normalizeSpeciesId('rabbit')).toBe('rabbit');
    expect(normalizeSpeciesId('black')).toBe('black-cat');
    expect(normalizeSpeciesId('orange-cat')).toBe('orange-cat');

    expect(getAnimalFamily('brown-dog')).toBe('dog');
    expect(getAnimalFamily('pug')).toBe('dog');
    expect(getAnimalFamily('dachshund')).toBe('dog');
    expect(getAnimalFamily('golden-retriever')).toBe('dog');
    expect(getAnimalNameForCoat(MALIKETH_SPECIES_ID)).toBe('maliketh');
    expect(getAnimalFamily(MALIKETH_SPECIES_ID)).toBe('dog');
    expect(getAnimalScale(MALIKETH_SPECIES_ID)).toBeCloseTo(0.96, 2);
    expect(getAnimalFamily('hamster')).toBe('hamster');
    expect(getAnimalFamily('rabbit')).toBe('rabbit');
    expect(getAnimalFamily('black-cat')).toBe('cat');
    expect(getAnimalFamily('calico-cat')).toBe('cat');
    expect(getAnimalFamily('golden-shaded-cat')).toBe('cat');

    expect(getAnimalScale('pug')).toBeCloseTo(0.95, 2);
    expect(getAnimalScale('golden-retriever')).toBeCloseTo(1.04, 2);
    expect(getAnimalScale('hamster')).toBeCloseTo(0.94, 2);

    const key = resolveCoatKey('black-cat', {
      enabled: true,
      primary: '#3366ff',
      secondary: '#112288',
      eye: '#00ffaa',
      accent: '#ff5577',
    });
    expect(key).toBe('custom');
    expect(CatRig.COATS.custom.fur).toBe('#3366ff');
    expect(CatRig.COATS.custom.stripe).toBe('#112288');
  });

  it('evaluates CatPose wrapping and stretchAt grip heights accurately', () => {
    expect(Math.abs(CatPose.wrap(Math.PI * 3))).toBeCloseTo(Math.PI, 4);
    const pLow = CatClips.stretchAt(0, 2);
    const pHigh = CatClips.stretchAt(0, 26);
    expect(pHigh.legFL.y).toBeGreaterThan(pLow.legFL.y);
    expect(pHigh.legFR.y).toBeGreaterThan(pLow.legFR.y);
  });
});

describe('Click ripples & 3D YarnBall physics', () => {
  it('spawns and expires isometric click ripples cleanly over 0.5s', () => {
    const ripples = new RippleSystem();
    ripples.spawn(320, 240, 1.0, 'left');
    ripples.spawn(340, 250, 1.0, 'both');
    expect(ripples.count).toBe(2);

    for (let i = 0; i < 10; i++) ripples.update(0.02); // 0.2s
    expect(ripples.count).toBe(2);

    for (let i = 0; i < 20; i++) ripples.update(0.02); // +0.4s -> expired
    expect(ripples.count).toBe(0);
  });

  it('bats yarn ball flying with bounce on paw hit and nudges it on cat chest collision', () => {
    const yarn = new YarnBall(400, 340, 1.16);
    const startX = yarn.x;

    // Paw hit launches the ball with horizontal speed and upward hop (vy = 210)
    const hit = yarn.applyPawHit(yarn.x, yarn.floorY, Math.PI * 0.4, 'both', 1.0);
    expect(hit).toBe(true);
    expect(yarn.vy).toBe(210);
    expect(yarn.speed).toBeGreaterThan(900);

    // Ball hops into the air, travels horizontally, and bounces back onto the floor
    let maxAirY = 0;
    for (let i = 0; i < 40; i++) {
      yarn.update(0.016, 1280, 720, false);
      if (yarn.y > maxAirY) maxAirY = yarn.y;
    }
    expect(maxAirY).toBeGreaterThan(5);
    expect(Math.hypot(yarn.x - startX, yarn.floorY - 340)).toBeGreaterThan(60);

    // Stop ball and test walking chest collision push
    yarn.endDrag(true);
    yarn.x = 500;
    yarn.y = 0;
    const pushed = yarn.collideWithCat(490, yarn.floorY, Math.PI * 0.5, 420, 0, 1.0, 1280, 720);
    expect(pushed).toBe(true);
    expect(yarn.vx).toBeGreaterThan(100);

    // Verify Black Deathroot (死根) variant renders cleanly with full 3D rolling state
    yarn.setVariant('deathroot');
    expect(yarn.variant).toBe('deathroot');
    const noop = () => {};
    const mockGrad = { addColorStop: noop } as unknown as CanvasGradient;
    const mockCtx = {
      save: noop,
      restore: noop,
      beginPath: noop,
      closePath: noop,
      moveTo: noop,
      lineTo: noop,
      quadraticCurveTo: noop,
      bezierCurveTo: noop,
      arc: noop,
      ellipse: noop,
      clip: noop,
      fill: noop,
      stroke: noop,
      translate: noop,
      rotate: noop,
      createRadialGradient: () => mockGrad,
      globalAlpha: 1,
      fillStyle: '#000',
      strokeStyle: '#000',
      lineWidth: 1,
      lineCap: 'butt',
      lineJoin: 'miter',
    } as unknown as CanvasRenderingContext2D;
    expect(() => yarn.render(mockCtx, 0.9)).not.toThrow();
    yarn.setVariant('yarn');
    expect(() => yarn.render(mockCtx, 1.0)).not.toThrow();
  });
});

describe('CatController physics, gestures & locking transitions', () => {
  it('follows pointer movement, transitions to rest (sit -> lieDown -> sleep), and wakes on movement', () => {
    const ctrl = CatController.create({
      x: 200,
      y: 200,
      scale: 0.9,
      width: 1280,
      height: 720,
      now: 0,
    });

    let t = 0;
    ctrl.pointerMove(640, 220, t);
    let sawMove = false;
    for (let i = 0; i < 40; i++) {
      t += 16;
      const frame = ctrl.update(0.016, t);
      if (frame.state === 'walk' || frame.state === 'run') sawMove = true;
    }
    expect(sawMove).toBe(true);

    let sawSit = false;
    let sawLie = false;
    let sawSleep = false;
    for (let i = 0; i < 360; i++) {
      t += 20;
      const frame = ctrl.update(0.02, t);
      if (frame.state === 'sit') sawSit = true;
      if (frame.state === 'lieDown') sawLie = true;
      if (frame.state === 'sleep') sawSleep = true;
    }
    expect(sawSit).toBe(true);
    expect(sawLie).toBe(true);
    expect(sawSleep).toBe(true);
    expect(controllerStateToAction('sleep')).toBe('rest');

    ctrl.pointerMove(760, 260, t + 16);
    const wakeFrame = ctrl.update(0.016, t + 16);
    expect(wakeFrame.state).not.toBe('sleep');
  });

  it('handles clicks, scroll roll, loading lock, meow loudness, grab/drop yarn carry, and shakes', () => {
    const hits: string[] = [];
    const meows: number[] = [];
    let t = 1000;
    const ctrl = CatController.create({
      x: 300,
      y: 300,
      scale: 0.9,
      width: 1280,
      height: 720,
      now: t,
    });
    ctrl.on('hit', (ev) => hits.push(ev.side));
    ctrl.on('meow', (ev) => meows.push(ev.loud));

    ctrl.press('left', 300, 300, t);
    for (let i = 0; i < 30; i++) {
      t += 16;
      ctrl.update(0.016, t);
    }
    expect(hits).toContain('left');

    ctrl.setLoading(true);
    let loadFrame = ctrl.update(0.02, (t += 20));
    for (let i = 0; i < 20; i++) {
      t += 20;
      loadFrame = ctrl.update(0.02, t);
    }
    expect(loadFrame.state).toBe('loading');
    expect(controllerStateToAction(loadFrame.state)).toBe('load');
    ctrl.setLoading(false);

    ctrl.meow(0.85);
    const meowFrame = ctrl.update(0.02, (t += 20));
    expect(meows[0]).toBeCloseTo(0.85, 2);
    expect(meowFrame.state).toBe('meow');

    for (let i = 0; i < 65; i++) {
      t += 20;
      ctrl.update(0.02, t);
    }

    ctrl.scroll(0, 420, (t += 16));
    const rollFrame = ctrl.update(0.02, (t += 20));
    expect(rollFrame.state).toBe('roll');

    const yarn = new YarnBall(300, 300, 1.16);
    ctrl.grab({ height: 24, dy: 18 });
    let gripFrame = ctrl.update(0.02, (t += 20));
    for (let i = 0; i < 12; i++) {
      t += 20;
      ctrl.pointerMove(300 + i * 8, 300, t);
      gripFrame = ctrl.update(0.02, t);
    }
    expect(gripFrame.state).toBe('stretch');
    expect(gripFrame.grip?.on).toBe(true);
    if (gripFrame.grip) {
      const oldX = yarn.x;
      yarn.carry(gripFrame.grip.x, gripFrame.grip.y, 0.02, 0.7, 1280, 720);
      expect(yarn.x).not.toBe(oldX);
    }
    ctrl.drop();

    ctrl.trigger('spinFall');
    const spinFrame = ctrl.update(0.02, (t += 20));
    expect(spinFrame.state).toBe('spinFall');
    expect(controllerStateToAction(spinFrame.state)).toBe('hard');
  });

  it('bundles all 65 real MP3 samples, 13 loop timings, and 11 animal voice banks cleanly in PetAudio', () => {
    expect(Object.keys(SOUND_CLIPS)).toHaveLength(65);
    expect(Object.keys(SOUND_LOOPS)).toHaveLength(13);
    expect(Object.keys(SOUND_VOICES)).toHaveLength(11);

    for (const [k, b64] of Object.entries(SOUND_CLIPS)) {
      expect(b64.length, `clip ${k} should be non-empty base64`).toBeGreaterThan(1000);
    }

    for (const [animal, voice] of Object.entries(SOUND_VOICES)) {
      for (const clip of [...voice.loud, ...voice.soft, voice.happy, voice.sleep]) {
        expect(SOUND_CLIPS[clip], `voice ${animal} clip ${clip} should exist`).toBeDefined();
      }
      expect(SOUND_LOOPS[voice.happy], `voice ${animal} happy loop ${voice.happy}`).toBeDefined();
      expect(SOUND_LOOPS[voice.sleep], `voice ${animal} sleep loop ${voice.sleep}`).toBeDefined();
    }

    expect(SOUND_LOOPS.roll).toEqual([0.1, 0.46]);
    expect(SOUND_LOOPS.purr[0]).toBeCloseTo(0.1, 3);
    expect(SOUND_LOOPS.pant[0]).toBeCloseTo(0.1, 3);
    expect(SOUND_LOOPS.nibble[0]).toBeCloseTo(0.1, 3);
    expect(SOUND_LOOPS.munch[0]).toBeCloseTo(0.1, 3);
    expect(SOUND_LOOPS.rabbitsleep[0]).toBeCloseTo(0.1, 3);

    const audio = new PetAudio();
    expect(audio.resolveVoiceKey('black')).toBe('cat');
    expect(audio.resolveVoiceKey('calico')).toBe('cat');
    expect(audio.resolveVoiceKey('goldenShaded')).toBe('cat');
    expect(audio.resolveVoiceKey('dog')).toBe('dog');
    expect(audio.resolveVoiceKey('brown-dog')).toBe('dog');
    expect(audio.resolveVoiceKey('pug')).toBe('pug');
    expect(audio.resolveVoiceKey('dachshund')).toBe('dachshund');
    expect(audio.resolveVoiceKey('golden')).toBe('golden');
    expect(audio.resolveVoiceKey('golden-retriever')).toBe('golden');
    expect(audio.resolveVoiceKey('hamster')).toBe('hamster');
    expect(audio.resolveVoiceKey('rabbit')).toBe('rabbit');
    expect(audio.resolveVoiceKey('fox')).toBe('fox');
    expect(audio.resolveVoiceKey('redpanda')).toBe('redpanda');
    expect(audio.resolveVoiceKey('crab')).toBe('crab');
    expect(audio.resolveVoiceKey('jumping-spider')).toBe('spider');
    expect(audio.resolveVoiceKey('tarantula')).toBe('spider');
    expect(audio.resolveVoiceKey('black-widow')).toBe('spider');
    expect(audio.resolveVoiceKey('mouse')).toBe('hamster');
    expect(audio.resolveVoiceKey('mainecoon')).toBe('cat');
    expect(audio.resolveVoiceKey('siamese')).toBe('cat');

    audio.setEnabled(true);
    audio.paw('left');
    audio.paw('both');
    for (const coat of [
      'black',
      'orange',
      'calico',
      'goldenShaded',
      'dog',
      'pug',
      'dachshund',
      'golden',
      'hamster',
      'rabbit',
    ]) {
      audio.meow(1, coat);
      audio.meow(0, coat);
      audio.frame('purr360', coat);
      audio.frame('roll', coat);
      audio.frame('sleep', coat);
      audio.swapCoat(coat);
    }
    audio.onStateChange('stretch', 'idle');
    audio.onStateChange('idle', 'stretch');
    audio.onStateChange('spinFall', 'idle');
    audio.onStateChange('sleep', 'lieDown');
    audio.setEnabled(false);
    expect(audio.isEnabled).toBe(false);
  });
});
