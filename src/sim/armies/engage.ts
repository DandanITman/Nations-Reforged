// Fighting (docs/TECH.md section 24.2, GDD 10.3 target rules): each commandable squad of the army
// picks one of the enemy squads it may fight by its role (spears seek horses, cavalry hunts archers
// and siege, guns and engines fire at structures first, ranged squads hold firing positions) and is given the
// player's attack order. Focus fire. A target one or two own squads already attack
// draws more (up to FOCUS_CAP), and weak ones (low health share) and dangerous ones (shooters, siege,
// generals) draw them first; gun squads avoid targets their own friends stand in front of.

import { RANGED } from '../../data/weapons';
import { hostile } from '../cities/sides';
import { screened } from '../combat/screen';
import { attacksSquads, stonesOnly } from '../combat/siege';
import { liveTarget } from '../combat/siegeState';
import { footprintDistance } from '../combat/structureHits';
import { squadHealth } from '../combat/health';
import { segDist2 } from '../combat/scan';
import { squadCombatOf } from '../combat/state';
import { shotGap, shotRange } from '../combat/targeting';
import { isStructure } from '../structures';
import type { Building, Squad } from '../types';
import { setSprint } from '../units/group';
import { letGo } from './chase';
import { buildingSeenSafe } from './cityinfo';
import { roleOf, type Ctx } from './ctx';
import { attackSquad, attackStructure, halt, letBe, moveTo, setStance, usesOwnTargets } from './drive';
import { memoryOf, recOf, type Brain, type Contact } from './state';

/** Score bonus (m) for a preferred kind of target. */
const PREFER = 45;
/** Focus fire: score bonus (m) for a target 1 or 2 own squads were already sent at... */
const FOCUS = 12;
/** ...up to this many squads on one target; each squad past it costs CROWD (m). */
const FOCUS_CAP = 3;
const CROWD = 30;
/**
 * Focus fire is for shooters. A melee
 * squad (foot or riders) pays SHARE (m) for each own melee squad already sent at a target, and SHARE_FULL
 * more for each past the second, so the army takes the enemy squads across its front one each (two
 * where it has more squads) instead of four blocks closing on one.
 */
const SHARE = 14;
const SHARE_FULL = 30;
/** A melee squad pays this (m) for a target behind another enemy block: it would walk through that block to get there. */
const SCREENED = 25;
/** Score bonus (m) for a target with no health left, in proportion to the health it lost. */
const WEAK = 30;
/** Score bonus (m) for a dangerous target: shooters and siege. */
const DANGER = 12;
/** Score penalty (m) for a gun squad whose line to the target runs through own squads. */
const LINE_BLOCKED = 25;
/** Score bonus (m) for an enemy general his guard no longer screens: the army goes for him. */
const EXPOSED_GENERAL = 45;
/** A squad keeps its current target unless another scores this much better (m). */
const KEEP = 12;
/** Run the last stretch to exposed shooters before they reload (m). */
const CLOSE_RANKS = 40;
/** With stations, a squad farther than their reach plus this from its own is not sent to fight (m). */
const HOME_SLACK = 10;
/** The general and carts keep this far behind the fighting squads (m)... */
const BEHIND = 20;
/** ...and are moved only when it is this much farther off, or the place they walk to shifts by this (m). */
const BEHIND_SLACK = 12;

/** Candidates of this fight and how many own squads (and own melee squads) were sent at each. */
const cands: Contact[] = [];
const sent: number[] = [];
const sentMelee: number[] = [];
/** The order fight() takes the squads in (indices into c.squads), and each one's sort key. */
const order: number[] = [];
const orderKey: number[] = [];
/** Health share lost by each candidate (0 fresh, 1 none left), worked out once per fight. */
const hurt: number[] = [];
const structs: Building[] = [];

/** Per-squad homes (indexed like the army's commandable squads): a squad only takes targets near its own. */
let homeX: readonly number[] | null = null;
let homeZ: readonly number[] | null = null;
let homeR = Infinity;
/** The caller gives the general and carts their places itself (stations, a line, a camp). */
let supportPlaced = false;
/** Self-defence: a squad only takes targets within this of itself, a shooter also within its range (Infinity: any). */
let reachR = Infinity;
/** Squads the last fight() sent (or kept) at a target. */
const sentSquads: Squad[] = [];
/** Score penalty (m) for a volley gun squad on an enemy already in a melee (its shots would hit friends). */
const IN_MELEE = 40;
/**
 * A fight of the battle line (deploy.ts 'go', setLineFight). The front takes
 * one foot squad per enemy hand-to-hand block plus FRONT_EXTRA (two to lap the ends); further foot squads
 * stand in reserve RESERVE_BACK m behind a front squad and step in where an enemy block has no own squad
 * on it with more than RESERVE_WEAK of its men left (a gap, or a friend nearly gone). Riders are left to
 * the wings (cavalry.ts rideWings).
 * A worn foot squad (RESERVE_WEAK of its men or fewer) whose enemy a fresh squad of the
 * army has in contact too steps back out of the melee to REAR_BACK m behind where it fought and rests
 * there; a worn squad out of contact rests too, unless an enemy block has nobody on it. With no fresh foot
 * squad left the worn fight on. A reserve stands its ground (it does not drift into the melee 13 m ahead),
 * and is left where it stands while it is within RESERVE_SLACK m of its place. A squad the player set to
 * Aggressive is never held in reserve.
 */
let lineFight = false;
export const FRONT_EXTRA = 2;
const RESERVE_BACK = 13;
const RESERVE_WEAK = 1 / 3;
const RESERVE_SLACK = 6;
const SOFT_SHARE = 2;
const REAR_BACK = 34;
/** Where a relieved squad rests (set when it steps back), and when the line fight last looked at it. */
interface Rest {
  x: number;
  z: number;
  seen: number;
}
const rests = new WeakMap<Squad, Rest>();
/** A rest place not looked at for this long (s: that fight is over) is forgotten. */
const REST_STALE = 3;
/** Fresh foot squads (more than RESERVE_WEAK of their men) the brain commands in this line fight. */
let freshFoot = 0;
/** A squad already going for a block of the line fight sorts this much nearer than it stands (m). */
const KEEP_FRONT = 20;
/** A worn squad out of contact sorts this much farther than it stands (m). */
const WORN_LAST = 1000;
/** In a line fight a foot block not in contact pays this (m) for a target that is no hand-to-hand block, while enemy foot still fights. */
const LINE_KEEP = 60;
/** Enemy foot blocks (hand to hand, no riders) among this line fight's candidates. */
let frontLeft = 0;
/** In a line fight a sword block not in contact pays this (m) to go for an enemy rider block. */
const RIDER_COST = 25;
/** In a line fight a spear block not in contact prefers only riders this near (score so far, mostly the distance, m). */
const SPEAR_REACH = 25;
/** Per candidate: own foot or riders sent at it this fight with more than RESERVE_WEAK of their men. */
const sentStrong: number[] = [];
/** Reserve squads of this fight, and the foot squads sent at the enemy (indices into c.squads). */
const reserves: number[] = [];
const fronts: number[] = [];
/** True for a squad that fires volleys (gunpowder infantry). */
const volleys = (sq: Squad): boolean => sq.type.ranged !== null && RANGED[sq.type.ranged].volley;
/** A squad charges a shooter that hit it out to the shooter's range plus this (m). */
const CHARGE_SHOOTER = 8;
/**
 * "Hit it" means within this many seconds (enemy volleys land every 4.5
 * to 9 s, so the threat flickered on and off and the army called its squads back between volleys).
 */
const HIT_RECENT = 12;
/** A ranged squad keeps a live attack while its seen target stays within this share of its range. */
const KEEP_SHOT = 1.25;
/**
 * Scenario field check: gun squads switched targets nearly every think (the line and melee penalties flip
 * on and off as blocks move), and each new order made them walk again. A gun squad whose target is in
 * range keeps it unless another scores this much better (m).
 */
const KEEP_GUN = 30;

/** Start a fight: the contacts the army may attack now (visible ones only, GDD 10.5). */
export function beginFight(): void {
  cands.length = 0;
  sent.length = 0;
  sentMelee.length = 0;
  hurt.length = 0;
  homeX = null;
  homeZ = null;
  homeR = Infinity;
  supportPlaced = false;
  reachR = Infinity;
  sentSquads.length = 0;
  lineFight = false;
  sentStrong.length = 0;
}

/** This fight is the battle line going in (deploy.ts): reserves stand behind the front, riders ride the wings. */
export function setLineFight(): void {
  lineFight = true;
}

/** The candidates of this fight (cavalry.ts picks the riders' marks among them). */
export const candidates = (): readonly Contact[] => cands;

/** True when an own squad of more than a third of its men was sent at candidate `k` this fight. */
export const covered = (k: number): boolean => (sentStrong[k] ?? 0) > 0;

/**
 * Self-defence on the way: each squad only takes a candidate within `r` of
 * itself (a shooter: within its range too), so the army does not chase off its route.
 */
export function setReach(r: number): void {
  reachR = r;
}

/** True when the last fight() sent (or kept) `sq` at a target. */
export const wasSent = (sq: Squad): boolean => sentSquads.includes(sq);

/**
 * The caller places the general and carts after the fight (its battle line or camp has a spot for
 * them), so fight() does not send them behind the fighting squads as well: two moves a think.
 */
export function placesSupport(): void {
  supportPlaced = true;
}

/**
 * Stations of a spread-out army (a front line, a siege ring): each squad only takes targets within
 * `r` of its own station (xs[i], zs[i]), so squads do not run across the line to another's fight.
 */
export function setHomes(xs: readonly number[], zs: readonly number[], r: number): void {
  homeX = xs;
  homeZ = zs;
  homeR = r;
  supportPlaced = true;
}

/** Add an enemy squad to this fight's candidates (only when the owner sees it now, and the army did not let him go, chase.ts). */
export function addTarget(c: Contact): void {
  if (!c.visible || letGo(c) || cands.includes(c)) return;
  cands.push(c);
  sent.push(0);
  sentMelee.push(0);
  sentStrong.push(0);
  hurt.push(1 - squadHealth(c.sq).share);
}

/** Candidates of this fight. */
export const targetCount = (): number => cands.length;

/** True when a candidate of this fight stands within `r` of (x, z). */
export function targetNear(x: number, z: number, r: number): boolean {
  for (let i = 0; i < cands.length; i++) if (Math.hypot(cands[i]!.x - x, cands[i]!.z - z) <= r) return true;
  return false;
}

/** True when squad id `id` is among this fight's candidates. */
export function isTarget(id: number): boolean {
  for (let i = 0; i < cands.length; i++) if (cands[i]!.id === id) return true;
  return false;
}

/** True when shooter `e` hit `sq` lately and stands within its own range (plus CHARGE_SHOOTER) of it. */
function shotBy(c: Ctx, sq: Squad, e: Contact): boolean {
  const t = e.sq.type.ranged;
  if (!e.ranged || t === null) return false;
  const sc = squadCombatOf(sq);
  if (sc.attackedBy !== e.id || c.time - sc.attackedAt > HIT_RECENT) return false;
  return Math.hypot(e.x - sq.anchor.x, e.z - sq.anchor.z) <= RANGED[t].range + CHARGE_SHOOTER;
}

/** Target score (lower is better): distance, the target rules, focus fire, and the target's health and danger. */
function score(c: Ctx, sq: Squad, e: Contact, k: number): number {
  let s = Math.hypot(e.x - sq.anchor.x, e.z - sq.anchor.z);
  const role = roleOf(sq);
  const n = sent[k]!;
  if (hand(role)) {
    // Melee squads spread over the enemy's front, and do not walk through one
    // enemy block to reach another behind it. A crowd of blocks on one target is still capped (FOCUS_CAP).
    const m = sentMelee[k]!;
    if (m > 0) s += SHARE * m + (m > 1 ? SHARE_FULL * (m - 1) : 0);
    if (n >= FOCUS_CAP) s += CROWD * (n - FOCUS_CAP + 1);
    // Riders ride for the flank instead: going through a line costs them more (their pull to shooters is bigger).
    if (screenedBy(sq, e)) s += role === 'cavalry' ? SCREENED * 2 : SCREENED;
    // In a line fight a sword block not yet in contact keeps to the enemy foot across from it; a
    // charging rider block is met by the squad it hits (and by spears), not by the whole centre.
    if (lineFight && role === 'melee' && e.cavalry && !sq.engaged) s += RIDER_COST;
    // While the enemy still has foot in the fight, a foot block not in contact keeps to that
    // front (it laps a block a friend holds) and leaves the shooters behind it to the riders and the bows.
    if (lineFight && frontLeft > 0 && role !== 'cavalry' && !sq.engaged && !handBlock(e)) s += LINE_KEEP;
  } else if (n >= FOCUS_CAP) s += CROWD * (n - FOCUS_CAP + 1);
  // Focus fire: join the one or two squads already on a target, never more than FOCUS_CAP.
  else if (n > 0) s -= FOCUS;
  s -= hurt[k]! * WEAK;
  if (e.ranged || e.siege) s -= DANGER;
  switch (role) {
    case 'spear':
      // In a line fight the spears keep their place in the line and take the riders that come at
      // them, not a rider block riding round a wing.
      if (e.cavalry && (!lineFight || sq.engaged || s < SPEAR_REACH)) s -= PREFER;
      break;
    case 'cavalry':
      if (e.ranged || e.siege) s -= PREFER;
      else if (e.sq.type.line === 'spear') s += PREFER * 0.6;
      break;
    case 'melee':
      if (e.ranged || e.siege) s -= PREFER * 0.3;
      break;
    default:
      break;
  }
  if (!e.military) s += 10;
  if (e.sq.type.special === 'general') s -= EXPOSED_GENERAL;
  // Volley guns need a clear line past friends (ranged.ts lineClear): an enemy already in a melee with
  // the army is a poor mark for them (gunmen stood beside such a fight, silent), and
  // so is one the army's own squads stand in front of.
  if (volleys(sq)) {
    if (e.sq.engaged) s += IN_MELEE;
    if (lineBlocked(c, sq, e)) s += LINE_BLOCKED;
  }
  return s;
}

/** True for the roles that fight hand to hand (foot and riders). */
const hand = (role: string): boolean => role === 'melee' || role === 'spear' || role === 'cavalry';

/**
 * True when another enemy squad of this fight that fights hand to hand stands
 * across the way from `sq` to `e`, nearer than `e`: `sq` would have to walk through that block.
 */
function screenedBy(sq: Squad, e: Contact): boolean {
  const ax = sq.anchor.x;
  const az = sq.anchor.z;
  const de = Math.hypot(e.x - ax, e.z - az);
  for (let i = 0; i < cands.length; i++) {
    const f = cands[i]!;
    if (f === e || !f.military || f.ranged || f.siege || f.sq.type.special === 'general') continue;
    if (Math.hypot(f.x - ax, f.z - az) > de - 3) continue;
    const r = squadCombatOf(f.sq).radius + 2;
    if (segDist2(f.x, f.z, ax, az, e.x, e.z) < r * r) return true;
  }
  return false;
}

/** True when another squad of the army stands in the first 70 percent of the line from `sq` to `e`. */
function lineBlocked(c: Ctx, sq: Squad, e: Contact): boolean {
  const sc = squadCombatOf(sq);
  const ex = sc.cx + (e.x - sc.cx) * 0.7;
  const ez = sc.cz + (e.z - sc.cz) * 0.7;
  for (let i = 0; i < c.members.length; i++) {
    const m = c.members[i]!;
    if (m === sq) continue;
    const mc = squadCombatOf(m);
    if (mc.alive === 0) continue;
    const r = mc.radius + 1.5;
    if (segDist2(mc.cx, mc.cz, sc.cx, sc.cz, ex, ez) < r * r) return true;
  }
  return false;
}

/**
 * Steady orders: true while a ranged squad has a live attack the brain must not
 * cancel: its target is alive, seen by the owner now, and within KEEP_SHOT times its range (the one
 * range measure, man to man). The march, holding, catching up and fighting back leave such a squad be.
 */
export function keepsShot(c: Ctx, sq: Squad, reach = KEEP_SHOT): boolean {
  if (sq.type.ranged === null || sq.retreating || sq.stance === 'holdFire') return false;
  // Defensive and Stand Ground acquire their own targets while holding a position.
  const auto = sq.order.kind === 'hold' && usesOwnTargets(sq) && sq.target >= 0;
  if (!auto && sq.order.kind !== 'attack') return false;
  const t = c.world.getSquad(sq.order.kind === 'attack' ? sq.order.target : sq.target);
  if (t === undefined || t.destroyed || t.garrison >= 0) return false;
  const e = memoryOf(c.st, c.owner).seen.get(t.id);
  if (e === undefined || !e.visible) return false;
  const sc = squadCombatOf(sq);
  return shotGap(sq, sc, t) <= shotRange(sq, sc) * (auto ? 1 : reach);
}

/** A line can form around shooters already fighting from a usable position. */
export function firingInPlace(c: Ctx, sq: Squad): boolean {
  if (sq.type.ranged === null || sq.retreating || sq.stance === 'holdFire') return false;
  if (sq.order.kind !== 'attackBuilding') return keepsShot(c, sq, 1);
  if (sq.gun === null) return false;
  const b = liveTarget(c.world, sq);
  return b !== null && footprintDistance(b, sq.gun.pos.x, sq.gun.pos.z) <= RANGED[sq.type.ranged].range;
}

/**
 * A squad called back to the army (caution.ts reins) is not sent out again for REIN_HOLD s, unless an enemy comes
 * within REIN_NEAR m of it: it was sent out and called back at every other think (round 18).
 */
const REIN_HOLD = 5;
const REIN_NEAR = 16;
const reinedAt = new WeakMap<Squad, number>();
export function callBack(sq: Squad, time: number): void {
  reinedAt.set(sq, time);
}
function reined(c: Ctx, sq: Squad): boolean {
  if (sq.engaged || c.time - (reinedAt.get(sq) ?? -Infinity) >= REIN_HOLD) return false;
  return !targetNear(sq.anchor.x, sq.anchor.z, REIN_NEAR);
}

/** When each army last sent a squad at an enemy (s). */
const fights = new WeakMap<Brain, number>();
export const foughtAt = (b: Brain): number => fights.get(b) ?? -Infinity;

/**
 * Give each commandable squad its target among the candidates. `leashX/Z/R`: squads farther than R
 * from that point are not sent (NaN: no leash). `skipSiege`: guns and engines are left to the caller
 * (a siege order picks their structures). Returns the number of squads sent into the fight.
 */
export function fight(c: Ctx, leashX = Number.NaN, leashZ = Number.NaN, leashR = Infinity, skipSiege = false): number {
  if (cands.length === 0) return 0;
  const world = c.world;
  let n = 0;
  structs.length = 0;
  let structsDone = false;
  // The front a line fight can use (one foot squad per enemy block, and the two ends).
  let quota = Infinity;
  let frontSent = 0;
  reserves.length = 0;
  freshFoot = 0;
  frontLeft = 0;
  if (lineFight) {
    let blocks = 0;
    let soft = 0;
    for (let k = 0; k < cands.length; k++) {
      if (handBlock(cands[k]!)) {
        blocks++;
        if (!cands[k]!.cavalry) frontLeft++;
      } else if (cands[k]!.military) soft++;
    }
    // With no enemy front left, SOFT_SHARE foot squads go for each block of shooters or engines.
    quota = blocks > 0 ? blocks + FRONT_EXTRA : Math.max(FRONT_EXTRA, soft * SOFT_SHARE);
    for (let q = 0; q < c.squads.length; q++) if (isFoot(roleOf(c.squads[q]!)) && aliveShare(c.squads[q]!) > RESERVE_WEAK) freshFoot++;
  }
  frontFirst(c);
  for (let oi = 0; oi < order.length; oi++) {
    const q = order[oi]!;
    const sq = c.squads[q]!;
    if (leashX === leashX && Math.hypot(sq.anchor.x - leashX, sq.anchor.z - leashZ) > leashR) continue;
    // A squad far from its own station is on its way back there, not into a fight.
    if (homeX !== null && homeZ !== null && Math.hypot(sq.anchor.x - homeX[q]!, sq.anchor.z - homeZ[q]!) > homeR + HOME_SLACK) continue;
    const role = roleOf(sq);
    if (role === 'general' || role === 'support') continue;
    if (reined(c, sq)) {
      letBe(sq);
      continue;
    }
    // Riders of a line fight ride the wings (cavalry.ts), and foot past the front's
    // need is a reserve: it only takes an enemy block nobody strong is on.
    if (lineFight && role === 'cavalry') continue;
    const foot = isFoot(role);
    // Computer commanders rotate tired squads. A player's engaged troops stay in the fight.
    const worn = lineFight && foot && !world.players[c.owner]?.isHuman && isWorn(sq);
    if (worn && sq.engaged && relieved(c, sq)) {
      rest(c, sq, true);
      continue;
    }
    const spare = lineFight && foot && !sq.engaged && (worn || (frontSent >= quota && sq.stanceWish !== 'aggressive'));
    // Guns and engines fire at structures first. Do not drop a live shot for
    // another building or send a field gun walking out of an active fight.
    if (role === 'siege' || role === 'gun') {
      if (skipSiege) continue;
      const hasShot = isTarget(sq.order.kind === 'attack' ? sq.order.target : sq.target) && keepsShot(c, sq, 1);
      if (!hasShot) {
        if (!structsDone) {
          nearStructures(c, structs);
          structsDone = true;
        }
        const b = structureFor(sq, structs);
        if (b !== null) {
          if (attackStructure(world, c.st, sq, b.id)) {
            sentSquads.push(sq);
            n++;
          }
          continue;
        }
      }
      if (stonesOnly(sq) || !attacksSquads(sq)) continue;
    }
    let best = -1;
    let bestS = Infinity;
    let cur = -1;
    let curS = Infinity;
    // A shooter answers what its men can reach (its range with Forge gear, man to man;
    // was 95 percent of the plain weapon's range anchor to anchor, so gunmen did not answer archers that
    // outranged them by a few meters).
    const shooter = sq.type.ranged !== null && (role === 'ranged' || role === 'gun' || role === 'siege');
    const sc = squadCombatOf(sq);
    const range = shooter ? shotRange(sq, sc) : 0;
    let canFire = false;
    for (let k = 0; k < cands.length; k++) {
      const e = cands[k]!;
      // A general his guard screens may not be picked (combat/screen.ts).
      if (screened(e.sq)) continue;
      if (homeX !== null && homeZ !== null && Math.hypot(e.x - homeX[q]!, e.z - homeZ[q]!) > homeR) continue;
      if (spare && (sentStrong[k]! > 0 || !handBlock(e))) continue;
      const inRange = shooter && shotGap(sq, sc, e.sq) <= range;
      if (reachR !== Infinity && Math.hypot(e.x - sq.anchor.x, e.z - sq.anchor.z) > reachR && !inRange && !shotBy(c, sq, e)) continue;
      // Rank targets we can already fire on before any that require a march.
      // Repacking a cannon resets its setup time, even for a short move.
      if (canFire && !inRange) continue;
      if (inRange && !canFire) {
        canFire = true;
        bestS = curS = Infinity;
        cur = -1;
      }
      const s = score(c, sq, e, k);
      if (s < bestS) {
        bestS = s;
        best = k;
      }
      if (sq.target === cands[k]!.id) {
        cur = k;
        curS = s;
      }
    }
    const keep = canFire && (volleys(sq) || sq.gun !== null) ? KEEP_GUN : KEEP;
    if (cur >= 0 && curS - keep <= bestS) best = cur;
    // A block in melee contact fights on where it stands.
    if (cur >= 0 && sq.engaged && hand(role)) best = cur;
    if (best < 0) {
      if (worn) rest(c, sq, false);
      else if (spare) reserves.push(q);
      continue;
    }
    // Withdraw from closing enemies only if the player explicitly picked Skirmish.
    setStance(sq, 'aggressive');
    const mark = cands[best]!;
    if (attackSquad(world, c.st, sq, mark.id)) {
      if (lineFight && foot) {
        const exposed = frontLeft === 0 && mark.ranged && !mark.siege && !mark.cavalry;
        setSprint(sq, exposed && Math.hypot(mark.x - sc.cx, mark.z - sc.cz) <= CLOSE_RANKS);
      }
      sent[best]!++;
      if (hand(role)) sentMelee[best]!++;
      if (hand(role) && aliveShare(sq) > RESERVE_WEAK) sentStrong[best]!++;
      if (foot) frontSent++;
      sentSquads.push(sq);
      n++;
    }
  }
  if (reserves.length > 0) placeReserves(c);
  if (n > 0) fights.set(c.b, c.time);
  c.b.attacking += n;
  if (n > 0 && !supportPlaced) keepClose(c);
  return n;
}

/** True for an enemy block that fights hand to hand (a front block of its line). */
export const handBlock = (e: Contact): boolean => e.military && !e.ranged && !e.siege && e.sq.type.special !== 'general';

/** Share of a squad's men still alive. */
function aliveShare(sq: Squad): number {
  let n = 0;
  for (let i = 0; i < sq.soldiers.length; i++) if (sq.soldiers[i]!.alive) n++;
  return sq.soldiers.length > 0 ? n / sq.soldiers.length : 0;
}

/** True for the foot roles of the front (sword and spear blocks). */
const isFoot = (role: string): boolean => role === 'melee' || role === 'spear';

/**
 * True for a foot squad of a line fight that is worn out: RESERVE_WEAK of its men or fewer, while the army
 * still has a fresh foot squad, and the player did not set it to Aggressive.
 */
const isWorn = (sq: Squad): boolean => freshFoot > 0 && sq.stanceWish !== 'aggressive' && aliveShare(sq) <= RESERVE_WEAK;

/** The enemy squad a squad fights (its attack order's target, else its target), or -1. */
const fightsId = (sq: Squad): number => (sq.order.kind === 'attack' ? sq.order.target : sq.target);

/** True when a fresh hand-to-hand squad of the army is in contact with the enemy the worn squad fights. */
function relieved(c: Ctx, sq: Squad): boolean {
  const id = fightsId(sq);
  if (id < 0) return false;
  for (let q = 0; q < c.squads.length; q++) {
    const o = c.squads[q]!;
    if (o === sq || !o.engaged || !hand(roleOf(o)) || fightsId(o) !== id) continue;
    if (aliveShare(o) > RESERVE_WEAK) return true;
  }
  return false;
}

/**
 * The worn squad goes to its rest place and stays there: REAR_BACK m behind where it
 * stood when it left the fight, away from the enemy it fought (`out`: it is pulled out of a melee) or
 * from the nearest enemy block.
 */
function rest(c: Ctx, sq: Squad, out: boolean): void {
  let r = rests.get(sq);
  if (r === undefined || c.time - r.seen > REST_STALE) {
    let ex = Number.NaN;
    let ez = Number.NaN;
    const t = out ? c.world.getSquad(fightsId(sq)) : undefined;
    if (t !== undefined) {
      ex = t.anchor.x;
      ez = t.anchor.z;
    } else {
      let best = Infinity;
      for (let k = 0; k < cands.length; k++) {
        const e = cands[k]!;
        const d = Math.hypot(e.x - sq.anchor.x, e.z - sq.anchor.z);
        if (!handBlock(e) || d >= best) continue;
        best = d;
        ex = e.x;
        ez = e.z;
      }
    }
    let dx = ex === ex ? sq.anchor.x - ex : -Math.sin(sq.facing);
    let dz = ex === ex ? sq.anchor.z - ez : -Math.cos(sq.facing);
    const l = Math.hypot(dx, dz);
    if (l < 1e-6) {
      dx = -Math.sin(sq.facing);
      dz = -Math.cos(sq.facing);
    } else {
      dx /= l;
      dz /= l;
    }
    // Far enough already (a squad whose enemy fell back): it rests where it stands.
    const back = ex === ex && !out ? Math.max(0, REAR_BACK - l) : REAR_BACK;
    r = { x: sq.anchor.x + dx * back, z: sq.anchor.z + dz * back, seen: c.time };
    rests.set(sq, r);
  }
  r.seen = c.time;
  setStance(sq, 'defensive');
  if (sq.order.kind === 'hold' && Math.hypot(sq.anchor.x - r.x, sq.anchor.z - r.z) < RESERVE_SLACK) halt(c.world, c.st, sq);
  else moveTo(c.world, c.st, sq, r.x, r.z, Number.NaN, true);
}

/** Gap between two reserve blocks standing side by side (m). */
const RESERVE_GAP = 3;
/** Scratch: each reserve's place across the line (m), and its block width. */
const resLat: number[] = [];
const resWide: number[] = [];

/**
 * The reserve squads stand in one row RESERVE_BACK m behind the front (the foot squads
 * sent at the enemy this think), facing the enemy, ready to step in. The row is laid out as a
 * row (it was one place behind each front squad, and three reserves took the same place behind three
 * front squads on one enemy block): the reserves keep their order across the line, spread over the front's
 * width, never closer than their block widths. Each stands its ground there, and is left alone while it
 * stands within RESERVE_SLACK of its place.
 */
function placeReserves(c: Ctx): void {
  // The front: where it stands, and the way it fights.
  let fx = 0;
  let fz = 0;
  let ux = 0;
  let uz = 0;
  let n = 0;
  let inContact = 0;
  for (const sq of c.squads) if (sq.engaged && isFoot(roleOf(sq)) && wasSent(sq) && sq.order.kind === 'attack') inContact++;
  for (let q = 0; q < c.squads.length; q++) {
    const f = c.squads[q]!;
    if (!isFoot(roleOf(f)) || !wasSent(f) || f.order.kind !== 'attack') continue;
    // Once the line has met, replacements on their way in must not pull the
    // whole reserve row back or swing its facing away from the fight.
    if (inContact >= 2 && !f.engaged) continue;
    const t = c.world.getSquad(f.order.target);
    let dx = t !== undefined ? t.anchor.x - f.anchor.x : Math.sin(f.facing);
    let dz = t !== undefined ? t.anchor.z - f.anchor.z : Math.cos(f.facing);
    const l = Math.hypot(dx, dz);
    if (l < 1e-6) {
      dx = Math.sin(f.facing);
      dz = Math.cos(f.facing);
    } else {
      dx /= l;
      dz /= l;
    }
    fx += f.anchor.x;
    fz += f.anchor.z;
    ux += dx;
    uz += dz;
    n++;
    fronts[n - 1] = q;
  }
  fronts.length = n;
  if (n === 0) return;
  fx /= n;
  fz /= n;
  const ul = Math.hypot(ux, uz);
  if (ul < 1e-6) {
    // The front squads fight every way (a swirl): face the enemy's centre.
    let ex = 0;
    let ez = 0;
    for (let k = 0; k < cands.length; k++) {
      ex += cands[k]!.x;
      ez += cands[k]!.z;
    }
    ux = ex / cands.length - fx;
    uz = ez / cands.length - fz;
    const l = Math.hypot(ux, uz);
    if (l < 1e-6) return;
    ux /= l;
    uz /= l;
  } else {
    ux /= ul;
    uz /= ul;
  }
  // Right of the way to the enemy: (uz, -ux). The front's width, and how far forward its rearmost squad stands.
  let lo = Infinity;
  let hi = -Infinity;
  let back = Infinity;
  for (let k = 0; k < n; k++) {
    const f = c.squads[fronts[k]!]!;
    const la = (f.anchor.x - fx) * uz - (f.anchor.z - fz) * ux;
    const half = (f.files * f.type.spacing) / 2;
    lo = Math.min(lo, la - half);
    hi = Math.max(hi, la + half);
    back = Math.min(back, (f.anchor.x - fx) * ux + (f.anchor.z - fz) * uz);
  }
  // The reserves in their order across the line.
  const m = reserves.length;
  for (let a = 1; a < m; a++) {
    const v = reserves[a]!;
    const lv = (c.squads[v]!.anchor.x - fx) * uz - (c.squads[v]!.anchor.z - fz) * ux;
    let b = a - 1;
    while (b >= 0 && (c.squads[reserves[b]!]!.anchor.x - fx) * uz - (c.squads[reserves[b]!]!.anchor.z - fz) * ux > lv) {
      reserves[b + 1] = reserves[b]!;
      b--;
    }
    reserves[b + 1] = v;
  }
  // Spread over the front's width, then pushed apart to their block widths (left to right, then centred back).
  resLat.length = m;
  resWide.length = m;
  let total = 0;
  for (let r = 0; r < m; r++) {
    const sq = c.squads[reserves[r]!]!;
    resWide[r] = sq.files * sq.type.spacing + 1;
    resLat[r] = lo + ((hi - lo) * (r + 0.5)) / m;
    total += resWide[r]! + (r > 0 ? RESERVE_GAP : 0);
  }
  if (total > hi - lo) {
    let at = (lo + hi) / 2 - total / 2;
    for (let r = 0; r < m; r++) {
      resLat[r] = at + resWide[r]! / 2;
      at += resWide[r]! + RESERVE_GAP;
    }
  } else {
    for (let r = 1; r < m; r++) resLat[r] = Math.max(resLat[r]!, resLat[r - 1]! + (resWide[r - 1]! + resWide[r]!) / 2 + RESERVE_GAP);
    for (let r = m - 2; r >= 0; r--) resLat[r] = Math.min(resLat[r]!, resLat[r + 1]! - (resWide[r + 1]! + resWide[r]!) / 2 - RESERVE_GAP);
  }
  const f = Math.atan2(ux, uz);
  const al = back - RESERVE_BACK;
  for (let r = 0; r < m; r++) {
    const sq = c.squads[reserves[r]!]!;
    const x = fx + ux * al + uz * resLat[r]!;
    const z = fz + uz * al - ux * resLat[r]!;
    setStance(sq, 'standGround');
    if (sq.order.kind === 'hold' && Math.hypot(sq.anchor.x - x, sq.anchor.z - z) < RESERVE_SLACK) halt(c.world, c.st, sq);
    else moveTo(c.world, c.st, sq, x, z, f);
  }
}

/**
 * Fight() takes the squads front first (blocks in melee contact, then by the gap
 * to their nearest candidate), so the squads that meet the enemy pick the blocks across from them and
 * the ones behind take what is left, or join a fight as its second squad.
 */
function frontFirst(c: Ctx): void {
  const n = c.squads.length;
  order.length = n;
  orderKey.length = n;
  for (let q = 0; q < n; q++) {
    const sq = c.squads[q]!;
    let key = Infinity;
    if (sq.engaged && hand(roleOf(sq))) key = -1;
    else {
      for (let k = 0; k < cands.length; k++) {
        const d = Math.hypot(cands[k]!.x - sq.anchor.x, cands[k]!.z - sq.anchor.z);
        if (d < key) key = d;
      }
      // A line fight: a squad already on its way to a block keeps its place in the front ahead
      // of a reserve that stands a little nearer (no swapping of front and reserve each think).
      if (lineFight && sq.order.kind === 'attack' && isTarget(sq.order.target)) key -= KEEP_FRONT;
      // A worn squad out of contact picks last (the fresh squads take the open blocks first).
      if (lineFight && isFoot(roleOf(sq)) && isWorn(sq)) key += WORN_LAST;
    }
    orderKey[q] = key;
    let i = q - 1;
    while (i >= 0 && orderKey[order[i]!]! > key) {
      order[i + 1] = order[i]!;
      i--;
    }
    order[i + 1] = q;
  }
}

/**
 * The general and the carts stay behind the fighting squads, on the side away from the enemies they
 * fight (in the aura, out of the melee: the general never charges, TECH 33.x). They stay where they are
 * while the fight is within BEHIND + BEHIND_SLACK and no enemy within BEHIND: its centre jumps from side
 * to side as squads fall, and they do not run after it.
 */
function keepClose(c: Ctx): void {
  let fx = 0;
  let fz = 0;
  let k = 0;
  for (let q = 0; q < c.squads.length; q++) {
    const sq = c.squads[q]!;
    if (sq.order.kind !== 'attack') continue;
    fx += sq.anchor.x;
    fz += sq.anchor.z;
    k++;
  }
  if (k === 0) return;
  fx /= k;
  fz /= k;
  // The enemies the squads were sent at (their centre).
  let ex = 0;
  let ez = 0;
  let w = 0;
  for (let i = 0; i < cands.length; i++) {
    if (sent[i]! === 0) continue;
    ex += cands[i]!.x * sent[i]!;
    ez += cands[i]!.z * sent[i]!;
    w += sent[i]!;
  }
  for (let q = 0; q < c.squads.length; q++) {
    const sq = c.squads[q]!;
    const role = roleOf(sq);
    if (role !== 'general' && role !== 'support') continue;
    // Away from the enemy centre; with no clear side, away along where the squad stands now.
    let dx = w > 0 ? fx - ex / w : 0;
    let dz = w > 0 ? fz - ez / w : 0;
    let d = Math.hypot(dx, dz);
    if (d < 3) {
      dx = sq.anchor.x - fx;
      dz = sq.anchor.z - fz;
      d = Math.hypot(dx, dz);
    }
    if (d < 1e-6) continue;
    dx /= d;
    dz /= d;
    const x = fx + dx * BEHIND;
    const z = fz + dz * BEHIND;
    let safe = Math.hypot(sq.anchor.x - fx, sq.anchor.z - fz) < BEHIND + BEHIND_SLACK;
    for (let i = 0; safe && i < cands.length; i++) safe = Math.hypot(cands[i]!.x - sq.anchor.x, cands[i]!.z - sq.anchor.z) > BEHIND;
    const r = recOf(c.st, sq);
    if (safe || (sq.order.kind === 'move' && r.kind === 'move' && Math.hypot(r.gx - x, r.gz - z) < BEHIND_SLACK)) {
      // The caller's line has another place for it: a wagon went to and fro between the two at every think.
      letBe(sq);
      continue;
    }
    moveTo(c.world, c.st, sq, x, z, Math.atan2(-dx, -dz));
  }
}

/** Enemy structures the owner has seen within 260 m of the army centre. */
function nearStructures(c: Ctx, out: Building[]): void {
  const list = c.world.buildings;
  const r2 = 260 * 260;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (b.state === 'razed' || b.concealed || !isStructure(b) || !hostile(c.world, c.owner, b.owner)) continue;
    const dx = b.x - c.cx;
    const dz = b.z - c.cz;
    if (dx * dx + dz * dz > r2) continue;
    if (!buildingSeenSafe(c.world, c.owner, b)) continue;
    out.push(b);
  }
}

/** The nearest structure within reach of a gun or engine, or null. */
function structureFor(sq: Squad, list: readonly Building[]): Building | null {
  if (sq.type.ranged === null) return null;
  const reach = RANGED[sq.type.ranged].range;
  const pos = sq.gun?.pos ?? sq.anchor;
  let best: Building | null = null;
  let bestD = reach;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    const d = footprintDistance(b, pos.x, pos.z);
    if (d <= reach && sq.order.kind === 'attackBuilding' && sq.order.target === b.id) return b;
    if (d < bestD) {
      bestD = d;
      best = b;
    }
  }
  return best;
}
