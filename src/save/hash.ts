// A fingerprint of the sim state (docs/TECH.md section 17): FNV-1a hashes of the squads, soldiers,
// buildings, resources and the world clock, random state and cities. Two worlds with equal hashes ran the
// same match; the replay check compares them part by part to say where a replay went off.

import { TRADE_GOODS } from '../data/market';
import { RESOURCES } from '../data/resources';
import { towerSuppression } from '../sim/combat/siegeCover';
import { peekShooter } from '../sim/combat/siegeState';
import { peekCityHeal } from '../sim/economy/state';
import { peekTrees } from '../sim/economy/trees';
import type { World } from '../sim/World';

export interface WorldHash {
  squads: string;
  soldiers: string;
  buildings: string;
  resources: string;
  /** Tick, sim time, the world's random state, cities and the outcome. */
  world: string;
  /** All parts together. */
  all: string;
}

export type HashPart = Exclude<keyof WorldHash, 'all'>;

export const HASH_PARTS: readonly HashPart[] = ['squads', 'soldiers', 'buildings', 'resources', 'world'];

const f64 = new Float64Array(1);
const u32 = new Uint32Array(f64.buffer);

/** FNV-1a over 32-bit words. */
class Fnv {
  h = 0x811c9dc5;

  word(x: number): void {
    let h = this.h;
    h = Math.imul(h ^ (x & 0xff), 0x01000193);
    h = Math.imul(h ^ ((x >>> 8) & 0xff), 0x01000193);
    h = Math.imul(h ^ ((x >>> 16) & 0xff), 0x01000193);
    h = Math.imul(h ^ (x >>> 24), 0x01000193);
    this.h = h;
  }

  /** A number by its exact bits (every NaN alike). */
  num(v: number): void {
    f64[0] = v === v ? v : NaN;
    this.word(u32[0]!);
    this.word(u32[1]!);
  }

  bool(v: boolean): void {
    this.word(v ? 1 : 0);
  }

  str(s: string): void {
    this.word(s.length);
    for (let i = 0; i < s.length; i++) this.word(s.charCodeAt(i));
  }

  hex(): string {
    return (this.h >>> 0).toString(16).padStart(8, '0');
  }
}

function hashSquads(world: World): string {
  const f = new Fnv();
  for (const sq of world.squads) {
    f.num(sq.id);
    f.num(sq.owner);
    f.str(sq.type.id);
    if (sq.levyPop !== undefined) { f.str('levy'); f.num(sq.levyPop); }
    f.num(sq.anchor.x);
    f.num(sq.anchor.z);
    f.num(sq.facing);
    f.str(sq.order.kind);
    // Attack move goal and its skip timer (combat/sweep.ts).
    const sw = sq.order.sweep;
    f.bool(sw !== undefined);
    if (sw !== undefined) {
      f.num(sw.x);
      f.num(sw.z);
      f.num(sw.facing);
      f.num(sw.frontage ?? -1);
      f.num(sw.skip);
      f.num(sw.skipUntil);
      f.num(sw.fromX);
      f.num(sw.fromZ);
    }
    f.str(sq.formation);
    f.str(sq.stance);
    f.str(sq.stanceWish ?? '');
    f.bool(sq.retreating);
    f.num(sq.suppression);
    f.num(sq.target);
    f.num(sq.targetBuilding);
    f.num(sq.army);
    f.num(sq.garrison);
    f.bool(sq.autoScout);
    f.num(sq.hurt);
    f.num(sq.kills);
    f.num(sq.rank);
    f.num(sq.path.length);
    f.bool(sq.destroyed);
    const job = sq.job;
    f.str(job === null ? '' : job.kind);
    f.num(job === null ? -1 : job.kind === 'trade' ? job.route : job.kind === 'rare' ? job.site : job.building);
    // Shift queues (units/queue.ts, economy/work.ts nextQueuedJob).
    f.num(sq.queue.length);
    for (const e of sq.queue) {
      f.str(e.kind);
      if (e.kind === 'move') {
        f.num(e.x);
        f.num(e.z);
        f.num(e.facing);
        f.num(e.files);
        f.bool(e.sweep === true);
      } else f.num(e.target);
    }
    f.num(sq.jobQueue.length);
    for (const id of sq.jobQueue) f.num(id);
    // City rest timers (economy/cityHeal.ts); no record reads as a fresh one.
    const rest = peekCityHeal(world, sq);
    f.num(rest?.t ?? 0);
    f.num(rest?.at ?? -1);
    f.num(rest?.city ?? -1);
    f.str(rest?.need ?? '');
    const g = sq.gun;
    if (g !== null) {
      f.num(g.pos.x);
      f.num(g.pos.z);
      f.num(g.facing);
      f.bool(g.deployed);
    }
  }
  return f.hex();
}

function hashSoldiers(world: World): string {
  const f = new Fnv();
  for (const sq of world.squads) {
    for (const so of sq.soldiers) {
      f.num(so.id);
      f.bool(so.alive);
      f.num(so.pos.x);
      f.num(so.pos.z);
      f.num(so.facing);
      f.num(so.wounds);
      f.num(so.fatigue);
      f.num(so.reload);
      f.str(so.action);
      f.num(so.foe);
    }
  }
  return f.hex();
}

function hashBuildings(world: World): string {
  const f = new Fnv();
  for (const b of world.buildings) {
    f.num(b.id);
    f.str(b.type);
    f.num(b.owner);
    f.num(b.city);
    f.num(b.x);
    f.num(b.z);
    f.num(b.rot);
    f.str(b.state);
    if (b.additions?.length) f.str(b.additions.join(','));
    if (b.annexOf !== undefined) f.num(b.annexOf);
    if (b.palace) f.str('palace');
    if (b.legacy) for (const key of Object.keys(b.legacy).sort()) { f.str(key); f.num(b.legacy[key]!); }
    f.num(b.progress);
    if (b.floor || b.floorProgress !== undefined) {
      f.num(b.floor ?? 0);
      f.num(b.floorProgress ?? -1);
    }
    if (b.project) {
      f.str('project');
      f.str(b.project.id);
      f.num(b.project.progress);
      f.num(b.project.time);
    }
    if (b.practice || b.reserve !== undefined) {
      f.str('practice');
      f.str(b.practice ?? '');
      f.num(b.practiceUntil ?? -1);
      f.num(b.reserve ?? 0);
    }
    if (b.gardenSections !== undefined) {
      f.str('garden');
      f.num(b.gardenSections);
    }
    if (b.plantReadyAt !== undefined) {
      f.str('plant');
      f.num(b.plantReadyAt);
    }
    if (b.council) {
      f.str('council');
      f.num(b.council.due ?? -1);
      f.num(b.council.wardens.length);
      for (const id of b.council.wardens) f.num(id);
    }
    f.num(b.integrity);
    f.num(b.workers.length);
    f.num(b.queue.length);
    for (const item of b.queue) if (item.tradeTo !== undefined) f.num(item.tradeTo);
    f.str(b.research === null ? '' : 'r');
    f.str(b.repeat ?? '');
    // Town Hall volley in progress (combat/structureFire.ts); no state reads as none.
    const sh = peekShooter(b);
    f.num(sh?.left ?? 0);
    f.num(sh?.size ?? 0);
    // Round 16 (siege pass 2): a tower's suppression (combat/siegeCover.ts).
    if (b.type === 'tower') f.num(towerSuppression(world, b));
  }
  return f.hex();
}

function hashResources(world: World): string {
  const f = new Fnv();
  for (const ps of world.playerStates) {
    f.num(ps.id);
    for (const r of RESOURCES) f.num(ps.resources[r] ?? 0);
    f.num(ps.age);
    f.num(ps.pop);
    f.num(ps.popCap);
    f.num(ps.techs.length);
    f.num(ps.citiesFounded);
    for (const g of TRADE_GOODS) f.num(ps.market[g]);
    f.bool(ps.defeated);
    if (ps.legacy) for (const key of Object.keys(ps.legacy).sort()) { f.str(key); f.num(ps.legacy[key]!); }
    if (ps.levyUsed) f.str('levyUsed');
    if (ps.bellUsed) f.str('bellUsed');
    if (ps.nextMerchant !== undefined) f.num(ps.nextMerchant);
    const visit = ps.merchantVisit;
    if (visit) {
      f.num(visit.buyer.house);
      f.num(visit.buyer.so.pos.x);
      f.num(visit.buyer.so.pos.z);
      f.num(visit.value);
      f.bool(visit.paid);
    }
  }
  return f.hex();
}

function hashWorld(world: World): string {
  const f = new Fnv();
  f.num(world.tick);
  f.num(world.time);
  f.num(world.rng.state);
  // Per-squad overrides can mask the default that a future reinforcement will inherit.
  for (const a of world.armies) {
    if (a.stance !== undefined) {
      f.num(a.id);
      f.str(a.stance);
    }
  }
  for (const c of world.cities) {
    f.num(c.id);
    f.num(c.owner);
    f.num(c.level);
    f.num(c.capture);
    f.bool(c.ruined);
  }
  // Generated woods come from the seed. A planted grove also depends on
  // the player's target and which cells were clear when the order ran.
  const trees = peekTrees(world);
  if (trees?.plantedFrom !== undefined) {
    f.str('plantings');
    f.num(trees.plantedFrom);
    f.num(trees.n);
    for (let i = trees.plantedFrom; i < trees.n; i++) {
      const t = world.map.trees[i];
      f.num(t.planter ?? -1);
      f.num(t.x);
      f.num(t.z);
      f.num(t.kind);
      f.num(t.rot);
      f.num(t.scale);
      f.num(trees.stage[i]);
      f.num(trees.wood[i]);
      f.num(trees.at[i]);
      f.num(trees.due[i]);
      f.num(trees.cycle[i]);
    }
  }
  const out = world.outcome;
  f.num(out === null ? -1 : out.winner);
  return f.hex();
}

/** Fingerprint of `world` now. */
export function worldHash(world: World): WorldHash {
  const h: Omit<WorldHash, 'all'> = {
    squads: hashSquads(world),
    soldiers: hashSoldiers(world),
    buildings: hashBuildings(world),
    resources: hashResources(world),
    world: hashWorld(world),
  };
  const f = new Fnv();
  for (const p of HASH_PARTS) f.str(h[p]);
  return { ...h, all: f.hex() };
}

/** The parts where two fingerprints differ (empty when they match). */
export function hashDiff(a: WorldHash, b: WorldHash): HashPart[] {
  return HASH_PARTS.filter((p) => a[p] !== b[p]);
}
