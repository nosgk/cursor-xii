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

describe('Relaxed dizzy (晕晕) detection, improved pounce, zero teleportation & LivingMotionLayer', () => {
  it('triggers spinFall reliably on natural 3-stroke elliptical shakes AND rapid circular spinning', () => {
    // 1. Natural 3-stroke diagonal/elliptical human mouse shake (~850 px/s, non-collinear arcs)
    const shakeDiag = new CatController.Shake();
    let t = 1000;
    let detectedDiag = false;
    const waypoints: Array<[number, number]> = [
      [400, 300],
      [510, 335], // stroke 1 (+115px)
      [395, 290], // stroke 2 (-123px, angled)
      [520, 355], // stroke 3 (+140px, angled)
      [405, 305], // reversal to commit stroke 3
    ];
    for (let w = 0; w < waypoints.length - 1; w++) {
      const [x0, y0] = waypoints[w];
      const [x1, y1] = waypoints[w + 1];
      for (let s = 1; s <= 6; s++) {
        t += 22;
        const u = s / 6;
        // Slight organic hand curve
        const curve = Math.sin(Math.PI * u) * 14 * (w % 2 === 0 ? 1 : -1);
        const x = x0 + (x1 - x0) * u;
        const y = y0 + (y1 - y0) * u + curve;
        if (shakeDiag.add(x, y, t) && shakeDiag.read(t).kind === 'hard') {
          detectedDiag = true;
        }
      }
    }
    expect(detectedDiag).toBe(true);

    // 2. Rapid circular spinning (~2.4 revolutions in 0.72s) triggers spinFall ('hard')!
    const shakeSpin = new CatController.Shake();
    let ts = 2000;
    let detectedSpin = false;
    for (let i = 0; i <= 48; i++) {
      ts += 15;
      const ang = (i / 19) * Math.PI * 2;
      const x = 500 + Math.cos(ang) * 75;
      const y = 360 + Math.sin(ang) * 65;
      if (shakeSpin.add(x, y, ts) && shakeSpin.read(ts).kind === 'hard') {
        detectedSpin = true;
        break;
      }
    }
    expect(detectedSpin).toBe(true);

    // 3. Gentle slow petting strokes still classify as 'soft' (抚摸), NOT 'hard'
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
