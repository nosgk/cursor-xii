import { describe, expect, it } from 'vitest';
import {
  CatClips,
  CatController,
  CatPose,
  CatRig,
  COAT_ORDER,
  SHEET_CLIPS,
  controllerStateToAction,
  normalizeSpeciesId,
  resolveCoatKey,
} from '../engine/catRuntime';
import { RippleSystem } from '../engine/ripples';
import { YarnBall } from '../engine/yarn';
import { PetAudio, SOUND_CLIPS, SOUND_LOOPS } from '../engine/audio';

describe('CatPose, CatRig & CatClips runtime integration', () => {
  it('loads all 16 clips with finite 3D solved skeletons across all 7 coats', () => {
    expect(SHEET_CLIPS).toHaveLength(16);
    for (const species of COAT_ORDER) {
      const coatKey = resolveCoatKey(species);
      expect(CatRig.COATS[coatKey]).toBeDefined();
    }

    for (const clip of SHEET_CLIPS) {
      const def = CatClips.clips[clip.name];
      expect(def).toBeDefined();
      for (const phase of [0, 0.25, 0.5, 0.75, 0.99]) {
        const pose = def.pose(phase, Math.PI / 4);
        const sk = CatRig.solve(pose);
        expect(sk.tail.length).toBeGreaterThanOrEqual(12);
        const joints = [
          sk.pelvis,
          sk.spine,
          sk.chest,
          sk.neck,
          sk.head,
          sk.earL.base,
          sk.earL.tip,
          sk.earR.base,
          sk.earR.tip,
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
  });

  it('resolves custom coat palette and normalizes legacy species IDs cleanly', () => {
    expect(normalizeSpeciesId('brown-dog')).toBe('mocha-cat');
    expect(normalizeSpeciesId('black')).toBe('black-cat');
    expect(normalizeSpeciesId('orange-cat')).toBe('orange-cat');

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

  it('bundles all 14 cat MP3 samples and loop timings cleanly in PetAudio', () => {
    expect(Object.keys(SOUND_CLIPS)).toHaveLength(14);
    for (const [k, b64] of Object.entries(SOUND_CLIPS)) {
      expect(b64.length, `clip ${k} should be non-empty base64`).toBeGreaterThan(1000);
    }
    expect(SOUND_LOOPS.roll).toEqual([0.1, 0.46]);
    expect(SOUND_LOOPS.purr[0]).toBeCloseTo(0.1, 3);
    expect(SOUND_LOOPS.sleep[0]).toBeCloseTo(0.1, 3);

    const audio = new PetAudio();
    audio.setEnabled(true);
    audio.paw('left');
    audio.paw('both');
    audio.meow(1, 'black');
    audio.meow(0, 'orange');
    audio.onStateChange('stretch', 'idle');
    audio.onStateChange('idle', 'stretch');
    audio.onStateChange('spinFall', 'idle');
    audio.onStateChange('sleep', 'lieDown');
    audio.frame('purr360', 'orange');
    audio.frame('roll', 'black');
    audio.frame('sleep', 'black');
    audio.swapCoat();
    audio.setEnabled(false);
    expect(audio.isEnabled).toBe(false);
  });
});
