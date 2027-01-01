// Which model a building is drawn with (docs/TECH.md sections 22.4 and 26.6): its kit nation (the
// owner's; the neutral side's buildings and the map sites take the flavour of their place), its art
// era (the sim's) and its variant (a wonder's own model, the landmark's holder age, a Town Hall's city
// level and the owner's age within the era, play-test round 10). The building
// renderer draws with it (its displayed era trails the sim's while the age-up ring passes); the
// chimney smoke reads the same look to find the model's smoke anchors. Plain TypeScript, no three.js.

import { eraOfAge } from '../../data/ages';
import type { BuildingTypeId } from '../../data/buildings';
import { nationKit, type NationId } from '../../data/nations';
import type { Building } from '../../sim/types';
import type { World } from '../../sim/World';
import { grassLeft } from '../../sim/nations/pasture';
import type { FortRenderer } from '../forts/FortRenderer';
import { PAD_Y } from './kit/parts';
import { inPaddy, PADDY_Y } from './kit/works';
import { siteClip } from './placement';
import { woodlandVariant } from './woodlandProjects';
import { serviceLook, serviceVariant } from './serviceLooks';
import { CASTLE_PALACE_VARIANT, clampEra, hallVariant, hasDistrictModel, HALL_LEVELS, LANDMARK_AGES, NATION_IDS, ornateAge, wonderIndex, wonderOf, type BuildingModel } from './models';


/** Neutral buildings take the flavour of a map site with a nation within this distance (m). */
const FLAVOUR_REACH = 160;
/** A neutral building with no such site takes the nation of its garrison within this distance (m). */
const GARRISON_REACH = 30;

/** A model choice: kit nation, art era and variant (a WONDERS index, a landmark age, a hallVariant, or -1). */
export interface Look {
  nation: NationId;
  era: number;
  variant: number;
}

/** Types whose model never changes with the owner's era (their look is their own). */
export const eraFixed = (t: BuildingTypeId): boolean => t === 'wonder' || t === 'landmark' || t === 'signal_tower' || t === 'dam';
/** Map sites drawn in the flavour of their site, whoever holds them. */
export const siteFlavoured = (t: BuildingTypeId): boolean => t === 'signal_tower' || t === 'dam';

/** Model and placement currently drawn. Fire uses the same roof and tilted field as the renderer. */
export type ShownBuilding = (id: number) => Readonly<{
  model: BuildingModel;
  era: number;
  y: number;
  gx: number;
  gz: number;
  progress: number;
  /** Mean height of a burning roof's broken edge, or 0 while intact. */
  fireCut?: number;
}> | ReturnType<FortRenderer['placedPiece']>;

/**
 * Per world: the eras its building renderer draws with. They trail the sim's while the age-up ring
 * passes, so the chimney smoke reads them to leave the chimneys on screen, not the next era's.
 */
const SHOWN = new WeakMap<World, ShownBuilding>();
export const shownBuilding = (world: World, id: number) => SHOWN.get(world)?.(id);

/** Height of the drawn field under a citizen or hammer stroke, inside its rotated footprint. */
export function fieldSurface(world: World, b: Building, x: number, z: number): number | undefined {
  const field = shownBuilding(world, b.id);
  if (!field || !('y' in field)) return undefined;
  const c = Math.cos(b.rot), s = Math.sin(b.rot);
  const lx = (x - b.x) * c - (z - b.z) * s;
  const lz = (x - b.x) * s + (z - b.z) * c;
  if (Math.abs(lx) > b.w / 2 || Math.abs(lz) > b.d / 2) return undefined;
  const wet = field.model.nation === 'japan' && inPaddy(lx, lz) &&
    (b.state === 'done' || siteClip(field.model.height, field.progress) >= PADDY_Y);
  const ground = field.y + field.gx * lx + field.gz * lz;
  if (field.model.nation === 'inca') {
    // The occupied village faces downslope, with the upper ledges at the rear.
    const z = serviceLook(field.model.variant)?.service === 'in_village' ? -lz : lz;
    const step = Math.min(4, Math.max(0, Math.floor(5 * (z / b.d + .5))));
    const terrace = .38 + .49 * step + .13;
    if (b.state === 'done' || siteClip(field.model.height, field.progress) >= terrace) return ground + terrace;
  }
  return ground + (wet ? PADDY_Y : PAD_Y);
}

/** Register the live placement query, or withdraw it when disposing of this renderer. */
export function publishShownBuildings(world: World, fn: ShownBuilding, on: boolean): void {
  if (on) SHOWN.set(world, fn);
  else if (SHOWN.get(world) === fn) SHOWN.delete(world);
}

/** Landmark ages run 1 to LANDMARK_AGES. */
export function clampAge(age: number): number {
  return age >= LANDMARK_AGES ? LANDMARK_AGES : age <= 1 ? 1 : Math.round(age);
}

export class BuildingLooks {
  /** Owner id to nation and the neutral flag. */
  private readonly ownerNation: NationId[] = [];
  private readonly ownerNeutral: boolean[] = [];

  constructor(private readonly world: World) {
    for (const p of world.players) {
      this.ownerNation[p.id] = nationKit(p.nation);
      this.ownerNeutral[p.id] = p.neutral === true;
    }
  }

  /** The kit nation of an owner (the lobby's), England when unknown. */
  nationOf(owner: number): NationId {
    return this.ownerNation[owner] ?? 'england';
  }

  /** Use the same regional kit for a placement preview, a construction site and its finished model. */
  modelNation(owner: number, type: BuildingTypeId): NationId {
    const native = this.world.players[owner]?.nation;
    return native && hasDistrictModel(native, type) ? native : this.nationOf(owner);
  }

  /** True for the neutral side. */
  neutral(owner: number): boolean {
    return this.ownerNeutral[owner] === true;
  }

  /** The art era the sim has for a building: its own, or its owner's age's. */
  targetEra(b: Building): number {
    if (b.era >= 1) return clampEra(b.era);
    const age = this.world.playerStates[b.owner]?.age ?? 1;
    return eraOfAge(age);
  }

  /**
   * Nation flavour of a neutral building or a map site: the map site with a nation nearest to its city
   * (or itself), within reach; else, for the neutral side, its garrison's nation (pass forts); else a
   * pick from its place, so the signal towers and dams of a map vary.
   */
  flavourOf(b: Building): NationId {
    const world = this.world;
    const city = b.city >= 0 ? world.getCity(b.city) : undefined;
    const x = city !== undefined ? city.x : b.x;
    const z = city !== undefined ? city.z : b.z;
    let best: NationId | null = null;
    let bd = FLAVOUR_REACH * FLAVOUR_REACH;
    const sites = world.map.sites;
    for (let i = 0; i < sites.length; i++) {
      const site = sites[i]!;
      const n = site.nation;
      if (n !== 'japan' && n !== 'egypt' && n !== 'england' && n !== 'rome') continue;
      const d2 = (site.x - x) * (site.x - x) + (site.z - z) * (site.z - z);
      if (d2 < bd) {
        bd = d2;
        best = n;
      }
    }
    if (best !== null) return best;
    // A neutral pass fort has no city-state: it takes the nation of the garrison posted at its door.
    if (this.neutral(b.owner)) {
      let nation: NationId | null = null;
      let gd = GARRISON_REACH * GARRISON_REACH;
      const squads = world.squads;
      for (let i = 0; i < squads.length; i++) {
        const q = squads[i]!;
        if (q.owner !== b.owner || q.destroyed || q.type.role !== 'military') continue;
        const d2 = (q.anchor.x - x) * (q.anchor.x - x) + (q.anchor.z - z) * (q.anchor.z - z);
        if (d2 < gd) {
          gd = d2;
          nation = q.type.nation;
        }
      }
      if (nation !== null) return nation;
    }
    const h = Math.abs((Math.floor(x * 0.37) * 73856093) ^ (Math.floor(z * 0.37) * 19349663));
    return NATION_IDS[h % NATION_IDS.length]!;
  }

  /** The nation, era and variant building `b`'s model has in the sim now, its place's flavour given. */
  lookOf(b: Building, flavour: NationId, out: Look, age = this.world.playerStates[b.owner]?.age ?? 1): Look {
    const neutral = this.neutral(b.owner);
    out.nation = siteFlavoured(b.type) || neutral ? flavour : this.modelNation(b.owner, b.type);
    if (neutral && b.type === 'market' && this.world.getCity(b.city)?.freeCity) out.nation = 'persians';
    out.era = this.targetEra(b);
    if (b.type === 'wonder') {
      const v = wonderIndex(b.variant);
      out.variant = v >= 0 ? v : wonderIndex(wonderOf(out.nation, out.era, -1).id);
    } else if (b.type === 'landmark') {
      // The holder's age; the neutral side (or nobody) shows the stone circle.
      out.variant = neutral ? 1 : clampAge(age);
    } else if (b.type === 'town_hall') {
      // Its city's level (a new city's site: 1) and whether the owner is in the later age of the era.
      const city = b.city >= 0 ? this.world.getCity(b.city) : undefined;
      out.variant = hallVariant(city?.level ?? 1, ornateAge(age));
      if (out.nation === 'byzantines' && b.palace) out.variant += 2 * HALL_LEVELS;
      if (out.nation === 'japan' && b.palace) out.variant = CASTLE_PALACE_VARIANT;
    } else if (out.nation === 'haudenosaunee') {
      out.variant = woodlandVariant(b);
    } else if (out.nation === 'byzantines' && b.floor) {
      out.variant = b.floor;
    } else if (out.nation === 'kievan_rus' && b.sich) {
      out.variant = 1;
    } else if (out.nation === 'mongols' && b.type === 'farm') {
      const grass = grassLeft(this.world, b);
      out.variant = grass < .3 ? 2 : grass < .66 ? 1 : 0;
    } else out.variant = -1;
    if (!neutral && (b.service || b.additions?.length)) {
      out.nation = this.world.players[b.owner]?.nation ?? out.nation;
      out.variant = serviceVariant(out.nation, b.type, out.variant, b.service, b.additions, b);
    }
    return out;
  }

  /** The look of building `b`, working out its place's flavour when it needs one. */
  look(b: Building, out: Look): Look {
    const flavour = siteFlavoured(b.type) || this.neutral(b.owner) ? this.flavourOf(b) : this.nationOf(b.owner);
    return this.lookOf(b, flavour, out);
  }

  /**
   * The look building `b` is drawn with now: its look, at the era the world's building renderer shows
   * it in (behind the sim's until the age-up ring reaches it), or the sim's without a renderer.
   */
  shownLook(b: Building, out: Look): Look {
    this.look(b, out);
    if (eraFixed(b.type)) return out;
    const era = shownBuilding(this.world, b.id)?.era ?? 0;
    if (era >= 1) out.era = era;
    return out;
  }
}
