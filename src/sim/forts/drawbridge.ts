// Each Square Fort gate has a separate, destructible deck. Its nav cells close as soon as the
// owner orders a lift and reopen only once the deck is fully down, including after a rebuild.
import { footMask } from '../cities/geometry';
import { placeBuilding } from '../economy/construction';
import { refuse } from '../economy/players';
import type { City, Command } from '../types';
import type { World } from '../World';
import { drawbridgeCentre } from './geom';
import { blockCells } from './pieces';
import { fortsOf } from './state';

export const TRAVEL_TIME = 2;

/** The ring already paid for the bridges. Their ordinary building price is used for Rebuild. */
export function placeDrawbridges(world: World, city: City, ring: number): void {
  const bridges = fortsOf(world).bridges;
  const nav = world.map.nav;
  for (const g of world.buildings) {
    if (g.city !== city.id || g.type !== 'gate' || g.fort?.ring !== ring) continue;
    const p = drawbridgeCentre(g.x, g.z, g.rot, g.d / 2);
    const b = placeBuilding(world, city.owner, 'drawbridge', p.x, p.z, g.rot, city.id, true);
    b.drawbridge = { gate: g.id, lift: 0, raised: false };
    const mask = footMask(nav, b.x, b.z, b.w / 2, b.d / 2, b.rot);
    bridges.set(b.id, { b, cells: mask.foot.slice(0, mask.footCount), blocked: false });
  }
}

/** Changing direction in mid-lift keeps the deck at its current height. */
export function setDrawbridge(world: World, cmd: Extract<Command, { kind: 'setDrawbridge' }>): void {
  const rec = fortsOf(world).bridges.get(cmd.building);
  if (!rec || rec.b.owner !== cmd.player || world.getBuilding(cmd.building) !== rec.b) {
    refuse(world, cmd.player, 'Not your drawbridge');
    return;
  }
  if (rec.b.state !== 'done') {
    refuse(world, cmd.player, 'The drawbridge must be rebuilt first');
    return;
  }
  if (typeof cmd.raised !== 'boolean') return;
  rec.b.drawbridge!.raised = cmd.raised;
  if (cmd.raised && !rec.blocked) {
    blockCells(world, rec.cells);
    rec.blocked = true;
  }
}

export function stepDrawbridges(world: World, dt: number): void {
  const bridges = fortsOf(world).bridges;
  if (!bridges.size) return;
  const step = dt / TRAVEL_TIME;
  for (const [id, rec] of bridges) {
    const b = rec.b;
    if (world.getBuilding(id) !== b) {
      if (rec.blocked) world.map.nav.removeObstacle(rec.cells);
      bridges.delete(id);
      continue;
    }
    const deck = b.drawbridge!;
    if (b.state !== 'done') {
      // The water underneath remains blocked until construction finishes.
      deck.lift = 0;
      deck.raised = false;
    } else {
      const target = deck.raised ? 1 : 0;
      deck.lift = Math.abs(target - deck.lift) <= step + 1e-9 ? target : deck.lift + (deck.raised ? step : -step);
    }
    const blocked = b.state !== 'done' || deck.lift > 0;
    if (blocked === rec.blocked) continue;
    if (blocked) blockCells(world, rec.cells);
    else world.map.nav.removeObstacle(rec.cells);
    rec.blocked = blocked;
  }
}
