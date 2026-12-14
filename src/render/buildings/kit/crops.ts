// Crop layer of a farm (docs/TECH.md 22.4): rows of grain (Egypt, England) or rice clumps in the paddy
// (Japan), built at full height in model space with their base at y = 0. The renderer scales them by
// growth and colours them (young green to ripe gold) per farm.

import type { NationId } from '../../../data/nations';
import { Layer, Mesher } from './Mesher';
import { FARM_HUT_X, FARM_HUT_Z, fieldRows, FIELD_HALF } from './works';

/** Spacing of the saw-tooth top of a grain row (m). */
const TOOTH = 0.34;

export function buildCrops(nation: NationId): Mesher {
  const m = new Mesher(nation.length * 977);
  m.layer = Layer.Prop;
  m.jitter = 0.08;
  if (nation === 'japan') {
    const step = 0.75;
    let k = 0;
    for (let z = -FIELD_HALF + 0.3; z <= FIELD_HALF - 0.2; z += step) {
      if (Math.abs(z + 0.4) < 0.4) continue;
      for (let x = -FIELD_HALF + 0.3; x <= FIELD_HALF - 0.2; x += step) {
        if (x < FARM_HUT_X + 0.5 && z > FARM_HUT_Z - 0.6) continue;
        const v = 0.9 + 0.1 * Math.sin(k++ * 1.7);
        const h = 0.8 + 0.12 * Math.sin(k * 2.3);
        // Three splayed leaves with open space between them. Same six
        // triangles per clump as the old solid inverted pyramid.
        for (let j = 0; j < 3; j++) {
          const a = k * 0.9 + j * Math.PI * 2 / 3;
          const dx = Math.cos(a), dz = Math.sin(a);
          const flare = j === 0 ? 0.12 : 0.32;
          // Crops use the one-sided prop material, never the site material.
          const a0 = [x - dz * 0.085, 0, z + dx * 0.085] as const;
          const a1 = [x + dz * 0.085, 0, z - dx * 0.085] as const;
          const tip = [x + dx * flare, h * (j === 0 ? 1.24 : 1), z + dz * flare] as const;
          m.player(v + j * 0.08).tri(a0, a1, tip, [0, 1, 0]);
          m.player(v * 0.82).tri(a0, a1, tip, [0, -1, 0]);
        }
      }
    }
    return m;
  }
  const rw = 0.27;
  for (const [z, x0, x1] of fieldRows(nation)) {
    const n = Math.max(1, Math.round((x1 - x0) / TOOTH));
    const step = (x1 - x0) / n;
    for (let i = 0; i < n; i++) {
      const xa = x0 + i * step;
      const xb = xa + step;
      // Uneven heads break the straight sawtooth silhouette. Adjacent
      // sections use the same sample at their shared end.
      const ha = 0.92 + Math.sin(2.57 * i + z) * 0.145;
      const hb = 0.92 + Math.sin(2.57 * (i + 1) + z) * 0.145;
      m.player(0.9 + 0.12 * Math.sin(i * 2.1 + z));
      m.quad([xa, 0, z + rw], [xb, 0, z + rw], [xb, hb, z + 0.03], [xa, ha, z + 0.03], [0, 0.3, 1]);
      m.quad([xa, 0, z - rw], [xb, 0, z - rw], [xb, hb, z - 0.03], [xa, ha, z - 0.03], [0, 0.3, -1]);
      m.quad([xa, ha, z + 0.03], [xb, hb, z + 0.03], [xb, hb, z - 0.03], [xa, ha, z - 0.03], [0, 1, 0]);
    }
    m.player(0.85);
    m.tri([x0, 0, z - rw], [x0, 0, z + rw], [x0, 0.92 + Math.sin(z) * 0.145, z], [-1, 0, 0]);
    m.tri([x1, 0, z - rw], [x1, 0, z + rw], [x1, 0.92 + Math.sin(2.57 * n + z) * 0.145, z], [1, 0, 0]);
  }
  return m;
}
