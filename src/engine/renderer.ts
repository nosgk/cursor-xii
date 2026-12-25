import type { LegJoints, RigPose, Vec3 } from './types';
import type { SpeciesProfile } from './species';
import {
  ProjectedPoint,
  TAU,
  add3,
  clamp,
  lerp,
  projectDirection,
  projectPoint,
  rotX,
  rotY,
  rotZ,
  vec3,
} from './math3d';

export interface RenderOptions {
  x: number;
  y: number;
  scale: number;        // pixel radius scale (e.g. 38 for small cursor, 130 for sprite player)
  yaw: number;          // facing radians (0 = right, PI/2 = down, PI = left, -PI/2 = up)
  species: SpeciesProfile;
  pose: RigPose;
  showBones?: boolean;
  showShadow?: boolean;
  outlinePx?: number;   // white sticker border thickness (auto-scaled if omitted)
  vfxScale?: number;
}

interface DrawPrimitive {
  depth: number;
  drawOutline: (ctx: CanvasRenderingContext2D, pad: number) => void;
  drawFill: (ctx: CanvasRenderingContext2D) => void;
}

function drawTaperedCapsule(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  r1: number,
  x2: number,
  y2: number,
  r2: number
): void {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const d = Math.hypot(dx, dy);

  if (d < 0.001 || d <= Math.abs(r1 - r2)) {
    const cx = r1 >= r2 ? x1 : x2;
    const cy = r1 >= r2 ? y1 : y2;
    const cr = Math.max(r1, r2);
    ctx.beginPath();
    ctx.arc(cx, cy, Math.max(0.5, cr), 0, TAU);
    ctx.fill();
    return;
  }

  const angle = Math.atan2(dy, dx);
  const sinAlpha = clamp((r1 - r2) / d, -0.99, 0.99);
  const spread = Math.acos(sinAlpha);

  ctx.beginPath();
  ctx.arc(x1, y1, r1, angle + spread, angle - spread, false);
  ctx.arc(x2, y2, r2, angle - spread, angle + spread, false);
  ctx.closePath();
  ctx.fill();
}

function drawEarShape(
  ctx: CanvasRenderingContext2D,
  base: ProjectedPoint,
  tip: ProjectedPoint,
  baseR: number,
  tipR: number,
  earType: SpeciesProfile['earType'],
  pad: number
): void {
  const dx = tip.x - base.x;
  const dy = tip.y - base.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;

  if (earType === 'round') {
    const mx = lerp(base.x, tip.x, 0.55);
    const my = lerp(base.y, tip.y, 0.55);
    ctx.beginPath();
    ctx.arc(mx, my, baseR * 0.95 + pad, 0, TAU);
    ctx.fill();
    return;
  }

  if (earType === 'bunny' || earType === 'floppy') {
    drawTaperedCapsule(
      ctx,
      base.x,
      base.y,
      baseR * (earType === 'bunny' ? 0.72 : 0.85) + pad,
      tip.x,
      tip.y,
      tipR * (earType === 'bunny' ? 1.55 : 1.75) + pad
    );
    return;
  }

  // Pointed cat ear / folded pug ear: plush rounded triangle
  const bW = baseR + pad * 0.92;
  const tR = tipR + pad * 0.85;
  const lx = base.x + nx * bW;
  const ly = base.y + ny * bW;
  const rx = base.x - nx * bW;
  const ry = base.y - ny * bW;

  ctx.beginPath();
  ctx.moveTo(lx, ly);
  ctx.quadraticCurveTo(
    lerp(lx, tip.x, 0.58) + nx * (bW * 0.16),
    lerp(ly, tip.y, 0.58) + ny * (bW * 0.16),
    tip.x + nx * tR * 0.6,
    tip.y + ny * tR * 0.6
  );
  ctx.arc(tip.x, tip.y, tR, Math.atan2(ny, nx), Math.atan2(-ny, -nx), true);
  ctx.quadraticCurveTo(
    lerp(rx, tip.x, 0.58) - nx * (bW * 0.16),
    lerp(ry, tip.y, 0.58) - ny * (bW * 0.16),
    rx,
    ry
  );
  ctx.closePath();
  ctx.fill();
}

function drawRoundedPolyline(
  ctx: CanvasRenderingContext2D,
  pts: ProjectedPoint[],
  widths: number[],
  pad: number
): void {
  for (let i = 0; i < pts.length - 1; i++) {
    drawTaperedCapsule(
      ctx,
      pts[i].x,
      pts[i].y,
      widths[i] + pad,
      pts[i + 1].x,
      pts[i + 1].y,
      widths[i + 1] + pad
    );
  }
}

export function renderPet(ctx: CanvasRenderingContext2D, opts: RenderOptions): void {
  const { x, y, scale, yaw, species: sp, pose } = opts;
  const outlinePx = opts.outlinePx ?? clamp(scale * 0.056, 2.2, 6.2);
  const showShadow = opts.showShadow !== false;

  const proj = (v: Vec3): ProjectedPoint => projectPoint(v, yaw, x, y, scale);

  const spineP = pose.spine.map(proj);
  const headP = proj(pose.head);
  const leftEarP = [proj(pose.leftEar[0]), proj(pose.leftEar[1])] as const;
  const rightEarP = [proj(pose.rightEar[0]), proj(pose.rightEar[1])] as const;
  const tailP = pose.tail.map(proj);

  const projLeg = (leg: LegJoints) => ({
    root: proj(leg.root),
    mid: proj(leg.mid),
    lower: proj(leg.lower),
    paw: proj(leg.paw),
  });

  const legFL = projLeg(pose.frontLeft);
  const legFR = projLeg(pose.frontRight);
  const legBL = projLeg(pose.backLeft);
  const legBR = projLeg(pose.backRight);

  // Pass 0: Soft grounded contact shadow
  if (showShadow) {
    const centerGround = proj(vec3(
      (pose.spine[0].x + pose.spine[2].x) * 0.5,
      0,
      (pose.spine[0].z + pose.spine[2].z) * 0.5
    ));
    const shadowRx = scale * (0.44 + 0.14 * sp.spineScale) * sp.bodyRadius * pose.shadowScale;
    const shadowRy = shadowRx * 0.36;
    const grad = ctx.createRadialGradient(
      centerGround.x + scale * 0.04,
      centerGround.y + scale * 0.03,
      shadowRx * 0.12,
      centerGround.x + scale * 0.04,
      centerGround.y + scale * 0.03,
      shadowRx
    );
    grad.addColorStop(0, 'rgba(15, 15, 18, 0.18)');
    grad.addColorStop(0.65, 'rgba(15, 15, 18, 0.08)');
    grad.addColorStop(1, 'rgba(15, 15, 18, 0)');
    ctx.save();
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(
      centerGround.x + scale * 0.04,
      centerGround.y + scale * 0.03,
      shadowRx,
      shadowRy,
      0,
      0,
      TAU
    );
    ctx.fill();
    ctx.restore();
  }

  // Collect all depth-sorted primitives
  const primitives: DrawPrimitive[] = [];
  const br = sp.bodyRadius;
  const hr = 0.32 * sp.headRadius;

  // 1. Tail segments
  const tailBaseW = 0.088 * sp.tailThickness * scale;
  const tailTipW = (sp.tailType === 'cotton' ? 0.13 : 0.056) * sp.tailThickness * scale;
  const tailWidths = tailP.map((pt, i) => {
    const u = i / Math.max(1, tailP.length - 1);
    if (sp.tailType === 'cotton') {
      return scale * (0.11 + Math.sin(u * Math.PI) * 0.06) * pt.persp;
    }
    return lerp(tailBaseW, tailTipW, Math.pow(u, 0.85)) * pt.persp;
  });

  for (let i = 0; i < tailP.length - 1; i++) {
    const p1 = tailP[i];
    const p2 = tailP[i + 1];
    const w1 = tailWidths[i];
    const w2 = tailWidths[i + 1];
    const isBand = sp.pattern === 'tabby' && i % 2 === 1 && i > 0;
    const segColor =
      sp.tailType === 'cotton'
        ? sp.bellyColor
        : isBand
          ? sp.stripeColor
          : sp.coat;

    primitives.push({
      depth: (p1.depth + p2.depth) * 0.5 - 0.02,
      drawOutline: (c, pad) => {
        drawTaperedCapsule(c, p1.x, p1.y, w1 + pad, p2.x, p2.y, w2 + pad);
      },
      drawFill: (c) => {
        c.fillStyle = segColor;
        drawTaperedCapsule(c, p1.x, p1.y, w1, p2.x, p2.y, w2);
      },
    });
  }

  // 2. Torso spine capsules (pelvis -> midBack -> chest -> neck)
  const torsoRadii = [
    0.275 * br * scale,
    0.295 * br * scale,
    0.272 * br * scale,
    0.215 * br * scale,
  ];
  const torsoMidDepth = (spineP[0].depth + spineP[2].depth) * 0.5;

  for (let i = 0; i < 3; i++) {
    const p1 = spineP[i];
    const p2 = spineP[i + 1];
    const r1 = torsoRadii[i] * p1.persp;
    const r2 = torsoRadii[i + 1] * p2.persp;
    primitives.push({
      depth: (p1.depth + p2.depth) * 0.5,
      drawOutline: (c, pad) => {
        drawTaperedCapsule(c, p1.x, p1.y, r1 + pad, p2.x, p2.y, r2 + pad);
      },
      drawFill: (c) => {
        c.fillStyle = sp.coat;
        drawTaperedCapsule(c, p1.x, p1.y, r1, p2.x, p2.y, r2);

        // Cream/tan belly highlight on front/underside for dogs, hamster, rabbit
        if (
          (sp.pattern === 'dog-cream' ||
            sp.pattern === 'dachshund-tan' ||
            sp.pattern === 'hamster-belly' ||
            sp.pattern === 'rabbit-soft') &&
          i >= 1
        ) {
          c.fillStyle = sp.bellyColor;
          const bellyScale = sp.pattern === 'hamster-belly' ? 0.72 : 0.54;
          drawTaperedCapsule(
            c,
            p1.x,
            p1.y + r1 * 0.24,
            r1 * bellyScale,
            p2.x,
            p2.y + r2 * 0.24,
            r2 * bellyScale
          );
        }

        // Dorsal tabby saddle stripes along back (Orange striped cat)
        if (sp.pattern === 'tabby' && i < 2) {
          c.save();
          c.strokeStyle = sp.stripeColor;
          c.lineCap = 'round';
          c.lineWidth = Math.max(1.5, scale * 0.048);
          const dx = p2.x - p1.x;
          const dy = p2.y - p1.y;
          const segLen = Math.hypot(dx, dy) || 1;
          const nx = -dy / segLen;
          const ny = dx / segLen;
          for (const frac of [0.28, 0.72]) {
            const cx = lerp(p1.x, p2.x, frac);
            const cy = lerp(p1.y, p2.y, frac);
            const rr = lerp(r1, r2, frac);
            c.beginPath();
            c.moveTo(cx - nx * rr * 0.75, cy - ny * rr * 0.75 - rr * 0.14);
            c.quadraticCurveTo(
              cx,
              cy - rr * 0.42,
              cx + nx * rr * 0.75,
              cy + ny * rr * 0.75 - rr * 0.14
            );
            c.stroke();
          }
          c.restore();
        }

        // Subtle contour separation highlight on pure black cat (just like catcursor.space)
        if (sp.pattern === 'solid-black' && i === 1) {
          c.save();
          c.strokeStyle = 'rgba(255, 255, 255, 0.11)';
          c.lineWidth = Math.max(1, scale * 0.015);
          c.lineCap = 'round';
          c.beginPath();
          c.moveTo(p1.x, p1.y + r1 * 0.55);
          c.lineTo(p2.x, p2.y + r2 * 0.55);
          c.stroke();
          c.restore();
        }
      },
    });
  }

  // 3. Four articulated legs
  const addLegPrimitives = (
    leg: ReturnType<typeof projLeg>,
    isFront: boolean
  ) => {
    const legAvgDepth = (leg.root.depth + leg.mid.depth + leg.lower.depth + leg.paw.depth) * 0.25;
    const isFarSide = legAvgDepth < torsoMidDepth - 0.05;
    const legW = [
      (isFront ? 0.118 : 0.132) * scale * leg.root.persp,
      (isFront ? 0.095 : 0.106) * scale * leg.mid.persp,
      0.08 * scale * leg.lower.persp,
      0.078 * scale * leg.paw.persp,
    ];
    const pts = [leg.root, leg.mid, leg.lower, leg.paw];
    const legColor =
      sp.pattern === 'dachshund-tan'
        ? sp.bellyColor
        : isFarSide
          ? sp.coatShade
          : sp.coat;

    primitives.push({
      depth: legAvgDepth + (isFarSide ? -0.06 : 0.06),
      drawOutline: (c, pad) => {
        drawRoundedPolyline(c, pts, legW, pad);
      },
      drawFill: (c) => {
        c.fillStyle = legColor;
        drawRoundedPolyline(c, pts, legW, 0);

        // Tabby leg stripes
        if (sp.pattern === 'tabby' && !isFarSide) {
          c.strokeStyle = sp.stripeColor;
          c.lineCap = 'round';
          c.lineWidth = Math.max(1.2, scale * 0.032);
          const mx = lerp(leg.mid.x, leg.lower.x, 0.45);
          const my = lerp(leg.mid.y, leg.lower.y, 0.45);
          c.beginPath();
          c.moveTo(mx - legW[1] * 0.62, my);
          c.lineTo(mx + legW[1] * 0.62, my);
          c.stroke();
        }

        // Subtle inner crease line on black cat near legs
        if (sp.pattern === 'solid-black' && !isFarSide) {
          c.strokeStyle = 'rgba(255, 255, 255, 0.13)';
          c.lineCap = 'round';
          c.lineWidth = Math.max(1, scale * 0.015);
          c.beginPath();
          c.moveTo(leg.mid.x - legW[1] * 0.4, leg.mid.y);
          c.lineTo(leg.lower.x - legW[2] * 0.35, leg.lower.y);
          c.stroke();
        }
      },
    });
  };

  addLegPrimitives(legFL, true);
  addLegPrimitives(legFR, true);
  addLegPrimitives(legBL, false);
  addLegPrimitives(legBR, false);

  // 4. Ears
  const addEarPrimitive = (earP: readonly [ProjectedPoint, ProjectedPoint]) => {
    const [base, tip] = earP;
    const baseR = (sp.earType === 'bunny' ? 0.115 : 0.148) * sp.headRadius * scale * base.persp;
    const tipR = 0.036 * sp.headRadius * scale * tip.persp;
    const earColor = sp.earType === 'folded' ? sp.muzzleColor : sp.coat;
    const earDepth = (base.depth + tip.depth) * 0.5;

    primitives.push({
      depth: earDepth,
      drawOutline: (c, pad) => {
        drawEarShape(c, base, tip, baseR, tipR, sp.earType, pad);
      },
      drawFill: (c) => {
        c.fillStyle = earColor;
        drawEarShape(c, base, tip, baseR, tipR, sp.earType, 0);

        // Inner ear shading when ear faces viewer
        const faceForward = projectDirection(vec3(1, 0, 0), yaw + pose.bodyYawOffset + pose.headYaw);
        if (faceForward.z > -0.15 && sp.pattern !== 'solid-black' && sp.earType !== 'folded') {
          c.fillStyle = sp.innerEar;
          const innerBase: ProjectedPoint = {
            ...base,
            x: lerp(base.x, tip.x, 0.16),
            y: lerp(base.y, tip.y, 0.16),
          };
          const innerTip: ProjectedPoint = {
            ...tip,
            x: lerp(base.x, tip.x, 0.78),
            y: lerp(base.y, tip.y, 0.78),
          };
          drawEarShape(c, innerBase, innerTip, baseR * 0.52, tipR * 0.5, sp.earType, 0);
        }
      },
    });
  };

  addEarPrimitive(leftEarP);
  addEarPrimitive(rightEarP);

  // 5. Head + Face (Eyes, Cheeks, Muzzle, Stripes, Nose, Mouth)
  const headR = hr * scale * headP.persp;

  const transformHeadDir = (v: Vec3): Vec3 => {
    let r = rotX(v, pose.headRoll);
    r = rotZ(r, pose.headPitch);
    r = rotY(r, pose.headYaw);
    if (pose.rollCompact > 0.01) r = rotZ(r, -pose.rollSpin);
    r = rotX(r, pose.bodyRoll);
    r = rotZ(r, pose.bodyPitch);
    r = rotY(r, pose.bodyYawOffset);
    return r;
  };

  const headPoint3D = (localOffset: Vec3): Vec3 => add3(pose.head, transformHeadDir(localOffset));

  primitives.push({
    depth: headP.depth + 0.04,
    drawOutline: (c, pad) => {
      c.beginPath();
      c.ellipse(headP.x, headP.y, headR * 1.07 + pad, headR * 0.98 + pad, 0, 0, TAU);
      c.fill();
      if (sp.muzzleLength > 0.01) {
        const muzP = proj(headPoint3D(vec3(hr * (0.72 + sp.muzzleLength), -hr * 0.16, 0)));
        c.beginPath();
        c.arc(muzP.x, muzP.y, headR * 0.42 + pad, 0, TAU);
        c.fill();
      }
    },
    drawFill: (c) => {
      // Main plush head silhouette
      c.fillStyle = sp.coat;
      c.beginPath();
      c.ellipse(headP.x, headP.y, headR * 1.07, headR * 0.98, 0, 0, TAU);
      c.fill();

      const fwdDir = projectDirection(transformHeadDir(vec3(1, 0, 0)), yaw);
      const faceVisible = fwdDir.z > -0.22;

      // Hamster puffy cream cheeks
      if (sp.cheekPuff > 0.05 && faceVisible) {
        c.fillStyle = sp.muzzleColor;
        for (const side of [-1, 1]) {
          const chk = proj(headPoint3D(vec3(hr * 0.56, -hr * 0.16, side * hr * 0.58)));
          c.beginPath();
          c.arc(chk.x, chk.y, headR * (0.34 + sp.cheekPuff * 0.45), 0, TAU);
          c.fill();
        }
      }

      // Snout / Muzzle (dogs, pug, rabbit)
      if ((sp.muzzleLength > 0.01 || sp.pattern === 'pug-mask') && faceVisible) {
        const muzP = proj(headPoint3D(vec3(hr * (0.76 + sp.muzzleLength), -hr * 0.17, 0)));
        c.fillStyle = sp.muzzleColor;
        c.beginPath();
        c.ellipse(
          muzP.x,
          muzP.y,
          headR * (sp.pattern === 'pug-mask' ? 0.48 : 0.42),
          headR * (sp.pattern === 'pug-mask' ? 0.36 : 0.34),
          0,
          0,
          TAU
        );
        c.fill();
      }

      // Orange tabby forehead (3) & cheek (2 per side) stripes
      if (sp.pattern === 'tabby' && faceVisible) {
        c.save();
        c.strokeStyle = sp.stripeColor;
        c.lineCap = 'round';
        c.lineWidth = Math.max(1.3, scale * 0.036);

        // 3 forehead vertical stripes
        for (const zOff of [-0.26, 0, 0.26]) {
          const topP = proj(headPoint3D(vec3(hr * 0.55, hr * 0.78, zOff * hr)));
          const botP = proj(headPoint3D(vec3(hr * 0.86, hr * 0.34, zOff * hr * 0.85)));
          c.beginPath();
          c.moveTo(topP.x, topP.y);
          c.lineTo(botP.x, botP.y);
          c.stroke();
        }

        // 2 cheek stripes per side
        for (const side of [-1, 1]) {
          const sideVis = projectDirection(transformHeadDir(vec3(0.45, 0, side * 0.88)), yaw).z;
          if (sideVis < -0.1) continue;
          for (const yOff of [-0.08, -0.26]) {
            const pA = proj(headPoint3D(vec3(hr * 0.66, yOff * hr, side * hr * 0.72)));
            const pB = proj(headPoint3D(vec3(hr * 0.24, (yOff - 0.04) * hr, side * hr * 0.94)));
            c.beginPath();
            c.moveTo(pA.x, pA.y);
            c.lineTo(pB.x, pB.y);
            c.stroke();
          }
        }
        c.restore();
      }

      // Dachshund cute tan eyebrow dots
      if (sp.pattern === 'dachshund-tan' && faceVisible) {
        c.fillStyle = sp.bellyColor;
        for (const side of [-1, 1]) {
          const eb = proj(headPoint3D(vec3(hr * 0.82, hr * 0.34, side * hr * 0.38)));
          c.beginPath();
          c.arc(eb.x, eb.y, headR * 0.11, 0, TAU);
          c.fill();
        }
      }

      // Eyes (projected onto 3D head hemisphere with natural profile foreshortening!)
      for (const side of [-1, 1]) {
        const localEyeDir = vec3(0.84, 0.06, side * 0.46);
        const eyeNorm = projectDirection(transformHeadDir(localEyeDir), yaw);
        if (eyeNorm.z < 0.04) continue; // Occluded on back of head

        const eyePos = proj(
          headPoint3D(vec3(hr * 0.86, hr * 0.05, side * hr * 0.44))
        );
        const foreshorten = clamp(0.35 + eyeNorm.z * 0.72, 0.35, 1.0);
        const baseEyeR = headR * (pose.eyeStyle === 'wide' ? 0.27 : 0.235);
        const erX = baseEyeR * foreshorten;
        const erY = baseEyeR * 1.04;

        c.save();
        c.translate(eyePos.x, eyePos.y);
        c.rotate(pose.bodyRoll + pose.headRoll * 0.7);

        if (pose.eyeStyle === 'open' || pose.eyeStyle === 'wide') {
          if (sp.eyeRingOnly) {
            // Iconic Black Cat luminous golden ring eye!
            c.fillStyle = sp.eyeOuter;
            c.beginPath();
            c.ellipse(0, 0, erX * 1.06, erY * 1.06, 0, 0, TAU);
            c.fill();
            c.fillStyle = sp.eyeInner;
            c.beginPath();
            c.ellipse(0, 0, erX * 0.62, erY * 0.62, 0, 0, TAU);
            c.fill();
          } else {
            // Orange tabby / animals: crisp white outer ring + rich dark pupil
            c.fillStyle = sp.eyeOuter;
            c.beginPath();
            c.ellipse(0, 0, erX * 1.12, erY * 1.12, 0, 0, TAU);
            c.fill();
            c.fillStyle = sp.eyeInner;
            c.beginPath();
            c.ellipse(0, 0, erX * 0.84, erY * 0.86, 0, 0, TAU);
            c.fill();
            if (sp.eyeHighlight) {
              c.fillStyle = '#ffffff';
              c.beginPath();
              c.arc(-erX * 0.25, -erY * 0.26, Math.max(1, erX * 0.24), 0, TAU);
              c.fill();
            }
          }
        } else if (pose.eyeStyle === 'blink') {
          c.strokeStyle = sp.eyeRingOnly ? sp.eyeOuter : '#1a1410';
          c.lineWidth = Math.max(1.5, baseEyeR * 0.32);
          c.lineCap = 'round';
          c.beginPath();
          c.moveTo(-erX * 0.85, 0);
          c.lineTo(erX * 0.85, 0);
          c.stroke();
        } else if (pose.eyeStyle === 'happy') {
          // Cute upward happy arcs ^ ^
          c.strokeStyle = sp.eyeRingOnly ? sp.eyeOuter : '#1a1410';
          c.lineWidth = Math.max(1.6, baseEyeR * 0.32);
          c.lineCap = 'round';
          c.beginPath();
          c.arc(0, erY * 0.25, erX * 0.82, Math.PI * 1.15, Math.PI * 1.85);
          c.stroke();
        } else if (pose.eyeStyle === 'sleep') {
          // Gentle downward sleeping arcs u u
          c.strokeStyle = sp.eyeRingOnly ? sp.eyeOuter : '#1a1410';
          c.lineWidth = Math.max(1.5, baseEyeR * 0.3);
          c.lineCap = 'round';
          c.beginPath();
          c.arc(0, -erY * 0.2, erX * 0.78, Math.PI * 0.15, Math.PI * 0.85);
          c.stroke();
        } else if (pose.eyeStyle === 'dizzy') {
          // Animated spinning spiral!
          c.strokeStyle = sp.eyeRingOnly ? sp.eyeOuter : '#1a1410';
          c.lineWidth = Math.max(1.4, baseEyeR * 0.26);
          c.lineCap = 'round';
          const spin = (pose.dizzyPhase >= 0 ? pose.dizzyPhase : 0) * TAU * 4 * side;
          c.beginPath();
          for (let s = 0; s <= 18; s++) {
            const frac = s / 18;
            const ang = spin + frac * TAU * 1.85;
            const rad = frac * erX * 1.02;
            const px = Math.cos(ang) * rad;
            const py = Math.sin(ang) * rad;
            if (s === 0) c.moveTo(px, py);
            else c.lineTo(px, py);
          }
          c.stroke();
        }
        c.restore();
      }

      // Nose (visible on orange cat, dogs, hamster, rabbit)
      if (faceVisible && sp.pattern !== 'solid-black') {
        const noseNorm = projectDirection(transformHeadDir(vec3(1, -0.05, 0)), yaw);
        if (noseNorm.z > 0.12) {
          const noseP = proj(
            headPoint3D(vec3(hr * (0.98 + sp.muzzleLength), -hr * 0.12, 0))
          );
          const nr = headR * (sp.muzzleLength > 0.05 ? 0.17 : 0.1);
          c.fillStyle = sp.noseColor;
          c.beginPath();
          c.ellipse(noseP.x, noseP.y, nr * 1.18, nr * 0.85, 0, 0, TAU);
          c.fill();
        }
      }

      // Open Meow / Bark Mouth (red tongue + crisp white fangs!)
      if (pose.mouthOpen > 0.08 && faceVisible) {
        const mouthNorm = projectDirection(transformHeadDir(vec3(1, -0.22, 0)), yaw);
        if (mouthNorm.z > 0.05) {
          const mp = proj(
            headPoint3D(vec3(hr * (0.94 + sp.muzzleLength * 0.7), -hr * 0.26, 0))
          );
          const mw = headR * 0.26 * pose.mouthOpen;
          const mh = headR * 0.28 * pose.mouthOpen;

          c.save();
          c.translate(mp.x, mp.y);
          // Dark throat
          c.fillStyle = '#381214';
          c.beginPath();
          c.ellipse(0, 0, mw, mh, 0, 0, TAU);
          c.fill();
          // Coral-red tongue
          c.fillStyle = '#e8554e';
          c.beginPath();
          c.ellipse(0, mh * 0.28, mw * 0.72, mh * 0.56, 0, 0, TAU);
          c.fill();
          // Tiny white upper fangs
          c.fillStyle = '#ffffff';
          for (const side of [-1, 1]) {
            c.beginPath();
            c.moveTo(side * mw * 0.58, -mh * 0.72);
            c.lineTo(side * mw * 0.22, -mh * 0.72);
            c.lineTo(side * mw * 0.4, -mh * 0.12);
            c.closePath();
            c.fill();
          }
          c.restore();
        }
      }

      // Subtle black cat head contour highlight
      if (sp.pattern === 'solid-black') {
        c.save();
        c.strokeStyle = 'rgba(255, 255, 255, 0.1)';
        c.lineWidth = Math.max(1, scale * 0.015);
        c.beginPath();
        c.arc(headP.x, headP.y, headR * 0.94, Math.PI * 0.2, Math.PI * 0.78);
        c.stroke();
        c.restore();
      }
    },
  });

  // Sort back-to-front by 3D camera depth
  primitives.sort((a, b) => a.depth - b.depth);

  // PASS 1: Unified seamless white die-cut sticker outline
  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.09)';
  ctx.shadowBlur = Math.max(2, outlinePx * 0.85);
  ctx.shadowOffsetY = Math.max(1, outlinePx * 0.25);
  for (const prim of primitives) {
    prim.drawOutline(ctx, outlinePx);
  }
  // Draw once more without shadow so inner overlap stays crisp pure white
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  for (const prim of primitives) {
    prim.drawOutline(ctx, outlinePx);
  }
  ctx.restore();

  // PASS 2: Depth-sorted colored body, markings, and face
  for (const prim of primitives) {
    prim.drawFill(ctx);
  }

  // PASS 3: Expressive Clip VFX
  const vScale = (opts.vfxScale ?? 1) * scale;
  drawVfx(ctx, pose, sp, headP, headR, legFL.paw, legFR.paw, vScale);

  // PASS 4: Optional Show Bones 3D Skeleton Rig Overlay
  if (opts.showBones) {
    drawBonesOverlay(ctx, spineP, headP, leftEarP, rightEarP, legFL, legFR, legBL, legBR, tailP, scale);
  }
}

function drawVfx(
  ctx: CanvasRenderingContext2D,
  pose: RigPose,
  sp: SpeciesProfile,
  headP: ProjectedPoint,
  headR: number,
  pawFL: ProjectedPoint,
  pawFR: ProjectedPoint,
  scale: number
): void {
  // 1. Swat motion ticks (Left paw / Right paw / Both paws)
  if (pose.pawSwatSide !== 'none' && pose.pawSwatPhase > 0.22 && pose.pawSwatPhase < 0.78) {
    const alpha = Math.sin(((pose.pawSwatPhase - 0.22) / 0.56) * Math.PI);
    const drawTicks = (paw: ProjectedPoint, dir: number) => {
      ctx.save();
      ctx.strokeStyle = `rgba(20, 18, 16, ${alpha * 0.75})`;
      ctx.lineWidth = Math.max(1.2, scale * 0.025);
      ctx.lineCap = 'round';
      for (const a of [-0.45, 0, 0.45]) {
        const ang = dir * 0.6 + a;
        const r0 = scale * 0.13;
        const r1 = scale * 0.24;
        ctx.beginPath();
        ctx.moveTo(paw.x + Math.cos(ang) * r0, paw.y + Math.sin(ang) * r0);
        ctx.lineTo(paw.x + Math.cos(ang) * r1, paw.y + Math.sin(ang) * r1);
        ctx.stroke();
      }
      ctx.restore();
    };
    if (pose.pawSwatSide === 'left' || pose.pawSwatSide === 'both') drawTicks(pawFL, -1);
    if (pose.pawSwatSide === 'right' || pose.pawSwatSide === 'both') drawTicks(pawFR, 1);
  }

  // 2. Forehead rotating loading dots (Loading clip)
  if (pose.loadingPhase >= 0) {
    const dotCount = 8;
    const ringR = headR * 0.46;
    const cx = headP.x;
    const cy = headP.y - headR * 0.44;
    ctx.save();
    for (let i = 0; i < dotCount; i++) {
      const a = (i / dotCount) * TAU + pose.loadingPhase * TAU;
      const tail = ((i / dotCount) + 1) % 1;
      const dotR = Math.max(1.4, headR * 0.075 * (0.55 + tail * 0.55));
      ctx.fillStyle =
        sp.pattern === 'solid-black'
          ? `rgba(233, 181, 58, ${0.22 + tail * 0.78})`
          : `rgba(255, 255, 255, ${0.25 + tail * 0.75})`;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * ringR, cy + Math.sin(a) * ringR * 0.65, dotR, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  // 3. Hand-drawn MEOW! speech bubble (Meow clip)
  if (pose.meowBubble > 0.04) {
    const pop = pose.meowBubble;
    const bx = headP.x - scale * 0.26;
    const by = headP.y - headR * 2.25;
    const bw = scale * 0.92 * (0.7 + pop * 0.3);
    const bh = scale * 0.44 * (0.7 + pop * 0.3);
    const fontSize = Math.max(8, Math.round(scale * 0.22 * (0.75 + pop * 0.25)));

    ctx.save();
    ctx.globalAlpha = clamp(pop * 1.4, 0, 1);
    // Trailing thought dots
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#050505';
    ctx.lineWidth = Math.max(1.3, scale * 0.026);
    for (const [ox, oy, rad] of [
      [bx + bw * 0.22, by + bh * 0.82, scale * 0.042],
      [bx + bw * 0.34, by + bh * 1.1, scale * 0.028],
    ]) {
      ctx.beginPath();
      ctx.arc(ox, oy, rad, 0, TAU);
      ctx.fill();
      ctx.stroke();
    }

    // Pill bubble
    const r = bh * 0.48;
    ctx.beginPath();
    ctx.roundRect(bx - bw * 0.5, by - bh * 0.5, bw, bh, r);
    ctx.fill();
    ctx.stroke();

    // Label
    ctx.fillStyle = '#050505';
    ctx.font = `700 ${fontSize}px Figtree, "Segoe UI", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(sp.speechWord, bx, by + 0.5);
    ctx.restore();
  }

  // 4. Purr wiggle arcs & floating hearts (Purr and turn)
  if (pose.purrPhase >= 0) {
    ctx.save();
    // Side wiggle lines
    ctx.strokeStyle = 'rgba(76, 76, 74, 0.42)';
    ctx.lineWidth = Math.max(1.2, scale * 0.022);
    ctx.lineCap = 'round';
    const wig = Math.sin(pose.purrPhase * TAU * 4) * 3;
    for (const side of [-1, 1]) {
      const sx = headP.x + side * (headR * 1.65);
      const sy = headP.y + headR * 0.55;
      ctx.beginPath();
      ctx.arc(sx, sy + wig, headR * 0.55, side > 0 ? -0.6 : Math.PI - 0.6, side > 0 ? 0.6 : Math.PI + 0.6);
      ctx.stroke();
    }

    // Floating warm cream/amber hearts
    for (let i = 0; i < 3; i++) {
      const hPhase = (pose.purrPhase + i * 0.33) % 1;
      const hx = headP.x + (i - 1) * headR * 0.95 + Math.sin(hPhase * TAU) * headR * 0.25;
      const hy = headP.y - headR * 1.25 - hPhase * headR * 1.25;
      const hs = Math.max(3, headR * 0.22 * (1 - hPhase * 0.35));
      const alpha = Math.sin(hPhase * Math.PI);
      ctx.fillStyle = `rgba(233, 181, 58, ${alpha * 0.85})`;
      drawMiniHeart(ctx, hx, hy, hs);
    }
    ctx.restore();
  }

  // 5. Orbiting dizzy stars (Spin and fall)
  if (pose.dizzyPhase >= 0) {
    ctx.save();
    const orbitR = headR * 1.15;
    const cy = headP.y - headR * 0.72;
    for (let i = 0; i < 3; i++) {
      const ang = pose.dizzyPhase * TAU * 3 + (i / 3) * TAU;
      const sx = headP.x + Math.cos(ang) * orbitR;
      const sy = cy + Math.sin(ang) * orbitR * 0.36;
      const sr = Math.max(2.6, headR * 0.22);
      ctx.fillStyle = '#e9b53a';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(1, sr * 0.22);
      drawMiniStar(ctx, sx, sy, sr);
    }
    ctx.restore();
  }

  // 6. Floating Zzz (Sleep)
  if (pose.sleepZzzPhase >= 0) {
    ctx.save();
    ctx.fillStyle = '#4c4c4a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const letters = ['z', 'Z', 'Z'];
    for (let i = 0; i < 3; i++) {
      const zp = (pose.sleepZzzPhase + i * 0.33) % 1;
      const zx = headP.x + headR * 0.65 + zp * headR * 0.95 + Math.sin(zp * TAU) * headR * 0.14;
      const zy = headP.y - headR * 0.85 - zp * headR * 1.45;
      const fz = Math.max(7, Math.round(scale * (0.14 + zp * 0.12)));
      ctx.globalAlpha = Math.sin(zp * Math.PI) * 0.88;
      ctx.font = `700 ${fz}px Figtree, "Segoe UI", sans-serif`;
      ctx.fillText(letters[i], zx, zy);
    }
    ctx.restore();
  }
}

function drawMiniHeart(ctx: CanvasRenderingContext2D, x: number, y: number, s: number): void {
  ctx.beginPath();
  ctx.moveTo(x, y + s * 0.65);
  ctx.bezierCurveTo(x - s * 1.1, y - s * 0.1, x - s * 0.6, y - s * 0.95, x, y - s * 0.32);
  ctx.bezierCurveTo(x + s * 0.6, y - s * 0.95, x + s * 1.1, y - s * 0.1, x, y + s * 0.65);
  ctx.fill();
}

function drawMiniStar(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU - Math.PI / 2;
    const rad = i % 2 === 0 ? r : r * 0.42;
    const px = x + Math.cos(a) * rad;
    const py = y + Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

function drawBonesOverlay(
  ctx: CanvasRenderingContext2D,
  spine: ProjectedPoint[],
  head: ProjectedPoint,
  leftEar: readonly [ProjectedPoint, ProjectedPoint],
  rightEar: readonly [ProjectedPoint, ProjectedPoint],
  legFL: { root: ProjectedPoint; mid: ProjectedPoint; lower: ProjectedPoint; paw: ProjectedPoint },
  legFR: { root: ProjectedPoint; mid: ProjectedPoint; lower: ProjectedPoint; paw: ProjectedPoint },
  legBL: { root: ProjectedPoint; mid: ProjectedPoint; lower: ProjectedPoint; paw: ProjectedPoint },
  legBR: { root: ProjectedPoint; mid: ProjectedPoint; lower: ProjectedPoint; paw: ProjectedPoint },
  tail: ProjectedPoint[],
  scale: number
): void {
  const lineW = clamp(scale * 0.017, 1.1, 2.5);
  const jointR = clamp(scale * 0.025, 1.7, 3.6);

  const drawChain = (pts: ProjectedPoint[], color: string) => {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = lineW;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      if (i === 0) ctx.moveTo(pts[i].x, pts[i].y);
      else ctx.lineTo(pts[i].x, pts[i].y);
    }
    ctx.stroke();

    for (const pt of pts) {
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(1, lineW * 0.72);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, jointR, 0, TAU);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  };

  // Exact color coding observed on Cat Cursor Sprite Sheet ("Show bones")
  const AMBER = '#e9b53a';   // Spine
  const GREEN = '#2ecc71';   // Head + Ears
  const CYAN = '#3aa8f8';    // Left limbs
  const CORAL = '#f26b82';   // Right limbs
  const PURPLE = '#a678f6';  // Tail spline

  drawChain([spine[0], ...tail], PURPLE);
  drawChain(spine, AMBER);
  drawChain([spine[2], legFL.root, legFL.mid, legFL.lower, legFL.paw], CYAN);
  drawChain([spine[0], legBL.root, legBL.mid, legBL.lower, legBL.paw], CYAN);
  drawChain([spine[2], legFR.root, legFR.mid, legFR.lower, legFR.paw], CORAL);
  drawChain([spine[0], legBR.root, legBR.mid, legBR.lower, legBR.paw], CORAL);
  drawChain([spine[3], head, leftEar[0], leftEar[1]], GREEN);
  drawChain([head, rightEar[0], rightEar[1]], GREEN);
}

/**
 * Draw a crisp circular headshot/icon portrait for the 7 animal selector buttons in the header.
 */
export function renderSpeciesAvatar(
  ctx: CanvasRenderingContext2D,
  size: number,
  sp: SpeciesProfile,
  pose: RigPose
): void {
  ctx.clearRect(0, 0, size, size);
  ctx.save();
  ctx.beginPath();
  ctx.arc(size * 0.5, size * 0.5, size * 0.47, 0, TAU);
  ctx.clip();
  renderPet(ctx, {
    x: size * 0.46,
    y: size * 1.15,
    scale: size * 0.72,
    yaw: Math.PI * 0.36,
    species: sp,
    pose,
    showShadow: false,
    outlinePx: clamp(size * 0.042, 1.8, 3.4),
    vfxScale: 0.7,
  });
  ctx.restore();
}
