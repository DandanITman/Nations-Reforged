// Heroes and elite squads (play-test round 4, data/heroes.ts): the hero's aura, his war cry on a
// cooldown (the heroAbility command, cast by hand or by the AI), the wait before a fallen hero can be
// trained again, and hidden squads (Iga Shinobi). Combat reads the shrug-off chance and vision reads
// who a hidden squad is hidden from through ./buffs. One hero alive or queued per player is the
// EXTRA_UNITS limit (data/roster.ts); economy/training.ts asks heroWait before it trains one.

import { HERO, heroAbilityOf, STEALTH, type HeroAbilityDef } from '../../data/heroes';
import { bellHidden } from '../capture/bellState';
import { allied, hostile } from '../cities/sides';
import { squadCombatOf } from '../combat/state';
import { AMBUSH } from '../../data/horizonWar';
import { SMOKE } from '../../data/japan';
import { smokeAt } from '../nations/smoke';
import { ambushAt } from '../nations/warPassives';
import { warMarks } from '../nations/warState';
import type { Command, Squad } from '../types';
import { leadOf } from '../units/formation';
import type { World } from '../World';
import { atPeace, PEACE_REASON } from '../peace';
import { isExpansion, type ExpansionId } from '../../data/nations';
import { heroBuffOf, peekHeroBuff } from './buffs';
import { CRIES, stepBirds, type Running } from './cries';

export { heroSpare, hiddenFrom, inHeroAura, mustStand, standsHigh, truced } from './buffs';

/** A war cry under way: the squads it sped up, at what speed, and when it ends. */
interface Cry {
  squads: number[];
  speed: number;
  until: number;
}

/** A living hero as last seen by the heroes step. */
interface Seen {
  owner: number;
  typeId: string;
  x: number;
  z: number;
  tick: number;
}

interface HeroesState {
  /** Sim time each hero's war cry is ready again, by squad id. */
  ready: Map<number, number>;
  /** Sim time a player's hero last fell, by `${player}:${typeId}`. */
  fell: Map<string, number>;
  /** Living heroes by squad id, and their ids in a stable order. */
  seen: Map<number, Seen>;
  seenIds: number[];
  cries: Cry[];
  /** Lasting cries of the expansion heroes (cries.ts). */
  running: Running[];
  /** Sim time of the next hidden-squad check. */
  stealthAt: number;
}

const states = new WeakMap<World, HeroesState>();

function stateOf(world: World): HeroesState {
  let st = states.get(world);
  if (st === undefined) {
    st = { ready: new Map(), fell: new Map(), seen: new Map(), seenIds: [], cries: [], running: [], stealthAt: 0 };
    states.set(world, st);
  }
  return st;
}

/** Cooldowns used by the hero and training panels on a remote player's client. */
export function heroTimers(world: World): Pick<HeroesState, 'ready' | 'fell'> {
  return stateOf(world);
}

/** A hero: one famous mounted leader (`special: 'hero'`). */
export const isHero = (sq: Squad): boolean => sq.type.special === 'hero';

/** One sim tick of heroes: deaths, auras, war cries that ran out and hidden squads. */
export function stepHeroes(world: World, dt: number): void {
  void dt;
  const st = stateOf(world);
  const tick = world.tick;
  const squads = world.squads;
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    if (!isHero(sq)) continue;
    const lead = sq.destroyed ? undefined : leadOf(sq);
    if (lead === undefined) {
      heroFell(world, st, sq.id);
      continue;
    }
    let s = st.seen.get(sq.id);
    if (s === undefined) {
      s = { owner: sq.owner, typeId: sq.type.id, x: 0, z: 0, tick };
      st.seen.set(sq.id, s);
      st.seenIds.push(sq.id);
    }
    s.owner = sq.owner;
    s.x = lead.pos.x;
    s.z = lead.pos.z;
    s.tick = tick;
    if (sq.garrison < 0) aura(world, sq, lead.pos.x, lead.pos.z, tick);
  }
  // Heroes not seen this tick left the world some other way: they fell too.
  const ids = st.seenIds;
  for (let i = ids.length - 1; i >= 0; i--) {
    const id = ids[i]!;
    if (st.seen.get(id)!.tick !== tick) heroFell(world, st, id);
  }

  // War cries that ran out: back to normal speed (unless something else set it since).
  const cries = st.cries;
  for (let i = cries.length - 1; i >= 0; i--) {
    const c = cries[i]!;
    if (world.time < c.until) continue;
    for (let k = 0; k < c.squads.length; k++) {
      const s = world.getSquad(c.squads[k]!);
      if (s !== undefined && !s.destroyed && s.speedMult === c.speed) s.speedMult = 1;
    }
    cries[i] = cries[cries.length - 1]!;
    cries.length--;
  }
  const running = st.running;
  for (let i = running.length - 1; i >= 0; i--) {
    const run = running[i]!;
    const own = ownCry(run.def)!;
    own.step?.(world, run);
    if (world.time < run.until) continue;
    own.end?.(world, run);
    running.splice(i, 1);
  }
  stepBirds(world);

  if (world.time + 1e-9 >= st.stealthAt) {
    st.stealthAt = world.time + STEALTH.every;
    stepStealth(world);
  }
}

/** Mark the hero's own squads within the aura radius (the hero is marked too: it costs nothing). */
function aura(world: World, h: Squad, hx: number, hz: number, tick: number): void {
  const r2 = HERO.auraRadius * HERO.auraRadius;
  const squads = world.squads;
  for (let q = 0; q < squads.length; q++) {
    const s = squads[q]!;
    if (s.owner !== h.owner || s.destroyed || s.garrison >= 0 || s === h) continue;
    const dx = s.anchor.x - hx;
    const dz = s.anchor.z - hz;
    if (dx * dx + dz * dz <= r2) heroBuffOf(s).auraTick = tick;
  }
}

/** A hero fell: his nation can train him again after HERO.respawn; `heroFell` reports it. */
function heroFell(world: World, st: HeroesState, id: number): void {
  const s = st.seen.get(id);
  if (s === undefined) return;
  st.seen.delete(id);
  const i = st.seenIds.indexOf(id);
  if (i >= 0) {
    st.seenIds[i] = st.seenIds[st.seenIds.length - 1]!;
    st.seenIds.length--;
  }
  st.ready.delete(id);
  st.fell.set(`${s.owner}:${s.typeId}`, world.time);
  world.events.push({ kind: 'heroFell', squad: id, owner: s.owner, typeId: s.typeId, x: s.x, z: s.z }, world.tick);
}

/** Seconds before `player` can train the hero `typeId` again (0 = now). */
export function heroWait(world: World, player: number, typeId: string): number {
  const at = stateOf(world).fell.get(`${player}:${typeId}`);
  return at === undefined ? 0 : Math.max(0, at + HERO.respawn - world.time);
}

// ---- The war cry ----

/** Seconds until a hero's war cry is ready (0 = ready), or -1 when the squad is not a living hero. */
export function heroCooldown(world: World, squad: number): number {
  const h = world.getSquad(squad);
  if (h === undefined || h.destroyed || !isHero(h)) return -1;
  const r = stateOf(world).ready.get(squad);
  return r === undefined ? 0 : Math.max(0, r - world.time);
}

/** The expansion nations' heroes have a cry of their own (cries.ts); the first four share the one below. */
const ownCry = (def: HeroAbilityDef) => (isExpansion(def.nation) ? CRIES[def.nation] : null);

/** Why the hero cannot cry now (short UI text), or null when he can. */
export function heroAbilityProblem(world: World, h: Squad | undefined): string | null {
  if (h === undefined || h.destroyed || !isHero(h)) return 'Not a hero';
  const def = heroAbilityOf(h.type.id);
  if (def === undefined) return 'No ability';
  if (atPeace(world)) return PEACE_REASON;
  if (h.retreating) return 'The hero is retreating';
  if (h.garrison >= 0 || leadOf(h) === undefined) return 'The hero cannot be seen';
  const left = heroCooldown(world, h.id);
  if (left > 0) return `Ready in ${Math.ceil(left)} s`;
  return ownCry(def)?.problem?.(world, h, def) ?? null;
}

/**
 * The war cry: own squads within the radius (the hero too) move faster (only those at normal speed,
 * so it never rides on Forced March) and shrug off a share of hits for the duration; enemies within
 * it tire when the cry says so. An expansion hero does his own cry instead (cries.ts). Starts the cooldown
 * and pushes `heroAbility`. True when cast.
 */
export function castHeroAbility(world: World, squad: Squad | number): boolean {
  const h = typeof squad === 'number' ? world.getSquad(squad) : squad;
  if (h === undefined || heroAbilityProblem(world, h) !== null) return false;
  const def = heroAbilityOf(h.type.id)!;
  const lead = leadOf(h)!;
  const hx = lead.pos.x;
  const hz = lead.pos.z;
  const st = stateOf(world);
  st.ready.set(h.id, world.time + def.cooldown);
  const own = ownCry(def);
  if (own !== null) {
    const at = own.cast(world, h, def);
    if (def.duration > 0) st.running.push({ hero: h.id, owner: h.owner, def, until: world.time + def.duration, x: hx, z: hz, squads: at.filter((o): o is Squad => 'soldiers' in o) });
    world.events.push({ kind: 'heroAbility', squad: h.id, owner: h.owner, x: hx, z: hz, nation: def.nation as ExpansionId, at: at.map((o) => ('soldiers' in o ? { x: o.anchor.x, z: o.anchor.z } : { x: o.x, z: o.z })) }, world.tick);
    return true;
  }
  const r2 = def.radius * def.radius;
  const until = world.time + def.duration;
  const sped: number[] = [];
  const squads = world.squads;
  for (let q = 0; q < squads.length; q++) {
    const s = squads[q]!;
    if (s.destroyed || s.garrison >= 0) continue;
    const dx = s.anchor.x - hx;
    const dz = s.anchor.z - hz;
    if (dx * dx + dz * dz > r2) continue;
    if (s.owner === h.owner) {
      const b = heroBuffOf(s);
      b.crySpare = world.time < b.cryUntil ? Math.max(b.crySpare, def.spare) : def.spare;
      b.cryUntil = Math.max(b.cryUntil, until);
      if (s.speedMult === 1 && !s.retreating) {
        s.speedMult = def.speed;
        sped.push(s.id);
      }
    } else if (def.foeFatigue > 0 && hostile(world, h.owner, s.owner) && s.type.role === 'military') {
      for (let i = 0; i < s.soldiers.length; i++) {
        const so = s.soldiers[i]!;
        if (so.alive) so.fatigue = Math.min(1, so.fatigue + def.foeFatigue);
      }
    }
  }
  if (sped.length > 0) st.cries.push({ squads: sped, speed: def.speed, until });
  world.events.push({ kind: 'heroAbility', squad: h.id, owner: h.owner, x: hx, z: hz }, world.tick);
  return true;
}

/** Apply a hero command: heroAbility (the player must own the hero; the cry must be ready). */
export function applyHeroCommand(world: World, cmd: Command): void {
  if (cmd.kind !== 'heroAbility') return;
  const h = world.getSquad(cmd.squad);
  if (h === undefined || h.destroyed || h.owner !== cmd.player || !isHero(h)) {
    world.events.push({ kind: 'refused', owner: cmd.player, reason: 'Not your hero' }, world.tick);
    return;
  }
  const why = heroAbilityProblem(world, h);
  if (why !== null) {
    world.events.push({ kind: 'refused', owner: cmd.player, reason: why }, world.tick);
    return;
  }
  castHeroAbility(world, h);
}

// ---- Hidden squads ----

/**
 * Who each hidden squad is hidden from: every hostile player, unless it fought in the last
 * STEALTH.hold seconds (then nobody) or one of that player's (or an ally's) squads or finished
 * buildings stands within STEALTH.spot m.
 */
function stepStealth(world: World): void {
  const squads = world.squads;
  const n = Math.min(32, world.players.length);
  const time = world.time;
  const spot2 = STEALTH.spot * STEALTH.spot;
  const smokeSpot2 = SMOKE.spot * SMOKE.spot;
  const ambush2 = AMBUSH.spot * AMBUSH.spot;
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    // The Haudenosaunee Last Bell (round 17, sim/capture/lastBell.ts): gone, whoever stands near.
    if (bellHidden(sq, time)) {
      let all = 0;
      for (let p = 0; p < n; p++) if (hostile(world, sq.owner, p)) all |= 1 << p;
      heroBuffOf(sq).hidden = all;
      continue;
    }
    // Haudenosaunee foot lie in ambush among the trees (round 17, sim/nations/warPassives.ts).
    const ambush = ambushAt(world, sq);
    if (!STEALTH.units.has(sq.type.id) && !ambush) {
      const old = peekHeroBuff(sq);
      if (old !== undefined) old.hidden = 0;
      continue;
    }
    const b = peekHeroBuff(sq) ?? heroBuffOf(sq);
    const sc = squadCombatOf(sq);
    // Japan's Metsubushi (round 10b, sim/nations/smoke.ts): in their own smoke the men are hidden again
    // at once after a fight, and only an enemy within SMOKE.spot sees them.
    const smoked = smokeAt(world, sq.anchor.x, sq.anchor.z, sq.owner) !== null;
    const fought =
      sq.engaged ||
      sq.charging ||
      (!smoked && (time - sc.attackedAt < STEALTH.hold || time - sc.shotAt < STEALTH.hold || time - b.foughtAt < STEALTH.hold));
    if (sq.engaged || sq.charging) b.foughtAt = time;
    if (sq.destroyed || sq.garrison >= 0 || fought) {
      b.hidden = 0;
      continue;
    }
    let mask = 0;
    for (let p = 0; p < n; p++) if (hostile(world, sq.owner, p)) mask |= 1 << p;
    if (mask !== 0) mask = smoked ? unhide(world, sq, mask, n, smokeSpot2, SMOKE.spot) : unhide(world, sq, mask, n, ambush ? ambush2 : spot2, ambush ? AMBUSH.spot : STEALTH.spot);
    b.hidden = mask;
    if (ambush && mask !== 0) warMarks(sq).hiddenAt = time;
  }
}

/** Clear the bits of the players (and their allies) with a squad or finished building near `sq`. */
function unhide(world: World, sq: Squad, mask: number, n: number, spot2: number, spot: number): number {
  const x = sq.anchor.x;
  const z = sq.anchor.z;
  const squads = world.squads;
  for (let q = 0; q < squads.length && mask !== 0; q++) {
    const s = squads[q]!;
    if (s.destroyed || s.garrison >= 0 || s.owner < 0 || s.owner >= n || (mask & (1 << s.owner)) === 0 || !hostile(world, sq.owner, s.owner)) continue;
    const dx = s.anchor.x - x;
    const dz = s.anchor.z - z;
    if (dx * dx + dz * dz <= spot2) mask = clearAllies(world, mask, s.owner, n);
  }
  const buildings = world.buildings;
  for (let i = 0; i < buildings.length && mask !== 0; i++) {
    const b = buildings[i]!;
    if (b.state !== 'done' || b.owner < 0 || b.owner >= n || (mask & (1 << b.owner)) === 0) continue;
    const dx = b.x - x;
    const dz = b.z - z;
    const r = spot + Math.max(b.w, b.d) / 2;
    if (dx * dx + dz * dz <= r * r) mask = clearAllies(world, mask, b.owner, n);
  }
  return mask;
}

function clearAllies(world: World, mask: number, owner: number, n: number): number {
  for (let p = 0; p < n; p++) if (allied(world, p, owner)) mask &= ~(1 << p);
  return mask;
}
