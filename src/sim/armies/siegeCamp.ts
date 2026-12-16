import { BUILDINGS } from '../../data/buildings';
import { SIEGE_CAMP } from '../../data/camps';
import { supportsSite } from '../../data/militarySites';
import { campOf, campSiteProblem } from '../camps';
import { missing } from '../economy/players';
import { castSkill, skillCooldown } from '../generals';
import { campCost, campSpeed } from '../nations/camps';
import type { Army, ArmyOrder } from '../types';
import { safeRadius, type CityInfo } from './cityinfo';
import { dist, type Ctx } from './ctx';
import { halt, moveTo, setStance } from './drive';

interface Pitch {
  order: ArmyOrder;
  until: number;
  done: boolean;
  x: number;
  z: number;
}

// One attempt per Siege order. A cancelled or burned camp stays down.
const plans = new WeakMap<Army, Pitch>();

/** Pitch on the approach side, out of tower range. Never wait for supplies, a cooldown or a distant commander. */
export function stageSiegeCamp(c: Ctx, city: CityInfo): boolean {
  const { army, world, owner, time, b } = c;
  if (army.order.kind !== 'siege' || !world.players[owner]?.isHuman || army.general < 0) return false;
  if (!supportsSite(world.players[owner]!.nation, 'siege_camp')) return false;
  let p = plans.get(army);
  if (p?.order !== army.order) {
    p = { order: army.order, until: time + 12, done: false, x: NaN, z: NaN };
    plans.set(army, p);
  }
  if (p.done) return false;
  const g = world.getSquad(army.general);
  if (!g || !c.squads.includes(g) || g.engaged || g.target !== -1) return false;
  const existing = campOf(world, g.id);
  if (existing) {
    if (existing.b.state !== 'site' || dist(existing.x, existing.z, b.stageX, b.stageZ) > SIEGE_CAMP.leash) {
      p.done = true;
      return false;
    }
    halt(world, c.st, g);
    const left = Math.ceil((BUILDINGS.siege_camp.buildTime - existing.b.progress) / campSpeed(world, owner));
    army.label = `Pitching camp · ${left}s`;
    return true;
  }
  if (time >= p.until || skillCooldown(world, g.id, 'siegeCamp') > 0 ||
      missing(world.player(owner), campCost(world, owner)) !== null) {
    p.done = true;
    return false;
  }
  const lead = g.soldiers.find(s => s.alive);
  if (!lead) return false;
  const { x, z } = lead.pos;
  const clear = safeRadius(city) - 6;
  const suitable = (px: number, pz: number): boolean =>
    dist(px, pz, city.cx, city.cz) >= clear && world.map.nav.isWalkable(px, pz) &&
    campSiteProblem(world, owner, px, pz) === null;

  setStance(g, 'standGround');
  if (dist(x, z, b.stageX, b.stageZ) <= 30 && suitable(x, z)) {
    halt(world, c.st, g);
    if (castSkill(world, g, 'siegeCamp')) {
      campOf(world, g.id)!.siegeCity = city.city.id;
      army.label = 'Pitching siege camp';
    } else army.label = 'Securing campsite';
    return true;
  }
  // Pick a stable nearby fallback once, even when new squads join the column.
  const angle = Math.atan2(b.stageX - city.cx, b.stageZ - city.cz);
  if (!Number.isFinite(p.x)) {
    for (const back of [6, 18]) {
      for (const side of [0, -14, 14]) {
        const px = b.stageX + back * Math.sin(angle) + side * Math.cos(angle);
        const pz = b.stageZ + back * Math.cos(angle) - side * Math.sin(angle);
        if (!suitable(px, pz)) continue;
        p.x = px;
        p.z = pz;
        break;
      }
      if (Number.isFinite(p.x)) break;
    }
    if (!Number.isFinite(p.x) || dist(x, z, p.x, p.z) > 40) {
      p.done = true;
      return false;
    }
  }
  moveTo(world, c.st, g, p.x, p.z, angle + Math.PI);
  army.label = 'Securing campsite';
  return true;
}
