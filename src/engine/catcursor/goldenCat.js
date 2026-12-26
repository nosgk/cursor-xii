/* Golden Shaded British Shorthair cat 3D coat (adapted from SpaceX-Vision/CatCursor PR #20). */
(function (root) {
  'use strict';

  const CatRig = root.CatRig;
  if (!CatRig || !CatRig.addAnimal) return;

  const goldenShaded = {
    label: 'Golden shaded',
    fur: '#E7CAA5',
    back: '#C4A486',
    cream: '#FFF6E5',
    tip: '#927460',
    rim: '#B58F69',
    eye: '#92A68E',
    pupil: '#19211F',
    lid: '#413028',
    mouth: '#6B3031',
    spin: [
      [255, 250, 236],
      [144, 111, 80],
    ],
  };

  function wash(ctx, p, radius, color, opacity) {
    const fade = ctx.createRadialGradient(p.x, p.y, radius * 0.25, p.x, p.y, radius);
    fade.addColorStop(0, color);
    fade.addColorStop(1, color + '00');
    ctx.globalAlpha = opacity;
    ctx.fillStyle = fade;
    ctx.fillRect(p.x - radius, p.y - radius, radius * 2, radius * 2);
  }

  function paint(ctx, rig, _pose, g) {
    const alpha = ctx.globalAlpha;
    function shade(point, size, radius, color, strength = 1) {
      const p = g.project(point);
      const gap = p.depth + size - g.depthAt(p.x, p.y, 0);
      const visible = g.smooth(gap, -6, 0);
      if (visible > 0) wash(ctx, p, radius, color, alpha * visible * strength);
    }

    const back = g.back(rig);
    const axis = g.project(back);
    const mid = g.project(rig.spine);
    const length2 = axis.x * axis.x + axis.y * axis.y;
    if (length2 < 0.001) {
      ctx.fillStyle = axis.depth > 0 ? goldenShaded.back : goldenShaded.cream;
    } else {
      const start = (20 - 20 * axis.depth) / length2;
      const end = (-20 - 20 * axis.depth) / length2;
      const band = ctx.createLinearGradient(
        mid.x + axis.x * start,
        mid.y + axis.y * start,
        mid.x + axis.x * end,
        mid.y + axis.y * end
      );
      band.addColorStop(0, goldenShaded.back);
      band.addColorStop(0.52, goldenShaded.fur);
      band.addColorStop(1, goldenShaded.cream);
      ctx.fillStyle = band;
    }
    ctx.fillRect(-150, -150, 300, 300);

    shade(g.add(g.spine(rig, 0.8), back, -18), 5, 29, goldenShaded.cream);
    for (const leg of [rig.legFL, rig.legFR, rig.legBL, rig.legBR]) {
      shade(leg.foot, 7, 15, goldenShaded.cream, 0.75);
    }
    const end = g.DIM.tailN;
    shade(rig.tail[end - 3], 7, 19, goldenShaded.back);
    shade(rig.tail[end], 6, 16, goldenShaded.tip);

    // Subtle facial shading & soft M-shaped forehead tabby marks
    const front = g.smooth(g.project(rig.headAxes.z).depth, -0.25, 0.5);
    shade(rig.head, 25, 37, goldenShaded.fur);
    shade(g.hp(rig, 0, -16, 16), 6, 24, goldenShaded.cream, front);
    ctx.globalAlpha = alpha;
    for (const side of [-1, 0, 1]) {
      const at = g.decal(rig, side * 0.51, 0.94);
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < 18; i++) {
        const a = (i * g.TAU) / 18;
        const p = at(Math.cos(a) * 1.9, Math.sin(a) * (side ? 5.8 : 7.3));
        if (p.ok) {
          if (!started) {
            ctx.moveTo(p.u, p.v);
            started = true;
          } else {
            ctx.lineTo(p.u, p.v);
          }
        }
      }
      if (started) {
        ctx.closePath();
        ctx.fillStyle = '#9F724D70';
        ctx.fill();
      }
    }
  }

  CatRig.addAnimal('goldenCat', {
    kind: 'cat',
    coats: { goldenShaded },
    head: 0.87,
    dim: { skull: [28, 22.5, 23], tailLen: 49, tailR0: 7.4, tailR1: 5.5 },
    body: {
      pelvis: [19.5, 22],
      mid: [20, 22],
      chest: [18.5, 19.5],
      neck: [14, 16],
      front: [8.4, 7.1],
      back: [
        [10, 13],
        [8, 10],
      ],
      paw: 5.9,
      foot: [5.4, 7.5, 5.8],
    },
    paint,
  });
})(typeof globalThis !== 'undefined' ? globalThis : window);
