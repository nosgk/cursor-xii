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
  scale: number;
  yaw: number;
  species: SpeciesProfile;
  pose: RigPose;
  showBones?: boolean;
  showShadow?: boolean;
  outlinePx?: number;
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

/**
 * Draw an organic tapered curved brushstroke (used for tabby forehead, cheek, back & leg stripes).
 */
function drawTaperedStripe(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  cx: number,
  cy: number,
  x1: number,
  y1: number,
  wStart: number,
  wEnd: number
): void {
  const steps = 8;
  const leftPts: [number, number][] = [];
  const rightPts: [number, number][] = [];

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const it = 1 - t;
    const px = it * it * x0 + 2 * it * t * cx + t * t * x1;
    const py = it * it * y0 + 2 * it * t * cy + t * t * y1;
    const tx = 2 * it * (cx - x0) + 2 * t * (x1 - cx);
    const ty = 2 * it * (cy - y0) + 2 * t * (y1 - cy);
    const len = Math.hypot(tx, ty) || 1;
    const nx = -ty / len;
    const ny = tx / len;
    const w = lerp(wStart, wEnd, Math.pow(t, 0.85)) * (i === 0 || i === steps ? 0.45 : 1);
    leftPts.push([px + nx * w, py + ny * w]);
    rightPts.push([px - nx * w, py - ny * w]);
  }

  ctx.beginPath();
  ctx.moveTo(leftPts[0][0], leftPts[0][1]);
  for (let i = 1; i < leftPts.length; i++) ctx.lineTo(leftPts[i][0], leftPts[i][1]);
  for (let i = rightPts.length - 1; i >= 0; i--) ctx.lineTo(rightPts[i][0], rightPts[i][1]);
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
    const mx = lerp(base.x, tip.x, 0.52);
    const my = lerp(base.y, tip.y, 0.52);
    ctx.beginPath();
    ctx.arc(mx, my, baseR * 0.85 + pad, 0, TAU);
    ctx.fill();
    return;
  }

  if (earType === 'bunny' || earType === 'floppy') {
    drawTaperedCapsule(
      ctx,
      base.x,
      base.y,
      baseR * (earType === 'bunny' ? 0.65 : 0.78) + pad,
      tip.x,
      tip.y,
      tipR * (earType === 'bunny' ? 1.55 : 1.75) + pad
    );
    return;
  }

  // Wide plush cat ear curving seamlessly into the cheek silhouette
  const bW = baseR * 1.18 + pad * 0.94;
  const tR = tipR + pad * 0.86;
  const lx = base.x + nx * bW;
  const ly = base.y + ny * bW;
  const rx = base.x - nx * bW;
  const ry = base.y - ny * bW;

  ctx.beginPath();
  ctx.moveTo(lx, ly);
  ctx.quadraticCurveTo(
    lerp(lx, tip.x, 0.54) + nx * (bW * 0.2),
    lerp(ly, tip.y, 0.54) + ny * (bW * 0.2),
    tip.x + nx * tR * 0.55,
    tip.y + ny * tR * 0.55
  );
  ctx.arc(tip.x, tip.y, tR, Math.atan2(ny, nx), Math.atan2(-ny, -nx), true);
  ctx.quadraticCurveTo(
    lerp(rx, tip.x, 0.54) - nx * (bW * 0.2),
    lerp(ry, tip.y, 0.54) - ny * (bW * 0.2),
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
  const outlinePx = opts.outlinePx ?? clamp(scale * 0.06, 2.6, 7.2);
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

  // Subtle crease color (matches original charcoal on black cat, burnt ochre on orange tabby)
  const creaseColor =
    sp.pattern === 'solid-black'
      ? 'rgba(54, 54, 58, 0.85)'
      : sp.pattern === 'tabby'
        ? 'rgba(176, 80, 20, 0.58)'
        : 'rgba(20, 16, 14, 0.16)';

  // Pass 0: Soft multi-stop feathered contact shadow
  if (showShadow) {
    const centerGround = proj(
      vec3(
        (pose.spine[0].x + pose.spine[2].x) * 0.5,
        0,
        (pose.spine[0].z + pose.spine[2].z) * 0.5
      )
    );
    const shadowRx = scale * (0.48 + 0.14 * sp.spineScale) * sp.bodyRadius * pose.shadowScale;
    const shadowRy = shadowRx * 0.34;
    const sx = centerGround.x + scale * 0.025;
    const sy = centerGround.y + scale * 0.02;
    const grad = ctx.createRadialGradient(sx, sy, shadowRx * 0.08, sx, sy, shadowRx);
    grad.addColorStop(0, 'rgba(18, 18, 20, 0.15)');
    grad.addColorStop(0.55, 'rgba(18, 18, 20, 0.075)');
    grad.addColorStop(1, 'rgba(18, 18, 20, 0)');
    ctx.save();
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(sx, sy, shadowRx, shadowRy, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  const primitives: DrawPrimitive[] = [];
  const br = sp.bodyRadius;
  const hr = 0.37 * sp.headRadius;

  // 1. Plush lush tail segments
  const tailBaseW = 0.105 * sp.tailThickness * scale;
  const tailTipW = (sp.tailType === 'cotton' ? 0.14 : 0.068) * sp.tailThickness * scale;
  const tailWidths = tailP.map((pt, i) => {
    const u = i / Math.max(1, tailP.length - 1);
    if (sp.tailType === 'cotton') {
      return scale * (0.12 + Math.sin(u * Math.PI) * 0.065) * pt.persp;
    }
    return lerp(tailBaseW, tailTipW, Math.pow(u, 0.85)) * pt.persp;
  });

  for (let i = 0; i < tailP.length - 1; i++) {
    const p1 = tailP[i];
    const p2 = tailP[i + 1];
    const w1 = tailWidths[i];
    const w2 = tailWidths[i + 1];
    const isBand = sp.pattern === 'tabby' && (i === tailP.length - 2 || (i > 0 && i % 2 === 1));
    const segColor =
      sp.tailType === 'cotton' ? sp.bellyColor : isBand ? sp.stripeColor : sp.coat;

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

  // 2. Plush integrated torso capsules (low, wide, chunky bean connecting seamlessly to head)
  const torsoRadii = [
    0.325 * br * scale,
    0.348 * br * scale,
    0.338 * br * scale,
    0.295 * br * scale,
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

        // Cream/tan belly highlight for non-cat species
        if (
          (sp.pattern === 'dog-cream' ||
            sp.pattern === 'dachshund-tan' ||
            sp.pattern === 'hamster-belly' ||
            sp.pattern === 'rabbit-soft') &&
          i >= 1
        ) {
          c.fillStyle = sp.bellyColor;
          const bellyScale = sp.pattern === 'hamster-belly' ? 0.72 : 0.52;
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

        // Subtle curved belly/flank contour line on Black Cat
        if (sp.pattern === 'solid-black' && i === 1) {
          c.save();
          c.strokeStyle = creaseColor;
          c.lineWidth = Math.max(1.1, scale * 0.018);
          c.lineCap = 'round';
          c.beginPath();
          c.moveTo(p1.x, p1.y + r1 * 0.48);
          c.quadraticCurveTo(
            lerp(p1.x, p2.x, 0.5),
            lerp(p1.y, p2.y, 0.5) + r1 * 0.58,
            p2.x,
            p2.y + r2 * 0.48
          );
          c.stroke();
          c.restore();
        }
      },
    });
  }

  // Unified dorsal/flank tabby stripes over full torso (above all spine segments, behind head!)
  if (sp.pattern === 'tabby') {
    const torsoMaxDepth = Math.max(
      spineP[0].depth,
      spineP[1].depth,
      spineP[2].depth,
      spineP[3].depth
    );
    primitives.push({
      depth: Math.min(torsoMaxDepth + 0.02, headP.depth + 0.03),
      drawOutline: () => {},
      drawFill: (c) => {
        const p0 = spineP[0];
        const p1 = spineP[1];
        const p2 = spineP[2];
        const r0 = torsoRadii[0] * p0.persp;
        const r1 = torsoRadii[1] * p1.persp;
        const r2 = torsoRadii[2] * p2.persp;
        const dx = p2.x - p0.x;
        const dy = p2.y - p0.y;
        const span = Math.hypot(dx, dy);
        if (span < scale * 0.08) return;

        c.save();
        c.fillStyle = sp.stripeColor;
        const ux = dx / span;
        const uy = dy / span;
        // Normal pointing upward (-y) toward dorsal spine
        let nx = -uy;
        let ny = ux;
        if (ny > 0) {
          nx = -nx;
          ny = -ny;
        }

        const samples = [0.16, 0.4, 0.64, 0.86];
        for (const u of samples) {
          const it = 1 - u;
          const bx = it * it * p0.x + 2 * it * u * p1.x + u * u * p2.x;
          const by = it * it * p0.y + 2 * it * u * p1.y + u * u * p2.y;
          const rr = it * it * r0 + 2 * it * u * r1 + u * u * r2;

          const topX = bx + nx * rr * 0.92;
          const topY = by + ny * rr * 0.92;
          const botX = bx - nx * rr * 0.42 - ux * rr * 0.14;
          const botY = by - ny * rr * 0.42 - uy * rr * 0.14;
          const midX = lerp(topX, botX, 0.48) - ux * rr * 0.24;
          const midY = lerp(topY, botY, 0.48) - uy * rr * 0.24;
          drawTaperedStripe(
            c,
            topX,
            topY,
            midX,
            midY,
            botX,
            botY,
            Math.max(1.8, scale * 0.044),
            Math.max(0.8, scale * 0.012)
          );
        }
        c.restore();
      },
    });
  }

  // 3. Short, plush, stubby boot-like legs (no skinny sticks!)
  const addLegPrimitives = (leg: ReturnType<typeof projLeg>, isFront: boolean) => {
    const legAvgDepth = (leg.root.depth + leg.mid.depth + leg.lower.depth + leg.paw.depth) * 0.25;
    const isFarSide = legAvgDepth < torsoMidDepth - 0.04;
    const legW = [
      (isFront ? 0.155 : 0.175) * scale * leg.root.persp,
      (isFront ? 0.132 : 0.145) * scale * leg.mid.persp,
      0.118 * scale * leg.lower.persp,
      0.112 * scale * leg.paw.persp,
    ];
    const pts = [leg.root, leg.mid, leg.lower, leg.paw];
    const legColor =
      sp.pattern === 'dachshund-tan'
        ? sp.bellyColor
        : isFarSide
          ? sp.coatShade
          : sp.coat;

    primitives.push({
      depth: legAvgDepth + (isFarSide ? -0.05 : 0.07),
      drawOutline: (c, pad) => {
        drawRoundedPolyline(c, pts, legW, pad);
      },
      drawFill: (c) => {
        c.fillStyle = legColor;
        drawRoundedPolyline(c, pts, legW, 0);

        // 2 tapered bands wrapping near legs on Orange Striped Cat
        if (sp.pattern === 'tabby' && !isFarSide) {
          c.save();
          c.fillStyle = sp.stripeColor;
          for (const frac of [0.32, 0.65]) {
            const lx = lerp(leg.mid.x, leg.paw.x, frac);
            const ly = lerp(leg.mid.y, leg.paw.y, frac);
            const w = lerp(legW[1], legW[3], frac);
            drawTaperedStripe(
              c,
              lx - w * 0.85,
              ly - w * 0.15,
              lx,
              ly + w * 0.12,
              lx + w * 0.72,
              ly - w * 0.08,
              Math.max(1.2, scale * 0.028),
              Math.max(0.7, scale * 0.01)
            );
          }
          c.restore();
        }

        // Delicate curved contour crease separating near leg from torso (just like final_step_101.png!)
        if (!isFarSide) {
          c.save();
          c.strokeStyle = creaseColor;
          c.lineCap = 'round';
          c.lineWidth = Math.max(1.1, scale * 0.018);
          c.beginPath();
          c.moveTo(leg.root.x - legW[0] * 0.42, leg.root.y + legW[0] * 0.18);
          c.quadraticCurveTo(
            leg.mid.x - legW[1] * 0.56,
            leg.mid.y,
            leg.lower.x - legW[2] * 0.42,
            leg.lower.y
          );
          c.stroke();
          c.restore();
        }
      },
    });
  };

  addLegPrimitives(legFL, true);
  addLegPrimitives(legFR, true);
  addLegPrimitives(legBL, false);
  addLegPrimitives(legBR, false);

  // 4. Seamless wide-based ears
  const addEarPrimitive = (earP: readonly [ProjectedPoint, ProjectedPoint]) => {
    const [base, tip] = earP;
    const baseR = (sp.earType === 'bunny' ? 0.12 : 0.185) * sp.headRadius * scale * base.persp;
    const tipR = 0.042 * sp.headRadius * scale * tip.persp;
    const earColor = sp.earType === 'folded' ? sp.muzzleColor : sp.coat;
    const earDepth = (base.depth + tip.depth) * 0.5 + 0.02;

    primitives.push({
      depth: earDepth,
      drawOutline: (c, pad) => {
        drawEarShape(c, base, tip, baseR, tipR, sp.earType, pad);
      },
      drawFill: (c) => {
        c.fillStyle = earColor;
        drawEarShape(c, base, tip, baseR, tipR, sp.earType, 0);

        const faceForward = projectDirection(
          vec3(1, 0, 0),
          yaw + pose.bodyYawOffset + pose.headYaw
        );
        if (faceForward.z > -0.1 && sp.pattern !== 'solid-black' && sp.earType !== 'folded') {
          c.fillStyle = sp.innerEar;
          const innerBase: ProjectedPoint = {
            ...base,
            x: lerp(base.x, tip.x, 0.24),
            y: lerp(base.y, tip.y, 0.24),
          };
          const innerTip: ProjectedPoint = {
            ...tip,
            x: lerp(base.x, tip.x, 0.78),
            y: lerp(base.y, tip.y, 0.78),
          };
          drawEarShape(c, innerBase, innerTip, baseR * 0.42, tipR * 0.45, sp.earType, 0);
        }
      },
    });
  };

  addEarPrimitive(leftEarP);
  addEarPrimitive(rightEarP);

  // 5. Big plush rounded head + face features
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
    depth: headP.depth + 0.06,
    drawOutline: (c, pad) => {
      c.beginPath();
      c.ellipse(headP.x, headP.y, headR * 1.12, headR * 1.0 + pad, 0, 0, TAU);
      c.fill();
      c.beginPath();
      c.ellipse(headP.x, headP.y, headR * 1.12 + pad, headR * 1.0 + pad, 0, 0, TAU);
      c.fill();
      if (sp.muzzleLength > 0.01) {
        const muzP = proj(headPoint3D(vec3(hr * (0.72 + sp.muzzleLength), -hr * 0.16, 0)));
        c.beginPath();
        c.arc(muzP.x, muzP.y, headR * 0.42 + pad, 0, TAU);
        c.fill();
      }
    },
    drawFill: (c) => {
      // Soft plush pear-rounded head
      c.fillStyle = sp.coat;
      c.beginPath();
      c.ellipse(headP.x, headP.y, headR * 1.12, headR * 1.0, 0, 0, TAU);
      c.fill();

      const fwdDir = projectDirection(transformHeadDir(vec3(1, 0, 0)), yaw);
      const faceVisible = fwdDir.z > -0.22;

      // Delicate curved chin/cheek contour separating head from chest (iconic in final_step_101.png!)
      c.save();
      c.strokeStyle = creaseColor;
      c.lineWidth = Math.max(1.15, scale * 0.02);
      c.lineCap = 'round';
      c.beginPath();
      c.arc(headP.x, headP.y + headR * 0.06, headR * 0.94, Math.PI * 0.24, Math.PI * 0.78);
      c.stroke();
      c.restore();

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

      // Snout / Muzzle for non-cat species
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

      // Tapered organic tabby forehead (3) & cheek (2 per side) markings
      if (sp.pattern === 'tabby' && faceVisible) {
        c.save();
        c.fillStyle = sp.stripeColor;

        // 3 tapered forehead stripes (center longest)
        const fSpecs = [
          { z: -0.28, len: 0.38 },
          { z: 0.0, len: 0.48 },
          { z: 0.28, len: 0.38 },
        ];
        for (const fs of fSpecs) {
          const topP = proj(headPoint3D(vec3(hr * 0.5, hr * 0.78, fs.z * hr)));
          const botP = proj(headPoint3D(vec3(hr * 0.88, hr * (0.78 - fs.len), fs.z * hr * 0.75)));
          const midP = { x: lerp(topP.x, botP.x, 0.5), y: lerp(topP.y, botP.y, 0.5) - scale * 0.01 };
          drawTaperedStripe(
            c,
            topP.x,
            topP.y,
            midP.x,
            midP.y,
            botP.x,
            botP.y,
            Math.max(1.4, scale * 0.036),
            Math.max(0.7, scale * 0.01)
          );
        }

        // 2 cute short cheek marks per side
        for (const side of [-1, 1]) {
          const sideVis = projectDirection(transformHeadDir(vec3(0.45, 0, side * 0.88)), yaw).z;
          if (sideVis < -0.1) continue;
          for (const yOff of [-0.08, -0.26]) {
            const pA = proj(headPoint3D(vec3(hr * 0.72, yOff * hr, side * hr * 0.66)));
            const pB = proj(headPoint3D(vec3(hr * 0.26, (yOff - 0.05) * hr, side * hr * 0.96)));
            const mX = lerp(pA.x, pB.x, 0.5);
            const mY = lerp(pA.y, pB.y, 0.5) + scale * 0.01;
            drawTaperedStripe(
              c,
              pB.x,
              pB.y,
              mX,
              mY,
              pA.x,
              pA.y,
              Math.max(1.2, scale * 0.028),
              Math.max(0.6, scale * 0.009)
            );
          }
        }
        c.restore();
      }

      // Dachshund tan eyebrows
      if (sp.pattern === 'dachshund-tan' && faceVisible) {
        c.fillStyle = sp.bellyColor;
        for (const side of [-1, 1]) {
          const eb = proj(headPoint3D(vec3(hr * 0.82, hr * 0.34, side * hr * 0.38)));
          c.beginPath();
          c.arc(eb.x, eb.y, headR * 0.11, 0, TAU);
          c.fill();
        }
      }

      // Expressive vertical-oval eyes wrapped on 3D head hemisphere
      for (const side of [-1, 1]) {
        const localEyeDir = vec3(0.86, 0.02, side * 0.44);
        const eyeNorm = projectDirection(transformHeadDir(localEyeDir), yaw);
        if (eyeNorm.z < 0.03) continue;

        const eyePos = proj(
          headPoint3D(vec3(hr * 0.88, -hr * 0.02, side * hr * 0.42))
        );
        const foreshorten = clamp(0.38 + eyeNorm.z * 0.68, 0.38, 1.0);
        const baseEyeR = headR * (pose.eyeStyle === 'wide' ? 0.275 : 0.245);
        const erX = baseEyeR * 0.88 * foreshorten;
        const erY = baseEyeR * 1.08;

        c.save();
        c.translate(eyePos.x, eyePos.y);
        c.rotate(pose.bodyRoll + pose.headRoll * 0.7);

        if (pose.eyeStyle === 'open' || pose.eyeStyle === 'wide') {
          if (sp.eyeRingOnly) {
            // Iconic Black Cat luminous golden-amber ring eye!
            c.fillStyle = sp.eyeOuter;
            c.beginPath();
            c.ellipse(0, 0, erX * 1.12, erY * 1.1, 0, 0, TAU);
            c.fill();
            c.fillStyle = sp.eyeInner;
            c.beginPath();
            c.ellipse(0, 0, erX * 0.64, erY * 0.64, 0, 0, TAU);
            c.fill();
          } else {
            // Orange tabby & friends: crisp cream-white outer ring + solid jet-black oval
            c.fillStyle = sp.eyeOuter;
            c.beginPath();
            c.ellipse(0, 0, erX * 1.2, erY * 1.16, 0, 0, TAU);
            c.fill();
            c.fillStyle = sp.eyeInner;
            c.beginPath();
            c.ellipse(0, 0, erX * 0.9, erY * 0.9, 0, 0, TAU);
            c.fill();
            if (sp.eyeHighlight) {
              c.fillStyle = '#ffffff';
              c.beginPath();
              c.arc(-erX * 0.25, -erY * 0.26, Math.max(1, erX * 0.24), 0, TAU);
              c.fill();
            }
          }
        } else if (pose.eyeStyle === 'squint') {
          // Half-lidded drowsy squint during Lie down!
          c.fillStyle = sp.eyeRingOnly ? sp.eyeOuter : '#161311';
          c.beginPath();
          c.ellipse(0, erY * 0.18, erX * 0.9, erY * 0.26, 0, 0, TAU);
          c.fill();
        } else if (pose.eyeStyle === 'blink') {
          c.strokeStyle = sp.eyeRingOnly ? sp.eyeOuter : '#1a1410';
          c.lineWidth = Math.max(1.6, baseEyeR * 0.3);
          c.lineCap = 'round';
          c.beginPath();
          c.moveTo(-erX * 0.85, 0);
          c.lineTo(erX * 0.85, 0);
          c.stroke();
        } else if (pose.eyeStyle === 'happy') {
          // Cute upward happy arcs ^ ^
          c.strokeStyle = sp.eyeRingOnly ? sp.eyeOuter : '#1a1410';
          c.lineWidth = Math.max(1.7, baseEyeR * 0.3);
          c.lineCap = 'round';
          c.beginPath();
          c.arc(0, erY * 0.28, erX * 0.86, Math.PI * 1.14, Math.PI * 1.86);
          c.stroke();
        } else if (pose.eyeStyle === 'sleep') {
          // Gentle downward sleeping arcs ◡ ◡
          c.strokeStyle = sp.eyeRingOnly ? sp.eyeOuter : '#1a1410';
          c.lineWidth = Math.max(1.6, baseEyeR * 0.28);
          c.lineCap = 'round';
          c.beginPath();
          c.arc(0, -erY * 0.22, erX * 0.84, Math.PI * 0.14, Math.PI * 0.86);
          c.stroke();
        } else if (pose.eyeStyle === 'dizzy') {
          c.strokeStyle = sp.eyeRingOnly ? sp.eyeOuter : '#1a1410';
          c.lineWidth = Math.max(1.5, baseEyeR * 0.24);
          c.lineCap = 'round';
          const spin = (pose.dizzyPhase >= 0 ? pose.dizzyPhase : 0) * TAU * 4 * side;
          c.beginPath();
          for (let s = 0; s <= 18; s++) {
            const frac = s / 18;
            const ang = spin + frac * TAU * 1.85;
            const rad = frac * erX * 1.06;
            const px = Math.cos(ang) * rad;
            const py = Math.sin(ang) * rad;
            if (s === 0) c.moveTo(px, py);
            else c.lineTo(px, py);
          }
          c.stroke();
        }
        c.restore();
      }

      // Nose (only on dogs, pug, dachshund, hamster, rabbit — cats stay super clean!)
      if (faceVisible && sp.showNose) {
        const noseNorm = projectDirection(transformHeadDir(vec3(1, -0.05, 0)), yaw);
        if (noseNorm.z > 0.12) {
          const noseP = proj(
            headPoint3D(vec3(hr * (0.98 + sp.muzzleLength), -hr * 0.14, 0))
          );
          const nr = headR * (sp.muzzleLength > 0.05 ? 0.16 : 0.1);
          c.fillStyle = sp.noseColor;
          c.beginPath();
          c.ellipse(noseP.x, noseP.y, nr * 1.18, nr * 0.85, 0, 0, TAU);
          c.fill();
        }
      }

      // Expressive Meow Mouth: rounded shield/triangle with deep maroon interior, 2 white fangs & coral-pink tongue
      if (pose.mouthOpen > 0.08 && faceVisible) {
        const mouthNorm = projectDirection(transformHeadDir(vec3(1, -0.25, 0)), yaw);
        if (mouthNorm.z > 0.05) {
          const mp = proj(
            headPoint3D(vec3(hr * (0.95 + sp.muzzleLength * 0.7), -hr * 0.34, 0))
          );
          const mw = headR * 0.22 * pose.mouthOpen;
          const mh = headR * 0.23 * pose.mouthOpen;

          c.save();
          c.translate(mp.x, mp.y);
          // Rounded shield mouth silhouette
          c.fillStyle = '#7a1e24';
          c.beginPath();
          c.moveTo(-mw, -mh * 0.55);
          c.quadraticCurveTo(0, -mh * 0.82, mw, -mh * 0.55);
          c.quadraticCurveTo(mw * 0.92, mh * 0.85, 0, mh);
          c.quadraticCurveTo(-mw * 0.92, mh * 0.85, -mw, -mh * 0.55);
          c.closePath();
          c.fill();

          // Coral-pink tongue at bottom
          c.fillStyle = '#f07a82';
          c.beginPath();
          c.ellipse(0, mh * 0.42, mw * 0.62, mh * 0.44, 0, 0, TAU);
          c.fill();

          // Two crisp white triangular upper fangs
          c.fillStyle = '#ffffff';
          for (const side of [-1, 1]) {
            c.beginPath();
            c.moveTo(side * mw * 0.68, -mh * 0.56);
            c.lineTo(side * mw * 0.26, -mh * 0.58);
            c.lineTo(side * mw * 0.47, -mh * 0.06);
            c.closePath();
            c.fill();
          }
          c.restore();
        }
      }
    },
  });

  // Depth sort back-to-front
  primitives.sort((a, b) => a.depth - b.depth);

  // PASS 1: Continuous die-cut white vinyl sticker outline
  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.08)';
  ctx.shadowBlur = Math.max(2.5, outlinePx * 0.85);
  ctx.shadowOffsetY = Math.max(1, outlinePx * 0.25);
  for (const prim of primitives) {
    prim.drawOutline(ctx, outlinePx);
  }
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  for (const prim of primitives) {
    prim.drawOutline(ctx, outlinePx);
  }
  ctx.restore();

  // PASS 2: Depth-sorted plush body, stripes, contour creases & face
  for (const prim of primitives) {
    prim.drawFill(ctx);
  }

  // PASS 3: Expressive Clip VFX
  const vScale = (opts.vfxScale ?? 1) * scale;
  drawVfx(ctx, pose, sp, headP, headR, legFL.paw, legFR.paw, vScale);

  // PASS 4: Optional Show Bones 3D Skeleton Rig Overlay
  if (opts.showBones) {
    drawBonesOverlay(
      ctx,
      spineP,
      headP,
      leftEarP,
      rightEarP,
      legFL,
      legFR,
      legBL,
      legBR,
      tailP,
      scale
    );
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
  // 1. Swat impact ticks (5 black-with-white-outline radial ticks around striking paw)
  if (pose.pawSwatSide !== 'none' && pose.pawSwatPhase > 0.2 && pose.pawSwatPhase < 0.82) {
    const alpha = Math.sin(((pose.pawSwatPhase - 0.2) / 0.62) * Math.PI);
    const drawTicks = (paw: ProjectedPoint, dir: number) => {
      ctx.save();
      ctx.globalAlpha = clamp(alpha * 1.15, 0, 1);
      ctx.lineCap = 'round';
      for (const a of [-0.75, -0.38, 0, 0.38, 0.75]) {
        const ang = dir * 0.55 + a;
        const r0 = scale * 0.14;
        const r1 = scale * 0.26;
        const x0 = paw.x + Math.cos(ang) * r0;
        const y0 = paw.y + Math.sin(ang) * r0;
        const x1 = paw.x + Math.cos(ang) * r1;
        const y1 = paw.y + Math.sin(ang) * r1;

        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(3, scale * 0.055);
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();

        ctx.strokeStyle = '#141312';
        ctx.lineWidth = Math.max(1.4, scale * 0.025);
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
      }
      ctx.restore();
    };
    if (pose.pawSwatSide === 'left' || pose.pawSwatSide === 'both') drawTicks(pawFL, -1);
    if (pose.pawSwatSide === 'right' || pose.pawSwatSide === 'both') drawTicks(pawFR, 1);
  }

  // 2. Forehead rotating 6-dot loading spinner
  if (pose.loadingPhase >= 0) {
    const dotCount = 6;
    const ringR = headR * 0.38;
    const cx = headP.x;
    const cy = headP.y - headR * 0.42;
    ctx.save();
    for (let i = 0; i < dotCount; i++) {
      const a = (i / dotCount) * TAU + pose.loadingPhase * TAU;
      const tail = (i + 1) / dotCount;
      const dotR = Math.max(1.5, headR * 0.075 * (0.6 + tail * 0.45));
      ctx.fillStyle =
        sp.pattern === 'solid-black'
          ? `rgba(233, 181, 58, ${0.25 + tail * 0.75})`
          : `rgba(255, 255, 255, ${0.28 + tail * 0.72})`;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * ringR, cy + Math.sin(a) * ringR * 0.72, dotR, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  // 3. Hand-drawn sketchy white MEOW! comic thought bubble
  if (pose.meowBubble > 0.04) {
    const pop = pose.meowBubble;
    const bx = headP.x - scale * 0.2;
    const by = headP.y - headR * 2.05;
    const bw = scale * 0.96 * (0.76 + pop * 0.24);
    const bh = scale * 0.44 * (0.76 + pop * 0.24);
    const fontSize = Math.max(9, Math.round(scale * 0.22 * (0.8 + pop * 0.2)));

    ctx.save();
    ctx.globalAlpha = clamp(pop * 1.45, 0, 1);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#0a0a0a';
    ctx.lineWidth = Math.max(1.5, scale * 0.03);
    for (const [ox, oy, rad] of [
      [bx + bw * 0.2, by + bh * 0.78, scale * 0.045],
      [bx + bw * 0.3, by + bh * 1.05, scale * 0.028],
    ]) {
      ctx.beginPath();
      ctx.arc(ox, oy, rad, 0, TAU);
      ctx.fill();
      ctx.stroke();
    }

    const r = bh * 0.48;
    ctx.beginPath();
    ctx.roundRect(bx - bw * 0.5, by - bh * 0.5, bw, bh, r);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#050505';
    ctx.font = `700 ${fontSize}px Figtree, "Segoe UI", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(sp.speechWord, bx, by + 0.5);
    ctx.restore();
  }

  // 4. Purr grey side wiggle arcs + floating pale yellow hearts
  if (pose.purrPhase >= 0) {
    ctx.save();
    ctx.strokeStyle = 'rgba(110, 110, 108, 0.48)';
    ctx.lineWidth = Math.max(1.3, scale * 0.024);
    ctx.lineCap = 'round';
    const wig = Math.sin(pose.purrPhase * TAU * 4) * 3;
    for (const side of [-1, 1]) {
      for (const offset of [0, 1]) {
        const sx = headP.x + side * (headR * (1.45 + offset * 0.28));
        const sy = headP.y + headR * 0.45;
        ctx.beginPath();
        ctx.arc(
          sx,
          sy + wig,
          headR * (0.58 + offset * 0.14),
          side > 0 ? -0.58 : Math.PI - 0.58,
          side > 0 ? 0.58 : Math.PI + 0.58
        );
        ctx.stroke();
      }
    }

    for (let i = 0; i < 3; i++) {
      const hPhase = (pose.purrPhase + i * 0.33) % 1;
      const hx = headP.x + (i - 1) * headR * 0.95 + Math.sin(hPhase * TAU) * headR * 0.22;
      const hy = headP.y - headR * 1.15 - hPhase * headR * 1.15;
      const hs = Math.max(3.2, headR * 0.24 * (1 - hPhase * 0.3));
      const alpha = Math.sin(hPhase * Math.PI);
      ctx.fillStyle = `rgba(244, 217, 126, ${alpha * 0.95})`;
      drawMiniHeart(ctx, hx, hy, hs);
    }
    ctx.restore();
  }

  // 5. Three 5-pointed golden stars with crisp white sticker borders (Spin and fall)
  if (pose.dizzyPhase >= 0) {
    ctx.save();
    const orbitR = headR * 1.25;
    const cy = headP.y - headR * 0.92;
    for (let i = 0; i < 3; i++) {
      const ang = pose.dizzyPhase * TAU * 2.6 + (i / 3) * TAU;
      const sx = headP.x + Math.cos(ang) * orbitR;
      const sy = cy + Math.sin(ang) * orbitR * 0.36;
      const sr = Math.max(3.2, headR * 0.25);
      ctx.fillStyle = '#e9b53a';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(1.8, sr * 0.36);
      ctx.lineJoin = 'round';
      drawFivePointStar(ctx, sx, sy, sr);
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
      const zx = headP.x + headR * 0.55 + zp * headR * 0.95 + Math.sin(zp * TAU) * headR * 0.14;
      const zy = headP.y - headR * 0.85 - zp * headR * 1.45;
      const fz = Math.max(8, Math.round(scale * (0.16 + zp * 0.12)));
      ctx.globalAlpha = Math.sin(zp * Math.PI) * 0.9;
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

function drawFivePointStar(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU - Math.PI / 2;
    const rad = i % 2 === 0 ? r : r * 0.45;
    const px = x + Math.cos(a) * rad;
    const py = y + Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.stroke();
  ctx.fill();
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

  const AMBER = '#e9b53a';
  const GREEN = '#2ecc71';
  const CYAN = '#3aa8f8';
  const CORAL = '#f26b82';
  const PURPLE = '#a678f6';

  drawChain([spine[0], ...tail], PURPLE);
  drawChain(spine, AMBER);
  drawChain([spine[2], legFL.root, legFL.mid, legFL.lower, legFL.paw], CYAN);
  drawChain([spine[0], legBL.root, legBL.mid, legBL.lower, legBL.paw], CYAN);
  drawChain([spine[2], legFR.root, legFR.mid, legFR.lower, legFR.paw], CORAL);
  drawChain([spine[0], legBR.root, legBR.mid, legBR.lower, legBR.paw], CORAL);
  drawChain([spine[3], head, leftEar[0], leftEar[1]], GREEN);
  drawChain([head, rightEar[0], rightEar[1]], GREEN);
}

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
    x: size * 0.47,
    y: size * 1.14,
    scale: size * 0.68,
    yaw: Math.PI * 0.36,
    species: sp,
    pose,
    showShadow: false,
    outlinePx: clamp(size * 0.04, 1.8, 3.2),
    vfxScale: 0.7,
  });
  ctx.restore();
}
