// Castra Aestiva (Rome, Town Hall, age 2; data/nationTechs.ts MARCHING_CAMPS): the marching camp the
// legions built every night. A Roman general's Siege Camp (sim/camps) goes up in MARCHING_CAMPS.pitch
// seconds instead of the building's 15, costs no food, and gets a free ring of sharp stakes, one piece
// on each side of the camp facing out (FIELDWORKS.stakes, done at once, laid when the camp is pitched).
// The stakes are pulled up when the camp is struck. sim/camps/index.ts calls these.

import { BUILDINGS } from '../../data/buildings';
import { SIEGE_CAMP } from '../../data/camps';
import { FIELDWORK_LIMIT, FIELDWORKS } from '../../data/fieldworks';
import { MARCHING_CAMPS } from '../../data/nationTechs';
import type { Cost } from '../../data/resources';
import type { CampRec } from '../camps/state';
import { dropFieldwork } from '../fieldworks/damage';
import { pieceProblem, worksOf } from '../fieldworks/dig';
import type { World } from '../World';
import { nationFx } from './common';

const STAKES = FIELDWORKS.stakes;

/** The camp's price without its food (Castra Aestiva). */
const NO_FOOD: Cost = (() => {
  const c: Cost = { ...SIEGE_CAMP.cost };
  delete c.food;
  return c;
})();

/** Stakes laid round each camp, by camp record. */
const ringOf = new WeakMap<CampRec, number[]>();

/** What `owner` pays to pitch a siege camp. */
export function campCost(world: World, owner: number): Cost {
  return nationFx(world, owner).camps ? NO_FOOD : SIEGE_CAMP.cost;
}

/** Pitching speed multiplier of `owner`'s camps (1 without the tech). */
export function campSpeed(world: World, owner: number): number {
  return nationFx(world, owner).camps ? BUILDINGS.siege_camp.buildTime / MARCHING_CAMPS.pitch : 1;
}

/** Lay the free ring of stakes round a camp just pitched (Castra Aestiva only). */
export function ringCamp(world: World, rec: CampRec): void {
  if (!nationFx(world, rec.owner).camps) return;
  const b = rec.b;
  const ids: number[] = [];
  const n = MARCHING_CAMPS.stakes;
  for (let i = 0; i < n; i++) {
    if (worksOf(world, rec.owner) >= FIELDWORK_LIMIT) break;
    // One piece per side, facing out: front, right, back, left of the camp's facing.
    const rot = b.rot + (i * Math.PI * 2) / n;
    const half = (i % 2 === 0 ? b.d : b.w) * 0.5;
    const out = half + MARCHING_CAMPS.gap + STAKES.d * 0.5;
    const x = rec.x + Math.sin(rot) * out;
    const z = rec.z + Math.cos(rot) * out;
    if (pieceProblem(world, rec.owner, 'stakes', x, z, rot) !== null) continue;
    const id = world.newFieldworkId();
    world.addFieldwork({
      id,
      kind: 'stakes',
      owner: rec.owner,
      x,
      z,
      rot,
      w: STAKES.w,
      d: STAKES.d,
      state: 'done',
      progress: STAKES.buildTime,
      integrity: STAKES.integrity,
      maxIntegrity: STAKES.integrity,
    });
    world.events.push({ kind: 'fieldworkDone', fieldwork: id, owner: rec.owner }, world.tick);
    ids.push(id);
  }
  if (ids.length > 0) ringOf.set(rec, ids);
}

/** The camp was struck: its ring of stakes is pulled up. */
export function unringCamp(world: World, rec: CampRec): void {
  const ids = ringOf.get(rec);
  if (ids === undefined) return;
  ringOf.delete(rec);
  for (let i = 0; i < ids.length; i++) if (world.getFieldwork(ids[i]!) !== undefined) dropFieldwork(world, ids[i]!);
}
