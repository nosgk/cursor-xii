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
  DEEP_SLEEP_WAKE_CLICKS,
  DeepSleepInteractionController,
  ENTRANCE_GREET_SEC,
  ENTRANCE_RUN_SEC,
  IDLE_PLAY_STILL_SEC,
  IdlePlayController,
  LivingMotionLayer,
  POST_PLAY_SLEEP_DELAY_SEC,
  PettingVariantController,
  PoseTransitionSmoother,
  SleepVariantController,
  SwitchEntranceController,
  applyOrganicPouncePose,
  evalEntranceGreetPose,
  evalPettingVariantPose,
  evalSleepVariantPose,
  sampleZigZagEntrancePath,
  type PettingVariantId,
  type SleepVariantId,
} from '../engine/petBehaviors';
import { computeMalikethMouthTargets, gateTongueByJaw } from '../engine/webglMalikethRenderer';
import { SpeedFollower } from '../engine/pointerFeedback';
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

  it('wakes in place on mouse move during light sleep, and enforces deep-sleep guard (4 clicks / continuous petting / free drag) once ZZZ is active', () => {
    const paintOpts = (
      now: number,
      screenX: number,
      screenY: number,
      extra: Partial<Parameters<OverlayChoreography['paint']>[1]> = {}
    ): Parameters<OverlayChoreography['paint']>[1] => ({
      screenX,
      screenY,
      anchorCanvasX: screenX,
      anchorCanvasY: screenY,
      hotspotCanvasX: screenX,
      hotspotCanvasY: screenY,
      species: 'golden',
      coatKey: 'golden',
      scale: 0.9,
      distance: 0,
      drag: false,
      nowMs: now,
      viewportWidth: 1280,
      viewportHeight: 800,
      useExternalSleepMarks: true,
      sleepVariants: true,
      idlePlay: false,
      ...extra,
    });

    const sleepUntil = (
      choreo: OverlayChoreography,
      startNow: number,
      x: number,
      y: number,
      deep: boolean
    ) => {
      let now = startNow;
      let res = choreo.paint(
        null,
        paintOpts(now, x, y, {
          reset: true,
          coatKey: getActiveCoatKey({ ...DEFAULT_PET_CONFIG, species: 'golden' }),
        })
      );
      for (let i = 0; i < 450 && !res.sleeping; i++) {
        now += 16;
        res = choreo.paint(null, paintOpts(now, x, y));
      }
      expect(res.sleeping).toBe(true);
      expect(res.deepSleeping).toBe(false);
      expect(res.sleepMarks.visible).toBe(false);

      if (deep) {
        for (let i = 0; i < 75; i++) {
          now += 120;
          res = choreo.paint(null, paintOpts(now, x, y));
        }
        expect(res.deepSleeping).toBe(true);
        expect(res.sleepMarks.visible).toBe(true);
        expect(res.sleepMarks.opacity).toBeGreaterThan(0.9);
      }
      return { now, res };
    };

    // 1. Light sleep (< 6.5s, no ZZZ): normal mouse move wakes pet in place!
    {
      const choreo = new OverlayChoreography();
      let { now, res } = sleepUntil(choreo, 10000, 500, 400, false);
      const bedX = res.x;
      const bedY = res.y;
      let wakeSeen = 0;
      let maxWakeDrift = 0;
      let mx = 500;
      for (let i = 0; i < 50; i++) {
        now += 16;
        mx += 18;
        res = choreo.paint(null, paintOpts(now, mx, 400));
        if (res.rawState === 'wake') {
          wakeSeen += 1;
          maxWakeDrift = Math.max(maxWakeDrift, Math.hypot(res.x - bedX, res.y - bedY));
        } else if (wakeSeen > 0) {
          break;
        }
      }
      expect(wakeSeen).toBeGreaterThanOrEqual(4);
      expect(maxWakeDrift).toBeLessThan(1.0);
    }

    // 2. Deep sleep (>= 6.5s, ZZZ active): normal mouse movement & off-pet clicks do NOT wake;
    //    free drag moves sleeping pet anywhere without waking; 4th click on pet wakes IN PLACE at dragged spot!
    {
      const choreo = new OverlayChoreography();
      let { now, res } = sleepUntil(choreo, 30000, 500, 400, true);
      const origX = res.x;
      const origY = res.y;

      // Move mouse briskly across the screen + click far away + scroll -> must stay deeply asleep at origX/Y!
      for (let i = 0; i < 30; i++) {
        now += 16;
        res = choreo.paint(
          null,
          paintOpts(now, 150 + i * 28, 120 + i * 8, {
            hit: i === 10 ? 1 : 0,
            pointerClick: i === 10,
            scrollY: i === 15 ? 120 : 0,
          })
        );
        expect(res.sleeping).toBe(true);
        expect(res.deepSleeping).toBe(true);
        expect(Math.hypot(res.x - origX, res.y - origY)).toBeLessThan(1.0);
      }

      // Free-drag the deep-sleeping pet to a new corner (160, 140) without waking it!
      now += 16;
      res = choreo.paint(
        null,
        paintOpts(now, origX, origY - 8, { pointerPressed: true, pointerClick: true, drag: true })
      );
      for (let i = 1; i <= 15; i++) {
        now += 16;
        const t = i / 15;
        const px = origX + (160 - origX) * t;
        const py = origY - 8 + (140 - (origY - 8)) * t;
        res = choreo.paint(null, paintOpts(now, px, py, { pointerPressed: true, drag: true }));
        expect(res.sleeping).toBe(true);
        expect(res.deepSleeping).toBe(true);
      }
      expect(res.deepSleepDragging).toBe(true);
      // Release drop
      now += 16;
      res = choreo.paint(null, paintOpts(now, 160, 140, { pointerPressed: false, drag: false }));
      expect(res.sleeping).toBe(true);
      expect(res.deepSleeping).toBe(true);
      expect(res.deepSleepDragging).toBe(false);
      const draggedX = res.x;
      const draggedY = res.y;
      expect(Math.hypot(draggedX - 160, draggedY - 148)).toBeLessThan(16);

      // Click ON the dragged sleeping pet 3 times -> stays asleep with clickCount 1..3
      for (let click = 1; click < DEEP_SLEEP_WAKE_CLICKS; click++) {
        now += 40;
        res = choreo.paint(
          null,
          paintOpts(now, draggedX, draggedY - 10, { pointerPressed: true, pointerClick: true })
        );
        now += 40;
        res = choreo.paint(
          null,
          paintOpts(now, draggedX, draggedY - 10, { pointerPressed: false })
        );
        expect(res.sleeping).toBe(true);
        expect(res.deepSleepClickCount).toBe(click);
      }

      // 4th click wakes pet IN PLACE at the dragged coordinates!
      now += 40;
      res = choreo.paint(
        null,
        paintOpts(now, draggedX, draggedY - 10, { pointerPressed: true, pointerClick: true })
      );
      now += 40;
      res = choreo.paint(
        null,
        paintOpts(now, draggedX, draggedY - 10, { pointerPressed: false })
      );
      let wakeSeen = res.rawState === 'wake' ? 1 : 0;
      let maxWakeDrift = wakeSeen ? Math.hypot(res.x - draggedX, res.y - draggedY) : 0;
      for (let i = 0; i < 30; i++) {
        now += 16;
        res = choreo.paint(null, paintOpts(now, draggedX, draggedY - 10));
        if (res.rawState === 'wake') {
          wakeSeen += 1;
          maxWakeDrift = Math.max(maxWakeDrift, Math.hypot(res.x - draggedX, res.y - draggedY));
        } else if (wakeSeen > 0) {
          break;
        }
      }
      expect(wakeSeen).toBeGreaterThanOrEqual(4);
      expect(maxWakeDrift).toBeLessThan(1.5);
    }

    // 3. Deep sleep petting wake: single straight pass does NOT wake; continuous back-and-forth petting ON pet wakes!
    {
      const choreo = new OverlayChoreography();
      let { now, res } = sleepUntil(choreo, 80000, 620, 420, true);
      const bedX = res.x;
      const bedY = res.y;

      // Single straight pass over the sleeping pet -> must stay asleep!
      for (let i = 0; i <= 20; i++) {
        now += 16;
        res = choreo.paint(null, paintOpts(now, bedX - 180 + i * 18, bedY - 12));
        expect(res.sleeping).toBe(true);
      }

      // Sustained back-and-forth rubbing ON the sleeping pet -> wakes happily in place!
      let wokeByPetting = false;
      for (let i = 0; i < 140; i++) {
        now += 20;
        const offsetX = Math.sin(i * 0.42) * 26;
        const offsetY = Math.cos(i * 0.25) * 8 - 12;
        res = choreo.paint(null, paintOpts(now, bedX + offsetX, bedY + offsetY));
        if (res.rawState === 'wake') {
          wokeByPetting = true;
          expect(Math.hypot(res.x - bedX, res.y - bedY)).toBeLessThan(2.0);
          break;
        }
      }
      expect(wokeByPetting).toBe(true);
    }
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

describe('Probabilistic idle play before mandatory sleep (3.5s stillness -> play -> 2.5s rest -> sleep)', () => {
  it('waits 3.5s stillness before rolling, covers all 4 play variants, rests 2.5s post-play, and ALWAYS sleeps after', () => {
    const baseSit = CatClips.clips.sit.pose(0);
    expect(IDLE_PLAY_STILL_SEC).toBeCloseTo(3.5, 3);
    expect(POST_PLAY_SLEEP_DELAY_SEC).toBeCloseTo(2.5, 3);

    // 1. directSleep (r < 0.35): must NOT decide before 3.5s stillness, then decides right at 3.5s
    const directCtrl = new IdlePlayController(makeSeededRng([0.1]));
    // First 1.0s in 'idle' + 2.3s in 'sit' = 3.3s total stillness (< 3.5s) -> still undecided & suspends sleep
    for (let i = 0; i < 66; i++) {
      const r = directCtrl.update({
        dt: 0.05,
        state: i < 20 ? 'idle' : 'sit',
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
      expect(directCtrl.hasDecidedForCurrentIdle).toBe(false);
      expect(r.suspendsSleep).toBe(true);
    }
    // Advance past 3.5s total stillness -> rolls directSleep and stops suspending sleep
    for (let i = 0; i < 8; i++) {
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
    expect(directCtrl.isSuspendingSleep).toBe(false);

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
      let startedAtSec = -1;
      let finishedPlayAtSec = -1;
      let sleepRequestedAtSec = -1;
      let sawBall = false;
      let sawBatHit = false;
      let batLaunchSpeed = 0;
      let sawPostPlayRest = false;

      let elapsed = 0;
      for (let i = 0; i < 280; i++) {
        elapsed += 0.05;
        const res = ctrl.update({
          dt: 0.05,
          state: i < 20 ? 'idle' : 'sit',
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
          if (startedAtSec < 0) startedAtSec = elapsed;
          startedKind = res.kind;
          expect(res.suspendsSleep).toBe(true);
        } else if (startedAtSec > 0 && finishedPlayAtSec < 0) {
          finishedPlayAtSec = elapsed;
        }
        if (res.inPostPlayRest) {
          sawPostPlayRest = true;
          expect(res.suspendsSleep).toBe(true);
          expect(res.requestImmediateSleep).toBe(false);
        }
        if (res.ball) sawBall = true;
        if (res.batHitSide) {
          sawBatHit = true;
          batLaunchSpeed = res.ball?.speed ?? 0;
        }
        if (res.requestImmediateSleep) {
          sleepRequestedAtSec = elapsed;
          break;
        }
      }

      expect(startedKind).toBe(c.expected);
      expect(startedAtSec).toBeGreaterThanOrEqual(IDLE_PLAY_STILL_SEC - 0.06);
      expect(startedAtSec).toBeLessThanOrEqual(IDLE_PLAY_STILL_SEC + 0.16);
      expect(sawBall).toBe(c.expectBall);
      expect(sawBatHit).toBe(c.expectBat);
      if (c.expectBat) {
        expect(batLaunchSpeed).toBeGreaterThan(500);
      }
      // Mandatory guarantee: rests calmly for ~2.5s after play finishes, THEN ALWAYS sleeps!
      expect(sawPostPlayRest).toBe(true);
      expect(sleepRequestedAtSec).toBeGreaterThan(0);
      const postPlayRestDur = sleepRequestedAtSec - finishedPlayAtSec;
      expect(postPlayRestDur).toBeGreaterThanOrEqual(POST_PLAY_SLEEP_DELAY_SEC - 0.12);
      expect(postPlayRestDur).toBeLessThanOrEqual(POST_PLAY_SLEEP_DELAY_SEC + 0.18);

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

describe('Balanced dizzy (晕晕) detection, stationary dizzy recovery, smooth drag hind legs & LivingMotionLayer', () => {
  it('resists casual shakes/circles while triggering spinFall on intentional vigorous shaking/spinning (and keeps soft petting intact)', () => {
    // 1. Casual 3-stroke back-and-forth mouse movement (~700 px/s) must NOT falsely trigger dizzy ('hard')
    const shakeCasual = new CatController.Shake();
    let tc = 1000;
    let falseCasualHard = false;
    const casualPts: Array<[number, number]> = [
      [400, 300],
      [495, 320],
      [405, 295],
      [500, 325],
      [410, 300],
    ];
    for (let w = 0; w < casualPts.length - 1; w++) {
      const [x0, y0] = casualPts[w];
      const [x1, y1] = casualPts[w + 1];
      for (let s = 1; s <= 6; s++) {
        tc += 24;
        const u = s / 6;
        if (shakeCasual.add(x0 + (x1 - x0) * u, y0 + (y1 - y0) * u, tc) && shakeCasual.read(tc).kind === 'hard') {
          falseCasualHard = true;
        }
      }
    }
    expect(falseCasualHard).toBe(false);

    // 2. Intentional vigorous 5-stroke rapid shake (~1600 px/s) triggers spinFall ('hard')
    const shakeVigorous = new CatController.Shake();
    let tv = 2000;
    let detectedVigorous = false;
    const vigorousPts: Array<[number, number]> = [
      [350, 300],
      [510, 320],
      [340, 290],
      [520, 330],
      [335, 295],
      [515, 325],
      [345, 300],
    ];
    for (let w = 0; w < vigorousPts.length - 1; w++) {
      const [x0, y0] = vigorousPts[w];
      const [x1, y1] = vigorousPts[w + 1];
      for (let s = 1; s <= 5; s++) {
        tv += 18;
        const u = s / 5;
        if (shakeVigorous.add(x0 + (x1 - x0) * u, y0 + (y1 - y0) * u, tv) && shakeVigorous.read(tv).kind === 'hard') {
          detectedVigorous = true;
        }
      }
    }
    expect(detectedVigorous).toBe(true);

    // 3. Casual 1.5 slow loops must NOT trigger dizzy; rapid 3-revolution spinning (~1600 px/s) DOES trigger!
    const shakeSlowCircle = new CatController.Shake();
    let tsc = 3000;
    let falseSlowCircle = false;
    for (let i = 0; i <= 32; i++) {
      tsc += 28;
      const ang = (i / 20) * Math.PI * 2;
      if (shakeSlowCircle.add(500 + Math.cos(ang) * 55, 360 + Math.sin(ang) * 55, tsc) && shakeSlowCircle.read(tsc).kind === 'hard') {
        falseSlowCircle = true;
      }
    }
    expect(falseSlowCircle).toBe(false);

    const shakeSpin = new CatController.Shake();
    let ts = 4000;
    let detectedSpin = false;
    for (let i = 0; i <= 60; i++) {
      ts += 14;
      const ang = (i / 18) * Math.PI * 2;
      const x = 500 + Math.cos(ang) * 72;
      const y = 360 + Math.sin(ang) * 66;
      if (shakeSpin.add(x, y, ts) && shakeSpin.read(ts).kind === 'hard') {
        detectedSpin = true;
        break;
      }
    }
    expect(detectedSpin).toBe(true);

    // 4. Gentle slow petting strokes still classify as 'soft' (抚摸), NOT 'hard'
    const shakeSoft = new CatController.Shake();
    let tg = 5000;
    let detectedSoft = false;
    let falseHard = false;
    const softPts = [400, 455, 398, 458, 396, 452];
    for (let w = 0; w < softPts.length - 1; w++) {
      for (let s = 1; s <= 10; s++) {
        tg += 26;
        const x = softPts[w] + ((softPts[w + 1] - softPts[w]) * s) / 10;
        if (shakeSoft.add(x, 300, tg)) {
          const rd = shakeSoft.read(tg);
          if (rd.kind === 'soft') detectedSoft = true;
          if (rd.kind === 'hard') falseHard = true;
        }
      }
    }
    expect(detectedSoft).toBe(true);
    expect(falseHard).toBe(false);
  });

  it('keeps a dizzy (spinFall) pet anchored in place while the mouse moves across the screen', () => {
    const choreo = new OverlayChoreography();
    let now = 20000;
    // Initialize & trigger dizzy at (420, 360)
    let res = choreo.paint(null, {
      screenX: 420,
      screenY: 360,
      reset: true,
      species: 'black-cat',
      coatKey: 'black',
      scale: 0.9,
      distance: 0,
      drag: false,
      nowMs: now,
    });
    now += 16;
    res = choreo.paint(null, {
      screenX: 420,
      screenY: 360,
      action: 'spinFall',
      species: 'black-cat',
      coatKey: 'black',
      scale: 0.9,
      distance: 0,
      drag: false,
      nowMs: now,
    });
    expect(res.rawState).toBe('spinFall');
    const anchorX = res.x;
    const anchorY = res.y;

    // Move the mouse far away (+560px right, +180px down) while dizzy -> pet MUST stay pinned in place!
    let maxDizzyDrift = 0;
    let dizzyFrames = 0;
    for (let i = 1; i <= 120; i++) {
      now += 16;
      const mx = 420 + Math.min(560, i * 14);
      const my = 360 + Math.min(180, i * 5);
      res = choreo.paint(null, {
        screenX: mx,
        screenY: my,
        anchorCanvasX: mx,
        anchorCanvasY: my,
        hotspotCanvasX: mx,
        hotspotCanvasY: my,
        species: 'black-cat',
        coatKey: 'black',
        scale: 0.9,
        distance: 0,
        drag: false,
        nowMs: now,
      });
      if (res.rawState === 'spinFall') {
        dizzyFrames += 1;
        maxDizzyDrift = Math.max(maxDizzyDrift, Math.hypot(res.x - anchorX, res.y - anchorY));
      } else {
        break;
      }
    }
    expect(dizzyFrames).toBeGreaterThan(60);
    expect(maxDizzyDrift).toBeLessThan(0.5);
  });

  it('keeps hind legs smooth without teleporting jitter while pushing the yarn ball under bursty mouse motion', () => {
    const choreo = new OverlayChoreography();
    let now = 40000;
    let x = 300;
    let y = 400;
    let prevBL: { x: number; y: number; z: number } | null = null;
    let prevBR: { x: number; y: number; z: number } | null = null;
    let maxLegDelta = 0;

    for (let i = 0; i < 160; i++) {
      now += 16;
      // Simulate real-world bursty mouse packets (alternating 0px and 10-14px jumps + direction reversal!)
      if (i >= 10 && i % 2 === 0) {
        const dir = i < 90 ? 1 : -1;
        x += dir * 12;
        y += Math.sin(i * 0.12) * 5;
      }
      const res = choreo.paint(null, {
        screenX: x,
        screenY: y,
        reset: i === 0,
        species: 'black-cat',
        coatKey: 'black',
        scale: 1.0,
        distance: 0,
        drag: i >= 10,
        nowMs: now,
      });
      // After initial drag blend settles (i >= 25), hind legs must never jump abruptly in 1 frame!
      if (i >= 25 && prevBL && prevBR) {
        const dBL = Math.hypot(
          res.pose.legBL.x - prevBL.x,
          res.pose.legBL.y - prevBL.y,
          res.pose.legBL.z - prevBL.z
        );
        const dBR = Math.hypot(
          res.pose.legBR.x - prevBR.x,
          res.pose.legBR.y - prevBR.y,
          res.pose.legBR.z - prevBR.z
        );
        maxLegDelta = Math.max(maxLegDelta, dBL, dBR);
      }
      prevBL = { ...res.pose.legBL };
      prevBR = { ...res.pose.legBR };
    }
    // Previously bursty input caused 20-35 unit single-frame hind-leg teleports; C1 smooth gait stays tightly bounded
    expect(maxLegDelta).toBeLessThan(8.5);
  });

  it('forbids single-frame teleportation on sudden cross-screen pointer jumps in CatController, OverlayChoreography & SpeedFollower', () => {
    // 1. CatController: 1000px jump must smoothly sprint across without any single-frame teleport
    const ctrl = CatController.create({ x: 120, y: 360, scale: 1.0, width: 1600, height: 900, now: 0 });
    let t = 0;
    ctrl.pointerMove(120, 360, t);
    let prev = ctrl.update(0.016, t);
    t += 16;
    ctrl.pointerMove(1120, 360, t);
    let maxFrameStep = 0;
    let cur = prev;
    for (let i = 0; i < 90; i++) {
      t += 16;
      cur = ctrl.update(0.016, t);
      const step = Math.hypot(cur.x - prev.x, cur.y - prev.y);
      maxFrameStep = Math.max(maxFrameStep, step);
      prev = cur;
    }
    expect(maxFrameStep).toBeLessThan(35); // Bounded smooth sprint (old towMax teleported 900+ px in 1 frame!)
    expect(cur.x).toBeGreaterThan(1040);

    // 2. OverlayChoreography: 900px sudden cursor jump must smoothly accelerate & catch up (old 72px clamp teleported!)
    const choreo = new OverlayChoreography();
    let now = 20000;
    let prevO = choreo.paint(null, {
      screenX: 150,
      screenY: 400,
      reset: true,
      species: 'black-cat',
      coatKey: 'black',
      scale: 0.9,
      distance: 0,
      drag: false,
      nowMs: now,
    });
    let maxOverlayStep = 0;
    let lastO = prevO;
    for (let i = 0; i < 75; i++) {
      now += 16;
      lastO = choreo.paint(null, {
        screenX: 1050,
        screenY: 400,
        species: 'black-cat',
        coatKey: 'black',
        scale: 0.9,
        distance: 0,
        drag: false,
        nowMs: now,
      });
      const step = Math.hypot(lastO.x - prevO.x, lastO.y - prevO.y);
      maxOverlayStep = Math.max(maxOverlayStep, step);
      prevO = lastO;
    }
    expect(maxOverlayStep).toBeLessThan(38);
    expect(lastO.x).toBeGreaterThan(950);

    // 3. SpeedFollower: max followSpeed=2.0 and far shake reversals must NEVER teleport 700px in 1 frame
    const follower = new SpeedFollower();
    follower.advance(100, 300, 0, 2.0, false, false);
    const stepMaxSpeed = follower.advance(900, 300, 1 / 60, 2.0, false, false);
    expect(stepMaxSpeed.x - 100).toBeLessThan(65);

    // Far shake reversals while pet is at x=100 and cursor shakes around x=800 must NOT teleport!
    const followerFar = new SpeedFollower();
    followerFar.advance(100, 300, 0, 1.0, false, true);
    let tf = 0;
    let prevFx = 100;
    let maxFarShakeStep = 0;
    for (const tx of [800, 740, 810, 730, 820]) {
      tf += 1 / 60;
      const out = followerFar.advance(tx, 300, tf, 1.0, false, true);
      maxFarShakeStep = Math.max(maxFarShakeStep, Math.abs(out.x - prevFx));
      prevFx = out.x;
    }
    expect(maxFarShakeStep).toBeLessThan(80);
  });

  it('triggers crisp playful pounces from calm rest and bails out smoothly into sprint when user keeps cruising', () => {
    // 1. Calm rest -> playful 160px flick & stop -> crouch anticipation -> parabolic forward pounce!
    const f1 = new SpeedFollower();
    let t1 = 0;
    for (let i = 0; i < 15; i++) {
      f1.advance(300, 300, t1, 1.0, false, true);
      t1 += 1 / 60;
    }
    // Crisp dart 160px to the right over 3 frames (~3200 px/s), then stop!
    let peakCharge = 0;
    let peakPounce = 0;
    let lastX = 300;
    for (let i = 1; i <= 45; i++) {
      t1 += 1 / 60;
      const tx = i <= 3 ? 300 + (160 * i) / 3 : 460;
      const out = f1.advance(tx, 300, t1, 1.0, false, true);
      peakCharge = Math.max(peakCharge, out.pounceCharge);
      peakPounce = Math.max(peakPounce, out.pounceIntensity);
      lastX = out.x;
    }
    expect(peakCharge).toBeGreaterThan(0.5);
    expect(peakPounce).toBeGreaterThan(0.75);
    expect(lastX).toBeGreaterThan(455);

    // 2. Continuous fast cruising across the screen should bail out of wait into sprint instead of staying frozen!
    const f2 = new SpeedFollower();
    f2.advance(100, 300, 0, 1.0, false, true);
    let t2 = 0;
    let x2 = 100;
    let maxPounceWhileCruising = 0;
    let finalPos = 100;
    for (let i = 1; i <= 35; i++) {
      t2 += 1 / 60;
      x2 += 28; // Steady continuous 1680 px/s cruise
      const out = f2.advance(x2, 300, t2, 1.0, false, true);
      maxPounceWhileCruising = Math.max(maxPounceWhileCruising, out.pounceIntensity);
      finalPos = out.x;
    }
    expect(maxPounceWhileCruising).toBe(0);
    expect(finalPos).toBeGreaterThan(320);
  });

  it('runs LivingMotionLayer & applyOrganicPouncePose cleanly across all 25 built-in pets with organic breathing, blinking & turn banking', () => {
    const baseIdle = CatClips.clips.idle.pose(0);
    const baseRun = CatClips.clips.run.pose(0.25);

    // Verify finite 3D skeletons across all 25 built-in species
    for (const sp of getAllSpeciesOrder()) {
      syncActiveAnimal(sp, DEFAULT_PET_CONFIG.customColors);
      const layer = new LivingMotionLayer();
      const live = layer.apply(baseIdle, {
        dt: 0.016,
        state: 'idle',
        petX: 400,
        petY: 360,
        pointerX: 520,
        pointerY: 340,
        scale: 1,
        species: sp,
      });
      assertFiniteSkeleton(live);
      const pounced = applyOrganicPouncePose(baseRun, {
        crouch: 0.4,
        air: 0.85,
        phase: 0.45,
        land: 0.2,
        dirX: 1,
        dirY: 0,
        nowMs: 1200,
      });
      assertFiniteSkeleton(pounced);
    }

    // Verify breathing chest variation, natural aperiodic blinking, and turn banking over time
    syncActiveAnimal('golden', DEFAULT_PET_CONFIG.customColors);
    const layer = new LivingMotionLayer();
    let minChestY = Infinity;
    let maxChestY = -Infinity;
    let sawBlink = false;
    for (let i = 0; i < 240; i++) {
      const p = layer.apply(baseIdle, {
        dt: 0.02,
        state: 'sit',
        petX: 400,
        petY: 360,
        pointerX: 480 + Math.sin(i * 0.1) * 35,
        pointerY: 350,
        scale: 1,
        species: 'golden',
      });
      minChestY = Math.min(minChestY, p.chest.y);
      maxChestY = Math.max(maxChestY, p.chest.y);
      if (p.eyes.open < 0.35) sawBlink = true;
    }
    expect(maxChestY - minChestY).toBeGreaterThan(0.4);
    expect(sawBlink).toBe(true);

    // Turning while running produces subtle centripetal roll banking with horizon-stabilized head counter-roll
    const turnLayer = new LivingMotionLayer();
    let yaw = 0;
    let bankRoll = 0;
    for (let i = 0; i < 25; i++) {
      yaw += 0.12;
      const runPose = CatClips.clips.run.pose((i * 0.08) % 1);
      runPose.root.yaw = yaw;
      const out = turnLayer.apply(runPose, {
        dt: 0.02,
        state: 'run',
        petX: 300 + i * 12,
        petY: 360 + i * 4,
        pointerX: 700,
        pointerY: 420,
        scale: 1,
        species: 'black-cat',
      });
      bankRoll = out.chest.roll;
    }
    expect(Math.abs(bankRoll)).toBeGreaterThan(0.02);
    expect(turnLayer.currentExertion).toBeGreaterThan(0.35);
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

describe('DeepSleepInteractionController (Playground direct drag, 4-click wake, petting & pose feedback)', () => {
  it('supports free dragging without waking, click-window reset, drowsy stir feedback, and 4th click wake', () => {
    const ctrl = new DeepSleepInteractionController();
    let now = 1000;
    // Activate at (400, 320)
    const init = ctrl.step({
      active: true,
      dt: 0.016,
      nowMs: now,
      petX: 400,
      petY: 320,
      pointerX: 100,
      pointerY: 100,
      pointerPressed: false,
      scale: 1,
      boundsW: 1200,
      boundsH: 800,
    });
    expect(init.locked).toBe(true);
    expect(init.x).toBe(400);
    expect(init.y).toBe(320);

    // Off-pet press is NOT consumed
    expect(ctrl.handlePointerDown(50, 50, now + 10, 1)).toBe(false);

    // On-pet press & drag beyond slop moves sleeping pet freely to top-left corner without waking
    now += 20;
    expect(ctrl.handlePointerDown(402, 312, now, 1)).toBe(true);
    let dragRes = init;
    for (let i = 1; i <= 10; i++) {
      now += 16;
      const px = 402 + (80 - 402) * (i / 10);
      const py = 312 + (70 - 312) * (i / 10);
      dragRes = ctrl.step({
        active: true,
        dt: 0.016,
        nowMs: now,
        petX: dragRes.x,
        petY: dragRes.y,
        pointerX: px,
        pointerY: py,
        pointerPressed: true,
        scale: 1,
        boundsW: 1200,
        boundsH: 800,
      });
    }
    expect(dragRes.dragging).toBe(true);
    expect(dragRes.wakeReason).toBeNull();
    expect(dragRes.x).toBeLessThan(120);
    expect(dragRes.y).toBeLessThan(120);

    // Dropping commits dragged position without counting as a wake click
    now += 16;
    const drop = ctrl.handlePointerUp(80, 70, now);
    expect(drop.consumed).toBe(true);
    expect(drop.dropped).toBe(true);
    expect(drop.woke).toBe(false);
    expect(ctrl.currentClickCount).toBe(0);

    // Clicks 1..3 give drowsy stir feedback (and click 3 gives brief eye crack) without waking
    const baseSleep = CatClips.clips.sleep.pose(0.25);
    const pos = ctrl.position;
    for (let c = 1; c <= 3; c++) {
      now += 120;
      expect(ctrl.handlePointerDown(pos.x, pos.y - 10, now, 1)).toBe(true);
      now += 60;
      const up = ctrl.handlePointerUp(pos.x, pos.y - 10, now);
      expect(up.consumed).toBe(true);
      expect(up.pokeTriggered).toBe(true);
      expect(up.woke).toBe(false);
      expect(ctrl.currentClickCount).toBe(c);
      // Advance ~120ms so smooth sin(pokePulse * PI) bell curve reaches peak drowsy stir / eye peek
      let peakEyes = 0;
      for (let f = 0; f < 8; f++) {
        now += 16;
        ctrl.step({
          active: true,
          dt: 0.016,
          nowMs: now,
          petX: pos.x,
          petY: pos.y,
          pointerX: pos.x,
          pointerY: pos.y - 10,
          pointerPressed: false,
          scale: 1,
          boundsW: 1200,
          boundsH: 800,
        });
        const fbPose = ctrl.applyPoseFeedback(baseSleep, 'golden');
        assertFiniteSkeleton(fbPose);
        peakEyes = Math.max(peakEyes, fbPose.eyes.open);
      }
      if (c === 3) {
        expect(peakEyes).toBeGreaterThan(0.15);
      }
    }

    // 4th click wakes the pet!
    now += 120;
    expect(ctrl.handlePointerDown(pos.x, pos.y - 10, now, 1)).toBe(true);
    now += 60;
    const fourth = ctrl.handlePointerUp(pos.x, pos.y - 10, now);
    expect(fourth.consumed).toBe(true);
    expect(fourth.woke).toBe(true);
    expect(ctrl.isLocked).toBe(false);
  });
});

describe('Maliketh natural two-stage mouth-open & drooping tongue kinematics', () => {
  it('enforces jaw-opens-before-tongue gating and suppresses tongue when closed, sleeping, or howling', () => {
    const baseSleep = CatClips.clips.sleep.pose(0.3);
    const sleepTargets = computeMalikethMouthTargets(baseSleep, 'sleep');
    expect(sleepTargets.jawTarget).toBe(0);
    expect(sleepTargets.tongueDesire).toBe(0);
    expect(gateTongueByJaw(sleepTargets.jawTarget, sleepTargets.tongueDesire)).toBe(0);

    // Closed mouth: even if tongueDesire were positive, jaw gate strictly yields 0!
    expect(gateTongueByJaw(0, 1)).toBe(0);
    expect(gateTongueByJaw(0.15, 1)).toBe(0);
    // Partially opened jaw smoothly reveals tongue; fully opened jaw lets tongue extend cleanly
    const midTongue = gateTongueByJaw(0.32, 0.9);
    const fullTongue = gateTongueByJaw(0.55, 0.9);
    expect(midTongue).toBeGreaterThan(0.1);
    expect(midTongue).toBeLessThan(fullTongue);
    expect(fullTongue).toBeCloseTo(0.9, 3);

    // Fierce howl ('meow'): opens jaw wide with fangs, zero drooping happy tongue
    const howlPose = CatClips.clips.meow.pose(0.45);
    const howlTargets = computeMalikethMouthTargets(howlPose, 'meow');
    expect(howlTargets.isHowl).toBe(true);
    expect(howlTargets.jawTarget).toBeGreaterThan(0.35);
    expect(howlTargets.tongueDesire).toBe(0);
    expect(howlTargets.fangFactor).toBeGreaterThan(0.2);

    // Happy petting ('purr360'): jaw smoothly opens AND tongue smoothly extends
    const purrPose = CatClips.clips.purr360.pose(0.4);
    const purrTargets = computeMalikethMouthTargets(purrPose, 'purr360');
    expect(purrTargets.isHowl).toBe(false);
    expect(purrTargets.jawTarget).toBeGreaterThan(0.35);
    expect(purrTargets.tongueDesire).toBeGreaterThan(0.6);
    expect(gateTongueByJaw(purrTargets.jawTarget, purrTargets.tongueDesire)).toBeGreaterThan(0.4);

    // Relaxed sitting panting (maliketh trait): jaw opens naturally instead of flashing at closed mouth
    syncActiveAnimal('maliketh-black-blade', DEFAULT_PET_CONFIG.customColors);
    const sitMid = CatClips.clips.sit.pose(0.4);
    const sitTargets = computeMalikethMouthTargets(sitMid, 'sit');
    expect(sitTargets.isHowl).toBe(false);
    expect(sitTargets.jawTarget).toBeGreaterThan(0.3);
    expect(gateTongueByJaw(sitTargets.jawTarget, sitTargets.tongueDesire)).toBeGreaterThan(0.15);
  });
});

