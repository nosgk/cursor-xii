/* Maliketh (玛利喀斯) — Native CatRig.addAnimal + CatClips.canine + 3D Depth-Mapped Flush Skin-Textured SDF Rig.
 *
 * Faithful to local b008b10 canine-anatomy model & chibi silhouette:
 *  - Biological canine/lupine proportions (scale 0.96, deep ribcage, tucked slender white lumbar waist,
 *    diagonal wolf neck, 4-segment forelimbs, 4-segment digitigrade Z-hindlimbs with side-folded sitting
 *    haunches, elongated wolf muzzle + anatomically hinged 3D lower jaw, plump tied-plume tail + 3-tuft brush)
 *  - 10-plume sweeping white lion-wolf mane fused natively in 3D SDF with head, neck & withers
 *  - Alert swept-back leaf-curved armored wolf ears & sharp-peaked wolf-knight V-hood helmet + cheek guards
 *  - 100% FLUSH 3D depth-mapped skin-textured armor (zero separate floating blocks, zero sword/Destined-Death FX,
 *    zero back sash/ribbon) using CatRig's native grid, depthAt occlusion, and analytical 3D lighting
 *  - Fused with GitHub's CatClips.canine animations + 6-layer living secondary motion (breathing, stride
 *    undulation, real-time damped spring inertia, expressive ear micro-twitches, traveling tail wave & paw flex)
 */
(function (root) {
  'use strict';

  const CatRig = root.CatRig;
  const CatClips = root.CatClips;
  if (!CatRig || !CatRig.addAnimal) return;

  const { sin, cos, sqrt, abs, min, max, atan2, hypot, PI } = Math;
  const TAU = PI * 2;
  const DEG = PI / 180;
  const VIEW_HEAD = 0.8;

  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const mix = (a, b, t) => a + (b - a) * t;
  const smooth = (v, a, b) => {
    const t = clamp((v - a) / max(1e-6, b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };

  const V = (x, y, z) => ({ x, y, z });
  const add = (a, b, k = 1) => ({ x: a.x + b.x * k, y: a.y + b.y * k, z: a.z + b.z * k });
  const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
  const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
  const len = (a) => hypot(a.x, a.y, a.z);
  const nrm = (a, fb) => {
    const l = len(a);
    return l > 1e-6 ? { x: a.x / l, y: a.y / l, z: a.z / l } : fb || { x: 0, y: 0, z: 1 };
  };
  const lerpV = (a, b, t) => ({
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
  });
  const cross = (a, b) => ({
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  });
  const bez = (a, b, c, t) => {
    const u = 1 - t;
    const p = u * u;
    const q = 2 * u * t;
    const r = t * t;
    return {
      x: a.x * p + b.x * q + c.x * r,
      y: a.y * p + b.y * q + c.y * r,
      z: a.z * p + b.z * q + c.z * r,
    };
  };

  function orthoFrame(zDir, upHint) {
    const z = nrm(zDir, V(0, 0, 1));
    const uh = upHint || V(0, 1, 0);
    let y = add(uh, z, -dot(uh, z));
    if (len(y) < 1e-4) {
      const alt = abs(z.y) < 0.9 ? V(0, 1, 0) : V(1, 0, 0);
      y = add(alt, z, -dot(alt, z));
    }
    y = nrm(y, V(0, 1, 0));
    const x = nrm(cross(y, z), V(1, 0, 0));
    return { x, y, z };
  }

  function solve2BoneIK(origin, target, l1, l2, pole) {
    const d = sub(target, origin);
    const L = len(d);
    const n = nrm(d, V(0, -1, 0));
    let s1 = l1;
    let s2 = l2;
    const maxReach = (s1 + s2) * 0.985;
    if (L > maxReach) {
      const sc = L / maxReach;
      s1 *= sc;
      s2 *= sc;
    }
    const Lc = max(L, abs(s1 - s2) + 0.35);
    let p = add(pole, n, -dot(pole, n));
    if (len(p) < 0.05) p = add(V(0, 1, 0), n, -n.y);
    p = nrm(p, V(0, 1, 0));
    const a = clamp((s1 * s1 - s2 * s2 + Lc * Lc) / (2 * Lc), -s1, s1);
    const h = sqrt(max(0, s1 * s1 - a * a));
    return add(add(origin, n, a), p, h);
  }

  function wrapAngleDelta(a, b) {
    let d = a - b;
    while (d > PI) d -= TAU;
    while (d < -PI) d += TAU;
    return d;
  }

  // ==================== Palette & b008b10 Model Constants ====================

  const PAL = {
    fur: [252, 249, 247],        // #FCF9F7 creamy white wolf fur
    furShade: [223, 201, 207],   // #DFC9CF warm mauve-pink cel shadow
    armor: [76, 74, 82],         // #4C4A52 warm slate charcoal armor
    armorShade: [50, 48, 56],    // #323038 deep slate shadow
    earInner: [30, 29, 34],      // #1E1D22 dark inner accent
    gold: [240, 192, 72],        // #F0C048 warm antique gold trim
    ink: [36, 34, 38],           // #242226 comic ink contour
    bellyMark: [172, 154, 160],  // #AC9AA0 subtle belly curve
    hexFur: '#FCF9F7',
    hexFurShade: '#DFC9CF',
    hexOutline: '#242226',
    hexRim: '#3A353B',
    hexArmor: '#4C4A52',
    hexGold: '#F0C048',
    hexBlush: '#F694A8',
    hexPad: '#F598AC',
    hexMouth: '#782232',
    hexTongue: '#F08A98',
  };

  // Exact local b008b10 canine-anatomy proportions
  const SPEC = {
    scale: 0.96,
    skull: [18.4, 16.0, 17.6],
    snout: {
      pos: [0.0, -3.2, 15.2],
      radius: [8.8, 6.4, 12.2],
      nosePos: [0.0, -1.2, 27.6],
      noseRadius: 2.5,
    },
    torso: {
      rp: [12.0, 15.4],
      rm: [10.4, 14.2],
      rc: [12.4, 14.4],
      rn: [9.4, 10.6],
    },
    legs: {
      front: [6.4, 5.2, 4.1],
      back: [8.8, 6.5, 4.3],
      backSit: [10.4, 7.6, 4.4],
      paw: [5.0, 3.6, 5.6],
    },
    ears: {
      // Prominent leaf-curved armored wolf ears flanking the gothic V-helm cleanly in front of the white mane!
      base: [11.6, 11.6, 4.4],
      tip: [25.8, 23.6, 1.4],
      widthBase: 7.2,
      thicknessBase: 3.4,
    },
    tail: {
      bandAt: 0.65,
      baseR: 3.5,
      swellR: 6.2,
      pinch: 0.70,
    },
    // Cascading spiky white lion-wolf mane matching WebGL2 Maliketh (ear-free silhouette!)
    mane: [
      { bone: 'head', pos: [0.0, 12.4, -4.4], dir: [0.0, 0.46, -0.89], length: 25.5, radii: [10.6, 7.8, 1.9], curve: -0.26, mirrorX: false },
      { bone: 'head', pos: [0.0, 5.2, -6.2], dir: [0.0, 0.16, -0.99], length: 26.5, radii: [11.8, 8.8, 2.1], curve: -0.25, mirrorX: false },
      { bone: 'head', pos: [9.0, 11.2, -3.6], dir: [0.54, 0.48, -0.69], length: 27.0, radii: [9.8, 7.2, 1.8], curve: -0.22, mirrorX: true },
      { bone: 'head', pos: [13.2, 4.8, -3.2], dir: [0.76, 0.22, -0.61], length: 25.5, radii: [9.0, 6.6, 1.8], curve: -0.22, mirrorX: true },
      { bone: 'head', pos: [12.6, -2.0, -2.6], dir: [0.76, -0.14, -0.63], length: 22.5, radii: [8.0, 5.8, 1.6], curve: -0.18, mirrorX: true },
      { bone: 'head', pos: [12.2, -7.2, 3.8], dir: [0.84, -0.22, -0.50], length: 16.5, radii: [6.4, 4.6, 1.4], curve: 0.06, mirrorX: true },
      { bone: 'neck', pos: [0.0, 8.8, -2.8], dir: [0.0, 0.08, -1.0], length: 29.0, radii: [10.8, 8.0, 1.9], curve: -0.26, mirrorX: false },
      { bone: 'neck', pos: [8.2, 7.2, -2.8], dir: [0.46, 0.02, -0.89], length: 26.0, radii: [8.8, 6.6, 1.7], curve: -0.22, mirrorX: true },
      { bone: 'chest', pos: [0.0, 8.0, -3.2], dir: [0.0, -0.08, -1.0], length: 25.0, radii: [9.2, 6.8, 1.8], curve: -0.22, mirrorX: false },
      { bone: 'chest', pos: [7.2, 7.0, -3.0], dir: [0.36, -0.08, -0.93], length: 22.0, radii: [7.8, 5.6, 1.6], curve: -0.18, mirrorX: true },
    ],
  };

  // ==================== 6-Layer Living Secondary Motion (Per-Canvas Isolated!) ====================

  const liveDynamicsMap = new WeakMap();
  let pendingDrawHint = null;

  function setDrawHint(hint) {
    pendingDrawHint = hint || null;
  }

  function inferStateTag(pose, clipHint) {
    if (clipHint) return clipHint;
    const fx = pose.fx || {};
    if ((fx.zzz || 0) > 0.1) return 'sleep';
    if ((pose.spinner && pose.spinner.alpha || 0) > 0.1) return 'loading';
    if ((pose.eyes && pose.eyes.dizzy || 0) > 0.25) return 'spinFall';
    if ((fx.hearts || 0) > 0.1 || (fx.purr || 0) > 0.1) return 'purr360';
    if (abs(pose.root.pitch || 0) > 0.34) return 'roll';
    if ((fx.meow || 0) > 0.05) return 'meow';
    if ((fx.impactL || 0) > 0.05 && (fx.impactR || 0) > 0.05) return 'pawBoth';
    if ((fx.impactL || 0) > 0.05) return 'pawLeft';
    if ((fx.impactR || 0) > 0.05) return 'pawRight';
    const cy = (pose.chest ? pose.chest.y : 26) - (pose.pelvis ? pose.pelvis.y : 22);
    if (cy > 14) return 'sit';
    if ((pose.pelvis ? pose.pelvis.y : 22) < 16) return 'lieDown';
    return 'idle';
  }

  function sampleLivingMotion(pose) {
    const hint = pendingDrawHint;
    const stateTag = inferStateTag(pose, hint && hint.clip);
    const isDeterministic = Boolean(hint && hint.phase != null);
    const isSleep = stateTag === 'sleep' || stateTag === 'lieDown';
    const isRun = stateTag === 'run';
    const isWalk = stateTag === 'walk';
    const isRoll = stateTag === 'roll';
    const isSit = stateTag === 'sit' || stateTag === 'loading';
    const isExcited =
      stateTag === 'purr360' ||
      stateTag === 'pawLeft' ||
      stateTag === 'pawRight' ||
      stateTag === 'pawBoth' ||
      stateTag === 'meow';

    let breathRad;
    let wagRad;
    let maneRad;
    let earRad;
    let turnDrag = 0;
    let bounceDrag = 0;
    let speedDrag = isRun ? 0.85 : isWalk ? 0.35 : 0;

    if (isDeterministic) {
      const ph = hint.phase || 0;
      breathRad = ph * TAU * (isSleep ? 1 : 2);
      wagRad = ph * TAU * (isExcited ? 2 : 1);
      maneRad = ph * TAU * (isRun || isWalk ? 2 : 1);
      earRad = ph * TAU;
      bounceDrag = isRun
        ? sin(ph * TAU * 2 - 0.6) * 0.55
        : isWalk
          ? sin(ph * TAU * 2 - 0.5) * 0.25
          : 0;
    } else if (hint && hint.ctx) {
      const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const ox = hint.x || 0;
      const oy = hint.y || 0;
      const yaw = pose.root.yaw || 0;
      const chestY = (pose.chest ? pose.chest.y : 28) + (pose.root ? pose.root.y : 0);

      const breathHz = isSleep ? 0.24 : isRun ? 0.92 : isExcited ? 0.68 : 0.40;
      const wagHz = isExcited ? 1.75 : isSit ? 0.82 : isRun ? 1.35 : isWalk ? 1.0 : isSleep ? 0.22 : 0.58;
      const maneHz = isRun ? 1.65 : isWalk ? 1.1 : 0.58;

      let st = liveDynamicsMap.get(hint.ctx);
      if (!st || nowMs - st.lastMs > 450) {
        st = {
          lastMs: nowMs,
          lastYaw: yaw,
          lastChestY: chestY,
          lastX: ox,
          lastY: oy,
          turnDrag: 0,
          bounceDrag: 0,
          speedDrag: isRun ? 0.6 : isWalk ? 0.24 : 0,
          breathPhase: 0,
          wagPhase: 0,
          manePhase: 0,
          earPhase: 0,
        };
        liveDynamicsMap.set(hint.ctx, st);
      } else if (nowMs - st.lastMs >= 2) {
        const dt = clamp((nowMs - st.lastMs) * 0.001, 0.002, 0.045);
        const yawVel = clamp(wrapAngleDelta(yaw, st.lastYaw) / dt, -4.5, 4.5);
        const chestVel = clamp((chestY - st.lastChestY) / dt, -90, 90);
        const movePx = hypot(ox - st.lastX, oy - st.lastY) / max(0.3, hint.scale || 1);

        const targetTurn = clamp(-yawVel * 0.09, -0.42, 0.42);
        const targetBounce = clamp(-chestVel * 0.0038, -0.32, 0.32);
        const targetSpeed = clamp((movePx / dt) * 0.0022 + (isRun ? 0.58 : isWalk ? 0.22 : 0), 0, 0.85);

        const kTurn = 1 - Math.exp(-6.2 * dt);
        const kBounce = 1 - Math.exp(-7.0 * dt);
        const kSpeed = 1 - Math.exp(-5.5 * dt);
        st.turnDrag += (targetTurn - st.turnDrag) * kTurn;
        st.bounceDrag += (targetBounce - st.bounceDrag) * kBounce;
        st.speedDrag += (targetSpeed - st.speedDrag) * kSpeed;

        // C1 continuous phase integration (no glitchy jumps on state change!)
        st.breathPhase = (st.breathPhase + dt * TAU * breathHz) % (TAU * 64);
        st.wagPhase = (st.wagPhase + dt * TAU * wagHz) % (TAU * 64);
        st.manePhase = (st.manePhase + dt * TAU * maneHz) % (TAU * 64);
        st.earPhase = (st.earPhase + dt * TAU * 0.30) % (TAU * 64);

        st.lastMs = nowMs;
        st.lastYaw = yaw;
        st.lastChestY = chestY;
        st.lastX = ox;
        st.lastY = oy;
      }

      turnDrag = st.turnDrag;
      bounceDrag = st.bounceDrag;
      speedDrag = st.speedDrag;
      breathRad = st.breathPhase;
      wagRad = st.wagPhase;
      maneRad = st.manePhase;
      earRad = st.earPhase;
    } else {
      // Pure deterministic fallback (e.g. headless CatRig.solve tests)
      const ph = (pose.fx && pose.fx.phase) || (pose.tail && pose.tail.phase) || 0;
      breathRad = ph * TAU;
      wagRad = ph * TAU;
      maneRad = ph * TAU;
      earRad = ph * TAU;
    }

    const breath = sin(breathRad);
    const breathLag = sin(breathRad - 0.55);

    const activeEar = isRoll ? 0 : 1;
    const twitchPulseL = Math.pow(max(0, sin(earRad * 1.13 + 0.4)), 14);
    const twitchPulseR = Math.pow(max(0, sin(earRad * 0.87 + 2.7)), 14);
    const runSweep = speedDrag * 0.26;
    const sleepDroop = isSleep ? 0.22 : 0;
    const alertPerk = isExcited ? -0.14 : 0;

    const earLOff = {
      pitch: (runSweep + bounceDrag * 0.15 + alertPerk + twitchPulseL * 0.16) * activeEar,
      splay: (sleepDroop + bounceDrag * 0.09 + twitchPulseL * 0.24 + turnDrag * 0.08) * activeEar,
    };
    const earROff = {
      pitch: (runSweep + bounceDrag * 0.15 + alertPerk + twitchPulseR * 0.16) * activeEar,
      splay: (sleepDroop + bounceDrag * 0.09 + twitchPulseR * 0.24 - turnDrag * 0.08) * activeEar,
    };

    const calm = isRoll || isSleep || stateTag === 'spinFall' ? 0 : isWalk || isRun ? 0.25 : 1.0;
    const headRollAdd = calm * (0.04 * sin(earRad * 0.75) + turnDrag * 0.07);
    const headPitchAdd = calm * (0.025 * breathLag - bounceDrag * 0.055);
    const headYawAdd = calm * (0.045 * sin(earRad * 0.52 + 1.1) - turnDrag * 0.12);
    const weightShift = calm * (isSit ? 0.5 : 0.85) * sin(breathRad * 0.5 + 0.3);
    const jawBreath =
      isSleep || isRoll || (pose.mouth && pose.mouth.open > 0.1)
        ? 0
        : (0.5 + 0.5 * breath) * (isSit || isExcited ? 0.06 : 0.022);

    return {
      stateTag,
      breath,
      breathLag,
      wagRad,
      maneRad,
      turnDrag,
      bounceDrag,
      speedDrag,
      earLOff,
      earROff,
      headRollAdd,
      headPitchAdd,
      headYawAdd,
      weightShift,
      jawBreath,
    };
  }

  // ==================== Biological Canine Anatomy Solver (Exact b008b10 + Living Motion) ====================

  function snapshotRawSkeleton(sk) {
    if (sk._malikethRaw) return sk._malikethRaw;
    const copyV = (p) => ({ x: p.x, y: p.y, z: p.z });
    const copyLeg = (L) => ({
      hip: copyV(L.hip),
      knee: copyV(L.knee),
      paw: copyV(L.paw),
      foot: copyV(L.foot),
      toe: copyV(L.toe),
      dir: copyV(L.dir),
    });
    const raw = {
      pelvis: copyV(sk.pelvis),
      chest: copyV(sk.chest),
      head: copyV(sk.head),
      legFL: copyLeg(sk.legFL),
      legFR: copyLeg(sk.legFR),
      legBL: copyLeg(sk.legBL),
      legBR: copyLeg(sk.legBR),
      tail: sk.tail.map(copyV),
    };
    Object.defineProperty(sk, '_malikethRaw', { value: raw, enumerable: false });
    return raw;
  }

  function solveCanineAnatomy(sk, pose, motion) {
    const raw = snapshotRawSkeleton(sk);
    const K = sk._;
    const F = K.F;
    const up = K.up;
    const floor = pose.root.y;
    const stateTag = motion.stateTag;
    const isRoll = stateTag === 'roll' || abs(pose.root.pitch || 0) > 0.34;
    const isSleep = stateTag === 'sleep' || stateTag === 'lieDown' || stateTag === 'spinFall';
    const isAttack = stateTag === 'pawLeft' || stateTag === 'pawRight' || stateTag === 'pawBoth';
    const rollFlat = smooth(abs(pose.root.roll || 0), 0.35, 1.05);
    const activeCanine = isRoll ? 0 : 1 - rollFlat;

    const rawSpineDir = nrm(sub(raw.chest, raw.pelvis), V(0, 0, 1));
    const rootFwd = F.dir(V(0, 0, 1));
    const rootUp = F.dir(V(0, 1, 0));
    const torsoHoriz = nrm(V(rawSpineDir.x * 0.5 + rootFwd.x * 0.5, 0, rawSpineDir.z * 0.5 + rootFwd.z * 0.5), rootFwd);
    const torsoFrame = orthoFrame(torsoHoriz, rootUp);

    // Exact b008b10 per-joint standing clearance + living chest breathing & subtle lateral weight shift!
    const pelClear = smooth(raw.pelvis.y - floor, 18, 26) * (1 - up) * activeCanine;
    const cheClear = smooth(raw.chest.y - floor, 18, 26) * (1 - up) * activeCanine;

    const breathLiftPel = (isRoll ? 0 : 0.35 * motion.breath) * (1 - up * 0.7);
    const breathLiftChe = isRoll ? 0 : 0.95 * motion.breath;
    const breathLiftHead = isRoll ? 0 : 0.9 * motion.breathLag;
    const attackLean = isAttack ? 1.8 * activeCanine : 0;

    const pelvis = add(
      add(add(raw.pelvis, V(0, 1, 0), 4.6 * pelClear + breathLiftPel), torsoFrame.z, -2.2 * pelClear),
      torsoFrame.x,
      motion.weightShift * 0.65 * activeCanine
    );
    const chest = add(
      add(
        add(raw.chest, V(0, 1, 0), 5.0 * cheClear + 1.8 * up * activeCanine + breathLiftChe),
        torsoFrame.z,
        1.4 * cheClear + attackLean
      ),
      torsoFrame.x,
      motion.weightShift * activeCanine
    );
    const head = add(
      add(
        add(raw.head, V(0, 1, 0), 5.2 * cheClear + 2.2 * up * activeCanine + breathLiftHead),
        torsoFrame.z,
        3.6 * cheClear + 1.4 * up * activeCanine + attackLean * 1.1
      ),
      torsoFrame.x,
      motion.weightShift * 0.8 * activeCanine
    );

    const spineDir = nrm(sub(chest, pelvis), torsoFrame.z);
    const spineFrame = orthoFrame(spineDir, K.back);

    // Tucked lumbar waist + withers (exact b008b10!)
    const waistLift = (2.8 * (1 - up * 0.72) + 1.0) * activeCanine;
    const lumbar = add(lerpV(pelvis, chest, 0.45), spineFrame.y, waistLift);
    const withers = add(add(chest, spineFrame.y, 6.2 * (1 - up * 0.55)), spineFrame.z, -2.5 * (1 - up));

    const A = sk.headAxes;
    const headUnit = { x: nrm(A.x), y: nrm(A.y), z: nrm(A.z) };
    const hp = (x, y, z) => ({
      x: head.x + A.x.x * x + A.y.x * y + A.z.x * z,
      y: head.y + A.x.y * x + A.y.y * y + A.z.y * z,
      z: head.z + A.x.z * x + A.y.z * y + A.z.z * z,
    });

    const occiput = hp(0, -3.6, -5.2);
    const neckMid = add(
      lerpV(lerpV(chest, withers, 0.42), occiput, 0.52),
      torsoFrame.z,
      2.2 * (1 - up * 0.5) * activeCanine
    );

    // Continuous anatomical canine torso cross-section: croup -> tucked lumbar waist -> deep ribcage -> neck
    const fat = clamp(Math.pow(30 / max(len(sub(chest, pelvis)), 10), 0.22), 0.94, 1.1);
    const rp = mix(SPEC.torso.rp[0], SPEC.torso.rp[1], up) * fat;
    const rm = mix(SPEC.torso.rm[0], SPEC.torso.rm[1], up) * fat;
    const rc = mix(SPEC.torso.rc[0], SPEC.torso.rc[1], up) * fat;
    const rn = mix(SPEC.torso.rn[0], SPEC.torso.rn[1], up);
    const breathExpand = 1 + (isRoll ? 0 : 0.025 * motion.breath);

    const spineSample = (t) => {
      if (t <= 1.0) {
        const tc = clamp(t, 0, 1);
        let c = bez(pelvis, lumbar, chest, tc);
        const ax = nrm(
          sub(bez(pelvis, lumbar, chest, min(1, tc + 0.04)), bez(pelvis, lumbar, chest, max(0, tc - 0.04))),
          spineDir
        );
        const upDir = nrm(add(spineFrame.y, ax, -dot(spineFrame.y, ax)), spineFrame.y);
        const sideDir = nrm(cross(upDir, ax), spineFrame.x);

        const ribBell = Math.exp(-Math.pow((tc - 0.84) / 0.24, 2));
        const waistBell = Math.exp(-Math.pow((tc - 0.36) / 0.22, 2));
        const ventralShift = (-1.6 * ribBell + 1.9 * waistBell) * (1 - up * 0.65) * activeCanine;
        c = add(c, upDir, ventralShift);

        const baseR = (1 - tc) * (1 - tc) * rp + 2 * tc * (1 - tc) * rm + tc * tc * rc;
        const ribBreath = 1 + (breathExpand - 1) * ribBell;
        const rx = baseR * (1 - 0.14 * waistBell * activeCanine + 0.04 * ribBell) * ribBreath;
        const ry =
          baseR *
          (1 - 0.19 * waistBell * (1 - up * 0.55) * activeCanine + 0.14 * ribBell * (1 - up * 0.45)) *
          ribBreath;
        return { c, ax, up: upDir, side: sideDir, rx, ry };
      }
      const tn = clamp((t - 1.0) / 0.6, 0, 1);
      const c = bez(chest, neckMid, occiput, tn);
      const ax = nrm(
        sub(bez(chest, neckMid, occiput, min(1, tn + 0.05)), bez(chest, neckMid, occiput, max(0, tn - 0.05))),
        nrm(sub(occiput, chest))
      );
      const upDir = nrm(add(spineFrame.y, ax, -dot(spineFrame.y, ax)), torsoFrame.y);
      const sideDir = nrm(cross(upDir, ax), torsoFrame.x);
      const r = mix(rc * 0.92, rn, Math.pow(tn, 0.75));
      return { c, ax, up: upDir, side: sideDir, rx: r * 0.96, ry: r * 1.02 };
    };

    // 4-Segment Canine Forelimbs
    const buildFrontLeg = (L, side) => {
      const scapula = add(
        add(add(chest, torsoFrame.x, side * 6.8), spineFrame.y, 5.2 * (1 - up * 0.45)),
        spineFrame.z,
        -2.8 * (1 - up)
      );
      const canShoulder = add(
        add(add(chest, torsoFrame.x, side * 8.4), spineFrame.y, -3.2 * (1 - up * 0.5)),
        torsoFrame.z,
        3.8 * (1 - up * 0.35) + 3.5 * up
      );
      const shoulder = lerpV(L.hip, canShoulder, activeCanine);
      const paw = L.paw;
      const foot = L.foot;
      const toe = L.toe;

      const pawLift = smooth(paw.y - floor, 2.0, 12.5);
      const wristDir = nrm(lerpV(V(0, 1, 0), nrm(sub(shoulder, paw), V(0, 1, 0)), pawLift * 0.5), V(0, 1, 0));
      const wrist = add(paw, wristDir, mix(3.2, 4.3, pawLift));

      const lHum = mix(12.8, 11.5, up);
      const lFore = mix(14.5, 13.0, up);
      const elbowPole = nrm(
        add(add(add(V(0, 0, 0), torsoFrame.z, -1.0), torsoFrame.y, -0.32 * (1 - up)), torsoFrame.x, side * 0.16),
        V(0, 0, -1)
      );
      const canElbow = solve2BoneIK(shoulder, wrist, lHum, lFore, elbowPole);
      const elbow = lerpV(L.knee, canElbow, activeCanine);

      return {
        side,
        scapula,
        shoulder,
        elbow,
        wrist,
        paw,
        foot,
        toe,
        dir: L.dir,
        pawLift,
        rScap: SPEC.legs.front[0] * 0.92,
        rShld: SPEC.legs.front[0] * 0.96,
        rElb: SPEC.legs.front[1] * 0.88,
        rWri: SPEC.legs.front[2] * 0.84,
      };
    };

    // 4-Segment Digitigrade Wolf Z-Hindlimbs
    const buildHindLeg = (L, side) => {
      const canHip = add(
        add(add(pelvis, torsoFrame.x, side * (8.8 + 1.6 * up)), spineFrame.y, -0.6),
        torsoFrame.z,
        1.2 * (1 - up) + 2.0 * up
      );
      const hip = lerpV(L.hip, canHip, activeCanine);
      const paw = L.paw;
      const foot = L.foot;
      const toe = L.toe;
      const pawLift = smooth(paw.y - floor, 3, 14);

      const legVec = sub(paw, hip);
      const legDist = max(6, len(legVec));
      const legDown = nrm(legVec, V(0, -1, 0));
      let legFwd = add(torsoFrame.z, legDown, -dot(torsoFrame.z, legDown));
      if (len(legFwd) < 0.15) legFwd = add(spineFrame.z, legDown, -dot(spineFrame.z, legDown));
      legFwd = nrm(legFwd, torsoFrame.z);

      const stretchRelax = 1 - smooth(legDist, 28, 46) * 0.52;
      const stifleStand = add(
        add(add(hip, legDown, legDist * 0.4), legFwd, 8.6 * stretchRelax),
        torsoFrame.x,
        side * 1.4
      );
      const hockStand = add(
        add(add(hip, legDown, legDist * 0.72), legFwd, -7.8 * stretchRelax),
        torsoFrame.x,
        side * 0.5
      );
      if (hockStand.y < floor + 5.2 && activeCanine > 0.5) {
        hockStand.y = mix(hockStand.y, floor + 5.2, 0.75);
      }

      const stifleSit = add(add(add(hip, torsoFrame.z, 8.8), V(0, 1, 0), 2.4), torsoFrame.x, side * 4.4);
      const hockSit = add(add(V(hip.x, floor + 4.4, hip.z), torsoFrame.z, -2.2), torsoFrame.x, side * 2.6);

      const canStifle = lerpV(stifleStand, stifleSit, up);
      const canHock = lerpV(hockStand, hockSit, up);

      const fbHock = lerpV(L.knee, paw, 0.52);
      const stifle = lerpV(L.knee, canStifle, activeCanine);
      const hock = lerpV(fbHock, canHock, activeCanine);

      return {
        side,
        hip,
        stifle,
        hock,
        paw,
        foot,
        toe,
        dir: L.dir,
        pawLift,
        rHip: mix(SPEC.legs.back[0], SPEC.legs.backSit[0], up),
        rStifle: mix(SPEC.legs.back[1], SPEC.legs.backSit[1], up),
        rHock: SPEC.legs.back[2] * 0.88,
        rAnkle: SPEC.legs.back[2] * 0.82,
      };
    };

    const frontL = buildFrontLeg(raw.legFL, 1);
    const frontR = buildFrontLeg(raw.legFR, -1);
    const hindL = buildHindLeg(raw.legBL, 1);
    const hindR = buildHindLeg(raw.legBR, -1);

    // Tied-Plume Tail with living traveling wag wave + turn inertia
    const tn = raw.tail.length - 1;
    const bandU = SPEC.tail.bandAt;
    const tailR = (u) => {
      if (u <= bandU) {
        const k = u / bandU;
        const swell = sin(k * PI * 0.86);
        const pinch = 1 - SPEC.tail.pinch * smooth(k, 0.7, 1.0);
        return max(2.1, (SPEC.tail.baseR + SPEC.tail.swellR * swell) * pinch);
      }
      return 2.1;
    };

    const tailPts = [];
    const gndTail = (pose.tail && pose.tail.ground != null ? pose.tail.ground : 1) > 0.4;
    const wolfFlow = isRoll || isSleep ? 0 : 1 - up * 0.78;
    const tailOffset = sub(pelvis, raw.pelvis);
    const tRoot = add(raw.tail[0], tailOffset);
    const wagAmp = stateTag === 'purr360' ? 9.5 : stateTag === 'sit' ? 6.5 : 5.4;

    for (let i = 0; i <= tn; i++) {
      const u = i / max(1, tn);
      const rawP = add(raw.tail[i], tailOffset);
      if (wolfFlow > 0.02) {
        const sBack = 42.0 * u;
        const sUp =
          -4.0 * sin(u * PI * 0.92) +
          12.0 * Math.pow(u, 2.15) -
          1.4 * u +
          motion.bounceDrag * 3.8 * u * u;
        const wagWave = wagAmp * sin(motion.wagRad - u * 2.9);
        const turnLag = motion.turnDrag * 8.5 * u * u;
        const sSide = (6.8 * sin(u * PI * 1.12 - 0.32) + wagWave + turnLag) * Math.pow(u, 1.1);
        const wolfP = add(add(add(tRoot, torsoFrame.z, -sBack), torsoFrame.y, sUp), torsoFrame.x, sSide);
        const blended = lerpV(rawP, wolfP, wolfFlow * 0.78);
        const minY = floor + tailR(u) + 0.6;
        if (gndTail && blended.y < minY) blended.y = minY;
        tailPts.push(blended);
      } else {
        const p = rawP.y < floor + tailR(u) + 0.5 && gndTail ? V(rawP.x, floor + tailR(u) + 0.5, rawP.z) : rawP;
        tailPts.push(p);
      }
    }

    const jawAngle = clamp((pose.mouth ? pose.mouth.open : 0) + motion.jawBreath, 0, 1.15) * 0.52;

    // Pre-sample torso spine frames for fast 3D depth-mapped armor evaluation in paint()
    const spineLookup = [];
    for (let i = 0; i <= 16; i++) {
      const t = (i / 16) * 1.6;
      const sp = spineSample(t);
      spineLookup.push({ t, ...sp });
    }

    return {
      pelvis,
      lumbar,
      chest,
      withers,
      neckMid,
      occiput,
      head,
      hp,
      headUnit,
      torsoFrame,
      spineFrame,
      F,
      up,
      floor,
      isRoll,
      isSleep,
      jawAngle,
      motion,
      frontL,
      frontR,
      hindL,
      hindR,
      tailPts,
      tailR,
      spineSample,
      spineLookup,
      maneSegs: [],
      earFrames: [null, null],
      pawsMeta: [],
    };
  }

  // ==================== Native CatRig GA.form Builder (149 Slices < 220 Limit!) ====================

  function buildMalikethForm(sk, pose, g, opts) {
    const hi = Boolean(opts && opts.hi);
    const motion = pose._malikethMotion || sampleLivingMotion(pose);
    const anat = solveCanineAnatomy(sk, pose, motion);
    const { torsoFrame, spineFrame, headUnit, floor, isRoll, F } = anat;
    const A = sk.headAxes;
    const hs = VIEW_HEAD;
    const chains = [];

    // 1. Torso & Diagonal Neck (part 0 = BODY)
    const torsoList = [];
    const nb = hi ? 9 : 6;
    const nn = hi ? 5 : 4;
    for (let i = 0; i <= nb; i++) {
      const sp = anat.spineSample(i / nb);
      torsoList.push({
        p: sp.c,
        r: [sp.rx, sp.ry, (sp.rx + sp.ry) * 0.5],
        axes: [sp.side, sp.up, sp.ax],
      });
    }
    // Smooth canine withers crest joining ribcage, scapulae, and neck
    torsoList.push({
      p: anat.withers,
      r: [8.4, 7.4, 8.2],
      axes: [spineFrame.x, spineFrame.y, spineFrame.z],
    });
    for (let i = 1; i <= nn; i++) {
      const sp = anat.spineSample(1.0 + (i / nn) * 0.6);
      torsoList.push({
        p: sp.c,
        r: [sp.rx, sp.ry, (sp.rx + sp.ry) * 0.5],
        axes: [sp.side, sp.up, sp.ax],
      });
    }
    chains.push({ part: g.BODY, rim: 0, list: torsoList });

    // 2. Four Anatomical Canine Limbs + Wolf Paws (parts 1..4, rim: 1)
    const addPawGeom = (list, legIdx, partId, foot, dirLocal, pawLift, isFront) => {
      const fdRaw = nrm(F.vec(dirLocal), V(0, 0, 1));
      const sd = nrm(F.vec(nrm(cross(V(0, 1, 0), dirLocal), V(1, 0, 0))), V(1, 0, 0));
      const udBase = nrm(cross(fdRaw, sd), V(0, 1, 0));
      // Subtle living paw wrist flexion when lifted during stride or paw swipe!
      const flex = pawLift * 0.28;
      const fd = nrm(add(fdRaw, udBase, -flex), fdRaw);
      const ud = nrm(cross(fd, sd), udBase);
      list.push({
        p: foot,
        r: [SPEC.legs.paw[0], SPEC.legs.paw[1], SPEC.legs.paw[2]],
        axes: [sd, ud, fd],
      });
      anat.pawsMeta.push({ legIdx, partId, foot, sd, ud, fd, pawLift, isFront });
    };

    const frontEntries = [
      [0, 1, anat.frontL],
      [1, 2, anat.frontR],
    ];
    for (const [li, pid, fl] of frontEntries) {
      const list = [
        { p: fl.scapula, r: fl.rScap },
        { p: fl.shoulder, r: fl.rShld },
        { p: lerpV(fl.shoulder, fl.elbow, 0.52), r: mix(fl.rShld, fl.rElb, 0.52) },
        { p: fl.elbow, r: fl.rElb },
        { p: lerpV(fl.elbow, fl.wrist, 0.52), r: mix(fl.rElb, fl.rWri, 0.52) },
        { p: fl.wrist, r: fl.rWri },
        { p: fl.paw, r: fl.rWri * 1.04 },
      ];
      addPawGeom(list, li, pid, fl.foot, fl.dir, fl.pawLift, true);
      chains.push({ part: pid, rim: 1, list });
    }

    const hindEntries = [
      [2, 3, anat.hindL],
      [3, 4, anat.hindR],
    ];
    for (const [li, pid, hl] of hindEntries) {
      const list = [
        { p: hl.hip, r: hl.rHip },
        { p: lerpV(hl.hip, hl.stifle, 0.5), r: mix(hl.rHip, hl.rStifle, 0.52) },
        { p: hl.stifle, r: hl.rStifle },
        { p: lerpV(hl.stifle, hl.hock, 0.52), r: mix(hl.rStifle, hl.rHock, 0.52) },
        { p: hl.hock, r: hl.rHock },
        { p: lerpV(hl.hock, hl.paw, 0.52), r: mix(hl.rHock, hl.rAnkle, 0.52) },
        { p: hl.paw, r: hl.rAnkle },
      ];
      addPawGeom(list, li, pid, hl.foot, hl.dir, hl.pawLift, false);
      chains.push({ part: pid, rim: 1, list });
    }

    // 3. Plump Teardrop Tied-Plume Tail + Soft 3-Tuft Brush (part 5 = TAIL)
    const tn = anat.tailPts.length - 1;
    const bandU = SPEC.tail.bandAt;
    const maxSeg = max(2, Math.round(bandU * tn));
    const tailMain = [];
    const stepT = hi ? 1 : 2;
    for (let i = 0; i <= maxSeg; i += stepT) {
      tailMain.push({ p: anat.tailPts[i], r: anat.tailR(i / tn) });
    }
    if ((maxSeg % stepT) !== 0) {
      tailMain.push({ p: anat.tailPts[maxSeg], r: anat.tailR(maxSeg / tn) });
    }
    chains.push({ part: g.TAIL, rim: 1, list: tailMain });

    // Soft organic 3-tuft tail brush seamlessly emerging beyond the tie-ring!
    if (tn >= 4) {
      const bIdx = min(tn - 2, max(1, Math.round(bandU * tn)));
      const bPos = anat.tailPts[bIdx];
      const pMid = anat.tailPts[min(tn, bIdx + 2)];
      const pEnd = anat.tailPts[tn];
      const baseDir = nrm(sub(pMid, anat.tailPts[max(0, bIdx - 1)]), V(0, 0, -1));
      const endDir = nrm(sub(pEnd, pMid), baseDir);
      const tf = orthoFrame(endDir, V(0, 1, 0));
      const gndTail = (pose.tail && pose.tail.ground != null ? pose.tail.ground : 1) > 0.4;

      const wisps = [
        { len: 19.0, rMid: 5.2, spreadX: 0.03, curlX: 2.2, curlY: 2.2 },
        { len: 15.6, rMid: 4.1, spreadX: 0.25, curlX: 3.2, curlY: -1.1 },
        { len: 15.0, rMid: 3.9, spreadX: -0.24, curlX: -2.9, curlY: -1.6 },
      ];
      for (const wd of wisps) {
        const dir0 = nrm(add(add(endDir, tf.x, wd.spreadX), tf.y, wd.curlY * 0.04));
        const wList = [];
        const us = [0.0, 0.42, 0.96];
        const rs = [2.2, wd.rMid, 1.45];
        for (let si = 0; si < us.length; si++) {
          const u = us[si];
          const q = add(
            add(add(bPos, dir0, 0.5 + u * wd.len), tf.x, wd.curlX * u * u),
            tf.y,
            wd.curlY * sin(u * PI * 0.72)
          );
          if (gndTail && q.y < floor + rs[si] + 0.5) q.y = floor + rs[si] + 0.5;
          wList.push({ p: q, r: rs[si], free: !gndTail });
        }
        chains.push({ part: g.TAIL, rim: 0, list: wList });
      }
    }

    // 4. Canine Cranium + Gothic Crown Peak + Elongated Wolf Muzzle + Hinged Lower Jaw (part 6 = SKULL)
    const S = SPEC.skull;
    chains.push({
      part: g.SKULL,
      rim: 2,
      list: [{ p: anat.head, r: [S[0], S[1], S[2]], axes: [A.x, A.y, A.z] }],
    });
    // Sculpted subtle gothic V-hood crown peak ridge right on top-center forehead!
    chains.push({
      part: g.SKULL,
      rim: 0,
      list: [
        { p: anat.hp(0, 12.6, 5.2), r: [5.4, 5.8, 7.8], axes: [A.x, A.y, A.z], free: true },
        { p: anat.hp(0, 18.0, 3.6), r: [2.2, 2.8, 3.8], axes: [A.x, A.y, A.z], free: true },
      ],
    });
    // Upper elongated wolf muzzle + tapered nose bridge
    const snPos = anat.hp(SPEC.snout.pos[0], SPEC.snout.pos[1], SPEC.snout.pos[2]);
    const snR = SPEC.snout.radius;
    const bridgePos = anat.hp(0, SPEC.snout.pos[1] + 0.8, SPEC.snout.pos[2] + snR[2] * 0.52);
    chains.push({
      part: g.SKULL,
      rim: 0,
      list: [
        { p: snPos, r: [snR[0], snR[1], snR[2]], axes: [A.x, A.y, A.z] },
        { p: bridgePos, r: [snR[0] * 0.68, snR[1] * 0.72, snR[2] * 0.58], axes: [A.x, A.y, A.z] },
      ],
    });
    // Anatomically hinged 3D lower jaw rotating smoothly with pose.mouth.open!
    const jAng = anat.jawAngle;
    const cj = cos(jAng);
    const sj = sin(jAng);
    const jOffY = -2.2;
    const jOffZ = 10.6;
    const jY = -6.5 + jOffY * cj - jOffZ * sj;
    const jZ = 6.0 + jOffY * sj + jOffZ * cj;
    const jAy = add(V(A.y.x * cj, A.y.y * cj, A.y.z * cj), A.z, -sj);
    const jAz = add(V(A.y.x * sj, A.y.y * sj, A.y.z * sj), A.z, cj);
    chains.push({
      part: g.SKULL,
      rim: 0,
      list: [
        {
          p: anat.hp(0, jY, jZ),
          r: [snR[0] * 0.74, snR[1] * 0.6, snR[2] * 0.74],
          axes: [A.x, jAy, jAz],
        },
      ],
    });

    // 5. Massive 10-Plume Sweeping White Lion-Wolf Mane (TRUE 3D SDF in BODY, fused seamlessly!)
    const maneSc = isRoll ? 0.34 : 1.0;
    const swayBase = isRoll ? 0 : 0.055;
    for (let pi = 0; pi < SPEC.mane.length; pi++) {
      const pl = SPEC.mane[pi];
      const passes = pl.mirrorX ? [1, -1] : [1];
      for (const sgn of passes) {
        let orig;
        let wdir;
        let wup;
        let scB;
        const swayS = sin(motion.maneRad + sgn * 0.65 + pi * 0.42) * swayBase;
        const inertiaSide = motion.turnDrag * 0.16;
        const inertiaUp = motion.bounceDrag * 0.14;
        const windBack = -motion.speedDrag * 0.16;

        const dx = pl.dir[0] * sgn + swayS * 0.42 + inertiaSide;
        const dy = pl.dir[1] + swayS * 0.25 + inertiaUp;
        const dz = pl.dir[2] + windBack;

        if (pl.bone === 'head') {
          orig = anat.hp(pl.pos[0] * sgn, pl.pos[1], pl.pos[2] - 1.2);
          wdir = nrm(
            add(add(V(headUnit.x.x * dx, headUnit.x.y * dx, headUnit.x.z * dx), headUnit.y, dy), headUnit.z, dz)
          );
          wup = headUnit.y;
          scB = hs * maneSc;
        } else {
          const anchor = pl.bone === 'neck' ? anat.neckMid : anat.withers;
          orig = add(
            add(add(anchor, torsoFrame.x, pl.pos[0] * sgn), torsoFrame.y, pl.pos[1]),
            torsoFrame.z,
            pl.pos[2] - 1.8
          );
          wdir = nrm(
            add(
              add(V(torsoFrame.x.x * dx, torsoFrame.x.y * dx, torsoFrame.x.z * dx), torsoFrame.y, dy),
              torsoFrame.z,
              dz
            )
          );
          wup = torsoFrame.y;
          scB = maneSc;
        }

        const Ltot = pl.length * 1.08 * scB;
        const us = pl.length < 18 ? [0.0, 0.48, 0.96] : [0.0, 0.34, 0.68, 0.98];
        const rs =
          pl.length < 18
            ? [pl.radii[0] * 0.78 * scB, pl.radii[1] * 0.72 * scB, pl.radii[2] * scB]
            : [pl.radii[0] * 0.78 * scB, pl.radii[1] * 0.78 * scB, pl.radii[1] * 0.48 * scB, pl.radii[2] * scB];

        const pList = [];
        for (let si = 0; si < us.length; si++) {
          const u = us[si];
          const bend = pl.curve * Ltot * (u * u * 0.85 + sin(u * PI) * 0.14);
          const pCur = add(add(orig, wdir, u * Ltot), wup, bend);
          if (!isRoll && pCur.y < floor + rs[si] + 2.2) pCur.y = floor + rs[si] + 2.2;
          pList.push({ p: pCur, r: rs[si], free: true });
        }
        chains.push({ part: g.BODY, rim: 0, list: pList });
        // Store 3D bounding capsule of mane plume so paint() keeps mane plumes 100% pure creamy white over armor!
        const pStart = pList[0].p;
        const pMid = pList[min(1, pList.length - 1)].p;
        const pEnd = pList[pList.length - 1].p;
        anat.maneSegs.push({
          a: pStart,
          b: pMid,
          r0: rs[0] * 1.08,
          r1: rs[min(1, rs.length - 1)] * 1.08,
        });
        anat.maneSegs.push({
          a: pMid,
          b: pEnd,
          r0: rs[min(1, rs.length - 1)] * 1.08,
          r1: rs[rs.length - 1] * 1.15,
        });
      }
    }

    // No separate black ear armor flaps — keep earFrames empty so silhouette stays sleek & lion-mane framed!
    // Synchronize CatRig skeleton joints with our canine anatomy so native CatFX (AWOO!, hearts, Zzz, paw impacts),
    // loading spinner & Show Bones align 100%!
    sk.pelvis = anat.pelvis;
    sk.spine = anat.lumbar;
    sk.chest = anat.chest;
    sk.neck = anat.neckMid;
    sk.head = anat.head;
    sk.earL.base = anat.hp(11.6, 11.4, -2.0);
    sk.earL.tip = anat.hp(18.0, 18.0, -4.0);
    sk.earR.base = anat.hp(-11.6, 11.4, -2.0);
    sk.earR.tip = anat.hp(-18.0, 18.0, -4.0);
    sk.legFL.hip = anat.frontL.shoulder;
    sk.legFL.knee = anat.frontL.elbow;
    sk.legFR.hip = anat.frontR.shoulder;
    sk.legFR.knee = anat.frontR.elbow;
    sk.legBL.hip = anat.hindL.hip;
    sk.legBL.knee = anat.hindL.stifle;
    sk.legBR.hip = anat.hindR.hip;
    sk.legBR.knee = anat.hindR.stifle;
    for (let i = 0; i < min(sk.tail.length, anat.tailPts.length); i++) {
      sk.tail[i] = anat.tailPts[i];
      sk['tail' + i] = anat.tailPts[i];
    }

    sk._maliketh = anat;
    return chains;
  }

  // ==================== 3D Depth-Mapped Flush Skin-Textured Armor (calico.js Tech Upgraded!) ====================

  let paintSurface = null;
  function ensurePaintSurface(w, h) {
    if (!paintSurface) {
      if (typeof document !== 'undefined') {
        paintSurface = document.createElement('canvas');
      } else if (typeof OffscreenCanvas !== 'undefined') {
        paintSurface = new OffscreenCanvas(w, h);
      } else {
        return null;
      }
    }
    if (paintSurface.width !== w) paintSurface.width = w;
    if (paintSurface.height !== h) paintSurface.height = h;
    return paintSurface;
  }

  // Analytical subpixel anti-aliasing helpers
  function aaMask(d, aa) {
    return 1 - smooth(d, -aa, aa);
  }
  function aaStroke(d, hw, aa) {
    return 1 - smooth(abs(d) - hw, -aa, aa);
  }
  function blendRGB(dst, src, a) {
    if (a <= 0.001) return;
    if (a >= 0.999) {
      dst[0] = src[0];
      dst[1] = src[1];
      dst[2] = src[2];
      return;
    }
    dst[0] += (src[0] - dst[0]) * a;
    dst[1] += (src[1] - dst[1]) * a;
    dst[2] += (src[2] - dst[2]) * a;
  }

  function projectPolylineParam(p, pts, uKeys) {
    let bestD2 = 1e18;
    let bestU = 0;
    let bestProj = pts[0];
    let bestSeg = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dz = b.z - a.z;
      const l2 = dx * dx + dy * dy + dz * dz;
      const t = l2 > 1e-6 ? clamp(((p.x - a.x) * dx + (p.y - a.y) * dy + (p.z - a.z) * dz) / l2, 0, 1) : 0;
      const qx = a.x + dx * t;
      const qy = a.y + dy * t;
      const qz = a.z + dz * t;
      const ex = p.x - qx;
      const ey = p.y - qy;
      const ez = p.z - qz;
      const d2 = ex * ex + ey * ey + ez * ez;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestU = mix(uKeys[i], uKeys[i + 1], t);
        bestProj = { x: qx, y: qy, z: qz };
        bestSeg = i;
      }
    }
    return { u: bestU, d2: bestD2, q: bestProj, seg: bestSeg };
  }

  function minManeNormalizedDist(p, maneSegs) {
    let best = 99;
    for (let i = 0; i < maneSegs.length; i++) {
      const s = maneSegs[i];
      const dx = s.b.x - s.a.x;
      const dy = s.b.y - s.a.y;
      const dz = s.b.z - s.a.z;
      const l2 = dx * dx + dy * dy + dz * dz;
      const t = l2 > 1e-5 ? clamp(((p.x - s.a.x) * dx + (p.y - s.a.y) * dy + (p.z - s.a.z) * dz) / l2, 0, 1) : 0;
      const ex = p.x - (s.a.x + dx * t);
      const ey = p.y - (s.a.y + dy * t);
      const ez = p.z - (s.a.z + dz * t);
      const r = s.r0 + (s.r1 - s.r0) * t;
      const nd = (ex * ex + ey * ey + ez * ez) / max(1, r * r);
      if (nd < best) best = nd;
    }
    return sqrt(best);
  }

  function paintMalikethSkinArmor(ctx, rig, _pose, math, opts) {
    if (typeof ctx.drawImage !== 'function') return;
    const anat = rig._maliketh;
    if (!anat) return;

    const hi = Boolean(opts && opts.hi);
    const { depthAt, SE, CE } = math;
    const grid = math.grid();
    const { gw, gh, gx, gy, gs, field, sum } = grid;
    if (!gw || !gh || !field) return;

    const headAxes = rig.headAxes;
    const hx = headAxes.x;
    const hy = headAxes.y;
    const hz = headAxes.z;
    const invHx = 1 / max(1e-6, dot(hx, hx));
    const invHy = 1 / max(1e-6, dot(hy, hy));
    const invHz = 1 / max(1e-6, dot(hz, hz));

    const frontChains = [
      { pts: [anat.frontL.scapula, anat.frontL.shoulder, anat.frontL.elbow, anat.frontL.wrist, anat.frontL.paw], u: [0.0, 0.25, 0.52, 0.88, 1.0] },
      { pts: [anat.frontR.scapula, anat.frontR.shoulder, anat.frontR.elbow, anat.frontR.wrist, anat.frontR.paw], u: [0.0, 0.25, 0.52, 0.88, 1.0] },
    ];
    const hindChains = [
      {
        hl: anat.hindL,
        pts: [anat.hindL.hip, anat.hindL.stifle, anat.hindL.hock, anat.hindL.paw],
        u: [0.0, 0.37, 0.70, 1.0],
        kneeOut: nrm(
          add(
            add(sub(anat.hindL.stifle, lerpV(anat.hindL.hip, anat.hindL.hock, 0.45)), anat.torsoFrame.x, 3.6),
            anat.torsoFrame.z,
            2.4
          ),
          anat.torsoFrame.z
        ),
      },
      {
        hl: anat.hindR,
        pts: [anat.hindR.hip, anat.hindR.stifle, anat.hindR.hock, anat.hindR.paw],
        u: [0.0, 0.37, 0.70, 1.0],
        kneeOut: nrm(
          add(
            add(sub(anat.hindR.stifle, lerpV(anat.hindR.hip, anat.hindR.hock, 0.45)), anat.torsoFrame.x, -3.6),
            anat.torsoFrame.z,
            2.4
          ),
          anat.torsoFrame.z
        ),
      },
    ];
    const tailU = anat.tailPts.map((_, i) => i / max(1, anat.tailPts.length - 1));
    const spinePts = anat.spineLookup.map((s) => s.c);
    const spineU = anat.spineLookup.map((s) => s.t);

    // Paint bounding box derived cleanly from rig's native SDF grid bounds
    const x0 = gx;
    const y0 = gy;
    const spanW = gw * gs;
    const spanH = gh * gs;
    const step = hi ? 0.58 : 0.92;
    const width = max(1, Math.ceil(spanW / step));
    const height = max(1, Math.ceil(spanH / step));
    const surf = ensurePaintSurface(width, height);
    if (!surf) return;
    const pCtx = surf.getContext('2d');
    if (!pCtx || typeof pCtx.createImageData !== 'function') return;

    const pixels = pCtx.createImageData(width, height);
    const data = pixels.data;
    const totalPx = width * height;
    const validity = new Uint8Array(totalPx);
    const depthBuf = new Float32Array(totalPx);
    depthBuf.fill(-1e9);
    const matKind = new Uint8Array(totalPx); // 0=fur, 1=armor/painted, 2=unshaded(ink/inner)
    const out = [0, 0, 0];
    const aaT = step * 0.016;

    for (let j = 0; j < height; j++) {
      const sy = y0 + (j + 0.5) * step;
      const gj = clamp(Math.round((sy - gy) / gs), 0, gh - 1);
      const rowOff = gj * gw;
      for (let i = 0; i < width; i++) {
        const sx = x0 + (i + 0.5) * step;
        const gi = clamp(Math.round((sx - gx) / gs), 0, gw - 1);
        const gIdx = rowOff + gi;
        if (sum[gIdx] > 2.2) continue;

        // Exact frontmost part disambiguation using per-part SDF field + analytical depthAt!
        let bestPart = -1;
        let bestDepth = -1e8;
        for (let pid = 0; pid < 9; pid++) {
          if (field[pid][gIdx] > 2.8) continue;
          const d = depthAt(sx, sy, ~(1 << pid));
          if (d > bestDepth) {
            bestDepth = d;
            bestPart = pid;
          }
        }
        if (bestPart < 0 || bestDepth <= -1e8) continue;

        const cell = j * width + i;
        validity[cell] = 1;
        depthBuf[cell] = bestDepth;
        const px3 = { x: sx, y: bestDepth * SE - sy * CE, z: sy * SE + bestDepth * CE };
        let painted = false;
        out[0] = PAL.fur[0];
        out[1] = PAL.fur[1];
        out[2] = PAL.fur[2];

        // ---- PART 7 & 8: Armored Wolf Ears (Matte Charcoal + Crisp Gold Rim + Dark Inner Dish) ----
        if (bestPart === 7 || bestPart === 8) {
          const ef = anat.earFrames[bestPart - 7];
          if (ef) {
            const rel = sub(px3, ef.base);
            const vTip = clamp(dot(rel, ef.axis) / ef.len, 0, 1);
            const halfW = max(
              1.0,
              SPEC.ears.widthBase * VIEW_HEAD * (0.38 + 0.68 * sin(Math.pow(vTip, 0.72) * PI * 0.88)) * (1 - 0.84 * Math.pow(vTip, 1.9))
            );
            const uEdge = clamp(dot(rel, ef.lat) / halfW, -1.2, 1.2);
            const isFront = dot(rel, ef.front);

            out[0] = PAL.armor[0];
            out[1] = PAL.armor[1];
            out[2] = PAL.armor[2];

            // Crisp gold outer leaf trim
            const dRim = min(1.0 - abs(uEdge), 1.0 - vTip * 0.94);
            blendRGB(out, PAL.gold, aaMask(dRim - 0.14, 0.07));

            // Recessed darker inner ear bowl on front face
            if (isFront > -0.2) {
              const dInner = hypot(uEdge / 0.56, (vTip - 0.44) / 0.36) - 1.0;
              blendRGB(out, PAL.earInner, aaMask(dInner, 0.08));
            }
            painted = true;
          }
        }

        // ---- PART 6: Sharp-Peaked Wolf-Knight V-Hood Helmet + Pointed Cheek Guards (b008b10 Design!) ----
        else if (bestPart === 6) {
          const rel = sub(px3, anat.head);
          const lx = dot(rel, hx) * invHx;
          const ly = dot(rel, hy) * invHy;
          const lz = dot(rel, hz) * invHz;
          const ax = abs(lx);

          // Lower front V-hood visor edge (exact b008b10 sharp V-nose dipping down over snout bridge + brow wing flare!)
          const az = atan2(lx, max(-20, lz));
          const absAz = abs(az);
          let yRim;
          if (absAz < 0.78) {
            const u = absAz / 0.78;
            // Pointed V-dip over elongated snout bridge rising sharply to brow-wing arch!
            yRim = mix(-1.4, 3.8, Math.pow(u, 0.82)) - smooth(lz, 15, 27) * 1.1;
          } else {
            const u = min(1, (absAz - 0.78) / (1.72 - 0.78));
            yRim = mix(3.8, 10.2, u * u);
          }

          // Smoothly connected pointed cheek guards descending directly below the brow-wing corners (ZERO gap!)
          const cheekU = (ax - 12.8) / 4.0;
          const cheekDrop = Math.exp(-cheekU * cheekU) * smooth(lz, -2.0, 5.2) * (1 - smooth(lz, 11.2, 16.0)) * 10.6;
          const yBot = yRim - cheekDrop;

          // Front snout tip cutoff (pointed V beak ends cleanly just above the black nose at lz ~ 25.5!)
          const snoutTipZ = 25.4 - ax * 0.95;
          const dTip = lz - snoutTipZ;
          // Rear crown cutoff (merges cleanly under white lion-wolf mane at back of head!)
          const dBack = -11.5 - ly * 0.35 - lz;
          const dBottom = yBot - ly;
          const dMask = max(dBottom, max(dTip, dBack));

          const aaH = step * 0.85;
          const mMask = aaMask(dMask, aaH);
          if (mMask > 0.002 || abs(dMask) < 1.8) {
            const hCol = [PAL.armor[0], PAL.armor[1], PAL.armor[2]];
            // Refined crisp gold V-visor & cheek-guard lower trim rim
            const dGoldRim = abs(max(dBottom, dTip) + 0.95) - 0.56;
            const goldRimMask = aaMask(dGoldRim, aaH * 0.75) * smooth(lz, -4.0, 2.5);
            blendRGB(hCol, PAL.gold, goldRimMask);

            // Single crisp gold center crest ridge running from V-nose tip up over the gothic crown peak!
            const crestMask = aaStroke(lx, 0.48, aaH * 0.65) * smooth(lz, -6.5, 0.5);
            blendRGB(hCol, PAL.gold, crestMask);

            // Clean subtle golden eyebrow dots with generous breathing room above the V-visor rim!
            const dDot = hypot((ax - 4.5) / 1.15, (ly - 5.2) / 0.72) - 1.0;
            if (lz > 10.5) {
              blendRGB(hCol, PAL.gold, aaMask(dDot, 0.32));
            }

            blendRGB(out, hCol, mMask);
            // Crisp comic ink contour cleanly separating the V-hood helmet from creamy white wolf fur!
            blendRGB(out, PAL.ink, aaStroke(dMask, 0.62, aaH * 0.75) * 0.96);
            painted = true;
          }
        }

        // ---- PART 0: Torso & Neck (Flush Scalloped Chest Cuirass + White Belly + Pelvis V-Guard; Mane Stays Pure White!) ----
        else if (bestPart === 0) {
          const spHit = projectPolylineParam(px3, spinePts, spineU);
          const t = spHit.u;
          const sp = anat.spineSample(t);
          const rel = sub(px3, sp.c);
          const vy = -dot(rel, sp.up) / max(1, sp.ry); // +1 ventral belly, -1 dorsal back
          const vx = dot(rel, sp.side) / max(1, sp.rx); // +-1 left/right flanks
          const dTorso = hypot(vx, vy);
          const dMane = minManeNormalizedDist(px3, anat.maneSegs);

          // If this 3D surface point belongs to an overlying white mane plume (or dorsal upper-back mane cape), keep pure white!
          const dorsalManeGuard = vy < -0.25 && t > 0.48 && dMane < 1.38;
          if (!dorsalManeGuard && !(dMane < 1.18 && dMane < dTorso * 1.04)) {
            const ang = atan2(vx, vy);
            const cA = cos(ang); // +1 front/ventral belly, -1 dorsal back
            const sA = sin(ang); // +-1 flanks
            const frontW = max(0, cA);
            const scallop = cos(ang * 6) * 0.044;
            const shU = (abs(sA) - 0.94) / 0.23;
            const shoulderZone = Math.exp(-shU * shU) * (0.45 + 0.55 * frontW);

            // 1. Scalloped Chest Cuirass (sleeveless armholes reveal white shoulders; arches cleanly above white tucked belly!)
            const tLow = 0.55 + frontW * 0.06 + scallop + shoulderZone * 0.14;
            const tHigh = 1.04 + frontW * 0.14 - shoulderZone * 0.12;
            const dCuirass = max(tLow - t, t - tHigh);
            const mCuirass = aaMask(dCuirass, aaT);

            // 2. Pelvis Waist V-Guard Armor (ZERO back sash; leaves generous fluffy white tummy exposed!)
            const vDip = Math.pow(frontW, 1.5) * 0.09;
            const hipU = (abs(sA) - 0.92) / 0.25;
            const hipCut = Math.exp(-hipU * hipU) * 0.05;
            const tWLow = -0.04 - vDip + hipCut;
            const tWHigh = 0.18 - vDip * 0.25;
            const dWaist = max(tWLow - t, t - tWHigh);
            const mWaist = aaMask(dWaist, aaT);

            // Cute subtle belly curve mark on exposed tucked white tummy
            if (cA > 0.62 && t > 0.22 && t < 0.54) {
              const bx = sA * 4.5;
              const by = (t - 0.37) * 8.0 + 0.14 * bx * bx;
              const bellyArc = aaStroke(by, 0.13, 0.1) * (1 - smooth(abs(bx), 0.55, 0.9));
              if (bellyArc > 0.01) {
                blendRGB(out, PAL.bellyMark, bellyArc * 0.72);
                painted = true;
              }
            }

            if (mCuirass > 0.002 || abs(dCuirass) < 0.045) {
              const cCol = [PAL.armor[0], PAL.armor[1], PAL.armor[2]];
              const tLowGold = mix(tLow, tHigh, 0.14);
              const tMidGold = mix(tLow, tHigh, 0.54);
              blendRGB(cCol, PAL.gold, aaStroke(t - tLowGold, 0.013, aaT));
              blendRGB(cCol, PAL.gold, aaStroke(t - tMidGold, 0.015, aaT));
              blendRGB(cCol, PAL.gold, aaStroke(t - (tHigh - 0.024), 0.017, aaT));
              blendRGB(out, cCol, mCuirass);
              blendRGB(out, PAL.ink, aaStroke(dCuirass, 0.016, aaT) * 0.95);
              painted = true;
            }

            if (mWaist > 0.002 || abs(dWaist) < 0.045) {
              const wCol = [PAL.armor[0], PAL.armor[1], PAL.armor[2]];
              blendRGB(wCol, PAL.gold, aaStroke(t - (tWHigh - 0.022), 0.015, aaT));
              blendRGB(wCol, PAL.gold, aaStroke(t - (tWLow + 0.024), 0.012, aaT));
              blendRGB(out, wCol, mWaist);
              blendRGB(out, PAL.ink, aaStroke(dWaist, 0.016, aaT) * 0.95);
              painted = true;
            }
          }
        }

        // ---- PART 1 & 2: Forelimbs (Clean White Shoulder/Elbow/Paw + Flush Striped Forearm Bracer & Upper Cuff) ----
        else if (bestPart === 1 || bestPart === 2) {
          const fc = frontChains[bestPart - 1];
          const hit = projectPolylineParam(px3, fc.pts, fc.u);
          const t = hit.u;

          const dBracer = max(0.56 - t, t - 0.84);
          const mBracer = aaMask(dBracer, aaT * 1.3);
          if (mBracer > 0.002 || abs(dBracer) < 0.045) {
            const bCol = [PAL.armor[0], PAL.armor[1], PAL.armor[2]];
            blendRGB(bCol, PAL.gold, aaStroke(t - 0.615, 0.013, aaT * 1.1));
            blendRGB(bCol, PAL.gold, aaStroke(t - 0.785, 0.013, aaT * 1.1));
            blendRGB(out, bCol, mBracer);
            blendRGB(out, PAL.ink, aaStroke(dBracer, 0.015, aaT * 1.1) * 0.95);
            painted = true;
          }

          const dUpper = max(0.32 - t, t - 0.45);
          const mUpper = aaMask(dUpper, aaT * 1.3);
          if (mUpper > 0.002 || abs(dUpper) < 0.04) {
            const uCol = [PAL.armor[0], PAL.armor[1], PAL.armor[2]];
            blendRGB(uCol, PAL.gold, aaStroke(t - 0.385, 0.013, aaT * 1.1));
            blendRGB(out, uCol, mUpper);
            blendRGB(out, PAL.ink, aaStroke(dUpper, 0.014, aaT * 1.1) * 0.92);
            painted = true;
          }
        }

        // ---- PART 3 & 4: Hindlimbs (Muscular Thigh Armor + Flush Gold Diamond Knee Plate + White Hock + Ankle Greave) ----
        else if (bestPart === 3 || bestPart === 4) {
          const hc = hindChains[bestPart - 3];
          const hit = projectPolylineParam(px3, hc.pts, hc.u);
          const t = hit.u;

          // Thigh wrap (hip -> stifle)
          const dThigh = max(0.05 - t, t - 0.34);
          const mThigh = aaMask(dThigh, aaT * 1.3);
          if (mThigh > 0.002 || abs(dThigh) < 0.045) {
            const tCol = [PAL.armor[0], PAL.armor[1], PAL.armor[2]];
            blendRGB(tCol, PAL.gold, aaStroke(t - 0.155, 0.013, aaT * 1.1));
            blendRGB(tCol, PAL.gold, aaStroke(t - 0.285, 0.013, aaT * 1.1));
            blendRGB(out, tCol, mThigh);
            blendRGB(out, PAL.ink, aaStroke(dThigh, 0.015, aaT * 1.1) * 0.95);
            painted = true;
          }

          // Iconic Gold-Framed Diamond Knee Plate painted FLUSH squarely on forward-outer stifle!
          if (t > 0.22 && t < 0.52) {
            const segA = hc.pts[min(1, hit.seg)];
            const segB = hc.pts[min(2, hit.seg + 1)];
            const legAx = nrm(sub(segB, segA), V(0, -1, 0));
            const kOut = nrm(add(hc.kneeOut, legAx, -dot(hc.kneeOut, legAx)), hc.kneeOut);
            const kSide = nrm(cross(legAx, kOut), anat.torsoFrame.x);
            const radV = nrm(sub(px3, hit.q), kOut);
            const cA = dot(radV, kOut);
            const sA = dot(radV, kSide);
            if (cA > 0.08) {
              const du = (t - 0.37) / 0.115;
              const dv = sA / 0.64;
              const dDia = abs(du) + abs(dv) - 1.0;
              const mDia = aaMask(dDia, 0.14);
              if (mDia > 0.002 || abs(dDia) < 0.26) {
                const dCol = [PAL.armor[0], PAL.armor[1], PAL.armor[2]];
                blendRGB(dCol, PAL.gold, aaStroke(dDia + 0.15, 0.12, 0.11));
                blendRGB(out, dCol, mDia);
                blendRGB(out, PAL.ink, aaStroke(dDia, 0.12, 0.11) * 0.96);
                painted = true;
              }
            }
          }

          // Sleek charcoal-gold ankle greave on vertical metatarsus (hock -> paw), leaving white furry hock above!
          const dGreave = max(0.74 - t, t - 0.90);
          const mGreave = aaMask(dGreave, aaT * 1.3);
          if (mGreave > 0.002 || abs(dGreave) < 0.045) {
            const gCol = [PAL.armor[0], PAL.armor[1], PAL.armor[2]];
            blendRGB(gCol, PAL.gold, aaStroke(t - 0.85, 0.013, aaT * 1.1));
            blendRGB(out, gCol, mGreave);
            blendRGB(out, PAL.ink, aaStroke(dGreave, 0.015, aaT * 1.1) * 0.95);
            painted = true;
          }
        }

        // ---- PART 5: Tied-Plume Tail (Flush Charcoal-and-Gold Tie Ring at the Pinch!) ----
        else if (bestPart === 5) {
          const hit = projectPolylineParam(px3, anat.tailPts, tailU);
          const u = hit.u;
          const bandAt = SPEC.tail.bandAt - 0.025;
          const dBand = abs(u - bandAt) - 0.056;
          const mBand = aaMask(dBand, aaT * 1.3);
          if (mBand > 0.002 || abs(dBand) < 0.042) {
            const rCol = [PAL.armor[0], PAL.armor[1], PAL.armor[2]];
            blendRGB(rCol, PAL.gold, aaStroke(u - (bandAt - 0.03), 0.012, aaT * 1.0));
            blendRGB(rCol, PAL.gold, aaStroke(u - (bandAt + 0.03), 0.012, aaT * 1.0));
            blendRGB(out, rCol, mBand);
            blendRGB(out, PAL.ink, aaStroke(dBand, 0.015, aaT * 1.0) * 0.95);
            painted = true;
          }
        }

        const idx = cell * 4;
        data[idx] = Math.round(out[0]);
        data[idx + 1] = Math.round(out[1]);
        data[idx + 2] = Math.round(out[2]);
        data[idx + 3] = 255;
        matKind[cell] = painted ? 1 : 0;
      }
    }

    // Pass 2: Analytical 3D Depth-Gradient Cel Shading + Soft Cast Self-Shadows (Exact b008b10 Mauve Fur & Crisp Armor Shading!)
    // Camera-space upper-left key light matching CatRig & b008b10
    const lx = -0.44;
    const ly = -0.60;
    const lz = 0.66;
    const inv2Step = 0.5 / step;
    const rawShade = new Float32Array(totalPx);
    for (let j = 1; j < height - 1; j++) {
      const row = j * width;
      for (let i = 1; i < width - 1; i++) {
        const cell = row + i;
        if (!validity[cell]) continue;
        const dC = depthBuf[cell];
        const dL = validity[cell - 1] ? depthBuf[cell - 1] : dC;
        const dR = validity[cell + 1] ? depthBuf[cell + 1] : dC;
        const dU = validity[cell - width] ? depthBuf[cell - width] : dC;
        const dD = validity[cell + width] ? depthBuf[cell + width] : dC;
        // Clamp cross-part depth jumps so normals stay smooth inside each limb/mane/head
        const gxD = clamp((dR - dL) * inv2Step, -2.0, 2.0);
        const gyD = clamp((dD - dU) * inv2Step, -2.0, 2.0);
        const invN = 1 / sqrt(gxD * gxD + gyD * gyD + 1);
        const ndl = (-gxD * lx - gyD * ly + lz) * invN;

        // Soft 2-tap cast self-shadow toward upper-left key light
        let sh = 0;
        const s1 = max(1, Math.round(4.0 / step));
        const s2 = max(2, Math.round(8.5 / step));
        if (i >= s1 && j >= s1) {
          const dTap = depthBuf[(j - s1) * width + (i - s1)];
          if (dTap > dC + 3.4) sh = max(sh, clamp((dTap - dC - 3.4) / 7.5, 0, 0.6));
        }
        if (i >= s2 && j >= s2) {
          const dTap2 = depthBuf[(j - s2) * width + (i - s2)];
          if (dTap2 > dC + 6.8) sh = max(sh, clamp((dTap2 - dC - 6.8) / 8.5, 0, 0.5));
        }

        rawShade[cell] = clamp(1 - smooth(ndl - sh * 0.52, -0.02, 0.26), 0, 1);
      }
    }

    // Smooth 3x3 valid-pixel filter on shade field so cel shadows read as silky hand-painted washes!
    for (let j = 1; j < height - 1; j++) {
      const row = j * width;
      for (let i = 1; i < width - 1; i++) {
        const cell = row + i;
        if (!validity[cell]) continue;
        let acc = rawShade[cell] * 2;
        let wSum = 2;
        const nbs = [cell - 1, cell + 1, cell - width, cell + width, cell - width - 1, cell - width + 1, cell + width - 1, cell + width + 1];
        for (let k = 0; k < 8; k++) {
          const nb = nbs[k];
          if (validity[nb]) {
            acc += rawShade[nb];
            wSum += 1;
          }
        }
        const shadeAmt = acc / wSum;
        if (shadeAmt <= 0.01) continue;
        const idx = cell * 4;
        if (matKind[cell] === 0) {
          // Creamy white fur -> warm dusty-rose/mauve cel shadow (#DFCDD1, exact b008b10!)
          data[idx] = Math.round(mix(data[idx], PAL.furShade[0], shadeAmt));
          data[idx + 1] = Math.round(mix(data[idx + 1], PAL.furShade[1], shadeAmt));
          data[idx + 2] = Math.round(mix(data[idx + 2], PAL.furShade[2], shadeAmt));
        } else {
          // Charcoal armor & burnished gold -> crisp deeper tone (without washing out ink!)
          const k = 1 - shadeAmt * 0.25;
          data[idx] = Math.round(data[idx] * k);
          data[idx + 1] = Math.round(data[idx + 1] * k);
          data[idx + 2] = Math.round(data[idx + 2] * k);
        }
      }
    }

    // Dilate painted edge samples 1px outward into outline margin (like calico.js!) so armor meets silhouette cleanly
    const offsets = [-1, 1, -width, width, -width - 1, -width + 1, width - 1, width + 1];
    for (let j = 1; j < height - 1; j++) {
      for (let i = 1; i < width - 1; i++) {
        const at = j * width + i;
        if (validity[at]) continue;
        let best = -1;
        for (let k = 0; k < offsets.length; k++) {
          const nb = at + offsets[k];
          if (validity[nb] && data[nb * 4 + 3] === 255) {
            best = nb;
            break;
          }
        }
        if (best >= 0) {
          const dst = at * 4;
          const src = best * 4;
          data[dst] = data[src];
          data[dst + 1] = data[src + 1];
          data[dst + 2] = data[src + 2];
          data[dst + 3] = 255;
        }
      }
    }

    pCtx.putImageData(pixels, 0, 0);
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(surf, x0, y0, width * step, height * step);
    ctx.restore();
  }

  // ==================== Crisp Vector Comic Ink Contour, Wolf Muzzle Face & Plush Paw Details ====================

  function tracePoly(ctx, pts, closed) {
    if (pts.length < 2) return;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    if (closed) ctx.closePath();
  }

  function drawComicOuterContour(ctx, _rig, _pose, g) {
    const grid = g.grid();
    if (!grid || !grid.sum) return;
    const loops = g.trace(grid.sum, 0.22, 1);
    if (!loops || !loops.length) return;
    ctx.save();
    ctx.strokeStyle = PAL.hexOutline;
    ctx.lineWidth = 1.85;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    g.curves(ctx, loops);
    ctx.stroke();
    ctx.restore();
  }

  function drawMalikethFaceAndPaws(ctx, rig, pose, g) {
    const anat = rig._maliketh;
    if (!anat) return;
    const { project, depthAt, SE, CE } = g;
    const stateTag = anat.motion.stateTag;

    // 1. Plush Wolf Paw Details (rosy-pink palm pads & toe-beans + cute dark claws)
    const isFlipped = abs(pose.root.roll || 0) > 0.65;
    for (const pm of anat.pawsMeta) {
      const qFoot = project(pm.foot);
      if (depthAt(qFoot.x, qFoot.y, 1 << pm.partId) > qFoot.depth + 3.2) continue;

      const pawFacing = pm.fd.y * SE + pm.fd.z * CE;
      const isRaised = pm.foot.y > anat.floor + 8.5;
      const showFullPad =
        isFlipped ||
        isRaised ||
        stateTag === 'sit' ||
        stateTag === 'loading' ||
        stateTag === 'sleep' ||
        stateTag === 'lieDown' ||
        stateTag === 'purr360' ||
        (pm.isFront && pawFacing > 0.35 && stateTag === 'stretch');

      const sdQ = project(add(pm.foot, pm.sd, 1));
      const rot = atan2(sdQ.y - qFoot.y, sdQ.x - qFoot.x);

      ctx.save();
      // Subtle cute dark wolf claws at tips of the 3 toes
      ctx.fillStyle = PAL.hexOutline;
      const clawCoords = [
        [-2.7, 4.3],
        [0.0, 5.2],
        [2.7, 4.3],
      ];
      for (const [ox, oz] of clawCoords) {
        const cBase = add(add(add(pm.foot, pm.sd, ox), pm.fd, oz), pm.ud, -0.5);
        const cTip = project(add(add(cBase, pm.fd, 1.9), pm.ud, -0.8));
        if (depthAt(cTip.x, cTip.y, 1 << pm.partId) > cTip.depth + 2.8) continue;
        const c0 = project(add(cBase, pm.sd, -0.52));
        const c1 = project(add(cBase, pm.sd, 0.52));
        ctx.beginPath();
        ctx.moveTo(c0.x, c0.y);
        ctx.lineTo(c1.x, c1.y);
        ctx.lineTo(cTip.x, cTip.y);
        ctx.closePath();
        ctx.fill();
      }

      if (showFullPad) {
        const padCenterW = isFlipped
          ? add(add(pm.foot, pm.ud, -1.3), pm.fd, 0.35)
          : add(add(pm.foot, pm.fd, 1.8), pm.ud, -0.4);
        const padC = project(padCenterW);
        if (depthAt(padC.x, padC.y, 1 << pm.partId) < padC.depth + 2.8) {
          ctx.fillStyle = PAL.hexPad;
          ctx.beginPath();
          ctx.ellipse(padC.x, padC.y + 0.25, 2.55, 1.9, rot, 0, TAU);
          ctx.fill();
          const beans = [
            [-2.45, 2.1],
            [0.0, 2.9],
            [2.45, 2.1],
          ];
          for (const [ox, oz] of beans) {
            const bp = project(
              add(add(add(pm.foot, pm.sd, ox), pm.fd, oz + 0.6), pm.ud, isFlipped ? -1.2 : -0.25)
            );
            ctx.beginPath();
            ctx.arc(bp.x, bp.y, 1.32, 0, TAU);
            ctx.fill();
          }
        }
      }
      ctx.restore();
    }

    // 2. Canine Muzzle Face: Rounded-Triangle Wolf Nose + Hinged-Jaw Mouth (`AWOO!`) + Blep Tongue + Blush
    const headFwd = anat.headUnit.z;
    const headFacing = headFwd.y * SE + headFwd.z * CE;
    const skullSkip = 1 << g.SKULL;

    if (headFacing > -0.22) {
      const nPos = anat.hp(SPEC.snout.nosePos[0], SPEC.snout.nosePos[1], SPEC.snout.nosePos[2]);
      const nq = project(nPos);
      const vis = smooth(headFacing, -0.22, 0.18);
      if (vis > 0.05 && depthAt(nq.x, nq.y, skullSkip) < nq.depth + 3.2) {
        ctx.save();
        ctx.globalAlpha *= vis;
        ctx.fillStyle = PAL.hexOutline;
        const nr = SPEC.snout.noseRadius;
        ctx.beginPath();
        ctx.moveTo(nq.x - nr * 1.12, nq.y - nr * 0.35);
        ctx.quadraticCurveTo(nq.x, nq.y - nr * 0.82, nq.x + nr * 1.12, nq.y - nr * 0.35);
        ctx.quadraticCurveTo(nq.x + nr * 0.85, nq.y + nr * 0.55, nq.x, nq.y + nr * 0.88);
        ctx.quadraticCurveTo(nq.x - nr * 0.85, nq.y + nr * 0.55, nq.x - nr * 1.12, nq.y - nr * 0.35);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      const rawMo = clamp((pose.mouth ? pose.mouth.open : 0) + anat.motion.jawBreath * 0.4, 0, 1.15);
      const happy = clamp((pose.eyes && pose.eyes.happy) || 0, 0, 1);
      const purr = clamp((pose.fx && pose.fx.purr) || 0, 0, 1);
      const hearts = clamp((pose.fx && pose.fx.hearts) || 0, 0, 1);
      const meowFx = clamp((pose.fx && pose.fx.meow) || 0, 0, 1);
      const isRestClosed =
        stateTag === 'sleep' || stateTag === 'lieDown' || stateTag === 'roll' || stateTag === 'spinFall';
      const joySignal = clamp(max(happy, purr * 0.94, hearts * 0.94), 0, 1);
      const isHowl = meowFx > 0.08 || (stateTag === 'meow' && joySignal < 0.25);
      const mo = isRestClosed && rawMo < 0.35 && meowFx <= 0.05
        ? 0
        : isHowl
          ? clamp(max(rawMo, meowFx * 0.92), 0, 1.05)
          : clamp(max(rawMo, smooth(joySignal, 0.22, 0.72) * 0.54), 0, 1.0);
      const tongueDesire = isRestClosed || isHowl
        ? 0
        : clamp(
            max(
              smooth(max(joySignal, stateTag === 'purr360' ? 0.78 : 0), 0.28, 0.76) * 0.96,
              smooth(rawMo, 0.24, 0.72) * 0.84
            ),
            0,
            1
          );
      const tongueExt = clamp(tongueDesire * smooth(mo, 0.18, 0.48), 0, 1);
      const fangFac = isHowl ? smooth(mo, 0.22, 0.62) : smooth(mo, 0.38, 0.86) * 0.42;
      const sPos = SPEC.snout.pos;
      const sRad = SPEC.snout.radius;

      const mouth3D = (u, v, zExtra = 0.45) => {
        const nx = u / max(1, sRad[0]);
        const ny = (v + 0.8) / max(1, sRad[1]);
        const rad2 = nx * nx + ny * ny;
        const lz = sRad[2] * 0.74 * sqrt(max(0.14, 1 - min(0.86, rad2 * 0.84))) + zExtra;
        return project(anat.hp(sPos[0] + u, sPos[1] - sRad[1] * 0.45 - mo * 0.8 + v, sPos[2] + lz));
      };

      const mCenter = mouth3D(0, -1.0);
      const mVis = smooth(headFacing, -0.12, 0.22);

      if (mVis > 0.05 && depthAt(mCenter.x, mCenter.y, skullSkip) < mCenter.depth + 3.4) {
        ctx.save();
        ctx.globalAlpha *= mVis;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        if (mo > 0.04) {
          const cav = smooth(mo, 0.04, 0.92);
          const mw = mix(2.8, 7.2, sqrt(cav));
          const mhTop = mix(0.45, 1.55, cav);
          const mhBot = mix(0.95, 9.2, cav);
          const segs = 22;
          const rimPts = [];
          for (let i = 0; i < segs; i++) {
            const a = (i / segs) * TAU;
            const s = sin(a);
            const u = cos(a) * mw * (s < 0 ? 0.88 : 1.0);
            const v = (s > 0 ? s * mhTop : s * mhBot) + 0.5;
            rimPts.push(mouth3D(u, v, 0.45));
          }
          tracePoly(ctx, rimPts, true);
          ctx.fillStyle = PAL.hexMouth;
          ctx.fill();

          if (mo > 0.10) {
            const tVis = smooth(mo, 0.10, 0.34);
            const tW = mw * mix(0.48, 0.62, tongueExt) * tVis;
            const tTop = mix(-mhBot * 0.22, -mhBot * 0.10, tongueExt);
            const tBot = -mhBot * mix(0.76, 0.88, tongueExt) - 4.4 * tongueExt;
            const tPts = [];
            for (let i = 0; i < 18; i++) {
              const a = (i / 18) * TAU;
              const ca = cos(a);
              const sa = sin(a);
              const u = ca * tW * (sa < 0 ? mix(0.92, 0.82, -sa) : 0.96);
              const v = sa > 0 ? mix(tTop, (tTop + tBot) * 0.45, 1 - sa) : mix((tTop + tBot) * 0.45, tBot, -sa);
              tPts.push(mouth3D(u, v, 0.55 + 0.45 * tongueExt * max(0, -sa)));
            }
            tracePoly(ctx, tPts, true);
            ctx.fillStyle = PAL.hexTongue;
            ctx.fill();
            if (tongueExt > 0.18) {
              ctx.strokeStyle = PAL.hexOutline;
              ctx.lineWidth = 1.25 * smooth(tongueExt, 0.18, 0.55);
              ctx.stroke();
              const g0 = mouth3D(0, mix(tTop, tBot, 0.18), 0.72);
              const g1 = mouth3D(0, mix(tTop, tBot, 0.76), 0.85);
              ctx.strokeStyle = 'rgba(165, 58, 82, 0.42)';
              ctx.lineWidth = 1.05;
              ctx.beginPath();
              ctx.moveTo(g0.x, g0.y);
              ctx.lineTo(g1.x, g1.y);
              ctx.stroke();
            }
          }

          if (fangFac > 0.06) {
            ctx.fillStyle = '#FFFFFF';
            for (const s of [1, -1]) {
              const f0 = mouth3D(s * mw * 0.64, mhTop * 0.42, 0.6);
              const f1 = mouth3D(s * mw * 0.28, mhTop * 0.62, 0.6);
              const f2 = mouth3D(s * mw * 0.46, mix(mhTop * 0.35, -mhBot * 0.32, fangFac), 0.6);
              ctx.beginPath();
              ctx.moveTo(f0.x, f0.y);
              ctx.lineTo(f1.x, f1.y);
              ctx.lineTo(f2.x, f2.y);
              ctx.closePath();
              ctx.fill();

              if (isHowl && fangFac > 0.22) {
                const lf0 = mouth3D(s * mw * 0.48, -mhBot * 0.82, 0.6);
                const lf1 = mouth3D(s * mw * 0.22, -mhBot * 0.88, 0.6);
                const lf2 = mouth3D(s * mw * 0.35, mix(-mhBot * 0.8, -mhBot * 0.44, fangFac), 0.6);
                ctx.beginPath();
                ctx.moveTo(lf0.x, lf0.y);
                ctx.lineTo(lf1.x, lf1.y);
                ctx.lineTo(lf2.x, lf2.y);
                ctx.closePath();
                ctx.fill();
              }
            }
          }

          tracePoly(ctx, rimPts, true);
          ctx.strokeStyle = PAL.hexOutline;
          ctx.lineWidth = 1.55;
          ctx.stroke();
        }

        const lipPart = smooth(mo, 0.04, 0.52);
        const spread = mix(1.0, 1.18, lipPart);
        const lift = lipPart * 0.95 + happy * 0.5;
        const mL = mouth3D(4.4 * spread, 0.5 + lift);
        const mCL = mouth3D(2.2 * spread, mix(-2.0, -0.35, lipPart) + lift * 0.35);
        const mM = mouth3D(0.0, 0.25 + lift * 0.55);
        const mCR = mouth3D(-2.2 * spread, mix(-2.0, -0.35, lipPart) + lift * 0.35);
        const mR = mouth3D(-4.4 * spread, 0.5 + lift);
        ctx.strokeStyle = PAL.hexOutline;
        ctx.lineWidth = 1.55;
        ctx.beginPath();
        ctx.moveTo(nq.x, nq.y + SPEC.snout.noseRadius * 0.72);
        ctx.lineTo(mM.x, mM.y);
        ctx.moveTo(mL.x, mL.y);
        ctx.quadraticCurveTo(mCL.x, mCL.y, mM.x, mM.y);
        ctx.quadraticCurveTo(mCR.x, mCR.y, mR.x, mR.y);
        ctx.stroke();
        ctx.restore();
      }

      // Rosy anime blush ticks (`///`) right beneath V-visor on fluffy white cheeks
      if (headFacing > 0.08) {
        const bVis = smooth(headFacing, 0.08, 0.32) * mix(0.62, 0.92, happy);
        ctx.save();
        ctx.globalAlpha *= bVis;
        ctx.strokeStyle = PAL.hexBlush;
        ctx.lineWidth = 1.35;
        ctx.lineCap = 'round';
        for (const s of [1, -1]) {
          const bp = anat.hp(s * 9.8, -2.4, 17.5);
          const bq = project(bp);
          if (depthAt(bq.x, bq.y, skullSkip) < bq.depth + 3.0) {
            for (const dx of [-1.5, 0, 1.5]) {
              ctx.beginPath();
              ctx.moveTo(bq.x + dx - 0.5, bq.y + 1.05);
              ctx.lineTo(bq.x + dx + 0.5, bq.y - 1.05);
              ctx.stroke();
            }
          }
        }
        ctx.restore();
      }
    }

    // 3. Golden Dizzy Spirals peeking beneath V-visor on spinFall
    const dizzy = clamp(pose.eyes && pose.eyes.dizzy || 0, 0, 1);
    if (dizzy > 0.3 && headFacing > 0.05) {
      const vis = smooth(headFacing, 0.05, 0.3) * dizzy;
      ctx.save();
      ctx.globalAlpha *= vis;
      ctx.strokeStyle = PAL.hexGold;
      ctx.lineWidth = 1.75;
      ctx.lineCap = 'round';
      for (const s of [1, -1]) {
        const ep = anat.hp(s * 8.4, 0.5, 19.5);
        const eq = project(ep);
        if (depthAt(eq.x, eq.y, skullSkip) < eq.depth + 3.2) {
          ctx.beginPath();
          for (let i = 0; i <= 24; i++) {
            const t = i / 24;
            const a = t * TAU * 2 + ((pose.eyes && pose.eyes.phase) || 0) * s;
            const r = 4.0 * (0.1 + 0.9 * t);
            const x = eq.x + cos(a) * r * s;
            const y = eq.y + sin(a) * r;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  }

  // ==================== Register Native CatRig.addAnimal('maliketh') + CatClips.canine ====================

  const MALIKETH_LIGHT = {
    shade: [223, 205, 209], // Exact b008b10 warm mauve-pink cel shadow (#DFCDD1)
    dark: 0.78,
    glow: [255, 250, 248],
    bright: 0.1,
    back: [255, 244, 224],
    rim: 0.14,
    from: -0.25,
    to: 0.52,
  };

  const malikethCoat = {
    label: 'Maliketh',
    colour: 'White & Black-Gold',
    fur: PAL.hexFur,
    rim: PAL.hexRim,
    eye: PAL.hexGold,
    lid: PAL.hexOutline,
    pupil: null,
    spin: [
      [255, 244, 194],
      [185, 135, 34],
    ],
    mouth: PAL.hexMouth,
    tongue: PAL.hexTongue,
    nose: PAL.hexOutline,
    ear: PAL.hexArmor,
  };

  CatRig.addAnimal('maliketh', {
    kind: 'dog',
    scale: SPEC.scale,
    head: VIEW_HEAD,
    headPull: 0.85,
    earMelt: 1.4,
    earRim: true,
    earLine: true,
    marks: true,
    eyes: false,  // Visor-hidden under gothic wolf-knight V-hood helmet
    mouth: false, // Custom 3D hinged-jaw wolf maw with fangs & blep tongue drawn in face()
    word: 'AWOO',
    bubble: 4,
    badge: [24.5, 59.0, 0.6],
    dim: {
      skull: SPEC.skull,
      tailN: 12,
      tailLen: 48,
      tailR0: 5.4,
      tailR1: 2.2,
      outline: 4.5, // Clean #F6F6F3 sticker halo outside the 1.85px #242226 comic ink contour
      spinEl: 1.05,
      spinR: 6.4,
      spokeL: 4.8,
      spokeW: 3.0,
    },
    body: {
      pelvis: SPEC.torso.rp,
      mid: SPEC.torso.rm,
      chest: SPEC.torso.rc,
      neck: SPEC.torso.rn,
      front: [SPEC.legs.front[0], SPEC.legs.front[1]],
      back: [
        [SPEC.legs.back[0], SPEC.legs.backSit[0]],
        [SPEC.legs.back[1], SPEC.legs.backSit[1]],
      ],
      paw: SPEC.legs.front[2],
      foot: SPEC.legs.paw,
    },
    coats: {
      maliketh: malikethCoat,
    },
    pose(p, g) {
      if (g && g.LETTERS && !g.LETTERS.A) {
        g.LETTERS.A = [
          8.6,
          [
            [-0.2, 10.2],
            [4.4, -0.3],
            [8.7, 9.9],
          ],
          [
            [1.9, 6.7],
            [6.9, 6.3],
          ],
        ];
      }
      const motion = sampleLivingMotion(p);
      // Shallow clone only mutated head/ear sub-objects so caller pose stays immutable
      const next = Object.assign({}, p, {
        head: Object.assign({}, p.head, {
          roll: (p.head.roll || 0) + motion.headRollAdd,
          pitch: (p.head.pitch || 0) + motion.headPitchAdd,
          yaw: (p.head.yaw || 0) + motion.headYawAdd,
        }),
        _malikethMotion: motion,
      });
      return next;
    },
    form: buildMalikethForm,
    paint: paintMalikethSkinArmor,
    faceUnder: drawComicOuterContour,
    face: drawMalikethFaceAndPaws,
  });

  if (CatRig.addLit) {
    CatRig.addLit('maliketh', {
      light: MALIKETH_LIGHT,
      coat: {},
    });
  }

  // Expose living-motion hint setter so catRuntime can feed per-canvas ctx & deterministic phase
  CatRig.setMalikethDrawHint = setDrawHint;

  // Register authentic canine gait & living animations via CatClips.canine.moves!
  if (CatClips && CatClips.canine && CatClips.canine.moves) {
    const win = CatClips.tools && CatClips.tools.win;
    const csin = (CatClips.tools && CatClips.tools.sin) || ((t) => sin(t * TAU));
    CatClips.canine.moves('maliketh', {
      trait(pose, clip, phase) {
        if (clip === 'idle') {
          pose.pelvis.x += 0.4 * csin(9 * phase);
          pose.chest.y += 0.25 * csin(6 * phase);
        } else if (clip === 'sit' && win) {
          const w = win(phase, 0.05, 0.93, 0.05);
          const smileW = win(phase, 0.20, 0.86, 0.12);
          const openW = win(phase, 0.25, 0.81, 0.14);
          // Warm happy canine smile -> smooth open-mouth panting tongue -> smooth close!
          pose.mouth.open = max(pose.mouth.open * 0.45, 0.46 * openW);
          pose.head.pitch -= 3.5 * DEG * w;
          pose.eyes.happy = max(pose.eyes.happy || 0, smileW);
          pose.pelvis.x += 0.4 * csin(9 * phase);
        } else if (clip === 'purr360' && win) {
          const openW = win(phase, 0.10, 0.90, 0.14);
          pose.mouth.open = max(pose.mouth.open * 0.55, 0.56 * openW);
        }
        return pose;
      },
    });
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
