// Buildings that change hands or come back (docs/TECH.md section 23.2): a captured city's buildings
// go to the new owner with their workers sent home and their queues, repeat and research dropped
// (no refund). A razed foundation becomes a site again at the Rebuild price with the full build time.

import { legacyService } from '../../data/legacy';
import { eraOfAge } from '../../data/ages';
import { BUILDINGS } from '../../data/buildings';
import { towerWeaponAtAge } from '../../data/forts';
import type { Cost } from '../../data/resources';
import { setFootprint } from '../cities';
import { staffCityfortSite } from '../cities/urban';
import { setGate } from '../structures';
import type { Building } from '../types';
import type { World } from '../World';
import { concealedSite } from './construction';
import { econOf } from './state';
import { SITE_INTEGRITY } from './tuning';
import { endJob } from './work';

/** Every worker of `b` loses the job and walks home; the building's work spots are freed. */
export function releaseWorkers(world: World, b: Building): void {
  const st = econOf(world);
  if (b.workers.length > 0) {
    for (const id of b.workers.slice()) {
      const sq = world.getSquad(id);
      if (sq !== undefined) endJob(world, st, sq, true);
    }
    b.workers.length = 0;
  }
  const w = st.work.get(b.id);
  if (w !== undefined) {
    w.holder.fill(-1);
    w.popWait = false;
  }
}

/**
 * Hand a building (any state) to player `to`: workers go home, queue, repeat, research and rally
 * point are dropped with no refund, a finished gate closes to everyone but the new owner, and a
 * normal building takes the new owner's era. A captured site refunds nothing if cancelled.
 */
export function transferBuilding(world: World, b: Building, to: number): void {
  if (b.owner === to) return;
  const st = econOf(world);
  releaseWorkers(world, b);
  b.queue.length = 0;
  b.repeat = null;
  b.research = null;
  b.researchQueue.length = 0;
  b.rally = null;
  const gate = b.type === 'gate' && b.state === 'done';
  if (gate) setGate(world, b, false);
  delete b.municipal;
  // Local upgrades end on capture. Preserve the fraction of damage and prevent a
  // recaptured stable from stacking the Sich's integrity bonus over and over.
  if (b.sich || b.floor || (b.palace && world.players[b.owner]?.nation === 'japan')) {
    const share = b.integrity / b.maxIntegrity;
    b.maxIntegrity = BUILDINGS[b.type].integrity;
    b.integrity = b.maxIntegrity * share;
  }
  delete b.palace;
  if (b.additions?.includes('in_fortify')) {
    b.maxIntegrity -= 1000;
    b.integrity = Math.min(b.integrity,b.maxIntegrity);
  }
  delete b.additions;
  delete b.legacy;
  delete b.annexOf;
  b.service = legacyService(world.players[to]?.nation, b.type);
  if (b.type==='temple') b.resource = b.service==='in_sun' ? 'knowledge' : null;
  delete b.practice;
  delete b.practiceUntil;
  delete b.project;
  delete b.plantReadyAt;
  delete b.reserve;
  delete b.floor;
  delete b.floorProgress;
  delete b.sich;
  // A captured Council never inherits the old owner's guard or recruitment timer.
  delete b.council;
  if (b.type === 'castra' && world.players[to]?.nation === 'haudenosaunee') b.council = { wardens: [] };
  b.owner = to;
  staffCityfortSite(world, b);
  if (gate) setGate(world, b, true);
  if (b.fort === null) b.era = eraOfAge(world.player(to).age);
  else if (b.fort.weapon) b.fort.weapon = towerWeaponAtAge(b.fort.weapon, world.player(to).age);
  if (b.state === 'site') st.sitePaid.set(b.id, {});
  if (b.type === 'market') st.routesDirty = true;
}

/**
 * Turn a razed foundation back into a site (Rebuild, GDD 7.2): `paid` is what the owner paid for it
 * (its cancel refund). A solid footprint blocks the nav grid at once. Construction starts from 0
 * with the usual crew for this owner and site. Event `buildingPlaced`.
 */
export function reopenSite(world: World, b: Building, paid: Cost): void {
  if (b.state !== 'razed') return;
  const st = econOf(world);
  b.state = 'site';
  staffCityfortSite(world, b);
  b.progress = 0;
  b.integrity = b.maxIntegrity * SITE_INTEGRITY;
  b.queue.length = 0;
  b.repeat = null;
  b.research = null;
  b.researchQueue.length = 0;
  b.workers.length = 0;
  if (b.fort === null) b.era = eraOfAge(world.player(b.owner).age);
  b.concealed = concealedSite(world, b.owner, b.type, b.x, b.z);
  st.work.delete(b.id);
  st.sitePaid.set(b.id, { ...paid });
  if (BUILDINGS[b.type].solid) setFootprint(world, b, true);
  world.events.push({ kind: 'buildingPlaced', building: b.id, owner: b.owner }, world.tick);
}

/** Trade routes are planned again on the next economy tick (cities changed hands). */
export function markRoutesDirty(world: World): void {
  econOf(world).routesDirty = true;
}
