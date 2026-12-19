// Play-test round 16b (armybrain): "figure out how to make attacks better and follow more logic so units
// don't just suicide. Sometimes i click attack zone and i feel like they walk to their deaths ... when i
// click for the attack from general command to conquer a city, the units walk towards a city, then they
// get attacked by other units and get suicided."
// A player-style army (a general, 3 sword squads, 2 spear squads, an archer and a gun squad, riders and a
// field gun) under a hands-off order, several seeds each:
//  (a) Attack Area on an equal force in the open; (b) Attack Area on a walled town with towers and a few
//  defenders; (c) Attack Area on a force twice its strength; (d1) Conquer City with a half-strength force
//  that hits the column from the side on the march; (d2) the same force comes out of the town when the army
//  is close; (e) the army starts strung out over 300 m; (f1) Raid and (f2) Capture Objective with a guard
//  force by the goal.
// Per run: who enters the fight when, the share of the fighting squads in the fight within 15 and 20 s of
// first contact, squad-seconds idle under tower fire, losses of both sides, the outcome, whether the
// general and the engines live, and what the army was doing when it was first hit.
// Set ARMYBRAIN_OUT to a file path to write one line per run there; ARMYBRAIN_CASES / ARMYBRAIN_SEEDS pick
// cases and seeds (comma lists).

import { appendFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { PlayerInfo } from '../../src/data/players';
import { planFarmSlots } from '../../src/sim/cities';
import { squadStrength } from '../../src/sim/armies';
import { senseOf, setArmySense, setSenseSkip } from '../../src/sim/armies/caution';
import { armiesOf } from '../../src/sim/armies/state';
import { structureShots, structureWeapon } from '../../src/sim/combat/structureFire';
import { applyFortCommand } from '../../src/sim/forts';
import type { Army, ArmyOrder, City, Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { addBuilding, addCity, flat, rich } from './fortsHelpers';

const OUT = process.env.ARMYBRAIN_OUT;
const TRACE = process.env.ARMYBRAIN_TRACE === '1';
const say = (line: string): void => {
  if (OUT !== undefined && OUT !== '') appendFileSync(OUT, `${line}\n`);
};

const PLAYERS: PlayerInfo[] = [
  { id: 0, name: 'A', nation: 'japan', color: 0x2f6fdb, isHuman: true },
  { id: 1, name: 'B', nation: 'england', color: 0xd63a2f, isHuman: true },
];

/** The player's army: a general, 3 sword squads, 2 spear squads, archers, gunmen, riders and a field gun. */
const ARMY = ['jp_taisho', 'jp_samurai', 'jp_samurai', 'jp_tachi_warrior', 'jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_bushi_archer', 'jp_teppo_ashigaru', 'jp_mounted_samurai', 'jp_kunikuzushi'];
/** An enemy force of about the army's strength (no general, no gun). */
const EQUAL = ['en_man_at_arms', 'en_man_at_arms', 'en_yeoman_guard', 'en_pikeman', 'en_pikeman', 'en_longbowman', 'en_musketeer', 'en_knight'];
/** About half of it. */
const HALF = ['en_man_at_arms', 'en_yeoman_guard', 'en_pikeman', 'en_longbowman'];

export type CaseId = 'a' | 'b' | 'b0' | 'c' | 'd1' | 'd2' | 'e' | 'f1' | 'f2';
const ALL: CaseId[] = ['a', 'b', 'b0', 'c', 'd1', 'd2', 'e', 'f1', 'f2'];

const MAP = 800;
const Z = 400;
/** Where the army starts and the goal of its order. */
const START_X = 250;
const GOAL_X = 560;

const men = (list: readonly Squad[]): number => list.reduce((n, q) => n + q.soldiers.filter((s) => s.alive).length, 0);
const strength = (list: readonly Squad[]): number => list.reduce((n, q) => n + squadStrength(q), 0);
const isEngine = (q: Squad): boolean => q.type.gun !== null;
const isGeneral = (q: Squad): boolean => q.type.special === 'general';

function makeArmy(w: World, player: number, squads: Squad[]): Army {
  w.issue({ kind: 'createArmy', player, squadIds: squads.map((s) => s.id) });
  w.step();
  return w.armies[w.armies.length - 1]!;
}

/** Squads of `types` in a block of rows of 4 round (x, z), facing `f` (east: PI / 2). */
function block(w: World, player: number, types: readonly string[], x: number, z: number, f: number): Squad[] {
  const dir = Math.sin(f) >= 0 ? 1 : -1;
  return types.map((t, i) => w.spawnSquad(player, t, { x: x - dir * Math.floor(i / 4) * 14, z: z + ((i % 4) - 1.5) * 16 }, f));
}

/** A walled town of player 1 at (x, z): a finished tight ring with towers, two bow squads on the west wall and a guard. */
function town(w: World, x: number, z: number, stone: boolean): { city: City; guards: Squad[] } {
  const city = addCity(w, 1, x, z, 0, false);
  addBuilding(w, 'barracks', 1, city.id, x + 18, z - 4);
  addBuilding(w, 'market', 1, city.id, x - 16, z - 6);
  city.farmSlots = planFarmSlots(w, city);
  city.level = 5;
  city.patriotAge = stone ? 4 : 2;
  w.player(1).age = stone ? 4 : 2;
  rich(w, 1);
  applyFortCommand(w, { kind: 'fortify', player: 1, city: city.id, layout: 'tight' });
  applyFortCommand(w, { kind: 'upgradeWalls', player: 1, city: city.id });
  const pieces = w.buildings.filter((b) => b.city === city.id && (b.type === 'wall' || b.type === 'gate' || b.type === 'tower'));
  for (const b of pieces) {
    b.state = 'done';
    b.progress = b.fort!.buildTime;
    b.integrity = b.maxIntegrity;
  }
  w.step();
  w.player(1).age = 4;
  const west = pieces.filter((p) => p.type === 'wall' && p.x < city.x - 10).sort((p, q) => p.z - q.z);
  const bows = [w.spawnSquad(1, 'en_longbowman', { x: x - 15, z: z - 8 }, -Math.PI / 2), w.spawnSquad(1, 'en_longbowman', { x: x - 15, z: z + 8 }, -Math.PI / 2)];
  w.issue({ kind: 'manWall', squadIds: [bows[0]!.id], building: west[Math.floor(west.length / 3)]!.id });
  w.issue({ kind: 'manWall', squadIds: [bows[1]!.id], building: west[Math.floor((2 * west.length) / 3)]!.id });
  const guard = w.spawnSquad(1, 'en_billman', { x: x + 8, z }, -Math.PI / 2);
  guard.stance = 'standGround';
  return { city, guards: [...bows, guard] };
}

interface Setup {
  w: World;
  own: Squad[];
  army: Army;
  order: ArmyOrder;
  /** The enemy field force (the outcome counts these), and every enemy squad. */
  foes: Squad[];
  /** Called every second of the run (scripts the enemy). */
  script: (t: number) => void;
  max: number;
  /** The goal point of the order. */
  gx: number;
  gz: number;
}

function setup(id: CaseId, seed: number): Setup {
  const map = flat(MAP);
  // Raid needs regions: the army's own, and the enemy's round the goal.
  map.regions.push({ id: 0, name: 'West', x: 100, z: Z }, { id: 1, name: 'East', x: GOAL_X, z: Z });
  // The tower standoff and automatic withdrawal are the computer general's
  // decisions. Player armies continue their attacks (armySense.test.ts).
  const automatic = id === 'b' || id === 'b0' || id === 'c';
  const w = new World(map, { players: [{ ...PLAYERS[0]!, isHuman: !automatic }, PLAYERS[1]!], seed });
  addCity(w, 0, 60, Z);
  w.player(0).age = 4;
  w.player(1).age = 4;
  let own: Squad[];
  if (id === 'e') {
    // Strung out over 300 m: riders and the general ahead, the foot in the middle, shooters and the gun behind.
    const at = (t: string): number => (t === 'jp_mounted_samurai' || t === 'jp_taisho' ? 400 : t === 'jp_bushi_archer' || t === 'jp_teppo_ashigaru' || t === 'jp_kunikuzushi' ? 100 : 250);
    const row = new Map<number, number>();
    own = ARMY.map((t) => {
      const x = at(t);
      const k = row.get(x) ?? 0;
      row.set(x, k + 1);
      return w.spawnSquad(0, t, { x, z: Z + (k - 1.5) * 16 }, Math.PI / 2);
    });
  } else own = block(w, 0, id === 'b0' ? ARMY.filter((t) => t !== 'jp_kunikuzushi') : ARMY, START_X, Z, Math.PI / 2);
  let foes: Squad[] = [];
  let order: ArmyOrder = { kind: 'attackRegion', x: GOAL_X, z: Z, r: 38 };
  let script: (t: number) => void = () => undefined;
  let max = 360;
  const hold = (list: Squad[], x: number, z: number): Army => {
    const a = makeArmy(w, 1, list);
    w.issue({ kind: 'armyOrder', player: 1, army: a.id, order: { kind: 'holdArea', x, z, r: 40 } });
    return a;
  };
  const centre = (): { x: number; z: number } => {
    const live = own.filter((q) => !q.destroyed);
    return { x: live.reduce((s, q) => s + q.anchor.x, 0) / Math.max(1, live.length), z: live.reduce((s, q) => s + q.anchor.z, 0) / Math.max(1, live.length) };
  };
  switch (id) {
    case 'a':
    case 'e':
      foes = block(w, 1, EQUAL, GOAL_X, Z, -Math.PI / 2);
      hold(foes, GOAL_X, Z);
      break;
    case 'c':
      foes = [...block(w, 1, EQUAL, GOAL_X, Z - 34, -Math.PI / 2), ...block(w, 1, EQUAL, GOAL_X, Z + 34, -Math.PI / 2)];
      hold(foes, GOAL_X, Z);
      break;
    case 'b':
    case 'b0': {
      // The player has scouted the town: its walls and towers are known (b0: the army has no engine).
      foes = town(w, GOAL_X, Z, true).guards;
      w.vision.reveal(0, GOAL_X, Z, 90, 2);
      for (let k = 0; k < 20; k++) w.step();
      max = 300;
      break;
    }
    case 'd1':
    case 'd2': {
      const t = town(w, GOAL_X + 40, Z, false);
      order = { kind: 'conquer', city: t.city.id };
      // d1: the force waits off the route to the north and falls on the column's side half way. d2: it waits
      // behind the town and comes out when the army is close.
      foes = id === 'd1' ? block(w, 1, HALF, 400, Z - 170, 0) : block(w, 1, HALF, GOAL_X + 40, Z + 75, -Math.PI / 2);
      // Once out, the force keeps after the army: plain squads on an attack-move at its centre, again every
      // 10 s (as an army it would weigh the odds itself and hold back).
      let sentAt = -Infinity;
      script = (now: number) => {
        const c = centre();
        if (sentAt === -Infinity && !(id === 'd1' ? c.x > 340 : Math.hypot(c.x - t.city.x, c.z - t.city.z) < 230)) return;
        const live = foes.filter((q) => !q.destroyed);
        if (now - sentAt < 10 || live.length === 0) return;
        sentAt = now;
        w.issue({ kind: 'attackMove', squadIds: live.map((q) => q.id), target: { x: c.x, z: c.z }, facing: null, frontage: null });
      };
      max = 420;
      break;
    }
    case 'f1': {
      // Workers on a farm at the region's centre, the guard 45 m beyond them.
      const city = addCity(w, 1, GOAL_X + 150, Z, 0, false);
      addBuilding(w, 'farm', 1, city.id, GOAL_X, Z);
      for (let i = 0; i < 3; i++) w.spawnSquad(1, 'en_citizen', { x: GOAL_X - 4 + i * 4, z: Z + 10 }, 0);
      foes = block(w, 1, HALF, GOAL_X + 45, Z, -Math.PI / 2);
      hold(foes, GOAL_X + 45, Z);
      order = { kind: 'raid', region: 1 };
      break;
    }
    case 'f2':
      foes = block(w, 1, HALF, GOAL_X, Z, -Math.PI / 2);
      hold(foes, GOAL_X, Z);
      order = { kind: 'captureObjective', x: GOAL_X, z: Z };
      break;
  }
  const army = makeArmy(w, 0, own);
  return { w, own, army, order, foes, script, max, gx: order.kind === 'conquer' ? GOAL_X + 40 : GOAL_X, gz: Z };
}

export interface BrainRun {
  id: CaseId;
  seed: number;
  /** Own strength over the enemy field force's at the start. */
  ratio: number;
  /** Seconds from the order to first contact (-1: none), and the army's label then. */
  contactAt: number;
  doing: 'march' | 'forming' | 'fighting' | 'other';
  labelAtContact: string;
  /** Seconds after first contact that the first and the last fighting squad entered the fight (-1: never). */
  firstIn: number;
  lastIn: number;
  /** Share of the fighting squads alive at contact that were in the fight within 15 and 20 s of it. */
  in15: number;
  in20: number;
  /** Squad-seconds within reach of an enemy tower, and of those the ones spent doing nothing useful. */
  underTower: number;
  towerIdle: number;
  /** Share of the men lost. */
  ownLoss: number;
  foeLoss: number;
  /** Share of the men lost when the enemy field force was beaten (-1: it was not), and the label 40 s later. */
  lossAtWin: number;
  labelAfterWin: string;
  outcome: 'won' | 'wiped' | 'holds';
  generalDead: boolean;
  enginesDead: number;
  /** The army's label at the end, how far its centre stands from the goal (m), and the run's length (s). */
  label: string;
  fromGoal: number;
  dur: number;
  /** Enemy buildings razed. */
  razed: number;
  /** Per fighting squad: its type and when it entered the fight, in seconds after first contact ('-': never). */
  entered: string;
  /** Every label the army showed, in order. */
  labels: string[];
}

/** One hands-off run of case `id`. */
export function brainRun(id: CaseId, seed: number): BrainRun {
  const s = setup(id, seed);
  const { w, own, foes, army } = s;
  const ownIds = new Set(own.map((q) => q.id));
  const foeIds = new Set(w.squads.filter((q) => q.owner === 1).map((q) => q.id));
  const squadOf = new Map<number, number>();
  for (const q of w.squads) for (const so of q.soldiers) squadOf.set(so.id, q.id);
  const fighters = own.filter((q) => !isGeneral(q) && q.type.role === 'military');
  const men0 = men(own);
  const foe0 = men(foes);
  const ratio = strength(own) / Math.max(1, strength(foes));
  const t0 = w.time;
  w.issue({ kind: 'armyOrder', player: 0, army: army.id, order: s.order });
  const enter = new Map<number, number>();
  const lastAct = new Map<number, number>();
  let contactAt = -1;
  let labelAtContact = '';
  let lastDeath = 0;
  let wonAt = -1;
  let razed = 0;
  let lossAtWin = -1;
  let labelAfterWin = '';
  const brain = (): string => {
    const s = senseOf(armiesOf(w).brains.get(army.id)!);
    return s === null ? '' : `${s.mode}/${s.why} odds ${s.ratio === Infinity ? '-' : s.ratio.toFixed(2)}`;
  };
  // The enemy field force's own projectiles (an arrow from a tower is no contact with it).
  const foeForce = new Set(foes.map((q) => q.id));
  const shotBy = new Map<number, number>();
  let underTower = 0;
  let towerIdle = 0;
  const labels: string[] = [];
  let seq = w.events.lastSeq;
  const mark = (sq: number, t: number): void => {
    lastAct.set(sq, t);
    if (!enter.has(sq)) enter.set(sq, t);
  };
  const contact = (t: number): void => {
    if (contactAt >= 0) return;
    contactAt = t;
    labelAtContact = army.label;
  };
  const shooters = w.buildings.filter((b) => b.owner === 1);
  // Against a town (b) the towers' fire is the contact; against a field force only that force's.
  const towerContact = id === 'b' || id === 'b0';
  let t = 0;
  const ticks = Math.round(s.max * 20);
  for (let k = 0; k < ticks; k++) {
    w.step();
    t = w.time - t0;
    seq = w.events.forEachSince(seq, (e) => {
      if (e.kind === 'swing') {
        const a = squadOf.get(e.attacker);
        const b = squadOf.get(e.target);
        if (a !== undefined && ownIds.has(a) && b !== undefined && foeIds.has(b)) {
          mark(a, t);
          contact(t);
        } else if (a !== undefined && foeIds.has(a) && b !== undefined && ownIds.has(b)) contact(t);
      } else if (e.kind === 'shot') {
        if (ownIds.has(e.squad)) mark(e.squad, t);
        shotBy.set(e.projectile, e.squad);
      } else if (e.kind === 'impact' && e.target >= 0) {
        const by = shotBy.get(e.projectile);
        const hit = squadOf.get(e.target);
        if (by !== undefined && hit !== undefined && ((foeForce.has(by) && ownIds.has(hit)) || (ownIds.has(by) && foeForce.has(hit)))) contact(t);
      } else if (e.kind === 'buildingRazed' && e.owner === 1) {
        razed++;
      } else if ((e.kind === 'death' || e.kind === 'wound') && (ownIds.has(e.squad) || foeIds.has(e.squad))) {
        lastDeath = t;
        if (towerContact) contact(t);
      }
    });
    if (k % 20 !== 19) continue;
    s.script(t);
    if (TRACE && Math.round(t) % 2 === 0) {
      let gap = Infinity;
      for (const q of own) for (const f of foes) if (!q.destroyed && !f.destroyed) gap = Math.min(gap, Math.hypot(q.anchor.x - f.anchor.x, q.anchor.z - f.anchor.z));
      const lv = own.filter((q) => !q.destroyed);
      const mx = lv.reduce((n, q) => n + q.anchor.x, 0) / Math.max(1, lv.length);
      say(`  t ${Math.round(t)} "${army.label}" [${brain()}] men ${men(own)} v ${men(foes)} gap ${Math.round(gap)} engaged ${own.filter((q) => q.engaged).length} cx ${Math.round(mx)} orders ${own.map((q) => (q.destroyed ? 'x' : q.order.kind[0]! + (q.engaged ? '!' : ''))).join('')}`);
    }
    if (labels[labels.length - 1] !== army.label) labels.push(army.label);
    for (const q of own) {
      if (q.destroyed) continue;
      if (q.engaged) mark(q.id, t);
      let reached = false;
      for (const b of shooters) {
        if (b.state !== 'done' || b.owner !== 1 || structureShots(w, b) <= 0) continue;
        if (Math.hypot(b.x - q.anchor.x, b.z - q.anchor.z) <= structureWeapon(b).range + 3) reached = true;
      }
      if (!reached) continue;
      underTower++;
      if (t - (lastAct.get(q.id) ?? -Infinity) > 4 && q.order.kind !== 'attackBuilding') towerIdle++;
    }
    const ownLeft = men(own);
    const foeLeft = men(foes);
    if (wonAt < 0 && foeLeft <= foe0 * 0.1) {
      wonAt = t;
      lossAtWin = 1 - ownLeft / men0;
    }
    if (wonAt >= 0 && labelAfterWin === '' && t - wonAt >= 40) {
      labelAfterWin = army.label;
      // A conquest goes on to its siege: that is another test (scenarioSiege16).
      if (s.order.kind === 'conquer') break;
    }
    if (foeLeft <= foe0 * 0.1 || ownLeft <= men0 * 0.15) {
      // Half a minute more, to see whether the order goes on.
      if ((t - lastDeath > 30 && s.order.kind !== 'conquer') || ownLeft === 0) break;
    }
    // Quiet for a minute after the fight began: it is settled (a hold, a fall-back).
    if (contactAt >= 0 && t - Math.max(lastDeath, contactAt) > 60) break;
  }
  const alive = fighters.filter((q) => {
    const e = enter.get(q.id);
    return !q.destroyed || e !== undefined;
  });
  const ins = alive.map((q) => enter.get(q.id)).filter((x): x is number => x !== undefined && contactAt >= 0);
  const within = (d: number): number => (alive.length > 0 ? ins.filter((x) => x <= contactAt + d).length / alive.length : 0);
  const ownLeft = men(own);
  const foeLeft = men(foes);
  const live = own.filter((q) => !q.destroyed);
  const cx = live.reduce((n, q) => n + q.anchor.x, 0) / Math.max(1, live.length);
  const cz = live.reduce((n, q) => n + q.anchor.z, 0) / Math.max(1, live.length);
  const doing = /^(Marching|Gathering|Planning|Searching|Scouting|Raiding|Attack Area|Conquer City|Raid|Capture Objective)/.test(labelAtContact)
    ? 'march'
    : /^(Forming|Advancing in line|Re-forming)/.test(labelAtContact)
      ? 'forming'
      : /(Fight|Attack|Clear|Storm|Defend)/.test(labelAtContact)
        ? 'fighting'
        : 'other';
  return {
    id,
    seed,
    ratio,
    contactAt,
    doing,
    labelAtContact,
    firstIn: ins.length > 0 ? Math.min(...ins) - contactAt : -1,
    lastIn: ins.length > 0 ? Math.max(...ins) - contactAt : -1,
    in15: within(15),
    in20: within(20),
    underTower,
    towerIdle,
    ownLoss: 1 - ownLeft / men0,
    foeLoss: 1 - foeLeft / Math.max(1, foe0),
    lossAtWin,
    labelAfterWin,
    outcome: foeLeft <= foe0 * 0.1 ? 'won' : ownLeft <= men0 * 0.15 ? 'wiped' : 'holds',
    generalDead: own.some((q) => isGeneral(q) && q.destroyed),
    enginesDead: own.filter((q) => isEngine(q) && q.destroyed).length,
    label: army.label,
    fromGoal: live.length > 0 ? Math.hypot(cx - s.gx, cz - s.gz) : -1,
    dur: t,
    razed,
    entered: fighters.map((q) => `${q.type.id.replace('jp_', '')} ${enter.has(q.id) && contactAt >= 0 ? Math.round(enter.get(q.id)! - contactAt) : '-'}`).join(', '),
    labels,
  };
}

const pct = (x: number): string => `${Math.round(x * 100)}%`;
const r0 = (x: number): number => Math.round(x);

function line(r: BrainRun): string {
  return `${r.id} seed ${r.seed}: ratio ${r.ratio.toFixed(2)} contact ${r0(r.contactAt)} s (${r.doing}: "${r.labelAtContact}") in ${r0(r.firstIn)}..${r0(r.lastIn)} s, in15 ${pct(r.in15)} in20 ${pct(r.in20)}, tower ${r.towerIdle}/${r.underTower}${r.razed > 0 ? ` razed ${r.razed}` : ''}, loss ${pct(r.ownLoss)} v ${pct(r.foeLoss)}${r.lossAtWin >= 0 ? ` (${pct(r.lossAtWin)} at the win, then "${r.labelAfterWin}")` : ''}, ${r.outcome}, general ${r.generalDead ? 'dead' : 'ok'}, engines dead ${r.enginesDead}, end "${r.label}" ${r0(r.fromGoal)} m from goal, ${r0(r.dur)} s`;
}

const CASES = (process.env.ARMYBRAIN_CASES ?? '').split(',').filter((x): x is CaseId => (ALL as string[]).includes(x));
const SEEDS = (process.env.ARMYBRAIN_SEEDS ?? '').split(',').map(Number).filter((n) => Number.isFinite(n) && n > 0);
const seeds = SEEDS.length > 0 ? SEEDS : [11, 12, 13];
const wanted = (id: CaseId): boolean => CASES.length === 0 || CASES.includes(id);

function runs(id: CaseId): BrainRun[] {
  const out: BrainRun[] = [];
  for (const seed of seeds) {
    const r = brainRun(id, seed);
    say(line(r));
    if (process.env.ARMYBRAIN_LABELS === '1') say(`   ${r.labels.join(' | ')}
   entered: ${r.entered}`);
    out.push(r);
  }
  return out;
}

const mean = (list: readonly number[]): number => list.reduce((s, x) => s + x, 0) / Math.max(1, list.length);

// ARMYBRAIN_SENSE=0 measures the same runs with the army sense switched off (the "before" numbers).
setArmySense(process.env.ARMYBRAIN_SENSE !== '0');
setSenseSkip(Number(process.env.ARMYBRAIN_SKIP ?? '0') || 0);

// The checks hold with the army sense on (the default). With it off (ARMYBRAIN_SENSE=0, the "before" numbers
// in docs/feedback16-notes.md "armybrain") the runs are only measured.
const ON = process.env.ARMYBRAIN_SENSE !== '0';
const LONG = 240_000;

describe('scenario army brain (play-test round 16b)', () => {
  it.runIf(wanted('a'))(
    '(a) Attack Area on an equal force in the open: the army goes in together',
    () => {
      const rs = runs('a');
      if (!ON) return;
      // An even fight stays an even fight (it is fought out); the army arrives as one.
      expect(mean(rs.map((r) => r.in20))).toBeGreaterThanOrEqual(0.75);
      for (const r of rs) expect(r.contactAt).toBeGreaterThan(0);
    },
    LONG,
  );

  it.runIf(wanted('b'))(
    '(b) Attack Area on a walled town with towers: the army does not stand under their fire and die',
    () => {
      const rs = runs('b');
      if (!ON) return;
      for (const r of rs) {
        // Before: 95 percent of the army dead under the towers, 170 to 270 squad-seconds idle under their fire.
        expect(r.ownLoss).toBeLessThan(0.35);
        expect(r.towerIdle).toBeLessThanOrEqual(30);
        expect(r.generalDead).toBe(false);
        expect(r.labels.some((l) => /towers/.test(l))).toBe(true);
      }
    },
    LONG,
  );

  it.runIf(wanted('b0'))(
    '(b0) the same with no engine: it holds out of reach and says why',
    () => {
      const rs = runs('b0');
      if (!ON) return;
      for (const r of rs) {
        expect(r.ownLoss).toBeLessThan(0.1);
        expect(r.underTower).toBeLessThanOrEqual(10);
        expect(r.label).toBe('Area is covered by towers: use Conquer City or bring siege engines');
      }
    },
    LONG,
  );

  it.runIf(wanted('c'))(
    '(c) Attack Area on a force twice as strong: the army breaks off instead of dying',
    () => {
      const rs = runs('c');
      if (!ON) return;
      for (const r of rs) {
        // Before: wiped out in every run, the general and the gun with it.
        expect(r.ownLoss).toBeLessThan(0.35);
        expect(r.outcome).not.toBe('wiped');
        expect(r.generalDead).toBe(false);
        expect(r.label).toMatch(/^(Fell back|Falling back|Enemy too strong|Fighting at the rally point)/);
      }
    },
    LONG,
  );

  it.runIf(wanted('d1'))(
    '(d1) Conquer City, hit from the side on the march by half its strength: it turns, wins and goes on',
    () => {
      const rs = runs('d1');
      if (!ON) return;
      for (const r of rs) {
        expect(r.outcome).toBe('won');
        expect(r.lossAtWin).toBeLessThan(0.3);
        // Before: the gun, left behind the column with no guard, died in 5 runs of 6.
        expect(r.enginesDead).toBe(0);
        expect(r.generalDead).toBe(false);
        // Then the order goes on (the siege's own labels).
        expect(r.labelAfterWin).not.toMatch(/^(Fell back|Falling back|Fighting on the way)/);
      }
    },
    LONG,
  );

  it.runIf(wanted('d2'))(
    '(d2) Conquer City, the defenders come out when the army is close: it wins and goes on',
    () => {
      const rs = runs('d2');
      if (!ON) return;
      for (const r of rs) {
        expect(r.outcome).toBe('won');
        expect(r.lossAtWin).toBeLessThan(0.3);
        expect(r.generalDead).toBe(false);
      }
    },
    LONG,
  );

  it.runIf(wanted('e'))(
    '(e) an army strung out over 300 m gathers before it goes in',
    () => {
      const rs = runs('e');
      if (!ON) return;
      // The riders ride round the wings (about 15 to 18 s) and the gun is slow: the rest is in within 15 s.
      expect(mean(rs.map((r) => r.in15))).toBeGreaterThanOrEqual(0.7);
      expect(mean(rs.map((r) => r.in20))).toBeGreaterThanOrEqual(0.75);
      for (const r of rs) expect(r.labels).toContain('Gathering the army');
    },
    LONG,
  );

  it.runIf(wanted('f1'))(
    '(f1) Raid with a guard force by the farms',
    () => {
      const rs = runs('f1');
      if (!ON) return;
      for (const r of rs) {
        expect(r.ownLoss).toBeLessThan(0.4);
        expect(r.generalDead).toBe(false);
      }
    },
    LONG,
  );

  it.runIf(wanted('f2'))(
    '(f2) Capture Objective with a guard force on the point',
    () => {
      const rs = runs('f2');
      say(`mean own loss f2 ${pct(mean(rs.map((r) => r.ownLoss)))}`);
      if (!ON) return;
      for (const r of rs) {
        expect(r.outcome).toBe('won');
        expect(r.ownLoss).toBeLessThan(0.3);
      }
    },
    LONG,
  );
});
