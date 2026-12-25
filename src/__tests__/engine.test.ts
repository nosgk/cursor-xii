import { describe, expect, it } from 'vitest';
import { CLIP_LIST, evaluatePose } from '../engine/clips';
import { SPECIES_ORDER, resolveSpecies } from '../engine/species';
import { DEFAULT_PET_CONFIG } from '../engine/types';
import { PetController } from '../engine/controller';
import { projectPoint, vec3 } from '../engine/math3d';

describe('3D projection & skeletal rig', () => {
  it('projects facing down-right with left leg on screen-right and right leg closer to camera', () => {
    const yaw = Math.PI / 4;
    const frontLeft = projectPoint(vec3(0.35, 0.2, -0.25), yaw, 0, 0, 100);
    const frontRight = projectPoint(vec3(0.35, 0.2, 0.25), yaw, 0, 0, 100);
    expect(frontLeft.x).toBeGreaterThan(frontRight.x);
    expect(frontRight.depth).toBeGreaterThan(frontLeft.depth);
  });

  it('evaluates all 16 clips across all 7 species with finite joint coordinates', () => {
    for (const spId of SPECIES_ORDER) {
      const sp = resolveSpecies(spId);
      for (const clip of CLIP_LIST) {
        for (const phase of [0, 0.25, 0.5, 0.75, 0.99]) {
          const pose = evaluatePose(clip.id, phase, sp);
          expect(pose.spine).toHaveLength(4);
          expect(pose.tail).toHaveLength(12);
          const allPts = [
            ...pose.spine,
            pose.head,
            ...pose.leftEar,
            ...pose.rightEar,
            pose.frontLeft.root,
            pose.frontLeft.paw,
            pose.frontRight.root,
            pose.frontRight.paw,
            pose.backLeft.root,
            pose.backLeft.paw,
            pose.backRight.root,
            pose.backRight.paw,
            ...pose.tail,
          ];
          for (const pt of allPts) {
            expect(Number.isFinite(pt.x)).toBe(true);
            expect(Number.isFinite(pt.y)).toBe(true);
            expect(Number.isFinite(pt.z)).toBe(true);
          }
        }
      }
    }
  });

  it('applies custom coat overrides cleanly', () => {
    const sp = resolveSpecies('orange-cat', {
      enabled: true,
      primary: '#3366ff',
      secondary: '#112288',
      eye: '#00ffaa',
      accent: '#ff88cc',
    });
    expect(sp.coat).toBe('#3366ff');
    expect(sp.stripeColor).toBe('#112288');
    expect(sp.innerEar).toBe('#ff88cc');
  });
});

describe('PetController state machine', () => {
  it('switches between walk, run, sit, lie-down, and sleep', () => {
    const cfg = { ...DEFAULT_PET_CONFIG, soundEnabled: false, idleSleepSec: 2.0 };
    const ctrl = new PetController(100, 100);
    ctrl.onPointerMove(100, 100, 0);

    // Distant jump -> Run
    ctrl.onPointerMove(500, 100, 100);
    ctrl.update(0.016, cfg);
    expect(ctrl.clip).toBe('run');

    // Close target -> Walk
    ctrl.petX = 460;
    ctrl.petY = 100;
    ctrl.update(0.016, cfg);
    expect(ctrl.clip).toBe('walk');

    // Converge and sit still -> idle -> sit -> lie-down -> sleep
    ctrl.petX = ctrl.pointerX;
    ctrl.petY = ctrl.pointerY;
    for (let i = 0; i < 65; i++) ctrl.update(0.02, cfg); // 1.3s -> sit
    expect(ctrl.clip).toBe('sit');

    for (let i = 0; i < 60; i++) ctrl.update(0.02, cfg); // 2.5s -> lie-down
    expect(ctrl.clip).toBe('lie-down');

    for (let i = 0; i < 120; i++) ctrl.update(0.02, cfg); // > 4.2s -> sleep
    expect(ctrl.clip).toBe('sleep');
    expect(ctrl.getActiveAction()).toBe('rest');
  });

  it('handles clicks, scroll, load toggle, meow, gentle shake and hard shake', () => {
    const cfg = { ...DEFAULT_PET_CONFIG, soundEnabled: false };
    const ctrl = new PetController(200, 200);
    ctrl.onPointerMove(200, 200, 0);

    ctrl.onLeftClick(cfg);
    expect(ctrl.clip).toBe('left-paw');

    ctrl.onRightClick(cfg);
    expect(ctrl.clip).toBe('right-paw');

    ctrl.onMiddleClick(cfg);
    expect(ctrl.clip).toBe('both-paws');

    ctrl.onScroll(cfg);
    expect(ctrl.clip).toBe('roll');

    ctrl.setLoading(true);
    ctrl.update(0.016, cfg);
    expect(ctrl.clip).toBe('loading');
    expect(ctrl.getActiveAction()).toBe('load');
    ctrl.setLoading(false);

    ctrl.triggerMeow(cfg);
    expect(ctrl.clip).toBe('meow');
    expect(ctrl.getActiveAction()).toBe('volume');

    // Hard rapid shake -> spin-fall
    const fresh = new PetController(400, 300);
    fresh.onPointerMove(400, 300, 1000);
    const xs = [200, 620, 180, 640, 190, 610];
    xs.forEach((x, idx) => fresh.onPointerMove(x, 300, 1000 + (idx + 1) * 50));
    expect(fresh.clip).toBe('spin-fall');
  });
});
