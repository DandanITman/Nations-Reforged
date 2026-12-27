import { BYZANTINE_FLOOR_Y } from '../forgeWork';
import type { BuildingModel } from './models';
import { serviceLook } from './serviceLooks';
import type { TownRole } from './townspeople';

/** Local coordinates of a stationary market trader facing their partner. */
export interface Resident {
  role: TownRole;
  x: number;
  y: number;
  z: number;
  facing: number;
}

const STEP = .4;
const MARGIN = .6;
const ROOM = .44;
const SPACE = 1.18;
const cached = new WeakMap<BuildingModel, Resident[]>();

/** Sample the actual merged architecture once per model, including its upgrades. Keep
 * people on paving, clear of stall counters, posts, steps, and under the open sky.
 * This grid is local to a model and has no connection to the simulation's pathfinder. */
export function yard(model: BuildingModel) {
  const floor = model.nation === 'byzantines'
    ? Math.max(0, serviceLook(model.variant)?.base ?? model.variant) * BYZANTINE_FLOOR_Y : 0;
  const cols = 1 + Math.floor((model.w - MARGIN * 2) / STEP);
  const rows = 1 + Math.floor((model.d - MARGIN * 2) / STEP);
  const x0 = (cols - 1) * STEP * -.5, z0 = (rows - 1) * STEP * -.5;
  const y = new Float32Array(cols * rows);
  const p = model.geometry.getAttribute('position').array;
  // ModelBatch may already have shared triangle corners. Sample the same
  // surfaces before or after batching, including the tops of extended floors.
  const idx = model.geometry.index?.array;
  const count = idx?.length ?? p.length/3;
  for (let k = 0; k < count; k += 3) {
    const a = 3*(idx?.[k] ?? k), b = 3*(idx?.[k+1] ?? k+1), c = 3*(idx?.[k+2] ?? k+2);
    const high = Math.max(p[a+1]!, p[b+1]!, p[c+1]!);
    if (high < floor + .05) continue;
    const low = Math.min(p[a+1]!, p[b+1]!, p[c+1]!);
    const ground = high < floor + .22;
    if (ground && high - low > .001) continue;
    const left = Math.min(p[a]!, p[b]!, p[c]!);
    const right = Math.max(p[a]!, p[b]!, p[c]!);
    const back = Math.min(p[a+2]!, p[b+2]!, p[c+2]!);
    const front = Math.max(p[a+2]!, p[b+2]!, p[c+2]!);
    const overhead = low > floor + 2.2;
    if (overhead && (right - left) * (front - back) < .65) continue;
    const margin = ground || overhead ? 0 : ROOM;
    const minX = Math.max(0, Math.ceil((left - margin - x0) / STEP));
    const maxX = Math.min(cols - 1, Math.floor((right + margin - x0) / STEP));
    const minZ = Math.max(0, Math.ceil((back - margin - z0) / STEP));
    const maxZ = Math.min(rows - 1, Math.floor((front + margin - z0) / STEP));
    for (let z = minZ; z <= maxZ; z++) {
      for (let x = minX; x <= maxX; x++) {
        const at = z * cols + x;
        if (!ground) y[at] = -1;
        else if (y[at]! >= 0) y[at] = Math.max(y[at]!, high);
      }
    }
  }
  return { y, cols, x0, z0 };
}

/** Only markets have decorative residents. Real workers and Khmer pilgrims are separate. */
export function residents(model: BuildingModel): readonly Resident[] {
  const existing = cached.get(model);
  if (existing) return existing;
  const people: Resident[] = [];
  cached.set(model, people);
  if (model.type !== 'market') return people;
  // The twin awnings on these markets screen the rows behind them from the camera.
  const frontStalls = model.nation === 'mexica' || model.nation === 'khmer';

  const { y, cols, x0, z0 } = yard(model);
  const x = (k: number) => x0 + k % cols * STEP;
  const z = (k: number) => z0 + Math.floor(k / cols) * STEP;
  // Keep other traders out of the gap where the goods change hands.
  function reserve(a: number, b: number): void {
    const ax = x(a), az = z(a), bx = x(b), bz = z(b);
    for (let k = 0; k < y.length; k++) {
      if (y[k]! <= 0) continue;
      const dx = Math.max(0, ax - x(k), x(k) - bx);
      const dz = Math.max(0, az - z(k), z(k) - bz);
      if (dx * dx + dz * dz < SPACE * SPACE) y[k] = -1;
    }
  }
  // Find a level, unobstructed 1.6 m gap in either orientation.
  function pair(customer: TownRole): void {
    let best = -Infinity, a = -1, b = -1;
    const targetZ = model.d * (frontStalls ? .43 : .21);
    for (const step of [1, cols]) {
      for (let k = 0; k < y.length; k++) {
        if (y[k]! <= 0) continue;
        let n = 0;
        while (n < 4) {
          const next = k + (n + 1) * step;
          if (next >= y.length || (step === 1 && next % cols === 0) || Math.abs(y[next]! - y[k]!) > .055) break;
          n++;
        }
        if (n < 4) continue;
        const end = k + n * step;
        const cz = (z(k) + z(end)) / 2, cx = (x(k) + x(end)) / 2;
        const score = -Math.abs(cz - targetZ) * .84
          - Math.abs(Math.abs(cx) - model.w * .24) * .5
          + (step === 1 ? .22 : 0);
        if (score > best) { best = score; a = k; b = end; }
      }
    }
    if (a < 0) return;
    const facing = Math.atan2(x(b) - x(a), z(b) - z(a));
    people.push({ role: 'seller', x: x(a), y: y[a]!, z: z(a), facing });
    people.push({ role: customer, x: x(b), y: y[b]!, z: z(b), facing: facing + Math.PI });
    reserve(a, b);
  }
  pair('basket');
  pair('talk');
  return people;
}
