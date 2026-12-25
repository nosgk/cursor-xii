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
import { YarnBall } from '../engine/yarn';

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

    // Stay still to progress through sit -> lieDown -> sleep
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

    // Moving pointer wakes the cat
    ctrl.pointerMove(760, 260, t + 16);
    const wakeFrame = ctrl.update(0.016, t + 16);
    expect(wakeFrame.state).not.toBe('sleep');
  });

  it('handles clicks, scroll roll, loading lock, meow loudness, grab/drop yarn grip, and shakes', () => {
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

    // Left paw strike
    ctrl.press('left', 300, 300, t);
    for (let i = 0; i < 30; i++) {
      t += 16;
      ctrl.update(0.016, t);
    }
    expect(hits).toContain('left');

    // Loading lock stays active while still
    ctrl.setLoading(true);
    let loadFrame = ctrl.update(0.02, (t += 20));
    for (let i = 0; i < 20; i++) {
      t += 20;
      loadFrame = ctrl.update(0.02, t);
    }
    expect(loadFrame.state).toBe('loading');
    expect(controllerStateToAction(loadFrame.state)).toBe('load');
    ctrl.setLoading(false);

    // Volume meow loudness
    ctrl.meow(0.85);
    const meowFrame = ctrl.update(0.02, (t += 20));
    expect(meows[0]).toBeCloseTo(0.85, 2);
    expect(meowFrame.state).toBe('meow');

    // Let meow finish (~1.1s) before checking scroll roll state
    for (let i = 0; i < 65; i++) {
      t += 20;
      ctrl.update(0.02, t);
    }

    // Scroll roll
    ctrl.scroll(0, 420, (t += 16));
    const rollFrame = ctrl.update(0.02, (t += 20));
    expect(rollFrame.state).toBe('roll');

    // Grab / Drop + YarnBall grip follow
    const yarn = new YarnBall(300, 300);
    ctrl.grab({ height: 22, dy: 16 });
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
      yarn.followGrip(gripFrame.grip.x, gripFrame.grip.y - 16, 0.8, 1280, 720);
      expect(yarn.x).not.toBe(oldX);
    }
    ctrl.drop();

    // Hard shake triggers spinFall
    ctrl.trigger('spinFall');
    const spinFrame = ctrl.update(0.02, (t += 20));
    expect(spinFrame.state).toBe('spinFall');
    expect(controllerStateToAction(spinFrame.state)).toBe('hard');
  });
});
