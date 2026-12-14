// Play-test round 16b, guns (docs/feedback16-notes.md "guns"): "i also feel that gunmen in gunpowder
// age are too weak". Headless fights that measure what a gun squad of the Gunpowder age is worth for its
// price, with bows of the same age on the same measures: an equal cost shoot-out in the open and at
// bows behind pavises, melee foot and cavalry charging a gun line (alone and behind own pikes), a pike
// and shot line against an all-melee force and against a pike and bow line, and fire from and at a wall.
// Per case: win rate, men lost, shots, hits, damage a shot, damage a minute per 100 resources, the share
// of the fight the shooters spent walking, and the men firing per volley.
// Set SCENARIO_OUT to a file path to write the tables there; GUNS_SEEDS for more seeds per case.

import { appendFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { WALL_MEN } from '../../src/data/armies';
import { FIELDWORKS } from '../../src/data/fieldworks';
import type { PlayerInfo } from '../../src/data/players';
import { getUnitType } from '../../src/data/units';
import { RANGED, type RangedWeaponId } from '../../src/data/weapons';
import { planFarmSlots } from '../../src/sim/cities';
import { poolHp } from '../../src/sim/combat/health';
import { towerSuppression, volleyAt } from '../../src/sim/combat/siegeCover';
import { onWall } from '../../src/sim/combat/wallMen';
import { blockWork } from '../../src/sim/fieldworks/footprint';
import { applyFortCommand } from '../../src/sim/forts';
import type { Army, Building, Fieldwork, Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { addBuilding, addCity, flat, makeWorld, rich } from './fortsHelpers';
import { flatMap } from './helpers';

const OUT = process.env.SCENARIO_OUT;
const say = (line: string): void => {
  if (OUT !== undefined && OUT !== '') appendFileSync(OUT, `${line}\n`);
};
/** Seeds per case: the default keeps the suite short; GUNS_SEEDS=12 gave the tables in the notes. */
const SEEDS = Math.max(1, Number(process.env.GUNS_SEEDS ?? '') || 3);
/** True when the run is a measurement (more seeds asked for, or a file to write to): the reported-only cases run too. */
const MEASURING = (process.env.GUNS_SEEDS ?? '') !== '' || (OUT !== undefined && OUT !== '');
/** Each test may run this long (ms): the cases are many whole battles. */
const LONG = 900_000;
const seeds = (base: number, n = SEEDS): number[] => Array.from({ length: n }, (_, i) => base + i);

// Both sides are the player's: no AI pulls squads about.
const HUMANS: PlayerInfo[] = [
  { id: 0, name: 'A', nation: 'england', color: 0x2f6fdb, isHuman: true },
  { id: 1, name: 'B', nation: 'japan', color: 0xd63a2f, isHuman: true },
];

const GUNS = ['jp_teppo_ashigaru', 'eg_tufekci', 'en_musketeer', 'ro_handgunner'] as const;
/** Each nation's bow of the Gunpowder age (the newest of its archer line). */
const BOW_OF: Record<string, string> = {
  jp_teppo_ashigaru: 'jp_bushi_archer',
  eg_tufekci: 'eg_fatimid_archer',
  en_musketeer: 'en_tudor_longbow',
  ro_handgunner: 'ro_toxotes',
};

const priceOf = (typeId: string): number => {
  const c = getUnitType(typeId).cost as Record<string, number>;
  let v = 0;
  for (const k in c) v += c[k]!;
  return v;
};
const alive = (sq: Squad): number => sq.soldiers.filter((s) => s.alive).length;
const valueLeft = (list: Squad[]): number => list.reduce((n, sq) => n + (alive(sq) * priceOf(sq.type.id)) / sq.type.squadSize, 0);
const costOf = (list: Squad[]): number => list.reduce((n, sq) => n + priceOf(sq.type.id), 0);

/** What one side did in one fight. */
interface Side {
  cost: number;
  men: number;
  lost: number;
  left: number;
  shots: number;
  hits: number;
  /** HP its missiles took off the other side, and HP it took off by blows and charges. */
  shotDmg: number;
  handDmg: number;
  volleys: number;
  /** Squad seconds of its shooters from the first shot or blow on, and those spent on a path (walking, stepping aside). */
  time: number;
  walk: number;
  /** Man seconds of its shooters over the same time. */
  manTime: number;
}

interface Fight {
  a: Side;
  b: Side;
  /** 1: A won, -1: B won, 0: neither. */
  win: number;
  /** Seconds from the first shot or blow to the end. */
  dur: number;
}

const LANDED = new Set(['kill', 'wound', 'shield', 'armor']);

/**
 * Run squads `A` against `B` for up to `seconds` and measure both sides. It ends when one side is dead.
 * A side wins when the other is dead, or at the end when it has twice the value left.
 */
function fight(w: World, A: Squad[], B: Squad[], seconds: number, each?: (t: number) => void): Fight {
  const mk = (list: Squad[]): Side => ({ cost: costOf(list), men: list.reduce((n, s) => n + alive(s), 0), lost: 0, left: 0, shots: 0, hits: 0, shotDmg: 0, handDmg: 0, volleys: 0, time: 0, walk: 0, manTime: 0 });
  const sides = [mk(A), mk(B)];
  const sideOf = new Map<number, number>();
  for (const s of A) sideOf.set(s.id, 0);
  for (const s of B) sideOf.set(s.id, 1);
  const all = [...A, ...B];
  const projSide = new Map<number, number>();
  const projDmg = new Map<number, number>();
  const lastShot = new Map<number, number>();
  const prev = new Map<number, number>();
  const byShot = new Map<number, number>();
  const byHand = new Map<number, number>();
  let seq = w.events.lastSeq;
  let t0 = -1;
  const dt = 0.05;
  const ticks = Math.round(seconds / dt);
  for (let t = 0; t < ticks; t++) {
    for (const s of all) prev.set(s.id, poolHp(s));
    byShot.clear();
    byHand.clear();
    each?.(w.time);
    w.step();
    seq = w.events.forEachSince(seq, (e) => {
      if (e.kind === 'shot') {
        const side = sideOf.get(e.squad);
        if (side === undefined) return;
        if (t0 < 0) t0 = w.time;
        sides[side]!.shots++;
        projSide.set(e.projectile, side);
        projDmg.set(e.projectile, RANGED[e.weapon as RangedWeaponId]?.damage ?? 50);
        if (w.time - (lastShot.get(e.squad) ?? -9) >= 1) sides[side]!.volleys++;
        lastShot.set(e.squad, w.time);
      } else if (e.kind === 'impact') {
        const side = projSide.get(e.projectile);
        if (side === undefined || e.target < 0 || e.result === 'miss') return;
        const v = w.squadOfSoldier(e.target);
        if (v === undefined || sideOf.get(v.id) === side) return;
        sides[side]!.hits++;
        byShot.set(v.id, (byShot.get(v.id) ?? 0) + (projDmg.get(e.projectile) ?? 50));
      } else if (e.kind === 'swing') {
        if (t0 < 0) t0 = w.time;
        if (!LANDED.has(e.result)) return;
        const v = w.squadOfSoldier(e.target);
        if (v !== undefined) byHand.set(v.id, (byHand.get(v.id) ?? 0) + 22);
      }
    });
    for (const s of all) {
      const drop = prev.get(s.id)! - poolHp(s);
      if (drop <= 0) continue;
      const by = sides[1 - sideOf.get(s.id)!]!;
      const r = byShot.get(s.id) ?? 0;
      const h = byHand.get(s.id) ?? 0;
      const share = r + h > 0 ? r / (r + h) : 0;
      by.shotDmg += drop * share;
      by.handDmg += drop * (1 - share);
    }
    if (t0 >= 0) {
      for (const s of all) {
        if (s.destroyed || s.type.ranged === null) continue;
        const side = sides[sideOf.get(s.id)!]!;
        side.time += dt;
        if (s.path.length > 0) side.walk += dt;
        side.manTime += alive(s) * dt;
      }
    }
    if (A.every((s) => s.destroyed) || B.every((s) => s.destroyed)) break;
  }
  const lists = [A, B];
  for (let k = 0; k < 2; k++) {
    sides[k]!.left = valueLeft(lists[k]!);
    sides[k]!.lost = sides[k]!.men - lists[k]!.reduce((n, s) => n + alive(s), 0);
  }
  const [a, b] = sides as [Side, Side];
  const aDead = A.every((s) => s.destroyed);
  const bDead = B.every((s) => s.destroyed);
  const win = bDead && !aDead ? 1 : aDead && !bDead ? -1 : a.left > b.left * 2 ? 1 : b.left > a.left * 2 ? -1 : 0;
  return { a, b, win, dur: t0 < 0 ? 0 : w.time - t0 };
}

const r1 = (n: number): string => (Math.round(n * 10) / 10).toString();
const pct = (n: number): string => `${Math.round(n * 100)}%`;

/** The mean row of side `k` (0: A, 1: B) over `fights`, as table cells. */
function cells(fights: Fight[], k: number): string {
  const n = fights.length;
  let men = 0;
  let lost = 0;
  let shots = 0;
  let hits = 0;
  let dmg = 0;
  let per100 = 0;
  let walk = 0;
  let time = 0;
  let volleys = 0;
  let manTime = 0;
  for (const f of fights) {
    const s = k === 0 ? f.a : f.b;
    men += s.men;
    lost += s.lost;
    shots += s.shots;
    hits += s.hits;
    dmg += s.shotDmg;
    per100 += f.dur > 0 ? s.shotDmg / (f.dur / 60) / (s.cost / 100) : 0;
    walk += s.walk;
    time += s.time;
    volleys += s.volleys;
    manTime += s.manTime;
  }
  const hitShare = shots > 0 ? hits / shots : 0;
  return `${r1(lost / n)}/${r1(men / n)} | ${r1(shots / n)} | ${pct(hitShare)} | ${r1(shots > 0 ? dmg / shots : 0)} | ${Math.round(per100 / n)} | ${pct(time > 0 ? walk / time : 0)} | ${r1(volleys > 0 ? shots / volleys : 0)} | ${r1(manTime > 0 ? shots / (manTime / 60) : 0)}`;
}

const HEAD = '| Case | Side | Wins | Men lost | Shots | Hit | Dmg/shot | Dmg/min/100 | Walking | Men/volley | Shots/man/min |';
const RULE = '|---|---|---|---|---|---|---|---|---|---|---|';
let headed = '';
/** Write one case: a row for side A and one for side B. Returns A's win share (draws count half). */
function report(table: string, name: string, aName: string, bName: string, fights: Fight[]): number {
  const n = fights.length;
  const aw = fights.filter((f) => f.win > 0).length;
  const bw = fights.filter((f) => f.win < 0).length;
  if (headed !== table) {
    headed = table;
    say(`\n${table}\n\n${HEAD}\n${RULE}`);
  }
  say(`| ${name} | ${aName} | ${aw}/${n} | ${cells(fights, 0)} |`);
  say(`| | ${bName} | ${bw}/${n} | ${cells(fights, 1)} |`);
  return (aw + (n - aw - bw) * 0.5) / n;
}

const short = (id: string): string => getUnitType(id).name;

function world(seed: number, size = 400): World {
  return new World(flatMap(size), { players: HUMANS, seed });
}

/** `n` squads of `type` for `owner` in a row centred on (x, z), `step` m apart, facing `facing`. */
function row(w: World, owner: number, type: string, n: number, x: number, z: number, facing: number, step = 18): Squad[] {
  const out: Squad[] = [];
  const c = Math.cos(facing);
  const s = Math.sin(facing);
  for (let i = 0; i < n; i++) {
    const off = (i - (n - 1) / 2) * step;
    out.push(w.spawnSquad(owner, type, { x: x + off * c, z: z - off * s }, facing));
  }
  return out;
}

/** Each squad of `from` gets an attack order on a squad of `to`, spread over them. */
function attackAcross(w: World, from: Squad[], to: Squad[]): void {
  for (let i = 0; i < from.length; i++) w.issue({ kind: 'attack', squadIds: [from[i]!.id], target: to[Math.floor((i * to.length) / from.length)]!.id });
}

/** Squads of `list` with no attack order take the nearest living foe, as a player (or the brain) would. */
function reorder(w: World, list: Squad[], foes: Squad[]): void {
  for (const s of list) {
    if (s.destroyed || s.order.kind === 'attack') continue;
    let best: Squad | null = null;
    let bd = Infinity;
    for (const f of foes) {
      if (f.destroyed) continue;
      const d = Math.hypot(f.anchor.x - s.anchor.x, f.anchor.z - s.anchor.z);
      if (d < bd) {
        bd = d;
        best = f;
      }
    }
    if (best !== null) w.issue({ kind: 'attack', squadIds: [s.id], target: best.id });
  }
}

function addWork(w: World, kind: 'pavise', owner: number, x: number, z: number, rot: number): Fieldwork {
  const def = FIELDWORKS[kind];
  const f: Fieldwork = { id: w.newFieldworkId(), kind, owner, x, z, rot, w: def.w, d: def.d, state: 'done', progress: def.buildTime, integrity: def.integrity, maxIntegrity: def.integrity };
  w.addFieldwork(f);
  blockWork(w, f);
  return f;
}

// ---- The cases ----

/** `na` squads of `a` against `nb` of `b`, `gap` m apart, both sent at each other. `pavise`: B stands behind pavises. */
function shootOut(seed: number, a: string, na: number, b: string, nb: number, gap: number, pavise: boolean): Fight {
  const w = world(seed);
  const A = row(w, 0, a, na, 200, 150, 0);
  const B = row(w, 1, b, nb, 200, 150 + gap, Math.PI);
  if (pavise) {
    for (const s of B) for (const dx of [-3, 0, 3]) addWork(w, 'pavise', 1, s.anchor.x + dx, s.anchor.z - 2.4, Math.PI);
    w.issue({ kind: 'setStance', squadIds: B.map((s) => s.id), stance: 'standGround' });
  } else attackAcross(w, B, A);
  attackAcross(w, A, B);
  let next = 0;
  return fight(w, A, B, 200, (t) => {
    if (t < next) return;
    next = t + 1;
    reorder(w, A, B);
    if (!pavise) reorder(w, B, A);
  });
}

interface ChargeOpts {
  /** Shooters (side A): type and count. They stand in their default stance with no order. */
  shooter: string;
  ns: number;
  /** Own pikes 9 m in front of the shooters: type, count and stance (default: the squads' own default, aggressive). */
  pike?: string;
  np?: number;
  pikeStance?: 'standGround' | 'aggressive';
  /** The chargers (side B). */
  foe: string;
  nf: number;
  dist: number;
  /** The chargers come from the shooters' right side instead of their front. */
  flank?: boolean;
}

/** A line of shooters standing; `nf` squads of `foe` attack it from `dist` m. */
function charge(seed: number, o: ChargeOpts): Fight {
  const w = world(seed);
  const S = row(w, 0, o.shooter, o.ns, 200, 150, 0);
  const P = o.pike !== undefined ? row(w, 0, o.pike, o.np ?? 1, 200, 159, 0, 16) : [];
  if (P.length > 0 && o.pikeStance === 'standGround') w.issue({ kind: 'setStance', squadIds: P.map((s) => s.id), stance: 'standGround' });
  const F = o.flank === true ? row(w, 1, o.foe, o.nf, 200 + o.dist, 150, -Math.PI / 2) : row(w, 1, o.foe, o.nf, 200, 150 + o.dist, Math.PI);
  const A = [...S, ...P];
  attackAcross(w, F, S);
  let next = 0;
  return fight(w, A, F, 40 + o.dist / 2 + 150, (t) => {
    if (t < next) return;
    next = t + 1;
    // The chargers go for the shooters while one lives, then for what is left.
    reorder(w, F, S.some((s) => !s.destroyed) ? S : A);
  });
}

/**
 * Two lines meet, both by hand orders: each side a front row and a back row 9 m behind it, `gap` m between
 * the front rows. Every squad goes for the nearest living enemy squad (a new order each second, as a
 * player or the brain would give).
 */
function lines(seed: number, aFront: [string, number], aBack: [string, number], bFront: [string, number][], bBack: [string, number] | null, gap: number): Fight {
  const w = world(seed);
  const A = [...row(w, 0, aFront[0], aFront[1], 200, 150, 0, 16), ...row(w, 0, aBack[0], aBack[1], 200, 141, 0, 16)];
  const B: Squad[] = [];
  const nFront = bFront.reduce((n, f) => n + f[1], 0);
  let k = 0;
  for (const [type, n] of bFront) {
    for (let i = 0; i < n; i++, k++) B.push(w.spawnSquad(1, type, { x: 200 - (k - (nFront - 1) / 2) * 16, z: 150 + gap }, Math.PI));
  }
  if (bBack !== null) B.push(...row(w, 1, bBack[0], bBack[1], 200, 159 + gap, Math.PI, 16));
  let next = 0;
  return fight(w, A, B, 300, (t) => {
    if (t < next) return;
    next = t + 1;
    reorder(w, A, B);
    reorder(w, B, A);
  });
}

function makeArmy(w: World, player: number, squads: Squad[]): Army {
  w.issue({ kind: 'createArmy', player, squadIds: squads.map((s) => s.id) });
  w.step();
  return w.armies[w.armies.length - 1]!;
}

/** Two armies on Attack Area at each other's start, 130 m apart: melee in front, shooters behind, as trained. */
function armies(seed: number, aFront: [string, number], aBack: [string, number], bFront: [string, number][], bBack: [string, number] | null): Fight {
  const w = world(seed, 480);
  const A = [...row(w, 0, aFront[0], aFront[1], 175, 240, Math.PI / 2), ...row(w, 0, aBack[0], aBack[1], 163, 240, Math.PI / 2)];
  const B: Squad[] = [];
  let k = 0;
  const nFront = bFront.reduce((n, f) => n + f[1], 0);
  for (const [type, n] of bFront) {
    for (let i = 0; i < n; i++, k++) B.push(w.spawnSquad(1, type, { x: 305, z: 240 + (k - (nFront - 1) / 2) * 18 }, -Math.PI / 2));
  }
  if (bBack !== null) B.push(...row(w, 1, bBack[0], bBack[1], 317, 240, -Math.PI / 2));
  const a = makeArmy(w, 0, A);
  const b = makeArmy(w, 1, B);
  w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'attackRegion', x: 311, z: 240, r: 40 } });
  w.issue({ kind: 'armyOrder', player: 1, army: b.id, order: { kind: 'attackRegion', x: 169, z: 240, r: 40 } });
  return fight(w, A, B, 300);
}

// ---- Walls ----

interface Walled {
  world: World;
  hall: Building;
  walls: Building[];
  towers: Building[];
}

/** Player 0's city at (200, 220) inside a finished Tight ring; its towers and Town Hall do not shoot unless `towers`. */
function walled(seed: number, towers = false): Walled {
  const w = makeWorld(flat(400), seed);
  w.vision.revealAll = true;
  const city = addCity(w, 0, 200, 220, 0, false);
  addBuilding(w, 'barracks', 0, city.id, 218, 216);
  addBuilding(w, 'market', 0, city.id, 184, 214);
  addBuilding(w, 'library', 0, city.id, 202, 200);
  city.farmSlots = planFarmSlots(w, city);
  rich(w, 0);
  w.player(0).age = 4;
  applyFortCommand(w, { kind: 'fortify', player: 0, city: city.id, layout: 'tight' });
  const pieces = w.buildings.filter((b) => b.city === city.id && (b.type === 'wall' || b.type === 'gate' || b.type === 'tower'));
  for (const b of pieces) {
    b.state = b.type === 'tower' && !towers ? 'site' : 'done';
    b.integrity = b.maxIntegrity;
  }
  const hall = w.getBuilding(city.townHall)!;
  hall.state = 'site';
  for (let i = 0; i < 4; i++) w.step();
  const walls = pieces.filter((b) => b.type === 'wall').sort((a, b) => b.w - a.w || a.id - b.id);
  return { world: w, hall, walls, towers: pieces.filter((b) => b.type === 'tower') };
}

function outward(s: Walled, b: Building): { x: number; z: number } {
  const dx = b.x - s.hall.x;
  const dz = b.z - s.hall.z;
  const l = Math.hypot(dx, dz);
  return { x: dx / l, z: dz / l };
}

/** A shooter squad of player 0 ordered onto wall piece `b` and up on it. */
function post(s: Walled, b: Building, type: string, stance: 'holdFire' | 'aggressive'): Squad {
  const o = outward(s, b);
  const q = { x: 0, z: 0 };
  s.world.map.nav.nearestWalkableInto(b.x - o.x * (b.d * 0.5 + 6), b.z - o.z * (b.d * 0.5 + 6), 10, q);
  const sq = s.world.spawnSquad(0, type, q, Math.atan2(o.x, o.z));
  s.world.issue({ kind: 'setStance', squadIds: [sq.id], stance: 'holdFire' });
  s.world.issue({ kind: 'manWall', squadIds: [sq.id], building: b.id });
  for (let t = 0; t < 800 && !onWall(sq); t++) s.world.step();
  if (stance !== 'holdFire') s.world.issue({ kind: 'setStance', squadIds: [sq.id], stance });
  return sq;
}

/** `type` on a wall shoots a Samurai squad that stands `dist` m outside for `seconds`: the fight's numbers (A the wall men). */
function fromWall(seed: number, type: string, dist: number, seconds: number): Fight {
  const s = walled(seed);
  const b = s.walls[0]!;
  const o = outward(s, b);
  const tgt = s.world.spawnSquad(1, 'jp_samurai', { x: b.x + o.x * dist, z: b.z + o.z * dist }, Math.atan2(-o.x, -o.z));
  s.world.issue({ kind: 'setStance', squadIds: [tgt.id], stance: 'holdFire' });
  const sq = post(s, b, type, 'aggressive');
  return fight(s.world, [sq], [tgt], seconds);
}

/** `type` outside shoots bowmen who stand on the wall holding their fire, for `seconds` (A the attackers). */
function atWall(seed: number, type: string, seconds: number): Fight {
  const s = walled(seed);
  const b = s.walls[0]!;
  const o = outward(s, b);
  const up = post(s, b, 'jp_bushi_archer', 'holdFire');
  const sq = s.world.spawnSquad(1, type, { x: b.x + o.x * 60, z: b.z + o.z * 60 }, Math.atan2(-o.x, -o.z));
  s.world.issue({ kind: 'attack', squadIds: [sq.id], target: up.id });
  return fight(s.world, [sq], [up], seconds);
}

/**
 * `type` outside is told to volley at a tower (the Conquer City brain's word) for 20 s, 30 m from it: the
 * tower's mean suppression over that time, and the squad's shots. (The tower shoots back all the while.)
 */
function atTower(seed: number, type: string): { sup: number; shots: number } {
  const s = walled(seed, true);
  const tw = s.towers[0]!;
  const o = outward(s, tw);
  const w = s.world;
  const sq = w.spawnSquad(1, type, { x: tw.x + o.x * (30 + tw.w * 0.5), z: tw.z + o.z * (30 + tw.w * 0.5) }, Math.atan2(-o.x, -o.z));
  w.issue({ kind: 'setStance', squadIds: [sq.id], stance: 'standGround' });
  let seq = w.events.lastSeq;
  let shots = 0;
  let sup = 0;
  const ticks = 400;
  for (let t = 0; t < ticks; t++) {
    if (t % 20 === 0 && !sq.destroyed) volleyAt(w, sq, tw);
    w.step();
    seq = w.events.forEachSince(seq, (e) => {
      if (e.kind === 'shot' && e.squad === sq.id) shots++;
    });
    sup += towerSuppression(w, tw) / ticks;
  }
  return { sup, shots };
}

// ---- The tests ----

const results = new Map<string, number>();
const note = (key: string, v: number): void => {
  results.set(key, v);
};
const mean = (keys: string[]): number => keys.reduce((n, k) => n + (results.get(k) ?? 0), 0) / keys.length;

describe('scenario guns (play-test round 16b)', () => {
  it('(1) equal cost shoot-out: 5 gun squads against 6 bow squads (600 each), in the open and at bows behind pavises', () => {
    for (const pav of [false, true]) {
      for (const g of GUNS) {
        const b = BOW_OF[g]!;
        expect(priceOf(g) * 5).toBe(priceOf(b) * 6);
        const fights = seeds(1100).map((seed) => shootOut(seed, g, 5, b, 6, 60, pav));
        note(`shoot ${pav ? 'pavise' : 'open'} ${g}`, report('Shoot-out, 5 gun squads v 6 bow squads (600 each), 60 m apart', `${pav ? 'bows behind pavises' : 'open'}`, short(g), short(b), fights));
      }
    }
    const open = mean(GUNS.map((g) => `shoot open ${g}`));
    say(`\nGuns win ${pct(open)} of the open shoot-outs, ${pct(mean(GUNS.map((g) => `shoot pavise ${g}`)))} at bows behind pavises.`);
    // Target: guns win an open shoot-out about 55 to 65 percent of the time (12 seeds: 62; before round 16b: 100).
    // The band is wide: an even fight tips on a few percent of damage, and the default run has few seeds.
    expect(open).toBeGreaterThanOrEqual(0.3);
    expect(open).toBeLessThanOrEqual(0.9);
  }, LONG);

  const FOOT: [string, string][] = [
    ['light foot', 'jp_sohei'],
    ['shielded foot', 'eg_fatimid_guard'],
    ['armoured elite', 'jp_samurai'],
    ['armoured, shielded', 'ro_varangian'],
  ];

  it('(2) one gun squad against one melee squad (120 each) that charges from 60 m and from 120 m; 4 pike squads against 3 gun squads (360 each)', () => {
    for (const dist of [60, 120]) {
      for (const [label, foe] of FOOT) {
        expect(priceOf(foe)).toBe(120);
        const fights: Fight[] = [];
        for (const g of GUNS) for (const seed of seeds(1200, Math.max(3, Math.ceil(SEEDS / 2)))) fights.push(charge(seed, { shooter: g, ns: 1, foe, nf: 1, dist }));
        note(`charge ${dist} ${foe}`, report('Melee foot charges a gun line (all four gun squads, equal cost)', `${label} from ${dist} m`, 'guns', short(foe), fights));
      }
      const fights: Fight[] = [];
      for (const g of GUNS) for (const seed of seeds(1250, Math.max(2, Math.ceil(SEEDS / 3)))) fights.push(charge(seed, { shooter: g, ns: 3, foe: 'en_pikeman', nf: 4, dist }));
      note(`charge ${dist} pike`, report('Melee foot charges a gun line (all four gun squads, equal cost)', `pikes (4 v 3 guns) from ${dist} m`, 'guns', 'Pikemen', fights));
    }
    // Pike blocks against bows, for the comparison: 10 pike squads against 9 bow squads (900 each).
    {
      const fights: Fight[] = [];
      for (const g of GUNS) for (const seed of seeds(1270, Math.max(1, Math.ceil(SEEDS / 6)))) fights.push(charge(seed, { shooter: BOW_OF[g]!, ns: 9, foe: 'en_pikeman', nf: 10, dist: 120 }));
      report('Melee foot charges a gun line (all four gun squads, equal cost)', 'bows: 9 v 10 pikes from 120 m', 'bows', 'Pikemen', fights);
    }
    // The same charge at bows, for the comparison: 6 bow squads against 5 Sohei (600 each).
    for (const dist of [60, 120]) {
      const fights: Fight[] = [];
      for (const g of GUNS) for (const seed of seeds(1280, Math.max(2, Math.ceil(SEEDS / 3)))) fights.push(charge(seed, { shooter: BOW_OF[g]!, ns: 6, foe: 'jp_sohei', nf: 5, dist }));
      report('Melee foot charges a gun line (all four gun squads, equal cost)', `bows: 6 v 5 light foot from ${dist} m`, 'bows', 'Sohei', fights);
      const gf: Fight[] = [];
      for (const g of GUNS) for (const seed of seeds(1280, Math.max(2, Math.ceil(SEEDS / 3)))) gf.push(charge(seed, { shooter: g, ns: 5, foe: 'jp_sohei', nf: 5, dist }));
      note(`charge5 ${dist}`, report('Melee foot charges a gun line (all four gun squads, equal cost)', `guns: 5 v 5 light foot from ${dist} m`, 'guns', 'Sohei', gf));
    }
    // A gun squad alone beats equal cost foot that charges it over open ground more often than not, armoured
    // or not (12 seeds: 62 to 100 percent, the mean 73; before round 16b 50 to 92, the mean 68), and loses to
    // a pike block of its price, as bows do. (The brief's "about half against light foot" would have needed
    // guns far weaker than they were: see the notes.)
    const foot = mean(FOOT.flatMap(([, f]) => [`charge 60 ${f}`, `charge 120 ${f}`]));
    expect(foot).toBeGreaterThanOrEqual(0.55);
    expect(results.get('charge 120 jp_sohei')!).toBeGreaterThanOrEqual(0.6);
    expect(results.get('charge 120 jp_samurai')!).toBeGreaterThanOrEqual(0.4);
    expect(results.get('charge 120 ro_varangian')!).toBeGreaterThanOrEqual(0.35);
    expect(results.get('charge 120 pike')!).toBeLessThanOrEqual(0.3);
  }, LONG);

  it('(3) cavalry charges a gun line from the front and the flank, alone and behind own pikes', () => {
    const T = 'Cavalry (and foot) against guns alone and guns behind own pikes (equal cost)';
    for (const flank of [false, true]) {
      const where = flank ? 'flank' : 'front';
      const light: Fight[] = [];
      const heavy: Fight[] = [];
      for (const g of GUNS) {
        for (const seed of seeds(1300, Math.max(3, Math.ceil(SEEDS / 2)))) light.push(charge(seed, { shooter: g, ns: 1, foe: 'jp_kiba_raider', nf: 1, dist: 80, flank }));
        for (const seed of seeds(1350, Math.max(2, Math.ceil(SEEDS / 3)))) heavy.push(charge(seed, { shooter: g, ns: 5, foe: 'en_ironsides', nf: 3, dist: 80, flank }));
      }
      note(`cav light ${where}`, report(T, `light horse 1 v 1 gun (120), ${where}`, 'guns', 'Kiba Raiders', light));
      note(`cav heavy ${where}`, report(T, `heavy horse 3 v 5 guns (600), ${where}`, 'guns', 'Ironsides', heavy));
      const lp: Fight[] = [];
      const hp: Fight[] = [];
      for (const g of GUNS) {
        for (const seed of seeds(1400, Math.max(2, Math.ceil(SEEDS / 3)))) {
          lp.push(charge(seed, { shooter: g, ns: 2, pike: 'en_pikeman', np: 4, foe: 'jp_kiba_raider', nf: 5, dist: 80, flank }));
          hp.push(charge(seed, { shooter: g, ns: 2, pike: 'en_pikeman', np: 4, foe: 'en_ironsides', nf: 3, dist: 80, flank }));
        }
      }
      note(`cav light pike ${where}`, report(T, `light horse 5 v 2 guns + 4 pikes (600), ${where}`, 'guns + pikes', 'Kiba Raiders', lp));
      note(`cav heavy pike ${where}`, report(T, `heavy horse 3 v 2 guns + 4 pikes (600), ${where}`, 'guns + pikes', 'Ironsides', hp));
    }
    const fp: Fight[] = [];
    for (const g of GUNS) for (const seed of seeds(1450, Math.max(2, Math.ceil(SEEDS / 3)))) fp.push(charge(seed, { shooter: g, ns: 2, pike: 'en_pikeman', np: 4, foe: 'jp_sohei', nf: 5, dist: 120 }));
    note('foot pike', report(T, 'light foot 5 v 2 guns + 4 pikes (600), front, 120 m', 'guns + pikes', 'Sohei', fp));
    // Targets: guns alone lose to horse in the open (light horse every time; heavy horse from the flank
    // nearly every time and from the front about half the time, at a high price: before round 16b the guns
    // won that 16 of 16). Behind own pikes they win clearly.
    expect(results.get('cav light front')!).toBeLessThanOrEqual(0.2);
    expect(results.get('cav light flank')!).toBeLessThanOrEqual(0.2);
    expect(results.get('cav heavy flank')!).toBeLessThanOrEqual(0.5);
    expect(results.get('cav heavy front')!).toBeLessThanOrEqual(0.85);
    for (const k of ['cav heavy pike front', 'cav light pike front', 'cav heavy pike flank', 'cav light pike flank', 'foot pike']) expect(results.get(k)!).toBeGreaterThanOrEqual(0.8);
  }, LONG);

  const ALL_MELEE: [string, number][] = [
    ['jp_samurai', 2],
    ['jp_nagae_pike', 2],
  ];

  it('(4) pike and shot lines: 2 pikes + 2 guns against 4 melee squads (420 each), and 4 pikes + 5 guns against 4 pikes + 6 bows (960 each)', () => {
    const T = 'Lines meeting in the open, 2 pikes in front and the shooters behind (hand orders, equal cost)';
    const melee: Fight[] = [];
    const bows: Fight[] = [];
    const n = Math.max(3, Math.ceil(SEEDS / 2));
    for (const g of GUNS) {
      for (const seed of seeds(1500, n)) {
        melee.push(lines(seed, ['en_pikeman', 2], [g, 2], ALL_MELEE, null, 100));
        bows.push(lines(seed, ['en_pikeman', 4], [g, 5], [['jp_nagae_pike', 4]], [BOW_OF[g]!, 6], 100));
      }
    }
    note('line melee', report(T, '2 pikes + 2 guns v 2 Samurai + 2 pikes', 'pike and shot', 'all melee', melee));
    note('line bows', report(T, '4 pikes + 5 guns v 4 pikes + 6 bows', 'pike and shot', 'pike and bow', bows));
    // The same all-melee force (5 Samurai + 4 pikes, 960) against pike and shot and against pike and bow, for the comparison.
    const big: [string, number][] = [
      ['jp_samurai', 5],
      ['jp_nagae_pike', 4],
    ];
    const gm: Fight[] = [];
    const bm: Fight[] = [];
    for (const g of GUNS) {
      for (const seed of seeds(1550, Math.max(2, Math.ceil(SEEDS / 3)))) {
        gm.push(lines(seed, ['en_pikeman', 4], [g, 5], big, null, 100));
        bm.push(lines(seed, ['en_pikeman', 4], [BOW_OF[g]!, 6], big, null, 100));
      }
    }
    note('line melee big', report(T, '4 pikes + 5 guns v 5 Samurai + 4 pikes (960)', 'pike and shot', 'all melee', gm));
    note('bow line melee big', report(T, '4 pikes + 6 bows v 5 Samurai + 4 pikes (960)', 'pike and bow', 'all melee', bm));
    // Target: a pike and shot line beats an equal cost all-melee force at least 60 percent of the time. (It wins
    // nearly always, and so does a pike and bow line: shooters behind a line that holds are free damage.)
    expect(results.get('line melee')!).toBeGreaterThanOrEqual(0.6);
    expect(results.get('line melee big')!).toBeGreaterThanOrEqual(0.6);
    // Against a pike and bow line of the same price it wins more often than not (12 seeds: 71 percent).
    expect(results.get('line bows')!).toBeGreaterThanOrEqual(0.35);
  }, LONG);

  // Reported only, and only in a measuring run (it is slow: these fights run to the time cap today).
  it.skipIf(!MEASURING)('(4b) the same forces as armies on Attack Area (reported only: the army brain is other builders work in round 16b)', () => {
    const T = 'Armies on Attack Area meeting in the open (equal cost; reported only)';
    const melee: Fight[] = [];
    const bows: Fight[] = [];
    for (const g of GUNS) {
      for (const seed of seeds(1500, Math.max(1, Math.ceil(SEEDS / 6)))) {
        melee.push(armies(seed, ['en_pikeman', 2], [g, 2], ALL_MELEE, null));
        bows.push(armies(seed, ['en_pikeman', 4], [g, 5], [['jp_nagae_pike', 4]], [BOW_OF[g]!, 6]));
      }
    }
    report(T, '2 pikes + 2 guns v 2 Samurai + 2 pikes', 'pike and shot', 'all melee', melee);
    report(T, '4 pikes + 5 guns v 4 pikes + 6 bows', 'pike and shot', 'pike and bow', bows);
    // Every gun squad that got into the fight fired.
    expect(melee.reduce((x, f) => x + f.a.shots, 0)).toBeGreaterThan(0);
  }, LONG);

  it('(5) walls: guns on a wall, guns at men on a wall and at a tower, against bows per cost', () => {
    const T = 'Walls (one squad; damage per minute per 100 resources is the measure)';
    const per100 = (fights: Fight[]): number => fights.reduce((n, f) => n + f.a.shotDmg / (f.dur / 60) / (f.a.cost / 100), 0) / fights.length;
    const n = Math.max(2, Math.ceil(SEEDS / 3));
    for (const [g, b] of [
      ['en_musketeer', 'en_tudor_longbow'],
      ['jp_teppo_ashigaru', 'jp_bushi_archer'],
    ] as const) {
      const gOn = seeds(1600, n).map((seed) => fromWall(seed, g, 30, 60));
      const bOn = seeds(1600, n).map((seed) => fromWall(seed, b, 30, 60));
      report(T, `on a wall, Samurai 30 m out, 60 s`, short(g), 'Samurai', gOn);
      report(T, `on a wall, Samurai 30 m out, 60 s`, short(b), 'Samurai', bOn);
      const gAt = seeds(1650, n).map((seed) => atWall(seed, g, 90));
      const bAt = seeds(1650, n).map((seed) => atWall(seed, b, 90));
      report(T, `at bowmen on a wall (cover ${WALL_MEN.cover}), 90 s`, short(g), 'Bushi Archers (hold fire)', gAt);
      report(T, `at bowmen on a wall (cover ${WALL_MEN.cover}), 90 s`, short(b), 'Bushi Archers (hold fire)', bAt);
      const gT = seeds(1700, n).map((seed) => atTower(seed, g));
      const bT = seeds(1700, n).map((seed) => atTower(seed, b));
      const gs = gT.reduce((x, r) => x + r.sup, 0) / n;
      const bs = bT.reduce((x, r) => x + r.sup, 0) / n;
      say(`| at a tower 30 m off, 20 s | ${short(g)} | | | ${r1(gT.reduce((x, r) => x + r.shots, 0) / n)} | | | suppression ${gs.toFixed(2)} | | | |`);
      say(`| | ${short(b)} | | | ${r1(bT.reduce((x, r) => x + r.shots, 0) / n)} | | | suppression ${bs.toFixed(2)} | | | |`);
      // Targets: per cost, guns on a wall and against a wall are at least as good as bows.
      expect(per100(gOn)).toBeGreaterThanOrEqual(per100(bOn));
      expect(per100(gAt)).toBeGreaterThanOrEqual(per100(bAt));
      expect(gs).toBeGreaterThanOrEqual(bs);
    }
  }, LONG);
});
