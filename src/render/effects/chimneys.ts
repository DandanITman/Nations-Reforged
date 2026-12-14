// Chimney smoke sources (docs/TECH.md sections 22.4 and 30): finished buildings smoke gently from the
// smoke anchors of the model they are drawn with (the building kit's chimney tops and roof vents per
// type, nation and era, render/buildings/models.ts smokeAnchors), so the smoke always leaves a
// chimney or a vent; models without a hearth do not smoke. Plain TypeScript. Keeps only the anchors
// nearest the view, so the smoke stays sparse and its cost is capped however big the empire grows.

import { BUILDINGS, type BuildingTypeId } from '../../data/buildings';
import { BuildingLooks, type Look } from '../buildings/looks';
import { knownSmokeAnchors, smokeAnchors } from '../buildings/models';
import type { Building } from '../../sim/types';
import type { World } from '../../sim/World';
import { hash01 } from '../workBeat';

/** Seconds between puffs of a hearth by building type: busy halls and forges puff faster. */
export const SMOKE_PERIOD: Partial<Record<BuildingTypeId, number>> = {
  town_hall: 0.75,
  barracks: 1.1,
  siege_works: 0.9,
  market: 1.4,
  mine: 1.0,
  // Play-test round 10b: a Forge with nothing to research keeps a low fire.
  forge: 1.8,
};
const DEFAULT_PERIOD = 1.2;
/** A Forge at work (a research runs) smokes thick: its bellows drive the fire (render/forgeWork.ts). */
export const FORGE_BUSY_PERIOD = 0.4;

/** Most anchors smoking at once (the nearest to the view). */
export const MAX_CHIMNEYS = 24;
/** Models whose anchors are worked out from the kit per refresh when no renderer built them yet. */
const GENERATE_PER_REFRESH = 1;

/** The ground line a building's model stands on (the renderer's placement level). */
export type GroundFn = (b: Building) => number;

/**
 * Types that never smoke (wall pieces, fields, monuments and map sites): skipped without a look. The
 * others' models are authored at their type's footprint (wonders and landmarks, sized by their own
 * defs, are among these).
 */
const SMOKELESS: ReadonlySet<BuildingTypeId> = new Set<BuildingTypeId>(['wall', 'gate', 'tower', 'farm', 'wonder', 'landmark', 'signal_tower', 'dam']);

export class ChimneySet {
  /** Anchors in use, nearest first. */
  count = 0;
  readonly ids = new Int32Array(MAX_CHIMNEYS);
  readonly x = new Float32Array(MAX_CHIMNEYS);
  readonly y = new Float32Array(MAX_CHIMNEYS);
  readonly z = new Float32Array(MAX_CHIMNEYS);
  readonly period = new Float32Array(MAX_CHIMNEYS);
  readonly phase = new Float32Array(MAX_CHIMNEYS);
  private readonly d2 = new Float32Array(MAX_CHIMNEYS);
  private readonly looks: BuildingLooks;
  private readonly look: Look = { nation: 'england', era: 1, variant: -1 };

  constructor(world: World) {
    this.looks = new BuildingLooks(world);
  }

  /**
   * Pick the smoke anchors of finished buildings nearest (cx, cz), within `range` m, up to
   * MAX_CHIMNEYS; `ground` gives each building's ground line.
   */
  refresh(buildings: readonly Building[], cx: number, cz: number, range: number, ground: GroundFn): void {
    const r2 = range * range;
    let n = 0;
    let generate = GENERATE_PER_REFRESH;
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i]!;
      if (b.state !== 'done' || SMOKELESS.has(b.type)) continue;
      const dx = b.x - cx;
      const dz = b.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 > r2 || (n === MAX_CHIMNEYS && d2 >= this.d2[n - 1]!)) continue;
      // The model on screen: during an age-up it keeps the old era until the ring reaches it.
      const look = this.looks.shownLook(b, this.look);
      let vents = knownSmokeAnchors(b.type, look.nation, look.era, look.variant);
      if (vents === undefined) {
        // A model nobody has drawn yet (no renderer, or out of its reach): work it out, a few per refresh.
        if (generate <= 0) continue;
        generate--;
        vents = smokeAnchors(b.type, look.nation, look.era, look.variant);
      }
      if (vents.length === 0) continue;
      const def = BUILDINGS[b.type];
      const kx = b.w > 0 ? b.w / def.w : 1;
      const kz = b.d > 0 ? b.d / def.d : 1;
      const c = Math.cos(b.rot);
      const s = Math.sin(b.rot);
      const gy = ground(b);
      const per = b.type === 'forge' && b.research !== null ? FORGE_BUSY_PERIOD : (SMOKE_PERIOD[b.type] ?? DEFAULT_PERIOD);
      for (let v = 0; v < vents.length; v += 3) {
        if (n === MAX_CHIMNEYS && d2 >= this.d2[n - 1]!) break;
        // Insert sorted (the farthest drops off the end when full).
        let k = n < MAX_CHIMNEYS ? n++ : n - 1;
        while (k > 0 && this.d2[k - 1]! > d2) {
          this.move(k - 1, k);
          k--;
        }
        const lx = vents[v]! * kx;
        const lz = vents[v + 2]! * kz;
        this.d2[k] = d2;
        this.ids[k] = b.id;
        // Local +x is (cos f, -sin f), forward is (sin f, cos f) (TECH section 4).
        this.x[k] = b.x + lx * c + lz * s;
        this.z[k] = b.z - lx * s + lz * c;
        this.y[k] = gy + vents[v + 1]!;
        const seed = b.id * 8 + v / 3;
        this.period[k] = per * (0.85 + 0.3 * hash01(seed, 11));
        this.phase[k] = per * hash01(seed, 12);
      }
    }
    this.count = n;
  }

  private move(from: number, to: number): void {
    this.d2[to] = this.d2[from]!;
    this.ids[to] = this.ids[from]!;
    this.x[to] = this.x[from]!;
    this.y[to] = this.y[from]!;
    this.z[to] = this.z[from]!;
    this.period[to] = this.period[from]!;
    this.phase[to] = this.phase[from]!;
  }
}
