// Economy effects (docs/TECH.md sections 22.4 and 30): dust while sites are built, a dust burst when a
// building is done, chimney smoke from each model's own chimneys and roof vents, wood chips at woodcutter
// camps and dirt at earthworks (on each worker's beat, the beat his work clip strikes on), golden
// sparkles when trade arrives and a burst of light over the capital when the human player reaches a new
// age. Fixed pools of its own, so a big battle never steals them (and they never thin out battle
// smoke). No allocations per frame.

import type * as THREE from 'three';
import type { Rng } from '../../core/rng';
import type { Building, SimEvent } from '../../sim/types';
import type { World } from '../../sim/World';
import { standLevel } from '../buildings/placement';
import type { BillboardLayer } from './BillboardLayer';
import { ChimneySet } from './chimneys';
import { Debris } from './Debris';
import { EconomyRecipes } from './econRecipes';
import type { FogFilter } from './fog';
import { Puffs } from './Puffs';
import { pulseCount, type StrokeFn, type WorkKind, WorkScan } from './workSites';

/** Pool sizes. The layers that draw these pools must have room for them on top of combat. */
export const ECON_SMOKE_CAP = 768;
export const ECON_GLOW_CAP = 320;
const CHIP_CAP = 160;

/** At and above this strategic zoom small effects are hidden, so ambient work stops emitting. */
const SMALL_HIDE = 0.5;
/** Ambient effects (work dust, chips) show within this distance of the view's ground focus (m). */
const WORK_RANGE = 220;
/** Chimneys smoke within this distance of the focus (the nearest MAX_CHIMNEYS of them). */
const CHIMNEY_RANGE = 260;
/** Seconds between picks of the nearest chimneys (buildings rarely change). */
const CHIMNEY_REFRESH = 0.5;
/** Most work strokes turned into dust or chips per frame. */
const MAX_STROKES = 24;
/** Chance a builder's blow raises dust at his feet, and dust off the rising frame. */
const SITE_DUST_CHANCE = 0.45;
const SCAFFOLD_DUST_CHANCE = 0.15;
/** Chance an axe blow throws chips (sparse). */
const CHIP_CHANCE = 0.55;

export class EconomyEffects {
  readonly smoke: Puffs;
  readonly glow: Puffs;
  readonly chips: Debris;

  private readonly world: World;
  private readonly rng: Rng;
  private readonly recipes: EconomyRecipes;
  private readonly work: WorkScan;
  private readonly chimneys: ChimneySet;
  /** A building's ground line, as the building renderer places its model. */
  private readonly ground = (b: Building): number => standLevel(this.world.map, b);
  private readonly onStroke: StrokeFn = (kind, x, z, dx, dz, b) => this.stroke(kind, x, z, dx, dz, b);
  /** The human player (age-up burst). */
  private readonly human: number;
  /** The viewer's fog of war: no chimney smoke or work at enemy buildings the viewer cannot see (null: none). */
  private readonly fog: FogFilter | null;
  /** Sim time handled up to (work strokes and chimney puffs are timed by sim time). */
  private lastT: number;
  private refreshIn = 0;

  constructor(scene: THREE.Scene, world: World, rng: Rng, fog: FogFilter | null = null) {
    this.world = world;
    this.rng = rng;
    this.fog = fog;
    this.smoke = new Puffs(ECON_SMOKE_CAP, rng);
    this.glow = new Puffs(ECON_GLOW_CAP, rng);
    this.chips = new Debris(scene, CHIP_CAP, rng);
    this.recipes = new EconomyRecipes(world, this.smoke, this.glow, this.chips, rng);
    this.work = new WorkScan(world);
    this.chimneys = new ChimneySet(world);
    let human = 0;
    for (const p of world.players) {
      if (p.isHuman) {
        human = p.id;
        break;
      }
    }
    this.human = human;
    this.lastT = world.time;
  }

  /** Smoke anchors smoking now (nearest the view). */
  get chimneyCount(): number {
    return this.chimneys.count;
  }

  /** React to an economy event (Effects passes on 'buildingDone', 'tradeArrived' and 'ageUp'). */
  handle(e: SimEvent): void {
    switch (e.kind) {
      case 'buildingDone': {
        const b = this.world.getBuilding(e.building);
        if (b !== undefined) this.recipes.buildingDone(b);
        break;
      }
      case 'tradeArrived':
        this.recipes.tradeSparkle(e.x, e.z);
        break;
      case 'ageUp':
        // The buildings module draws the expanding ring; this adds the light.
        if (e.owner === this.human) this.recipes.ageUpBurst(e.x, e.z);
        break;
      default:
        break;
    }
  }

  /**
   * Age the pools, then emit chimney smoke and work dust and chips for the sim time passed since the
   * last call, around the view's ground focus (focusX, focusZ). `now` is the sim time the units are
   * drawn at (between the last two ticks), so the strokes fall with the blows on screen.
   */
  update(dt: number, focusX: number, focusZ: number, strategicT: number, now = this.world.time): void {
    this.smoke.update(dt);
    this.glow.update(dt);
    this.chips.update(dt);
    const t0 = this.lastT;
    const t1 = now > t0 ? now : t0;
    this.lastT = t1;
    this.refreshIn -= dt;
    if (strategicT >= SMALL_HIDE) {
      // Too far to see: emit nothing, and pick chimneys afresh on the way back in.
      this.refreshIn = 0;
      return;
    }
    if (!(t1 > t0)) return;
    const world = this.world;
    const ch = this.chimneys;
    if (this.refreshIn <= 0) {
      this.refreshIn = CHIMNEY_REFRESH;
      ch.refresh(world.buildings, focusX, focusZ, CHIMNEY_RANGE, this.ground);
    }
    for (let i = 0; i < ch.count; i++) {
      if (pulseCount(t0, t1, ch.period[i]!, ch.phase[i]!) <= 0) continue;
      const b = world.getBuilding(ch.ids[i]!);
      if (b === undefined || b.state !== 'done' || (this.fog !== null && !this.fog.building(b))) continue;
      this.recipes.chimney(ch.x[i]!, ch.y[i]!, ch.z[i]!);
    }
    this.work.scan(t0, t1, focusX, focusZ, WORK_RANGE, this.onStroke, MAX_STROKES);
  }

  /** Smoke and dust into the normal-blend layer (between its begin and end). */
  writeSmoke(layer: BillboardLayer, strategicT: number): void {
    this.smoke.write(layer, strategicT);
  }

  /** Sparkles and light into the additive layer (between its begin and end). */
  writeGlow(layer: BillboardLayer, strategicT: number): void {
    this.glow.write(layer, strategicT);
  }

  /** Draw the chips (hidden when `visible` is false). */
  writeChips(visible: boolean): void {
    this.chips.write(visible);
  }

  dispose(): void {
    this.chips.dispose();
  }

  private stroke(kind: WorkKind, x: number, z: number, dx: number, dz: number, b: Building): void {
    if (this.fog !== null && !this.fog.building(b)) return;
    const rng = this.rng;
    if (kind === 'chop') {
      if (rng.next() < CHIP_CHANCE) this.recipes.chips(x, z, dx, dz);
    } else if (kind === 'hoe') {
      // Earthworks: a spadeful of dirt (fields are quiet and clean).
      if (rng.next() < SITE_DUST_CHANCE) this.recipes.dirt(x, z, dx, dz);
    } else if (kind === 'hammer') {
      if (rng.next() < SITE_DUST_CHANCE) this.recipes.siteDust(b, x, z, dx, dz);
      if (b.state === 'site' && rng.next() < SCAFFOLD_DUST_CHANCE) this.recipes.scaffoldDust(b);
    }
    // Pick blows at mines are heard, not seen.
  }
}
