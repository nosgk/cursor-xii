import { describe, expect, it } from 'vitest';
import {
  CatClips,
  CatController,
  CatRig,
  getActiveCoatKey,
  getAllSpeciesOrder,
  syncActiveAnimal,
} from '../engine/catRuntime';
import {
  DEEP_SLEEP_THRESHOLD_SEC,
  ENTRANCE_GREET_SEC,
  ENTRANCE_RUN_SEC,
  IdlePlayController,
  PettingVariantController,
  PoseTransitionSmoother,
  SleepVariantController,
  SwitchEntranceController,
  evalEntranceGreetPose,
  evalPettingVariantPose,
  evalSleepVariantPose,
  sampleZigZagEntrancePath,
  type PettingVariantId,
  type SleepVariantId,
} from '../engine/petBehaviors';
import { OverlayChoreography } from '../engine/overlayChoreography';
import { DEFAULT_PET_CONFIG } from '../engine/types';
import { t } from '../i18n';

function makeSeededRng(values: number[]): () => number {
  let i = 0;
  return () => {
    const v = values[i % values.length];
    i += 1;
    return v;
  };
}

function assertFiniteSkeleton(pose: ReturnType<typeof CatClips.clips.idle.pose>): void {
  const sk = CatRig.solve(pose);
  for (const pt of [
    sk.pelvis,
    sk.chest,
    sk.head,
    sk.legFL.foot,
    sk.legFR.foot,
    sk.legBL.foot,
    sk.legBR.foot,
  ]) {
    expect(Number.isFinite(pt.x)).toBe(true);
    expect(Number.isFinite(pt.y)).toBe(true);
    expect(Number.isFinite(pt.z)).toBe(true);
  }
}

describe('Sleep variants, deep-sleep ZZZ gating & in-place wake-up', () => {
  it('evaluates all 4 sleep variants cleanly with finite 3D skeletons across all 25 built-in pets', () => {
    const variants: SleepVariantId[] = ['classic', 'curledBall', 'bellyUp', 'sprawl'];
    const baseSleep = CatClips.clips.sleep.pose(0.25);

    for (const sp of getAllSpeciesOrder()) {
      syncActiveAnimal(sp, DEFAULT_PET_CONFIG.customColors);
      for (const variant of variants) {
        const pose = evalSleepVariantPose(baseSleep, variant, 7.2, 1.0, sp, 1);
        assertFiniteSkeleton(pose);
        expect(pose.eyes.open).toBe(0);
        expect(pose.fx.zzz).toBe(1);
      }
    }

    // Dog curledBall specifically curls head close to hind paws
    syncActiveAnimal('golden', DEFAULT_PET_CONFIG.customColors);
    const curledDog = evalSleepVariantPose(baseSleep, 'curledBall', 3.0, 0, 'golden', 1);
    const headToHindDist = Math.hypot(
      curledDog.head.x - curledDog.legBL.x,
      curledDog.head.z - curledDog.legBL.z
    );
    expect(headToHindDist).toBeLessThan(12);
    expect(Math.abs(curledDog.head.yaw)).toBeGreaterThan(1.5);

    // Belly-up supine sleep rolls onto back with positive pivotY
    const bellyDog = evalSleepVariantPose(baseSleep, 'bellyUp', 3.0, 0, 'golden', 1);
    expect(Math.abs(bellyDog.root.roll)).toBeGreaterThan(2.4);
    expect(bellyDog.root.pivotY).toBeGreaterThan(10);
  });

  it('suppresses ZZZ during lieDown and light sleep, and only shows ZZZ after deep sleep threshold', () => {
    const sleepCtrl = new SleepVariantController(makeSeededRng([0.1, 0.3, 0.6]));
    const lieBase = CatClips.clips.lieDown.pose(0.8);
    const sleepBase = CatClips.clips.sleep.pose(0.2);
    const wakeBase = CatClips.clips.wake.pose(0.2);

    // During lieDown: fx.zzz must stay 0
    for (let i = 0; i < 40; i++) {
      const res = sleepCtrl.update('lieDown', lieBase, 0.05, 'golden', false);
      expect(res.pose.fx.zzz).toBe(0);
      expect(res.isDeepSleeping).toBe(false);
    }

    // During light sleep (< DEEP_SLEEP_THRESHOLD_SEC): fx.zzz must stay 0
    const lightSteps = Math.floor((DEEP_SLEEP_THRESHOLD_SEC - 0.5) / 0.1);
    for (let i = 0; i < lightSteps; i++) {
      const res = sleepCtrl.update('sleep', sleepBase, 0.1, 'golden', false);
      expect(res.pose.fx.zzz).toBe(0);
      expect(res.isDeepSleeping).toBe(false);
    }

    // Waking from light sleep must NOT flash ZZZ!
    const wakeLight = sleepCtrl.update('wake', wakeBase, 0.05, 'golden', false);
    expect(wakeLight.pose.fx.zzz).toBe(0);

    // Sleep continuously past DEEP_SLEEP_THRESHOLD_SEC + ramp -> ZZZ ramps to 1!
    sleepCtrl.reset();
    let lastDeep = sleepCtrl.update('sleep', sleepBase, 0.1, 'black-cat', false);
    for (let i = 0; i < 90; i++) {
      lastDeep = sleepCtrl.update('sleep', sleepBase, 0.1, 'black-cat', false);
    }
    expect(lastDeep.isDeepSleeping).toBe(true);
    expect(lastDeep.pose.fx.zzz).toBeGreaterThan(0.95);
  });

  it('wakes up in place in CatController without sliding toward a fast-moving mouse until standing', () => {
    syncActiveAnimal('golden', DEFAULT_PET_CONFIG.customColors);
    const ctrl = CatController.create({ x: 300, y: 300, scale: 1 });
    let t = 0;
    ctrl.pointerMove(300, 300, t);

    // Let pet fall asleep naturally
    let frame = ctrl.update(0.016, t);
    for (let i = 0; i < 450 && frame.state !== 'sleep'; i++) {
      t += 16;
      frame = ctrl.update(0.016, t);
    }
    expect(frame.state).toBe('sleep');
    const sleepX = frame.x;
    const sleepY = frame.y;

    // Move mouse far away -> pet must enter 'wake' and stay IN PLACE while waking up!
    t += 16;
    ctrl.pointerMove(720, 300, t);
    let wakeFrames = 0;
    let maxDriftDuringWake = 0;
    for (let i = 0; i < 60; i++) {
      t += 16;
      frame = ctrl.update(0.016, t);
      if (frame.state === 'wake') {
        wakeFrames += 1;
        const drift = Math.hypot(frame.x - sleepX, frame.y - sleepY);
        maxDriftDuringWake = Math.max(maxDriftDuringWake, drift);
      } else if (wakeFrames > 0) {
        break;
      }
    }
    expect(wakeFrames).toBeGreaterThanOrEqual(5);
    expect(maxDriftDuringWake).toBeLessThan(1.0);

    // After waking finishes, pet moves toward the cursor
    for (let i = 0; i < 20; i++) {
      t += 16;
      frame = ctrl.update(0.016, t);
    }
    expect(frame.x).toBeGreaterThan(sleepX + 40);
  });

  it('wakes up in place in OverlayChoreography and gates external sleepMarks on deep sleep', () => {
    const choreo = new OverlayChoreography();
    let now = 10000;
    let res = choreo.paint(null, {
      screenX: 500,
      screenY: 400,
      reset: true,
      species: 'golden',
      coatKey: getActiveCoatKey({ ...DEFAULT_PET_CONFIG, species: 'golden' }),
      scale: 0.9,
      distance: 0,
      drag: false,
      nowMs: now,
      useExternalSleepMarks: true,
      sleepVariants: true,
      idlePlay: false,
    });

    // Advance until sleeping
    for (let i = 0; i < 450 && !res.sleeping; i++) {
      now += 16;
      res = choreo.paint(null, {
        screenX: 500,
        screenY: 400,
        species: 'golden',
        coatKey: 'golden',
        scale: 0.9,
        distance: 0,
        drag: false,
        nowMs: now,
        useExternalSleepMarks: true,
        sleepVariants: true,
        idlePlay: false,
      });
    }
    expect(res.sleeping).toBe(true);
    // Light sleep: external ZZZ marks must NOT be visible yet!
    expect(res.deepSleeping).toBe(false);
    expect(res.sleepMarks.visible).toBe(false);

    // Sleep for 8s more -> enters deep sleep & shows external ZZZ marks!
    for (let i = 0; i < 75; i++) {
      now += 120;
      res = choreo.paint(null, {
        screenX: 500,
        screenY: 400,
        species: 'golden',
        coatKey: 'golden',
        scale: 0.9,
        distance: 0,
        drag: false,
        nowMs: now,
        useExternalSleepMarks: true,
        sleepVariants: true,
        idlePlay: false,
      });
    }
    expect(res.deepSleeping).toBe(true);
    expect(res.sleepMarks.visible).toBe(true);
    expect(res.sleepMarks.opacity).toBeGreaterThan(0.9);

    const bedX = res.x;
    const bedY = res.y;

    // Move mouse far away -> pet must stand up IN PLACE while rawState === 'wake'
    let wakeSeen = 0;
    let maxWakeDrift = 0;
    let mx = 500;
    for (let i = 0; i < 50; i++) {
      now += 16;
      mx += 18;
      res = choreo.paint(null, {
        screenX: mx,
        screenY: 400,
        species: 'golden',
        coatKey: 'golden',
        scale: 0.9,
        distance: 0,
        drag: false,
        nowMs: now,
        useExternalSleepMarks: true,
        sleepVariants: true,
        idlePlay: false,
      });
      if (res.rawState === 'wake') {
        wakeSeen += 1;
        maxWakeDrift = Math.max(maxWakeDrift, Math.hypot(res.x - bedX, res.y - bedY));
      } else if (wakeSeen > 0) {
        break;
      }
    }
    expect(wakeSeen).toBeGreaterThanOrEqual(4);
    expect(maxWakeDrift).toBeLessThan(1.0);
  });
});

describe('Petting ("抚摸") variants & PoseTransitionSmoother', () => {
  it('supports tongueWiggle, bellyRub, nuzzleKnead, and classicSpin variants with expressive anatomy', () => {
    const base = CatClips.clips.purr360.pose(0.4);
    const variants: PettingVariantId[] = ['tongueWiggle', 'bellyRub', 'nuzzleKnead', 'classicSpin'];

    for (const sp of ['black-cat', 'golden', 'hamster', 'crab', 'spider-jumping']) {
      syncActiveAnimal(sp, DEFAULT_PET_CONFIG.customColors);
      for (const v of variants) {
        const out = evalPettingVariantPose(base, v, 0.5, sp, 1);
        assertFiniteSkeleton(out.pose);
      }
    }

    // Tongue wiggle shows happy tongue & hearts
    syncActiveAnimal('golden', DEFAULT_PET_CONFIG.customColors);
    const tw = evalPettingVariantPose(base, 'tongueWiggle', 0.5, 'golden', 1);
    expect(tw.tongueOut).toBeGreaterThan(0.5);
    expect(tw.pose.mouth.open).toBeGreaterThan(0.5);
    expect(tw.pose.fx.hearts).toBeGreaterThan(0.5);

    // Belly rub rolls supine onto back exposing tummy with hearts
    const br = evalPettingVariantPose(base, 'bellyRub', 0.5, 'black-cat', 1);
    expect(Math.abs(br.pose.root.roll)).toBeGreaterThan(2.2);
    expect(br.pose.root.pivotY).toBeGreaterThan(10);
    expect(br.pose.fx.hearts).toBeGreaterThan(0.5);

    // PettingVariantController picks non-repeating variants across consecutive triggers
    const ctrl = new PettingVariantController(makeSeededRng([0.05, 0.45, 0.8]));
    const r1 = ctrl.update('purr360', base, 0.016, 'golden', false);
    ctrl.update('idle', base, 0.016, 'golden', false);
    const r2 = ctrl.update('purr360', base, 0.016, 'golden', false);
    expect(r1.active).toBe(true);
    expect(r2.active).toBe(true);
    expect(r2.variant).not.toBe(r1.variant);
  });

  it('smoothly crossfades abrupt pose changes via PoseTransitionSmoother', () => {
    const smoother = new PoseTransitionSmoother();
    const sit = CatClips.clips.sit.pose(0);
    const belly = evalSleepVariantPose(CatClips.clips.sleep.pose(0), 'bellyUp', 1, 0, 'golden', 1);

    const p0 = smoother.apply(sit, 'ctrl', 0.016, false);
    expect(Math.abs(p0.root.roll)).toBeLessThan(0.05);

    // First frame after abrupt switch should start smoothly near sit, NOT snap directly to 160deg roll!
    const p1 = smoother.apply(belly, 'sleep:bellyUp', 0.016, false);
    expect(Math.abs(p1.root.roll)).toBeLessThan(0.5);

    // After blend duration completes (~0.5s), converges closely onto target belly roll
    let pEnd = p1;
    for (let i = 0; i < 36; i++) {
      pEnd = smoother.apply(belly, 'sleep:bellyUp', 0.016, false);
    }
    expect(Math.abs(pEnd.root.roll - belly.root.roll)).toBeLessThan(0.05);
  });
});

describe('Pet-switch Z-run entrance & affectionate greeting', () => {
  it('runs from far away in a Z-pattern growing in perspective scale, then greets user affectionately', () => {
    syncActiveAnimal('golden', DEFAULT_PET_CONFIG.customColors);

    // Verify path geometry: near-monotonic perspective growth (far small -> near 1.0) & Z-shaped X reversals
    const samples = Array.from({ length: 41 }, (_, i) =>
      sampleZigZagEntrancePath(i / 40, 600, 420, 1, 220, 150)
    );
    expect(samples[0].scaleMul).toBeLessThan(0.35);
    expect(samples[samples.length - 1].scaleMul).toBeCloseTo(1.0, 2);
    for (let i = 1; i < samples.length; i++) {
      expect(samples[i].scaleMul).toBeGreaterThanOrEqual(samples[i - 1].scaleMul - 1e-6);
    }

    // Count X direction sign changes across the Z-curve (must reverse at least twice for a Z!)
    let signFlips = 0;
    let prevSign = 0;
    for (const s of samples) {
      if (Math.abs(s.vx) < 25) continue;
      const sg = Math.sign(s.vx);
      if (prevSign !== 0 && sg !== prevSign) signFlips += 1;
      prevSign = sg;
    }
    expect(signFlips).toBeGreaterThanOrEqual(2);

    // Run full controller lifecycle
    const entrance = new SwitchEntranceController(() => 0.25);
    entrance.start(600, 420, 1280, 800, 1.0, false);
    expect(entrance.isActive).toBe(true);

    let sawRun = false;
    let arrivedCount = 0;
    let sawGreetDogPanting = false;
    const steps = Math.ceil((ENTRANCE_RUN_SEC + ENTRANCE_GREET_SEC + 0.2) / 0.02);
    for (let i = 0; i < steps; i++) {
      const f = entrance.update(0.02, 'golden');
      if (f.active && f.pose) {
        assertFiniteSkeleton(f.pose);
      }
      if (f.phase === 'run') sawRun = true;
      if (f.justArrived) arrivedCount += 1;
      if (f.phase === 'greet' && f.pose && f.pose.mouth.open > 0.5 && Math.abs(f.pose.tail.side) > 0.2) {
        sawGreetDogPanting = true;
      }
    }
    expect(sawRun).toBe(true);
    expect(arrivedCount).toBe(1);
    expect(sawGreetDogPanting).toBe(true);
    expect(entrance.isActive).toBe(false);

    // Greeting poses are valid across all species families
    for (const sp of ['black-cat', 'golden', 'rabbit', 'hamster', 'spider-jumping', 'crab']) {
      syncActiveAnimal(sp, DEFAULT_PET_CONFIG.customColors);
      const greet = evalEntranceGreetPose(0.5, sp, 1);
      assertFiniteSkeleton(greet.pose);
      expect(Math.abs(greet.pose.root.yaw)).toBeLessThan(0.35);
    }
  });
});

describe('Probabilistic idle play before mandatory sleep', () => {
  it('covers directSleep, selfBellyRoll, ballHugRoll, ballNibble, and ballBatFly — and ALWAYS sleeps right after playing', () => {
    const baseSit = CatClips.clips.sit.pose(0);

    // 1. directSleep (r < 0.35)
    const directCtrl = new IdlePlayController(makeSeededRng([0.1]));
    for (let i = 0; i < 40; i++) {
      const r = directCtrl.update({
        dt: 0.05,
        state: 'sit',
        basePose: baseSit,
        petX: 500,
        petY: 420,
        scale: 1,
        species: 'black-cat',
        idleSleepSec: 4,
        boundsW: 1200,
        boundsH: 800,
        enabled: true,
        interrupted: false,
      });
      expect(r.active).toBe(false);
    }
    expect(directCtrl.hasDecidedForCurrentIdle).toBe(true);

    // 2. All 4 play variants (selfBellyRoll, ballHugRoll, ballNibble, ballBatFly)
    const cases: Array<{ expected: string; rngVals: number[]; expectBall: boolean; expectBat: boolean }> = [
      { expected: 'selfBellyRoll', rngVals: [0.5, 0.2], expectBall: false, expectBat: false },
      { expected: 'ballHugRoll', rngVals: [0.8, 0.1, 0.2], expectBall: true, expectBat: false },
      { expected: 'ballNibble', rngVals: [0.8, 0.5, 0.2], expectBall: true, expectBat: false },
      { expected: 'ballBatFly', rngVals: [0.8, 0.9, 0.2, 0.5], expectBall: true, expectBat: true },
    ];

    for (const c of cases) {
      const ctrl = new IdlePlayController(makeSeededRng(c.rngVals));
      let startedKind: string | null = null;
      let sawBall = false;
      let sawBatHit = false;
      let batLaunchSpeed = 0;
      let requestedSleep = false;

      for (let i = 0; i < 200; i++) {
        const res = ctrl.update({
          dt: 0.05,
          state: 'sit',
          basePose: baseSit,
          petX: 500,
          petY: 420,
          scale: 1,
          species: 'golden',
          idleSleepSec: 4,
          boundsW: 1200,
          boundsH: 800,
          enabled: true,
          interrupted: false,
        });
        if (res.active && res.pose) {
          assertFiniteSkeleton(res.pose);
          startedKind = res.kind;
          expect(res.suspendsSleep).toBe(true);
        }
        if (res.ball) sawBall = true;
        if (res.batHitSide) {
          sawBatHit = true;
          batLaunchSpeed = res.ball?.speed ?? 0;
        }
        if (res.requestImmediateSleep) {
          requestedSleep = true;
          break;
        }
      }

      expect(startedKind).toBe(c.expected);
      expect(sawBall).toBe(c.expectBall);
      expect(sawBatHit).toBe(c.expectBat);
      if (c.expectBat) {
        expect(batLaunchSpeed).toBeGreaterThan(500);
      }
      // Mandatory guarantee: must request immediate sleep after play finishes!
      expect(requestedSleep).toBe(true);

      // Must NOT start another play while waiting to sleep
      const after = ctrl.update({
        dt: 0.05,
        state: 'sit',
        basePose: baseSit,
        petX: 500,
        petY: 420,
        scale: 1,
        species: 'golden',
        idleSleepSec: 4,
        boundsW: 1200,
        boundsH: 800,
        enabled: true,
        interrupted: false,
      });
      expect(after.active).toBe(false);
      expect(after.requestImmediateSleep).toBe(true);
    }
  });
});

describe('Renamed UI labels (抚摸 / 晕晕)', () => {
  it('renames gentle and hard dock actions to 抚摸/晕晕 in zh and Pet/Dizzy in en', () => {
    const zh = t('zh');
    const en = t('en');
    expect(zh.dock.gentle.label).toBe('抚摸');
    expect(zh.dock.hard.label).toBe('晕晕');
    expect(en.dock.gentle.label).toBe('Pet');
    expect(en.dock.hard.label).toBe('Dizzy');
  });
});
