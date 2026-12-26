// Army effects (docs/TECH.md sections 24.7 and 30): Rally's banner flourish, Inspire's warm pulse ring,
// dust under an army on a forced march, digging, hammering and chopping at field works (each on its
// worker's beat, the beat his work clip strikes on), works struck, breaking and finished, traps
// disarmed, and (play-test round 10) a green twinkle on a healed man and dust where a retreat is caught. Effects passes it the army events the viewer can see. Its own pools, so a battle never
// thins them out. Fixed pools; no allocations per frame.

import type { Rng } from '../../core/rng';
import type { SimEvent, Squad } from '../../sim/types';
import type { World } from '../../sim/World';
import { SMOKE } from '../../data/japan';
import { stampeding } from '../../sim/abilities/hooks';
import { smokeClouds } from '../../sim/nations/smoke';
import { ArmyRecipes } from './armyRecipes';
import type { BillboardLayer } from './BillboardLayer';
import type { Debris } from './Debris';
import { type FieldStrokeFn, FieldworkScan } from './fieldSites';
import type { FogFilter } from './fog';
import { Puffs } from './Puffs';
import { type SiegeStrokeFn, SiegeWorkScan } from './siegeWork';
import { towerSuppression } from '../../sim/combat/siegeCover';
import { structureTop } from './materials';

/** Pool sizes. The layers that draw these pools must have room for them on top of the others. */
export const ARMY_SMOKE_CAP = 640;
export const ARMY_GLOW_CAP = 384;

/** At and above this strategic zoom small effects are hidden and lasting sources stop emitting. */
const SMALL_HIDE = 0.5;
/** Marching dust and field work show within this distance of the view's ground focus (m). */
const MARCH_RANGE = 240;
const WORK_RANGE = 200;
/** A squad on a forced march: speed multiplier above this, moving. Dust puffs per second per squad. */
const MARCH_MULT = 1.01;
const MARCH_RATE = 6;
/** A stampede raises this many times as much (round 18). */
const STAMPEDE_DUST = 3;
/** Most marching squads that raise dust in one frame, and most field work strokes shown per frame. */
const MARCH_MAX = 24;
const STROKES_MAX = 16;
/** Soldiers moving slower than this (m/s) raise no dust. */
const MARCH_MIN_SPEED = 0.6;
/** Per squad dust accumulators, by id. */
const MARCH_TABLE = 512;
/** Most field work hits shown per frame, and the share of light hits (arrows, bullets, sling stones) shown. */
const HITS_MAX = 12;
const LIGHT_HIT_SHARE = 0.35;
/** Round 16 (siegelook): most siege work blows (sapping, ladder making) shown per frame. */
const SIEGE_STROKES_MAX = 16;
/** Round 16 (siegelook): puffs a second off the top of a fully suppressed tower, the least suppression that shows, and most towers a frame. */
const PELT_RATE = 5;
const PELT_MIN = 0.05;
const PELT_MAX = 12;

export class ArmyEffects {
  readonly smoke: Puffs;
  readonly glow: Puffs;
  readonly recipes: ArmyRecipes;

  private readonly world: World;
  private readonly rng: Rng;
  private readonly fog: FogFilter | null;
  private readonly sites: FieldworkScan;
  private readonly onStroke: FieldStrokeFn = (stroke, x, z, f) => {
    if (this.fog === null || this.fog.friendly(f.owner) || this.fog.at(f.x, f.z)) this.recipes.fieldStroke(stroke, x, z);
  };
  /** Round 16 (siegelook): sappers at the foot of a wall piece and ladder makers (effects/siegeWork.ts). */
  private readonly siege: SiegeWorkScan;
  private readonly onSiegeStroke: SiegeStrokeFn = (stroke, x, z, dx, dz, sq) => {
    if (this.fog === null || this.fog.squad(sq)) this.recipes.siegeStroke(stroke, x, z, dx, dz);
  };
  /** Per tower (by id): its share of a puff gathered so far while it is suppressed. */
  private readonly peltId = new Int32Array(MARCH_TABLE).fill(-1);
  private readonly peltAcc = new Float32Array(MARCH_TABLE);
  private readonly marchId = new Int32Array(MARCH_TABLE).fill(-1);
  private readonly marchAcc = new Float32Array(MARCH_TABLE);
  /** Sim time field work was scanned up to. */
  private lastT: number;
  /** Field work hits shown this frame. */
  private hits = 0;
  /** Id of the last Metsubushi smoke cloud drawn (sim/nations/smoke.ts). */
  private smokeSeen = 0;

  constructor(world: World, rng: Rng, bits: Debris, fog: FogFilter | null = null) {
    this.world = world;
    this.rng = rng;
    this.fog = fog;
    this.smoke = new Puffs(ARMY_SMOKE_CAP, rng);
    this.glow = new Puffs(ARMY_GLOW_CAP, rng);
    this.recipes = new ArmyRecipes(world, this.smoke, this.glow, bits, rng);
    this.sites = new FieldworkScan(world);
    this.siege = new SiegeWorkScan(world);
    this.lastT = world.time;
  }

  /** An army event the viewer can see (Effects filters by fog first). */
  handle(e: SimEvent): void {
    switch (e.kind) {
      case 'skillUsed': {
        const sq = this.world.getSquad(e.squad);
        // At the general when he is still there, else where he cast it.
        const x = sq !== undefined && sq.soldiers.length > 0 ? sq.soldiers[0]!.pos.x : e.x;
        const z = sq !== undefined && sq.soldiers.length > 0 ? sq.soldiers[0]!.pos.z : e.z;
        if (e.skill === 'rally') this.recipes.rally(e.owner, x, z);
        else if (e.skill === 'inspire') this.recipes.inspire(x, z);
        else if (e.skill === 'forcedMarch') this.recipes.marchCast(x, z);
        // Siege Camp: the tents going up are the show (render/camps).
        break;
      }
      case 'heroAbility': {
        // A hero's war cry (sim/heroes): the same burst as a general's Rally, at the hero.
        const sq = this.world.getSquad(e.squad);
        const x = sq !== undefined && sq.soldiers.length > 0 ? sq.soldiers[0]!.pos.x : e.x;
        const z = sq !== undefined && sq.soldiers.length > 0 ? sq.soldiers[0]!.pos.z : e.z;
        // The nine expansion heroes have a cry of their own (round 17, sim/heroes/cries.ts).
        if (e.nation !== undefined) this.recipes.heroCry(e.nation, e.owner, x, z, e.at ?? []);
        else this.recipes.rally(e.owner, x, z);
        break;
      }
      case 'cryPaid':
        this.recipes.cryPaid(e.x, e.z);
        break;
      case 'warMove':
        this.recipes.warMove(e.nation, e.owner, e.x, e.z, e.dir);
        break;
      case 'abilityUsed':
        this.recipes.abilityUsed(e.owner, e.x, e.z);
        break;
      case 'fieldworkDone': {
        const f = this.world.getFieldwork(e.fieldwork);
        if (f !== undefined) this.recipes.worksDone(f.x, f.z, f.w, f.rot);
        break;
      }
      case 'fieldworkRazed': {
        const f = this.world.getFieldwork(e.fieldwork);
        this.recipes.worksBroken(f?.kind ?? null, e.x, e.z, f?.w ?? 4, f?.rot ?? 0);
        break;
      }
      case 'fieldworkHit': {
        if (this.hits >= HITS_MAX) break;
        const light = e.cause === 'arrow' || e.cause === 'bullet' || e.cause === 'sling';
        if (light && this.rng.next() >= LIGHT_HIT_SHARE) break;
        this.hits++;
        this.recipes.worksHit(this.world.getFieldwork(e.fieldwork)?.kind ?? null, e.cause, e.x, e.y, e.z, e.damage);
        break;
      }
      case 'trapDisarmed':
        this.recipes.disarm(e.x, e.z);
        break;
      case 'healed': {
        // Play-test round 10: a soft green twinkle rises off the man who healed.
        const so = this.world.soldier(e.soldier);
        if (so !== undefined && so.alive) this.recipes.healed(so.pos.x, so.pos.z);
        break;
      }
      case 'retreatCaught':
        // Play-test round 10: pursuers caught a retreat (sim/combat/pin.ts): a stamp of dust where it turns.
        this.recipes.marchCast(e.x, e.z);
        break;
      default:
        break;
    }
  }

  /**
   * Age the pools, then raise forced march dust and field work strokes around the view focus (focusX,
   * focusZ); `now` is the sim time the units are drawn at, so strokes fall with the blows on screen.
   */
  update(dt: number, focusX: number, focusZ: number, strategicT: number, now = this.world.time): void {
    this.smoke.update(dt);
    this.glow.update(dt);
    this.hits = 0;
    const t0 = this.lastT;
    const t1 = now > t0 ? now : t0;
    this.lastT = t1;
    this.smokeBombs();
    if (strategicT >= SMALL_HIDE) return;
    this.marching(dt, focusX, focusZ);
    this.sites.scan(t0, t1, focusX, focusZ, WORK_RANGE, this.onStroke, STROKES_MAX);
    this.siege.scan(t0, t1, focusX, focusZ, WORK_RANGE, this.onSiegeStroke, SIEGE_STROKES_MAX);
    this.pelted(dt, focusX, focusZ);
  }

  /**
   * Round 16 (siegelook): dust and chips off the top of every suppressed tower near the focus the viewer can
   * see, more the more it is suppressed (sim/combat/siegeCover.ts towerSuppression).
   */
  private pelted(dt: number, focusX: number, focusZ: number): void {
    const world = this.world;
    const list = world.buildings;
    const r2 = WORK_RANGE * WORK_RANGE;
    let n = 0;
    for (let i = 0; i < list.length && n < PELT_MAX; i++) {
      const b = list[i]!;
      if (b.type !== 'tower' || b.state === 'razed') continue;
      const ox = b.x - focusX;
      const oz = b.z - focusZ;
      if (ox * ox + oz * oz > r2) continue;
      const s = towerSuppression(world, b);
      if (!(s > PELT_MIN)) continue;
      if (this.fog !== null && !this.fog.building(b)) continue;
      n++;
      const k = b.id & (MARCH_TABLE - 1);
      if (this.peltId[k] !== b.id) {
        this.peltId[k] = b.id;
        this.peltAcc[k] = this.rng.next();
      }
      let acc = this.peltAcc[k]! + dt * PELT_RATE * s;
      while (acc >= 1) {
        acc -= 1;
        this.recipes.towerPelted(b.x, b.z, structureTop(b), Math.min(b.w, b.d), b.fort !== null && b.fort.material === 'wood', this.rng.next() * Math.PI * 2);
      }
      this.peltAcc[k] = acc;
    }
  }

  /** Japan's Metsubushi (round 10b): a grey cloud for each new smoke bomb the viewer can see. */
  private smokeBombs(): void {
    const list = smokeClouds(this.world);
    for (let i = 0; i < list.length; i++) {
      const c = list[i]!;
      if (c.id <= this.smokeSeen) continue;
      this.smokeSeen = c.id;
      if (this.fog !== null && !this.fog.friendly(c.owner) && !this.fog.at(c.x, c.z)) continue;
      this.recipes.smokeBomb(c.x, c.z, SMOKE.radius, Math.max(0, c.until - this.world.time));
    }
  }

  /** Smoke and dust into the normal-blend layer (between its begin and end). */
  writeSmoke(layer: BillboardLayer, strategicT: number): void {
    this.smoke.write(layer, strategicT);
  }

  /** Flourishes, rings and sparks into the additive layer (between its begin and end). */
  writeGlow(layer: BillboardLayer, strategicT: number): void {
    this.glow.write(layer, strategicT);
  }

  /** Dust under the squads on a forced march near the focus (sim speedMult above 1, moving). */
  private marching(dt: number, focusX: number, focusZ: number): void {
    const squads = this.world.squads;
    const r2 = MARCH_RANGE * MARCH_RANGE;
    let n = 0;
    for (let i = 0; i < squads.length && n < MARCH_MAX; i++) {
      const sq = squads[i]!;
      if (!(sq.speedMult > MARCH_MULT || stampeding(sq)) || !sq.moving || sq.destroyed || sq.garrison >= 0) continue;
      const ox = sq.anchor.x - focusX;
      const oz = sq.anchor.z - focusZ;
      if (ox * ox + oz * oz > r2) continue;
      if (this.fog !== null && !this.fog.squad(sq)) continue;
      n++;
      this.squadDust(sq, dt);
    }
  }

  private squadDust(sq: Squad, dt: number): void {
    const k = sq.id & (MARCH_TABLE - 1);
    if (this.marchId[k] !== sq.id) {
      this.marchId[k] = sq.id;
      this.marchAcc[k] = this.rng.next();
    }
    // Bigger squads raise more dust, up to twice as much.
    const size = stampeding(sq) ? STAMPEDE_DUST : Math.min(2, 0.5 + sq.soldiers.length / 40);
    let acc = this.marchAcc[k]! + dt * MARCH_RATE * size;
    const list = sq.soldiers;
    while (acc >= 1) {
      acc -= 1;
      const so = list[Math.floor(this.rng.next() * list.length)];
      if (so === undefined || !so.alive || so.speed < MARCH_MIN_SPEED) continue;
      this.recipes.marchDust(so.pos.x, so.pos.z, Math.sin(so.facing), Math.cos(so.facing));
    }
    this.marchAcc[k] = acc;
  }
}
