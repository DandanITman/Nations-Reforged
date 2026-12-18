import { BYZANTINE_FLOOR_Y } from '../forgeWork';
import { PAD_Y } from './kit/parts';
import type { BuildingModel } from './models';
import { serviceLook } from './serviceLooks';
import type { TownRole } from './townspeople';

/** Local coordinates on the finished model. Stationary residents face their partner.
 * A porter follows a straight stretch of the yard, stops at each end, then returns. */
export interface Resident {
  role: TownRole;
  x: number;
  y: number;
  z: number;
  facing: number;
  dx: number;
  dz: number;
  length: number;
}

const STEP = .4;
const MARGIN = .6;
const ROOM = .44;
const SPACE = 1.18;
const cached = new WeakMap<BuildingModel, Resident[]>();

/** Sample the actual merged architecture once per model, including its upgrades. Keep
 * people on paving, clear of stall counters, posts, steps, and under the open sky.
 * This grid is local to a model and has no connection to the simulation's pathfinder. */
function yard(model: BuildingModel) {
  // The first body of a stepped ceremonial building is its open upper platform.
  const stepped = (model.type === 'town_hall' || model.type === 'temple')
    && (model.nation === 'mexica' || model.nation === 'inca' || model.nation === 'khmer');
  const floor = stepped ? model.bodies[4]! - PAD_Y :
    model.nation === 'byzantines' && model.type !== 'town_hall'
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

/** Use a few different routines, fitted to the open space each national kit provides. */
export function residents(model: BuildingModel): readonly Resident[] {
  const existing = cached.get(model);
  if (existing) return existing;
  const people: Resident[] = [];
  cached.set(model, people);
  const type = model.type;
  const market = type === 'market';
  // The twin awnings on these markets screen the rows behind them from the camera.
  const frontStalls = market && (model.nation === 'mexica' || model.nation === 'khmer');
  const hall = type === 'town_hall' || type === 'castra' || type === 'royal_keep';
  const study = type === 'library' || type === 'university' || type === 'temple';
  const supply = type === 'stable' || type === 'royal_stables' || type === 'relay_station' ||
    type === 'barracks' || type === 'siege_works' || type === 'supply_fort';
  if (!market && !hall && !study && !supply && type !== 'house') return people;

  const { y, cols, x0, z0 } = yard(model);
  const x = (k: number) => x0 + k % cols * STEP;
  const z = (k: number) => z0 + Math.floor(k / cols) * STEP;
  // Reserve an entire walking lane so even two different walking speeds never collide.
  function reserve(a: number, b: number): void {
    const ax = x(a), az = z(a), bx = x(b), bz = z(b);
    for (let k = 0; k < y.length; k++) {
      if (y[k]! <= 0) continue;
      const dx = Math.max(0, ax - x(k), x(k) - bx);
      const dz = Math.max(0, az - z(k), z(k) - bz);
      if (dx * dx + dz * dz < SPACE * SPACE) y[k] = -1;
    }
  }
  function place(k: number, role: TownRole, facing: number, end = k): void {
    const dx = x(end) - x(k), dz = z(end) - z(k);
    people.push({ role, x: x(k), y: y[k]!, z: z(k), facing, dx, dz, length: Math.hypot(dx, dz) });
  }
  // Prefer the front of the courtyard. Try both orientations so narrow aisles
  // work just as well as long porches. Keep moving figures on level ground.
  function lane(role: TownRole, min: number, max: number, partner?: TownRole): boolean {
    let best = -Infinity, a = -1, b = -1;
    const targetZ = model.d * (frontStalls && partner ? .43 : .21);
    for (const step of [1, cols]) {
      for (let k = 0; k < y.length; k++) {
        if (y[k]! <= 0) continue;
        let n = 0;
        while (n < max) {
          const next = k + (n + 1) * step;
          if (next >= y.length || (step === 1 && next % cols === 0) || Math.abs(y[next]! - y[k]!) > .055) break;
          n++;
        }
        if (n < min) continue;
        const end = k + n * step;
        const cz = (z(k) + z(end)) / 2, cx = (x(k) + x(end)) / 2;
        const score = n * .5 - Math.abs(cz - targetZ) * .84
          - Math.abs(Math.abs(cx) - (partner ? model.w * .24 : 0)) * .5
          + (step === 1 ? .22 : 0);
        if (score > best) { best = score; a = k; b = end; }
      }
    }
    if (a < 0) return false;
    const facing = Math.atan2(x(b) - x(a), z(b) - z(a));
    if (partner) {
      place(a, role, facing);
      place(b, partner, facing + Math.PI);
    } else place(a, role, facing, b);
    reserve(a, b);
    return true;
  }
  if (type === 'house') {
    lane('basket', 4, 8);
    return people;
  }
  // Leave the aisle between the two stalls for the porter.
  if (frontStalls) {
    lane('seller', 4, 4, 'basket');
    lane('seller', 4, 4, 'talk');
    lane('basket', 5, 17);
    lane('sack', 5, 11);
    return people;
  }
  lane(market ? 'basket' : supply ? 'sack' : 'walker', 5, 17);
  const speaker = market ? 'seller' : study || hall ? 'scribe' : 'talk';
  if (!lane(speaker, 4, 4, market || hall ? 'basket' : 'talk') && (market || hall)) {
    lane(speaker, 0, 0);
  }
  if (market || hall) {
    lane(market ? 'sack' : 'basket', 5, 11);
    lane(market ? 'seller' : 'talk', 4, 4, 'talk');
  }
  if (!people.length && type === 'town_hall' && model.nation === 'japan') {
    // A fully enclosed keep has only the paved strip under the gate.
    for (const side of [-1, 1]) people.push({
      role: side < 0 ? 'scribe' : 'talk', x: .53 * side, y: PAD_Y + .048,
      z: 5.49 * model.fit, facing: -side * 1.18, dx: 0, dz: 0, length: 0,
    });
  }
  if (!people.length) lane(speaker, 0, 0);
  return people;
}
