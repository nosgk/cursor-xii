/* Calico cat 3D depth-mapped patchy coat (adapted from SpaceX-Vision/CatCursor PR #14). */
(function (root) {
  'use strict';

  const CatRig = root.CatRig;
  if (!CatRig || !CatRig.addAnimal) return;

  const pigment = [null, [221, 136, 61], [40, 37, 35]];
  let surface = null;

  const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
  const irregular = (x, y, z, seed) =>
    0.11 * Math.sin(5 * x + 3 * y - 2 * z + seed) +
    0.065 * Math.sin(9 * y + 4 * z - 3 * x + seed * 1.9) +
    0.045 * Math.cos(13 * z + 6 * x - 2 * y + seed);
  const lobe = (x, y, z, cx, cy, cz, rx, ry, rz, seed) =>
    1 -
    ((x - cx) / rx) ** 2 -
    ((y - cy) / ry) ** 2 -
    ((z - cz) / rz) ** 2 +
    irregular(x, y, z, seed);

  function headCoat(x, y, z) {
    // One large ginger cap and one charcoal cap, with a crooked white blaze
    // down the forehead and a white muzzle and chin.
    if (y > 1.06) {
      return x > 0.05 + 0.1 * Math.sin(y * 3.5) ? 1 : 2;
    }
    if (y < -0.42) return 0;
    const ginger = Math.max(
      lobe(x, y, z, 0.68, 0.64, 0.18, 1.0, 0.89, 1.46, 1),
      lobe(x, y, z, 0.91, 0.15, 0.54, 0.64, 0.53, 0.78, 4)
    );
    const dark = Math.max(
      lobe(x, y, z, -0.74, 0.69, -0.1, 0.76, 0.88, 1.37, 6),
      lobe(x, y, z, -0.89, 0.36, 0.61, 0.56, 0.6, 0.72, 3)
    );
    const blaze = 0.12 + 0.11 * Math.sin((y + 0.3) * 2.7) + 0.06 * Math.sin(z * 5);
    if (z > 0.32 && Math.abs(x - blaze) < 0.18 + 0.16 * clamp(1 - y, 0, 1) && y < 0.76) {
      return 0;
    }
    return ginger > 0 && ginger > dark ? 1 : dark > 0 ? 2 : 0;
  }

  function bodyCoat(x, y, z) {
    // Broad saddle/hip spots and smaller secondary flecks; keep belly and paws white.
    if (y < -0.22) return 0;
    const ginger = Math.max(
      lobe(x, y, z, 0.75, 0.55, 0.46, 1.22, 1.02, 0.83, 2),
      lobe(x, y, z, -0.65, 0.33, -0.75, 0.56, 0.66, 0.56, 7),
      lobe(x, y, z, 0.4, 0.91, -0.91, 0.73, 0.68, 0.49, 5)
    );
    const dark = Math.max(
      lobe(x, y, z, -0.68, 0.7, -0.1, 1.1, 1.16, 0.94, 3),
      lobe(x, y, z, 0.85, 0.51, -0.69, 0.65, 0.78, 0.58, 4),
      lobe(x, y, z, -0.78, 0.36, 0.89, 0.65, 0.67, 0.51, 6)
    );
    return ginger > 0 && ginger > dark ? 1 : dark > 0 ? 2 : 0;
  }

  function ensureSurface(width, height) {
    if (!surface) {
      if (typeof document !== 'undefined') {
        surface = document.createElement('canvas');
      } else if (typeof OffscreenCanvas !== 'undefined') {
        surface = new OffscreenCanvas(width, height);
      } else {
        return null;
      }
    }
    if (surface.width !== width) surface.width = width;
    if (surface.height !== height) surface.height = height;
    return surface;
  }

  CatRig.addAnimal('calicoCat', {
    kind: 'cat',
    coats: {
      calico: {
        label: 'Calico cat',
        fur: '#F2E9DC',
        rim: '#776A60',
        eye: '#D88A34',
        lid: '#514239',
        pupil: '#1D1714',
        spin: [
          [250, 240, 220],
          [68, 55, 48],
        ],
        mouth: '#9A4350',
      },
    },
    paint(ctx, rig, _pose, math, opts) {
      if (typeof ctx.drawImage !== 'function') return;
      const hi = Boolean(opts && opts.hi);
      const { V, dot, sub, nrm, project, depthAt } = math;
      const headAxes = rig.headAxes;
      const head = rig.head;
      const hx = headAxes.x;
      const hy = headAxes.y;
      const hz = headAxes.z;
      const invX = 1 / Math.max(1e-6, dot(hx, hx));
      const invY = 1 / Math.max(1e-6, dot(hy, hy));
      const invZ = 1 / Math.max(1e-6, dot(hz, hz));
      const [rx, ry, rz] = math.DIM.skull;
      const rootF = rig._.F;
      const right = nrm(rootF.dir(V(1, 0, 0)));
      const up = nrm(rootF.dir(V(0, 1, 0)));
      const forward = nrm(sub(rig.chest, rig.pelvis));
      const center = V(
        (rig.chest.x + rig.pelvis.x) / 2,
        (rig.chest.y + rig.pelvis.y) / 2,
        (rig.chest.z + rig.pelvis.z) / 2
      );
      const tail = [];
      for (let i = 0; i < rig.tail.length - 1; i++) {
        const p = rig.tail[i];
        const d = sub(rig.tail[i + 1], p);
        tail.push({
          p,
          d,
          r: rig._.tr(i),
          inv: 1 / Math.max(0.001, dot(d, d)),
        });
      }

      function color(p) {
        const h = sub(p, head);
        const x = (dot(h, hx) * invX) / rx;
        const y = (dot(h, hy) * invY) / ry;
        const z = (dot(h, hz) * invZ) / rz;
        if (
          x * x + y * y + z * z < 1.15 ||
          (y > 0.72 && y < 2.65 && Math.abs(x) < 1.35 && Math.abs(z) < 1.05)
        ) {
          return headCoat(x, y, z);
        }
        for (let i = tail.length - 1; i >= 1; i--) {
          const s = tail[i];
          const v = sub(p, s.p);
          const t = clamp(dot(v, s.d) * s.inv, 0, 1);
          const vx = v.x - s.d.x * t;
          const vy = v.y - s.d.y * t;
          const vz = v.z - s.d.z * t;
          if (vx * vx + vy * vy + vz * vz > (s.r + 0.8) ** 2) continue;
          const along = (i + t) / tail.length;
          if (along > 0.85) return 2;
          return Math.sin(along * 17 + 1.2 + vx * 0.28 + vy * 0.15 + vz * 0.23) > -0.18 ? 2 : 1;
        }
        const b = sub(p, center);
        const bx = dot(b, right) / 16;
        const by = dot(b, up) / 15;
        const bz = dot(b, forward) / 24;
        if (Math.abs(bx) > 1.35 || Math.abs(bz) > 1.35) return 0;
        return bodyCoat(bx, by, bz);
      }

      const centers = [
        rig.pelvis,
        rig.chest,
        rig.head,
        rig.earL.tip,
        rig.earR.tip,
        ...rig.tail,
        rig.legFL.paw,
        rig.legFR.paw,
        rig.legBL.paw,
        rig.legBR.paw,
      ];
      let x0 = Infinity;
      let y0 = Infinity;
      let x1 = -Infinity;
      let y1 = -Infinity;
      for (const p of centers) {
        const v = project(p);
        if (v.x < x0) x0 = v.x;
        if (v.x > x1) x1 = v.x;
        if (v.y < y0) y0 = v.y;
        if (v.y > y1) y1 = v.y;
      }
      x0 -= 22;
      y0 -= 20;
      x1 += 22;
      y1 += 20;

      const step = hi ? 0.65 : 1.05;
      const width = Math.max(1, Math.ceil((x1 - x0) / step));
      const height = Math.max(1, Math.ceil((y1 - y0) / step));
      const surf = ensureSurface(width, height);
      if (!surf) return;
      const paintCtx = surf.getContext('2d');
      if (!paintCtx || typeof paintCtx.createImageData !== 'function') return;

      const pixels = paintCtx.createImageData(width, height);
      const data = pixels.data;
      const validity = new Uint8Array(width * height);
      for (let j = 0; j < height; j++) {
        const sy = y0 + (j + 0.5) * step;
        for (let i = 0; i < width; i++) {
          const sx = x0 + (i + 0.5) * step;
          const depth = depthAt(sx, sy, 0);
          if (depth <= -1e8) continue;
          const cell = j * width + i;
          validity[cell] = 1;
          const tone = color(V(sx, depth * math.SE - sy * math.CE, sy * math.SE + depth * math.CE));
          if (!tone) continue;
          const idx = cell * 4;
          const rgb = pigment[tone];
          data[idx] = rgb[0];
          data[idx + 1] = rgb[1];
          data[idx + 2] = rgb[2];
          data[idx + 3] = 255;
        }
      }

      // Dilate adjacent colored samples into tiny outline gaps without touching white surface.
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
            data[dst + 3] = data[src + 3];
          }
        }
      }

      paintCtx.putImageData(pixels, 0, 0);
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'medium';
      ctx.drawImage(surf, x0, y0, width * step, height * step);
      ctx.restore();
    },
  });
})(typeof globalThis !== 'undefined' ? globalThis : window);
