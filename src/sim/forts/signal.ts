// The signal chain (docs/TECH.md section 23.3, GDD 8.9): an owner's finished watch forts and towers
// within STANDALONE.signalLink of each other form chains. When a member sees an enemy squad (watch
// forts within watchSight, towers within their weapon's range) the chain fires `signal`, at most once
// per SIGNAL_COOLDOWN seconds. The event's x and z are where the enemy was seen.

import { STANDALONE, TOWER_WEAPONS } from '../../data/forts';
import { answerBeacon } from '../combat/wallMen';
import { greatWallOf } from './greatWall';
import { intact } from './wallMarch';
import type { Building } from '../types';
import type { World } from '../World';
import { hostileMasks, squadBounds } from './scan';
import { fortsOf, type FortState } from './state';
import { CHAIN_TICKS, SIGNAL_COOLDOWN, SIGNAL_TICKS } from './tuning';

const isMember = (b: Building): boolean => b.state === 'done' && (b.type === 'watch_fort' || b.type === 'tower');

/** Hash of the chain members (ids, owners and places). Allocation free. */
function membersSig(world: World): number {
  let h = 0x811c9dc5;
  const all = world.buildings;
  for (let i = 0; i < all.length; i++) {
    const b = all[i]!;
    if (b.fort?.greatWall !== undefined) h = Math.imul(h ^ (b.state === 'done' ? b.id + 1 : 0), 0x01000193);
    if (!isMember(b)) continue;
    h = Math.imul(h ^ b.id, 0x01000193);
    h = Math.imul(h ^ (b.owner + 1), 0x01000193);
    h = Math.imul(h ^ Math.round(b.x * 4), 0x01000193);
    h = Math.imul(h ^ Math.round(b.z * 4), 0x01000193);
  }
  return h >>> 0;
}

/** Group the members into chains (union-find over links within signalLink, same owner). */
function rebuild(world: World, st: FortState): void {
  const members = world.buildings.filter(isMember).sort((a, b) => a.id - b.id);
  const parent = members.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]!]!;
      i = parent[i]!;
    }
    return i;
  };
  const link2 = STANDALONE.signalLink * STANDALONE.signalLink;
  for (let i = 0; i < members.length; i++) {
    const a = members[i]!;
    for (let j = i + 1; j < members.length; j++) {
      const b = members[j]!;
      if (a.owner !== b.owner) continue;
      const dx = a.x - b.x;
      const dz = a.z - b.z;
      if (dx * dx + dz * dz > link2) continue;
      if (a.fort?.greatWall !== undefined || b.fort?.greatWall !== undefined) {
        const wall = greatWallOf(world, a.owner);
        const x = a.fort?.greatWall, y = b.fort?.greatWall;
        if (x === undefined || y === undefined || !wall || !intact(world, wall.pieces, x, y, a.owner)) continue;
      }
      const ra = find(i);
      const rb = find(j);
      // The root is always the lower index, so a chain's id is its lowest member id.
      if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
    }
  }
  st.chainOf.clear();
  st.members.length = 0;
  for (let i = 0; i < members.length; i++) {
    st.members.push(members[i]!.id);
    st.chainOf.set(members[i]!.id, members[find(i)]!.id);
  }
}

/** Chain id (lowest member id) of a watch fort or tower, or -1 when it is in none. Render lights the chain up. */
export function chainOfImpl(world: World, building: number): number {
  return fortsOf(world).chainOf.get(building) ?? -1;
}

/** How far a member sees (m). */
function sightOf(b: Building): number {
  if (b.fort?.greatWall !== undefined) return STANDALONE.watchSight;
  if (b.type === 'watch_fort') return STANDALONE.watchSight;
  return TOWER_WEAPONS[b.fort?.weapon ?? 'arrows'].range;
}

/** Towers scan on different ticks. Relay the alarm from the nearest intact tower to the
 * sighting, so defenders don't stop at the first one that happened to spot trouble. */
function nearestBeacon(world: World, st: FortState, chain: number, source: Building, x: number, z: number): Building {
  let best = source;
  let distance = Math.hypot(source.x - x, source.z - z);
  for (const id of st.members) {
    if (st.chainOf.get(id) !== chain) continue;
    const tower = world.getBuilding(id);
    if (!tower || tower.state !== 'done' || tower.fort?.greatWall === undefined) continue;
    const d = Math.hypot(tower.x - x, tower.z - z);
    if (d < distance) { best = tower; distance = d; }
  }
  return best;
}

/** One tick of the signal chains. */
export function stepSignals(world: World): void {
  const st = fortsOf(world);
  const tick = world.tick;
  if (tick % CHAIN_TICKS === 0) {
    const sig = membersSig(world);
    if (sig !== st.chainSig) {
      st.chainSig = sig;
      rebuild(world, st);
    }
  }
  const members = st.members;
  if (members.length === 0 || world.squads.length === 0) return;
  let masks: Int32Array | null = null;
  const time = world.time;
  for (let i = 0; i < members.length; i++) {
    const id = members[i]!;
    if ((id + tick) % SIGNAL_TICKS !== 0) continue;
    const chain = st.chainOf.get(id) ?? id;
    if (time - (st.lastSignal.get(chain) ?? -Infinity) < SIGNAL_COOLDOWN) continue;
    const b = world.getBuilding(id);
    if (b === undefined || !isMember(b)) continue;
    masks ??= hostileMasks(world);
    const mask = masks[b.owner] ?? 0;
    if (mask === 0) continue;
    const sb = squadBounds(world);
    const sight = sightOf(b);
    const squads = world.squads;
    for (let q = 0; q < squads.length; q++) {
      const sq = squads[q]!;
      const br = sb.br[q]!;
      if (br < 0 || sq.owner < 0 || (mask & (1 << sq.owner)) === 0) continue;
      const dx = sb.bx[q]! - b.x;
      const dz = sb.bz[q]! - b.z;
      const reach = sight + br;
      if (dx * dx + dz * dz > reach * reach) continue;
      st.lastSignal.set(chain, time);
      const x = sb.bx[q]!, z = sb.bz[q]!;
      const beacon = b.fort?.greatWall === undefined ? undefined : nearestBeacon(world, st, chain, b, x, z);
      world.events.push({ kind: 'signal', owner: b.owner, chain, x, z, ...(beacon ? { beacon: beacon.id } : {}) }, world.tick);
      if (beacon) answerBeacon(world, beacon);
      break;
    }
  }
}
