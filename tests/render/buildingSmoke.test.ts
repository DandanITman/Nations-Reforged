// Chimney smoke anchors per building model (docs/TECH.md section 30): the building kit marks every
// chimney top and roof vent, each model records them, and smokeAnchors hands them to the chimney smoke
// per type, nation and era. Anchors sit on the model (a chimney top or a roof), inside its footprint.

import { describe, expect, it } from 'vitest';
import type { BuildingTypeId } from '../../src/data/buildings';
import type { NationId } from '../../src/data/nations';
import { buildModel, knownSmokeAnchors, modelSize, NATION_IDS, smokeAnchors, TYPE_IDS, type BuildingModel } from '../../src/render/buildings/models';

/** Distance from point p to the triangle (a, b, c). */
function triDist(p: number[], a: number[], b: number[], c: number[]): number {
  const sub = (u: number[], v: number[]): number[] => [u[0]! - v[0]!, u[1]! - v[1]!, u[2]! - v[2]!];
  const dot = (u: number[], v: number[]): number => u[0]! * v[0]! + u[1]! * v[1]! + u[2]! * v[2]!;
  const ab = sub(b, a);
  const ac = sub(c, a);
  const ap = sub(p, a);
  const d1 = dot(ab, ap);
  const d2 = dot(ac, ap);
  const at = (q: number[]): number => Math.hypot(p[0]! - q[0]!, p[1]! - q[1]!, p[2]! - q[2]!);
  if (d1 <= 0 && d2 <= 0) return at(a);
  const bp = sub(p, b);
  const d3 = dot(ab, bp);
  const d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return at(b);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3);
    return at([a[0]! + ab[0]! * v, a[1]! + ab[1]! * v, a[2]! + ab[2]! * v]);
  }
  const cp = sub(p, c);
  const d5 = dot(ab, cp);
  const d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return at(c);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6);
    return at([a[0]! + ac[0]! * w, a[1]! + ac[1]! * w, a[2]! + ac[2]! * w]);
  }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    return at([b[0]! + (c[0]! - b[0]!) * w, b[1]! + (c[1]! - b[1]!) * w, b[2]! + (c[2]! - b[2]!) * w]);
  }
  const denom = 1 / (va + vb + vc);
  const v = vb * denom;
  const w = vc * denom;
  return at([a[0]! + ab[0]! * v + ac[0]! * w, a[1]! + ab[1]! * v + ac[1]! * w, a[2]! + ab[2]! * v + ac[2]! * w]);
}

/** Distance from (x, y, z) to the nearest surface of a model. */
function surfaceDist(m: BuildingModel, x: number, y: number, z: number): number {
  const pos = m.geometry.getAttribute('position');
  const index = m.geometry.getIndex();
  const n = index !== null ? index.count : pos.count;
  const v = (i: number): number[] => {
    const k = index !== null ? index.getX(i) : i;
    return [pos.getX(k), pos.getY(k), pos.getZ(k)];
  };
  let best = Infinity;
  const p = [x, y, z];
  for (let i = 0; i + 2 < n; i += 3) best = Math.min(best, triDist(p, v(i), v(i + 1), v(i + 2)));
  return best;
}

/** Types with a hearth in some looks, and which of their (nation, era) looks have none. */
const SMOKING: Partial<Record<BuildingTypeId, (n: NationId, era: number) => boolean>> = {
  // A Japanese castle keep has no chimney.
  town_hall: (n, e) => !(n === 'japan' && (e === 2 || e === 3)),
  barracks: () => true,
  siege_works: () => true,
  // England's covered market hall and iron shed have no kitchens.
  market: (n, e) => !(n === 'england' && e >= 3),
  // Engine houses (era 3) and the English era 2 hut.
  mine: (n, e) => e === 3 || (n === 'england' && e === 2),
  // Play-test round 6: every house has a hearth.
  house: () => true,
  // Play-test round 10b: every Forge has its hearth (a chimney, a roof louver, an awning or a lean-to).
  forge: () => true,
};

describe('smoke anchors of the building kit', () => {
  it('every model with a hearth has anchors on its chimney tops or roof vents, inside its footprint', () => {
    for (const [type, has] of Object.entries(SMOKING) as [BuildingTypeId, (n: NationId, e: number) => boolean][]) {
      for (const nation of NATION_IDS) {
        for (let era = 1; era <= 4; era++) {
          const label = `${type} ${nation} ${era}`;
          const m = buildModel(type, nation, era);
          const v = m.vents;
          expect(v.length % 3, label).toBe(0);
          if (!has(nation, era)) {
            expect(v.length, label).toBe(0);
            continue;
          }
          expect(v.length, label).toBeGreaterThan(0);
          const size = modelSize(type, nation, era);
          for (let i = 0; i < v.length; i += 3) {
            const [x, y, z] = [v[i]!, v[i + 1]!, v[i + 2]!];
            expect(Math.abs(x), label).toBeLessThanOrEqual(size.w / 2);
            expect(Math.abs(z), label).toBeLessThanOrEqual(size.d / 2);
            // Up on the building (no hearth smokes at the ground) and not above its top.
            expect(y, label).toBeGreaterThan(2.5);
            expect(y, label).toBeLessThanOrEqual(m.height);
            // On a surface of the model: a chimney top or a roof, not floating beside it.
            expect(surfaceDist(m, x, y, z), label).toBeLessThan(0.4);
          }
        }
      }
    }
  });

  it('types without a hearth never smoke', () => {
    for (const type of TYPE_IDS) {
      // A siege camp smokes from its fire pit on the ground (tests/render/camps.test.ts).
      if (SMOKING[type] !== undefined || type === 'wonder' || type === 'landmark' || type === 'siege_camp') continue;
      for (const nation of NATION_IDS) for (let era = 1; era <= 4; era++) expect(smokeAnchors(type, nation, era).length, `${type} ${nation} ${era}`).toBe(0);
    }
  });

  it('records the anchors as models are built, and works them out once when asked first', () => {
    const m = buildModel('barracks', 'egypt', 2);
    expect(knownSmokeAnchors('barracks', 'egypt', 2)).toBe(m.vents);
    expect(smokeAnchors('barracks', 'egypt', 2)).toBe(m.vents);
    // Asked before any model was built: worked out from the kit, the same as the model's.
    const first = smokeAnchors('siege_works', 'japan', 4);
    expect(smokeAnchors('siege_works', 'japan', 4)).toBe(first);
    expect(Array.from(first)).toEqual(Array.from(buildModel('siege_works', 'japan', 4).vents));
  });

  it('England builds chimneys from era 2; thatch and tile ridges vent', () => {
    expect(smokeAnchors('town_hall', 'england', 3).length).toBe(6);
    const hut = smokeAnchors('town_hall', 'england', 1);
    expect(hut.length).toBe(3);
    // The roundhouse vents at its apex, over the middle of the great hut.
    expect(Math.abs(hut[0]!)).toBeLessThan(0.01);
  });
});

const OUT = process.env.SMOKE_SHEETS ?? '';

/** Dev tool, opt in: SMOKE_SHEETS=./.shots/smoke npx vitest run tests/render/buildingSmoke.test.ts */
describe.skipIf(OUT === '')('smoke anchor sheets', () => {
  it('draws every smoking model with its anchors marked', async () => {
    const { mkdirSync } = await import('node:fs');
    const { join } = await import('node:path');
    const { Canvas } = await import('./poseSheet');
    mkdirSync(OUT, { recursive: true });
    const cell = 260;
    const yaw = (-35 * Math.PI) / 180;
    const elev = (28 * Math.PI) / 180;
    for (const type of Object.keys(SMOKING) as BuildingTypeId[]) {
      const cv = new Canvas(cell * 4, cell * 3);
      const zb = new Float32Array(cell * 4 * cell * 3).fill(-Infinity);
      NATION_IDS.forEach((nation, row) => {
        for (let era = 1; era <= 4; era++) {
          const m = buildModel(type, nation, era);
          const cx = (era - 1) * cell + cell / 2;
          const cy = row * cell + cell * 0.78;
          const scale = cell / 22;
          const proj = (x: number, y: number, z: number): [number, number, number] => {
            const vx = x * Math.cos(yaw) - z * Math.sin(yaw);
            const vz = x * Math.sin(yaw) + z * Math.cos(yaw);
            return [cx + vx * scale, cy - (y * Math.cos(elev) - vz * Math.sin(elev)) * scale, y * Math.sin(elev) + vz * Math.cos(elev)];
          };
          const pos = m.geometry.getAttribute('position');
          const col = m.geometry.getAttribute('color');
          for (let i = 0; i + 2 < pos.count; i += 3) {
            const P = [0, 1, 2].map((k) => proj(pos.getX(i + k), pos.getY(i + k), pos.getZ(i + k)));
            const [a, b, c] = P as [[number, number, number], [number, number, number], [number, number, number]];
            const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
            if (Math.abs(area) < 1e-9) continue;
            const ux = pos.getX(i + 1) - pos.getX(i);
            const uy = pos.getY(i + 1) - pos.getY(i);
            const uz = pos.getZ(i + 1) - pos.getZ(i);
            const wx = pos.getX(i + 2) - pos.getX(i);
            const wy = pos.getY(i + 2) - pos.getY(i);
            const wz = pos.getZ(i + 2) - pos.getZ(i);
            const ny = uz * wx - ux * wz;
            const nl = Math.hypot(uy * wz - uz * wy, ny, ux * wy - uy * wx) || 1;
            const lam = 0.55 + 0.45 * Math.abs(ny / nl);
            const s = (v: number): number => Math.max(0, Math.min(255, Math.round(255 * Math.pow(Math.max(0, v * lam), 1 / 2.2))));
            const r = s(col.getX(i));
            const g = s(col.getY(i));
            const bl = s(col.getZ(i));
            const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0])));
            const x1 = Math.min(cv.w - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
            const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1])));
            const y1 = Math.min(cv.h - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
            for (let y = y0; y <= y1; y++) {
              for (let x = x0; x <= x1; x++) {
                const px = x + 0.5;
                const py = y + 0.5;
                const w0 = ((b[0] - px) * (c[1] - py) - (b[1] - py) * (c[0] - px)) / area;
                const w1 = ((c[0] - px) * (a[1] - py) - (c[1] - py) * (a[0] - px)) / area;
                const w2 = 1 - w0 - w1;
                if (w0 < 0 || w1 < 0 || w2 < 0) continue;
                const z = w0 * a[2] + w1 * b[2] + w2 * c[2];
                const k = y * cv.w + x;
                if (z <= zb[k]!) continue;
                zb[k] = z;
                cv.px[k * 3] = r;
                cv.px[k * 3 + 1] = g;
                cv.px[k * 3 + 2] = bl;
              }
            }
          }
          const v = m.vents;
          for (let i = 0; i < v.length; i += 3) {
            const [x, y] = proj(v[i]!, v[i + 1]!, v[i + 2]!);
            cv.dot(x, y, 4, [230, 20, 20]);
            // A column of smoke going up.
            cv.line(x, y, x, y - 30, 1.5, [200, 60, 60]);
          }
        }
      });
      cv.save(join(OUT, `smoke-${type}.png`));
    }
  });
});
