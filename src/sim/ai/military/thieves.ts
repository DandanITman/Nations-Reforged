// The AI and the thieves' camp by its town (play-test round 17, sim/objectives/thieves.ts). Once a scout has
// seen the camp and the home army can spare a party stronger than the thieves with a squad left at home,
// the party goes there on an attack move, wins the camp and gets its army's hold order again. It never
// leaves shortly before the first wave is due, nor while the town is in danger, so no wave waits for it.

import { THIEF_CAMPS, THIEVES, type ThiefKind, type ThiefPrize } from '../../../data/objectives';
import { getUnitType } from '../../../data/units';
import { soldierWeight, squadStrength } from '../../armies';
import { thievesOffer } from '../../objectives';
import type { Objective, Squad } from '../../types';
import type { ArmyManager } from './armies';
import { dist, type Mil } from './ctx';
import { isFighter } from './forces';

/** It only cares for a camp this near its capital (m). */
const REACH = 150;
/** The party is worth this many times the thieves. */
const ODDS = 1.7;
/** The first wave leaves about MARCH before its strike time (s); no party goes out less than BEFORE_WAVE before that. */
const MARCH = 120;
const BEFORE_WAVE = 110;
/** Nor once a wave that may leave has this share of its soldiers together. */
const GATHERED = 0.75;
/** A party gives up after this long (s), and a camp is tried this often. */
const PARTY_MAX = 120;
const TRIES = 2;

interface Party {
  camp: number;
  squads: number[];
  since: number;
}
const parties = new WeakMap<ArmyManager, Party | null>();
const tries = new WeakMap<ArmyManager, number>();

/** The AI's prize: raiders take the thieves in, the Legion wants to see the enemy, the rest take the cart. */
function choice(m: Mil, o: Objective): ThiefPrize {
  const want: ThiefPrize = m.personality.style === 'raider' ? 'join' : m.personality.style === 'legion' ? 'enemy' : 'cart';
  return thievesOffer(m.world, m.me, o.id, want) === null ? want : 'cart';
}

/** Fighters at home worth ODDS x the thieves, foot first, with at least one squad left behind; empty when it cannot spare them. */
function pickParty(mgr: ArmyManager, o: Objective): Squad[] {
  const home = mgr.squadsOf(mgr.home, []).filter((sq) => isFighter(sq) && !sq.engaged);
  const want = ODDS * THIEF_CAMPS[o.unit as ThiefKind].men * soldierWeight(getUnitType(o.unit));
  home.sort((a, b) => Number(a.type.mount !== 'none') - Number(b.type.mount !== 'none') || a.id - b.id);
  const out: Squad[] = [];
  let s = 0;
  for (const sq of home) {
    if (s >= want) break;
    out.push(sq);
    s += squadStrength(sq);
  }
  return s >= want && out.length < home.length ? out : [];
}

/** One think: choose a prize that waits, look after the party, or send one. */
export function useThieves(m: Mil & { readonly armies: ArmyManager }): void {
  const mgr = m.armies;
  const world = m.world;
  const home = m.forces.capital;
  if (home === null) return;
  const camps = world.objectives.filter((o) => o.kind === 'thievesCamp' && !o.used);
  const mine = camps.find((o) => o.owner === m.me);
  if (mine !== undefined) m.issue({ kind: 'thieves', player: m.me, objective: mine.id, choice: choice(m, mine) });
  const defending = mgr.strat.defending;
  const p = parties.get(mgr) ?? null;
  if (p !== null) {
    const o = world.getObjective(p.camp)!;
    const over = o.used || o.owner === m.me || (o.owner >= 0 && world.players[o.owner]?.neutral !== true);
    if (!over && !defending && world.time - p.since < PARTY_MAX && p.squads.some((id) => world.getSquad(id) !== undefined)) return;
    // The army's order takes the party back (a defence gave it one already).
    const hold = mgr.holdOrder();
    if (!defending && mgr.home.id >= 0 && hold !== null && !mgr.order(mgr.home, hold)) return;
    parties.set(mgr, null);
    return;
  }
  const phase = mgr.strat.phase;
  if (defending || (phase !== 'boom' && phase !== 'build') || mgr.home.id < 0 || mgr.home.setup !== 0 || (tries.get(mgr) ?? 0) >= TRIES) return;
  const { firstAttack, firstLeave } = m.difficulty;
  if (world.time > Math.max(firstAttack - MARCH, firstLeave) - BEFORE_WAVE) return;
  if (world.time > firstLeave - BEFORE_WAVE && mgr.homeSoldiers > mgr.waveSize() * GATHERED) return;
  const o = camps.find((c) => world.players[c.owner]?.neutral === true && c.timer > THIEVES.choose / 2 && world.vision.explored(m.me, c.x, c.z) && dist(c.x, c.z, home.x, home.z) < REACH);
  if (o === undefined) return;
  const squads = pickParty(mgr, o).map((sq) => sq.id);
  if (squads.length === 0) return;
  if (m.issue({ kind: 'attackMove', squadIds: squads, target: { x: o.x, z: o.z }, facing: null, frontage: null }, 1)) {
    parties.set(mgr, { camp: o.id, squads, since: world.time });
    tries.set(mgr, (tries.get(mgr) ?? 0) + 1);
  }
}
