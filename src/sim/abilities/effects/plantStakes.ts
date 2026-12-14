// Plant Stakes (archer line, active; data/abilities.ts PLANT_STAKES): the squad halts and lays
// PLANT_STAKES.pieces stake sites (FIELDWORKS.stakes, paid as Dig In pays) along its front with the Dig
// In placement rules (fieldworks/dig.ts pieceProblem), and its men plant them in PLANT_STAKES.time
// seconds. The men within BUILD_REACH carry the sim's 'work' action, so render plays the field work clips
// (clipsField.ts) and the digging effects as for Dig In. A move, a melee or a retreat stops the planting
// (the unfinished sites are swept away like any abandoned site). Finished stakes are pulled up when the
// squad goes more than PLANT_STAKES.leash meters from them, or dies (section 5: no free walls).
// Free fields: `works` are the stakes laid; `n` is 1 while planting.
// Play-test round 10b: the hook is made by stakesEffect, so England's Longbow Palings (effects/palings.ts)
// share it with its own numbers (3 free pieces in 8 s), and Japan's Umadome Fences (effects/umadome.ts)
// with another field work kind (StakesTuning.kind) and a most per squad (StakesTuning.max).

import { PALINGS, PLANT_STAKES } from '../../../data/abilities';
import { FIELDWORK_LIMIT, FIELDWORKS, type FieldworkKind } from '../../../data/fieldworks';
import { releaseCombat } from '../../combat';
import { canDig, dropFieldwork, pieceProblem, worksOf } from '../../fieldworks';
import { lacking, notEnough, pay } from '../../fieldworks/common';
import { fieldStateOf } from '../../fieldworks/state';
import { BUILD_REACH, FIELDWORK_GAP, PIECE_GAP, SITE_INTEGRITY } from '../../fieldworks/tuning';
import type { Fieldwork, Squad } from '../../types';
import { orderStop } from '../../units/orders';
import type { World } from '../../World';
import type { AbilityEffect } from '../effect';
import { isEnemySoldiers, nearestEnemy } from '../sense';
import { slotOf, type AbilitySlot } from '../state';

/** Scratch: the spots found by spots() (room for any stakes ability). */
const spotX = new Float64Array(Math.max(PLANT_STAKES.pieces, PALINGS.pieces, 8));
const spotZ = new Float64Array(Math.max(PLANT_STAKES.pieces, PALINGS.pieces, 8));

/** The numbers of one stakes ability (PLANT_STAKES or PALINGS). */
export interface StakesTuning {
  readonly pieces: number;
  readonly time: number;
  readonly leash: number;
  readonly autoHalt: number;
  readonly autoRange: number;
  readonly autoArc: number;
  /** The field work planted (play-test round 10b: Umadome's bamboo fences); 'stakes' when absent. */
  readonly kind?: FieldworkKind;
  /** Most pieces one squad keeps standing; no limit when absent. */
  readonly max?: number;
}

/** Where the squad's `n` stakes (or works of `kind`) go (Dig In geometry, facing its own way). Returns how many fit. */
function spots(world: World, sq: Squad, n: number, kind: FieldworkKind = 'stakes'): number {
  const DEF = FIELDWORKS[kind];
  const f = sq.facing;
  const fx = Math.sin(f);
  const fz = Math.cos(f);
  const rx = Math.cos(f);
  const rz = -Math.sin(f);
  const depth = FIELDWORK_GAP[kind] + DEF.d * 0.5;
  let k = 0;
  for (let i = 0; i < n; i++) {
    const lat = (i - (n - 1) * 0.5) * (DEF.w + PIECE_GAP);
    const x = sq.anchor.x + fx * depth + rx * lat;
    const z = sq.anchor.z + fz * depth + rz * lat;
    if (pieceProblem(world, sq.owner, kind, x, z, f) !== null) continue;
    spotX[k] = x;
    spotZ[k] = z;
    k++;
  }
  return k;
}

/** The price of `n` stake pieces (or works of `kind`). */
function priceOf(n: number, kind: FieldworkKind = 'stakes'): Record<string, number> {
  const DEF = FIELDWORKS[kind];
  const out: Record<string, number> = {};
  for (const r in DEF.cost) out[r] = (DEF.cost[r as keyof typeof DEF.cost] ?? 0) * n;
  return out;
}

/** Every man of the squad stops his work clip. */
function stopWork(sq: Squad): void {
  const s = sq.soldiers;
  for (let i = 0; i < s.length; i++) {
    const so = s[i]!;
    if (so.action === 'work') {
      so.action = 'none';
      so.actionDur = 0;
    }
  }
}

/** Squared distance from (px, pz) to a work's footprint. */
function rectDist2(px: number, pz: number, f: Fieldwork): number {
  const c = Math.cos(f.rot);
  const s = Math.sin(f.rot);
  const dx = px - f.x;
  const dz = pz - f.z;
  const ox = Math.abs(dx * c - dz * s) - f.w * 0.5;
  const oz = Math.abs(dx * s + dz * c) - f.d * 0.5;
  const ax = ox > 0 ? ox : 0;
  const az = oz > 0 ? oz : 0;
  return ax * ax + az * az;
}

/** Pull up every stake the squad laid. */
function pullUp(world: World, slot: AbilitySlot): void {
  for (let i = 0; i < slot.works.length; i++) dropFieldwork(world, slot.works[i]!);
  slot.works.length = 0;
}

/** One planting tick: the sites grow with the time planted; men within reach work. False when it stopped. */
function plant(world: World, sq: Squad, slot: AbilitySlot, cfg: StakesTuning): boolean {
  if (sq.engaged || sq.retreating || sq.garrison >= 0 || sq.path.length > 0 || sq.order.kind !== 'hold') return false;
  const time = world.time;
  const share = Math.min(1, (time - slot.since) / cfg.time);
  const st = fieldStateOf(world);
  const reach2 = BUILD_REACH * BUILD_REACH;
  let sites = 0;
  for (let i = 0; i < slot.works.length; i++) {
    const f = world.getFieldwork(slot.works[i]!);
    if (f === undefined || f.state !== 'site') continue;
    sites++;
    f.progress = FIELDWORKS[f.kind].buildTime * share;
    f.integrity = f.maxIntegrity * (SITE_INTEGRITY + (1 - SITE_INTEGRITY) * share);
    st.workedAt.set(f.id, time);
    if (share >= 1) {
      f.state = 'done';
      f.progress = FIELDWORKS[f.kind].buildTime;
      f.integrity = f.maxIntegrity;
      st.workedAt.delete(f.id);
      world.events.push({ kind: 'fieldworkDone', fieldwork: f.id, owner: f.owner }, world.tick);
    }
  }
  if (sites === 0 || share >= 1) return false;
  const men = sq.soldiers;
  for (let j = 0; j < men.length; j++) {
    const so = men[j]!;
    if (!so.alive || so.foe !== -1) continue;
    let near = false;
    for (let i = 0; i < slot.works.length && !near; i++) {
      const f = world.getFieldwork(slot.works[i]!);
      if (f !== undefined && f.state === 'site' && rectDist2(so.pos.x, so.pos.z, f) <= reach2) near = true;
    }
    if (near && so.action === 'none') {
      so.action = 'work';
      so.actionStart = time;
      so.actionDur = 0;
    } else if (!near && so.action === 'work') {
      so.action = 'none';
    }
  }
  return true;
}

/**
 * The hook of a stakes ability with numbers `cfg`: paid in timber as Dig In, or `free`. `other` is a
 * reason it cannot be used past the common ones ('' when it can), or null.
 */
export function stakesEffect(cfg: StakesTuning, free: boolean, other: ((world: World, sq: Squad) => string) | null): AbilityEffect {
  const kind = cfg.kind ?? 'stakes';
  const def = FIELDWORKS[kind];
  /** Pieces the squad may still lay (StakesTuning.max). */
  const room = (slot: AbilitySlot): number => Math.min(cfg.pieces, cfg.max !== undefined ? cfg.max - slot.works.length : cfg.pieces);
  return {
    problem(world, sq, slot) {
      if (!canDig(sq)) return 'Only foot soldiers plant stakes';
      if (sq.engaged) return 'Cannot plant stakes in a melee';
      const ps = world.playerStates[sq.owner];
      if (ps === undefined) return 'No player';
      const why = other !== null ? other(world, sq) : '';
      if (why !== '') return why;
      if (worksOf(world, sq.owner) + cfg.pieces > FIELDWORK_LIMIT) return 'Field work limit reached';
      if (room(slot) <= 0) return `At most ${cfg.max} ${def.name} per squad`;
      const n = spots(world, sq, room(slot), kind);
      if (n === 0) return 'Needs open ground in front';
      if (free) return '';
      const miss = lacking(ps, priceOf(n, kind));
      return miss !== null ? notEnough(miss) : '';
    },
    start(world, sq, slot) {
      if (sq.order.kind !== 'hold' || sq.path.length > 0) {
        releaseCombat(world, [sq]);
        orderStop(sq);
      }
      // Stakes of an earlier planting stay; the new ones join them.
      const n = spots(world, sq, room(slot), kind);
      const ps = world.playerStates[sq.owner]!;
      if (!free) pay(ps, priceOf(n, kind));
      const st = fieldStateOf(world);
      for (let i = 0; i < n; i++) {
        const id = world.newFieldworkId();
        world.addFieldwork({
          id,
          kind,
          owner: sq.owner,
          x: spotX[i]!,
          z: spotZ[i]!,
          rot: sq.facing,
          w: def.w,
          d: def.d,
          state: 'site',
          progress: 0,
          integrity: Math.max(1, def.integrity * SITE_INTEGRITY),
          maxIntegrity: def.integrity,
        });
        st.workedAt.set(id, world.time);
        slot.works.push(id);
      }
      slot.n = 1;
      // The planting ends itself (step), so the last tick always finishes the stakes.
      slot.until = Infinity;
    },
    stop(world, sq, slot) {
      void world;
      if (slot.n === 1) stopWork(sq);
      slot.n = 0;
    },
    step(world, sq, slot) {
      if (slot.n === 1 && !plant(world, sq, slot, cfg)) {
        stopWork(sq);
        slot.n = 0;
        slot.on = false;
      }
      // Stakes the squad walked away from (or that were razed) are gone; check once a second.
      if (slot.works.length === 0 || (world.tick + sq.id) % 20 !== 0) return;
      const r2 = cfg.leash * cfg.leash;
      for (let i = slot.works.length - 1; i >= 0; i--) {
        const id = slot.works[i]!;
        const f = world.getFieldwork(id);
        if (f === undefined || f.state === 'razed') {
          slot.works.splice(i, 1);
          continue;
        }
        if (f.state === 'done' && rectDist2(sq.anchor.x, sq.anchor.z, f) > r2) {
          dropFieldwork(world, id);
          slot.works.splice(i, 1);
        }
      }
    },
    auto(world, sq, slot) {
      // After a halt facing enemies: the squad has stood still for a while with an enemy in front.
      if (sq.order.kind !== 'hold' || sq.path.length > 0 || sq.engaged || sq.moving) {
        slot.x = world.time;
        return false;
      }
      if (world.time - slot.x < cfg.autoHalt || slot.works.length > 0) return false;
      return nearestEnemy(world, sq, cfg.autoRange, cfg.autoArc, isEnemySoldiers) < Infinity;
    },
    gone(world, sq, slot) {
      void sq;
      pullUp(world, slot);
    },
  };
}

/** True when the squad has Longbow Palings unlocked: it drives those (free) and never plants stakes. */
function hasPalings(world: World, sq: Squad): boolean {
  return slotOf(sq, 'palings') !== null && world.playerStates[sq.owner]?.techs.includes('longbow_palings') === true;
}

export const plantStakes: AbilityEffect = stakesEffect(PLANT_STAKES, false, (world, sq) => (hasPalings(world, sq) ? 'Longbow Palings replace it' : ''));
