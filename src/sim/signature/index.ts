// Signature buildings (play-test round 10b, data/signatures.ts): each nation's one big building, its
// passive bonus while it stands finished, and its active power on a cooldown (the signaturePower command,
// cast by hand from the building card or by the AI).
//   England, Royal Keep: shoots like a strong fort and shelters citizens (combat/structureFire.ts,
//     fieldworks/shelter.ts); towers, gates, walls and forts of its city are tougher (economy/bonuses.ts)
//     and repaired faster (economy/work.ts). Beacon Fires: every English tower and fort shoots faster with
//     fire arrows for a while; the beacons light in a chain outward from the keep (beaconRate).
//   Rome, Castra Praetoria: trains foot faster (economy/training.ts); Roman infantry fight a little better
//     (economy/players.ts effectiveType) and shrug off some hits at home (combat/damage.ts). Legion Muster:
//     two veteran squads march out of its gate.
//   Japan, Hayauma Relay Station: soldiers move faster at home and on trade roads, citizens and scouts
//     everywhere (a faster copy of the squad's type, swapped in twice a second). Swift Relay: every army
//     force marches with no fatigue after, and scouts reveal the ground round each army.
//   Egypt, Royal Stables: chariots train faster and cheaper (economy/training.ts), every gather cap is a
//     little higher (economy/players.ts refreshCaps). Nile Inundation: farms near water make double food
//     (economy/work.ts) under a doubled food cap, and every city gets a gift of goods by its level.
// The passives belong to a player of the building's own nation (a captured signature building gives its
// captor nothing but the walls). State lives in a WeakMap per world, rebuilt by replaying the commands.
// Deterministic: no rng is used at all.

import { BUILDINGS } from '../../data/buildings';
import type { NationId } from '../../data/nations';
import { RESOURCES } from '../../data/resources';
import { SIGNATURE, SIGNATURES, signatureOfType, type SignaturePowerId } from '../../data/signatures';
import type { UnitTypeDef } from '../../data/units';
import { RANK_KILLS } from '../combat/constants';
import { econOf } from '../economy/state';
import { boostAll, effectiveType, missing, pay, refreshCaps } from '../economy/players';
import { tradeRoads } from '../economy/roads';
import { spawnTrained } from '../economy/training';
import type { Building, Command } from '../types';
import type { World } from '../World';
import { fastOf, relayOn, slowOf, stateOf, type SigState } from './state';
import { stepCouncil } from './council';

export * from './state';

// ---- The step ----

/** One sim tick: who has a signature building (once a second), Japanese speed, running powers ending. */
export function stepSignatures(world: World, dt: number): void {
  void dt;
  const st = stateOf(world);
  const time = world.time;
  if (time + 1e-9 >= st.checkAt) {
    st.checkAt = time + 1;
    refreshHolders(world, st);
  }
  if (time + 1e-9 >= st.speedAt) {
    st.speedAt = time + SIGNATURE.relay.every;
    stepRelaySpeed(world, st);
  }
  stepPowers(world, st);
}

/** Who has a finished signature building of its own nation; passives that changed are applied at once. */
function refreshHolders(world: World, st: SigState): void {
  const players = st.players;
  const had: boolean[] = [];
  for (let p = 0; p < players.length; p++) {
    const ps = players[p]!;
    had.push(ps.has);
    ps.has = false;
    ps.building = -1;
    ps.keepCities.length = 0;
  }
  const list = world.buildings;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (b.state !== 'done') continue;
    const def = BUILDINGS[b.type];
    if (def.nation === undefined) continue;
    const ps = players[b.owner];
    if (ps === undefined || ps.nation !== def.nation) continue;
    if (b.council) stepCouncil(world, b, b.council);
    if (!ps.has) {
      ps.has = true;
      ps.building = b.id;
    }
    if (b.type === 'royal_keep' && !ps.keepCities.includes(b.city)) ps.keepCities.push(b.city);
  }
  for (let p = 0; p < players.length; p++) {
    const ps = players[p]!;
    if (ps.has === had[p]) continue;
    const pe = econOf(world).players[p];
    if (pe === undefined) continue;
    // Rome: infantry skill rides on the boosted types. Egypt: the gather caps.
    if (ps.nation === 'rome') {
      pe.types.clear();
      boostAll(world, p);
    } else if (ps.nation === 'egypt') {
      refreshCaps(world, p);
    } else if (ps.nation === 'japan' && !ps.has) {
      slowAll(world, p);
    }
  }
}

// ---- Japan: speed ----

/** Every squad of `player` back on its own type (the relay station fell). */
function slowAll(world: World, player: number): void {
  for (const sq of world.squads) {
    if (sq.owner !== player || sq.destroyed) continue;
    const slow = slowOf.get(sq.type);
    if (slow !== undefined) sq.type = slow;
  }
}

/** Twice a second: Japanese squads with a relay station take the faster type where it applies. */
function stepRelaySpeed(world: World, st: SigState): void {
  const players = st.players;
  let any = false;
  for (let p = 0; p < players.length; p++) if (players[p]!.has && players[p]!.nation === 'japan') any = true;
  if (!any) return;
  const squads = world.squads;
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    const ps = players[sq.owner];
    if (ps === undefined || !ps.has || ps.nation !== 'japan' || sq.destroyed) continue;
    const cur = sq.type;
    const base = slowOf.get(cur) ?? cur;
    const role = base.role;
    let fast = false;
    if (role === 'citizen' || role === 'scout') fast = true;
    else if (role === 'military' && sq.garrison < 0) {
      const x = sq.anchor.x;
      const z = sq.anchor.z;
      fast = world.territory.ownerAt(x, z) === sq.owner || onOwnRoad(world, sq.owner, x, z);
    }
    const want = fast ? fastOf(base) : base;
    if (want !== cur) sq.type = want;
  }
}

/** True when (x, z) lies within SIGNATURE.relay.roadReach of a trade road of `owner`. */
function onOwnRoad(world: World, owner: number, x: number, z: number): boolean {
  const reach = SIGNATURE.relay.roadReach;
  const r2 = reach * reach;
  const roads = tradeRoads(world);
  for (let i = 0; i < roads.length; i++) {
    const road = roads[i]!;
    if (road.owner !== owner || !road.started || road.removed) continue;
    const pts = road.points;
    for (let k = 1; k < pts.length; k++) {
      const a = pts[k - 1]!;
      const b = pts[k]!;
      if (segDist2(x, z, a.x, a.z, b.x, b.z) <= r2) return true;
    }
  }
  return false;
}

/** Squared distance from (px, pz) to the segment (ax, az)-(bx, bz). */
function segDist2(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const vx = bx - ax;
  const vz = bz - az;
  const l2 = vx * vx + vz * vz;
  let t = l2 > 1e-9 ? ((px - ax) * vx + (pz - az) * vz) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const dx = ax + vx * t - px;
  const dz = az + vz * t - pz;
  return dx * dx + dz * dz;
}

// ---- Powers ----

/** Running powers: relays that end, the reveal round each relaying army, beacons that go out, inundations that end. */
function stepPowers(world: World, st: SigState): void {
  const time = world.time;
  const relays = st.relays;
  for (let i = relays.length - 1; i >= 0; i--) {
    const r = relays[i]!;
    if (time < r.until) continue;
    for (let k = 0; k < r.squads.length; k++) {
      const s = world.getSquad(r.squads[k]!);
      // Back to normal speed, unless something else set it since; no fatigue (unlike a general's march).
      if (s !== undefined && !s.destroyed && s.speedMult === SIGNATURE.relay.marchSpeed) s.speedMult = 1;
    }
    relays[i] = relays[relays.length - 1]!;
    relays.length--;
  }
  if (relays.length > 0 && time + 1e-9 >= st.revealAt) {
    st.revealAt = time + SIGNATURE.relay.revealEvery;
    const R = SIGNATURE.relay;
    for (const a of world.armies) {
      if (!relayOn(world, a.owner)) continue;
      const c = armyCentre(world, a.squads);
      if (c !== null) world.vision.reveal(a.owner, c.x, c.z, R.revealRadius, R.revealEvery + 1);
    }
  }
  const players = st.players;
  for (let p = 0; p < players.length; p++) {
    const ps = players[p]!;
    // An inundation that ended: the food cap goes back.
    if (ps.capOn && !(time < ps.until)) {
      ps.capOn = false;
      refreshCaps(world, p);
    }
  }
  if (st.beacons.size > 0) {
    let lit = false;
    for (let p = 0; p < players.length; p++) if (players[p]!.nation === 'england' && time < players[p]!.until) lit = true;
    if (!lit) st.beacons.clear();
  }
}

/** Mean anchor of the living squads named, or null. */
function armyCentre(world: World, ids: readonly number[]): { x: number; z: number } | null {
  let n = 0;
  let x = 0;
  let z = 0;
  for (let i = 0; i < ids.length; i++) {
    const s = world.getSquad(ids[i]!);
    if (s === undefined || s.destroyed || s.garrison >= 0) continue;
    x += s.anchor.x;
    z += s.anchor.z;
    n++;
  }
  return n > 0 ? { x: x / n, z: z / n } : null;
}

/**
 * Why `player` cannot cast the power of building `b` now, or null when it can: the building must be the
 * player's own finished signature building of its nation, the power ready and paid for (Legion Muster
 * also needs room under the population cap).
 */
export function powerProblem(world: World, player: number, b: Building | undefined): string | null {
  if (b === undefined || b.state === 'razed') return 'No building';
  if (b.owner !== player) return 'Not your building';
  const def = signatureOfType(b.type);
  if (def === undefined) return 'No power here';
  if (b.state !== 'done') return 'Not finished';
  const p = stateOf(world).players[player];
  if (p === undefined || p.nation !== def.nation) return `Only ${nationName(def.nation)} can call on it`;
  const left = p.readyAt - world.time;
  if (left > 1e-6) return `Ready in ${Math.ceil(left)} s`;
  const ps = world.player(player);
  const short = missing(ps, def.power.cost);
  if (short !== null) return `Not enough ${short}`;
  if (def.power.id === 'legionMuster') {
    const t = musterType(world, player);
    if (t === undefined) return 'No legion to muster';
    if (ps.pop + t.pop * SIGNATURE.castra.squads > ps.popCap) return 'Population cap reached. Build houses';
  }
  return null;
}

const nationName = (n: NationId): string => (n === 'england' ? 'England' : n === 'rome' ? 'Rome' : n === 'japan' ? 'Japan' : 'Egypt');

/** The unit type Legion Muster calls up: the player's current shock line (legionaries), else spear. */
function musterType(world: World, player: number): UnitTypeDef | undefined {
  const ps = world.player(player);
  const id = ps.lineUnit.shock ?? ps.lineUnit.spear;
  if (id === undefined) return undefined;
  return econOf(world).players[player] !== undefined ? effectiveType(world, player, id) : undefined;
}

/** Apply a signaturePower command: the player casts the power of its signature building. */
export function applySignatureCommand(world: World, cmd: Command): void {
  if (cmd.kind !== 'signaturePower') return;
  const b = world.getBuilding(cmd.building);
  const why = powerProblem(world, cmd.player, b);
  if (why !== null) {
    world.events.push({ kind: 'refused', owner: cmd.player, reason: why }, world.tick);
    return;
  }
  castPower(world, cmd.player, b!);
}

/** Cast the power of `b` (checked by powerProblem): pay, start the cooldown, act, and report it. */
function castPower(world: World, player: number, b: Building): void {
  const st = stateOf(world);
  const def = signatureOfType(b.type)!;
  const power = def.power;
  const p = st.players[player]!;
  const time = world.time;
  pay(world.player(player), power.cost);
  p.readyAt = time + power.cooldown;
  p.castAt = time;
  p.until = time + power.duration;
  switch (power.id) {
    case 'beaconFires':
      lightBeacons(world, st, player, b);
      break;
    case 'legionMuster':
      muster(world, player, b);
      break;
    case 'swiftRelay':
      relay(world, st, player);
      break;
    case 'nileInundation':
      inundate(world, st, player);
      break;
  }
  pushPower(world, player, b, power.id, p.until);
}

function pushPower(world: World, owner: number, b: Building, power: SignaturePowerId, until: number): void {
  world.events.push({ kind: 'signaturePower', owner, building: b.id, power, x: b.x, z: b.z, until }, world.tick);
}

/** Beacon Fires: every own finished tower and fort (and the keep) lights, in a chain outward from the keep. */
function lightBeacons(world: World, st: SigState, player: number, keep: Building): void {
  st.beacons.clear();
  const per = SIGNATURE.keep.chainPer100m / 100;
  const list = world.buildings;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (b.owner !== player || b.state !== 'done') continue;
    if (b.type !== 'tower' && b.type !== 'royal_keep' && BUILDINGS[b.type].kind !== 'fort') continue;
    const d = Math.hypot(b.x - keep.x, b.z - keep.z);
    st.beacons.set(b.id, world.time + d * per);
  }
}

/** Legion Muster: SIGNATURE.castra.squads veteran squads of the current legion type march out of the gate. */
function muster(world: World, player: number, b: Building): void {
  const t = musterType(world, player);
  if (t === undefined) return;
  const st = econOf(world);
  for (let i = 0; i < SIGNATURE.castra.squads; i++) {
    const sq = spawnTrained(world, st, b, t);
    sq.rank = SIGNATURE.castra.rank;
    sq.kills = Math.max(sq.kills, RANK_KILLS[SIGNATURE.castra.rank - 1] ?? 0);
  }
}

/** Swift Relay: every army of the player (and its general) force marches, with no fatigue after. */
function relay(world: World, st: SigState, player: number): void {
  const ids: number[] = [];
  const speed = SIGNATURE.relay.marchSpeed;
  for (const a of world.armies) {
    if (a.owner !== player) continue;
    const all = a.general !== -1 ? [...a.squads, a.general] : a.squads;
    for (let i = 0; i < all.length; i++) {
      const s = world.getSquad(all[i]!);
      if (s === undefined || s.destroyed || ids.includes(s.id)) continue;
      // A relic carrier keeps its slow pace.
      if (s.speedMult !== 1 && s.speedMult !== speed) continue;
      s.speedMult = speed;
      ids.push(s.id);
    }
  }
  st.relays.push({ owner: player, squads: ids, until: world.time + SIGNATURES.japan.power.duration });
  st.revealAt = world.time;
}

/** Nile Inundation: the food cap doubles for its time, and every own city gets its gift by level. */
function inundate(world: World, st: SigState, player: number): void {
  st.players[player]!.capOn = true;
  refreshCaps(world, player);
  const ps = world.player(player);
  const gift = SIGNATURE.stables.giftPerLevel;
  for (const c of world.cities) {
    if (c.owner !== player || c.ruined) continue;
    const level = Math.max(1, Math.min(5, c.level));
    for (const r of RESOURCES) {
      const v = gift[r];
      if (v === undefined || v <= 0) continue;
      ps.resources[r] += v * level;
      ps.stats.gathered[r] += v * level;
    }
  }
}
