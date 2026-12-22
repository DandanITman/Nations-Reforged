// Building model cache (docs/TECH.md 22.4, 23.4 and 26.6): every BuildingTypeId for 4 nations and 4 art
// eras, built lazily on first use and kept. Each model is one merged geometry. Construction sites add
// scaffolding and a dirt patch; razed buildings get a rubble model; farms get a crop layer per nation.
// Standalone forts have their own kit (kit/standalone.ts). Wall pieces are drawn by render/forts at
// their own size; the models here are their nominal-size stand-ins (placement ghosts, tools).
//
// Smoke anchors (TECH 30): the kit marks each model's chimney tops and roof vents (Mesher.vent); every
// model built records them per key, and `smokeAnchors` hands them to the chimney smoke (building the
// model's geometry once when no renderer has built it yet).
//
// Milestone 7 adds model variants past the (type, nation, era) keys: one model per wonder (a 'wonder'
// building picks it by Building.variant, its WonderDef id; the model is the wonder's own, whoever owns
// it) and one per landmark holder age and nation (the evolving landmark). Signal towers and dams are
// map sites: one model per nation flavour, drawn in era 2 stone whatever the age.
//
// Play-test round 10: the Town Hall has a model per nation, art era, city level (1 to 5) and age within
// the era (plain, or ornate in the later age of an era), keyed after the landmarks; its variant packs the
// level and the ornate flag (hallVariant). Without a variant it shows level HALL_DEFAULT_LEVEL, plain.

import { EXPANSION_IDS, nationKit } from '../../data/nations';
import { nativeModel, hasNative } from './kit/nativeModels';
import { woodlandVariants } from './woodlandProjects';
import { serviceLook } from './serviceLooks';
import { serviceModel, serviceDetails } from './kit/services';
import { arcades, hasUrban, imperialHall, imperialDistrict } from './kit/urban';
import { hasRus, rus } from './kit/rus';
import { steppe, hasSteppe } from './kit/steppe';
import * as THREE from 'three';
import { eraOfAge } from '../../data/ages';
import { BUILDINGS, type BuildingTypeId } from '../../data/buildings';
import type { NationId } from '../../data/nations';
import { WONDERS, type WonderDef } from '../../data/wonders';
import { campSite, siegeCamp } from './kit/camp';
import { market, library, university, temple } from './kit/civic';
import { townHall } from './kit/townHall';
import { buildCrops } from './kit/crops';
import { bridgeFrame, brokenBridge } from './kit/drawbridge';
import { landmark } from './kit/landmarks';
import { barracks, siegeWorks, stable } from './kit/military';
import { Layer, Mesher } from './kit/Mesher';
import { shadeArchitecture } from './finish';
import { FOUNDATION, PAD_Y } from './kit/parts';
import { dam, damRuin, signalTower, SITE_ERA } from './kit/sites';
import { COMMON, mix, localStyleOf, styleOf, tone, type Style } from './kit/style';
import { wonder, wonderStyle } from './kit/wonders';
import { house } from './kit/house';
import { forge } from './kit/forge';
import { castraPraetoria, royalKeep } from './kit/signatures';
import { relayStation, royalStables } from './kit/signaturesEast';
import { farm, farmWorkRails, fieldRows, mine, woodcutter } from './kit/works';
import { borderFort, riverFort, siegeFort, supplyFort, watchFort } from './kit/standalone';
import { gate } from '../forts/kit/gates';
import { rng } from '../forts/kit/geom';
import { tower } from '../forts/kit/towers';
import { wallSegment } from '../forts/kit/walls';
import { lookOf } from '../forts/look';

export const TYPE_IDS = Object.keys(BUILDINGS) as BuildingTypeId[];
export const NATION_IDS: readonly NationId[] = ['japan', 'egypt', 'england', 'rome'];
export const ERAS = 4;
/** Number of plain model keys (type x nation x era). */
export const MODEL_KEYS = TYPE_IDS.length * NATION_IDS.length * ERAS;
/** Landmark looks: one per holder age 1 to 5 (data/objectives LANDMARK). */
export const LANDMARK_AGES = 5;
/** Town Hall looks (play-test round 10): city levels 1 to 5, each plain or ornate. */
export const HALL_LEVELS = 5;
export const CASTLE_PALACE_VARIANT = 2 * HALL_LEVELS;
/** The level a Town Hall model shows without a variant (tools, tests, the plain model key). */
export const HALL_DEFAULT_LEVEL = 3;
/** Variant keys follow the plain ones: every wonder, then landmark ages x nations, then Town Hall looks. */
const WONDER_BASE = MODEL_KEYS;
const LANDMARK_BASE = WONDER_BASE + WONDERS.length;
const HALL_BASE = LANDMARK_BASE + LANDMARK_AGES * NATION_IDS.length;
/** Shared-kit buildings that an expansion nation builds in its own materials (kit/style localStyleOf). */
const LOCAL_TYPES: ReadonlySet<BuildingTypeId> = new Set<BuildingTypeId>([
  'mine', 'woodcutter', 'stable', 'siege_works', 'siege_camp', 'watch_fort', 'border_fort', 'supply_fort', 'siege_fort', 'river_fort',
]);
/** True when a nation has its own model of a type. */
const ownKit = (n: NationId, t: BuildingTypeId): boolean => hasSteppe(n, t) || hasNative(n, t) || hasUrban(n, t) || hasRus(n, t);
/** The materials of a type: the nation's own on the shared kit, else the source kit's. */
const matsOf = (t: BuildingTypeId, n: NationId, era: number): Style =>
  LOCAL_TYPES.has(t) && !ownKit(n, t) ? localStyleOf(n, clampEra(era)) : styleOf(n, clampEra(era));
/** Expansion districts share the regular kit's keys except for their custom meshes. */
const districtKeys = new Map<NationId, Map<BuildingTypeId, number>>();
function variations(nation: NationId, type: BuildingTypeId): number {
  if (nation === 'byzantines' && type !== 'farm') return type === 'town_hall' ? HALL_LEVELS * 4 : 3;
  if (nation === 'kievan_rus' && type === 'stable') return 2;
  if (type === 'town_hall') return 2 * HALL_LEVELS;
  if (nation === 'haudenosaunee') return woodlandVariants(type);
  return nation === 'mongols' && type === 'farm' ? 3 : 1;
}
const grassVariant = (v: number) => v >= 2 ? 2 : v >= 1 ? 1 : 0;
const PALACE_KEY = HALL_BASE + NATION_IDS.length * ERAS * 2 * HALL_LEVELS;
let nextKey = PALACE_KEY + 1;
for (const n of EXPANSION_IDS) {
  const keys = new Map<BuildingTypeId, number>();
  districtKeys.set(n, keys);
  for (const t of TYPE_IDS) if (ownKit(n, t) || LOCAL_TYPES.has(t)) {
    keys.set(t, nextKey);
    nextKey += ERAS * variations(n, t);
  }
}
export const hasDistrictModel = (n: NationId, t: BuildingTypeId): boolean => districtKeys.get(n)?.has(t) ?? false;
/** Pastures, terraces and native gardens already include their vegetation in the main mesh. */
export const hasCropRows = (n: NationId): boolean => !hasNative(n, 'farm') && !hasSteppe(n, 'farm');
/** Initial size of the caches. Composite districts append four keys lazily. */
export let KEY_COUNT = nextKey;
const serviceKeys = new Map<number, number>();

const TYPE_INDEX = new Map<BuildingTypeId, number>(TYPE_IDS.map((t, i) => [t, i]));
const NATION_INDEX = new Map<NationId, number>(NATION_IDS.map((n, i) => [n, i]));
const WONDER_INDEX = new Map<string, number>(WONDERS.map((w, i) => [w.id, i]));

export const typeIndex = (t: BuildingTypeId): number => TYPE_INDEX.get(t) ?? 0;
export const nationIndex = (n: NationId): number => NATION_INDEX.get(nationKit(n)) ?? 0;
export const clampEra = (era: number): number => (era >= 4 ? 4 : era <= 1 ? 1 : Math.round(era));
const clampAge = (age: number): number => (age >= LANDMARK_AGES ? LANDMARK_AGES : age <= 1 ? 1 : Math.round(age));

/** Dense key of a plain (type, nation, era) model. */
export function modelKey(type: BuildingTypeId, nation: NationId, era: number): number {
  return (typeIndex(type) * NATION_IDS.length + nationIndex(nation)) * ERAS + clampEra(era) - 1;
}

/** Index of a wonder id in WONDERS, or -1. */
export function wonderIndex(id: string | null | undefined): number {
  return id === null || id === undefined ? -1 : (WONDER_INDEX.get(id) ?? -1);
}

/**
 * The wonder a 'wonder' model shows for a variant (a WONDERS index): itself when valid, else the
 * nation's wonder of the art era (eras 1 to 3; era 4 and up: its Great Wonder). Placement ghosts and
 * wonders without a variant use the fallback.
 */
export function wonderOf(nation: NationId, era: number, variant: number): WonderDef {
  if (variant >= 0 && variant < WONDERS.length) return WONDERS[variant]!;
  const e = clampEra(era);
  const want = e >= 4 ? 0 : e;
  return WONDERS.find((w) => w.nation === nation && w.era === want) ?? WONDERS.find((w) => w.nation === nation) ?? WONDERS[0]!;
}

/** A Town Hall variant: city `level` (1 to 5, clamped) and the ornate flag (the later age of an art era). */
export function hallVariant(level: number, ornate: boolean): number {
  const lv = level >= HALL_LEVELS ? HALL_LEVELS : level <= 1 ? 1 : Math.round(level);
  return lv - 1 + (ornate ? HALL_LEVELS : 0);
}

/** The variant itself, or the default look's for -1 (and anything out of range). */
const hallOf = (variant: number): number => (variant >= 0 && variant < 2 * HALL_LEVELS ? Math.floor(variant) : HALL_DEFAULT_LEVEL - 1);
/** City level a Town Hall variant shows (HALL_DEFAULT_LEVEL without one). */
export const hallLevel = (variant: number): number => (hallOf(variant) % HALL_LEVELS) + 1;
/** True when a Town Hall variant is the ornate look. */
export const hallOrnate = (variant: number): boolean => hallOf(variant) >= HALL_LEVELS;

/**
 * True when `age` is the later age of its art era (Classical, Gunpowder, Industrial, Information): the
 * Town Hall adds its ornaments (gold, colour bands, standards) then.
 */
export function ornateAge(age: number): boolean {
  return age > 1 && eraOfAge(age - 1) === eraOfAge(age);
}

/** Landmark age shown for a variant (1 to 5); without one, an age that suits the art era. */
function landmarkAge(era: number, variant: number): number {
  if (variant >= 1) return clampAge(variant);
  return [1, 3, 4, 5][clampEra(era) - 1]!;
}

/**
 * Dense key of a model. `variant` is -1 for a plain model, a WONDERS index for wonders, the holder
 * age (1 to 5) for landmarks and a hallVariant for Town Halls. Wonders key on the wonder alone (not the
 * owner's nation or era).
 */
export function variantKey(type: BuildingTypeId, nation: NationId, era: number, variant = -1): number {
  const details = serviceLook(variant);
  if (details && details.nation === nation && details.type === type) {
    let start = serviceKeys.get(variant);
    if (start === undefined) {
      start = KEY_COUNT;
      KEY_COUNT += ERAS;
      serviceKeys.set(variant, start);
    }
    return start + clampEra(era) - 1;
  }
  const district = districtKeys.get(nation)?.get(type);
  if (district !== undefined) {
    const count = variations(nation, type);
    const form = type === 'town_hall' ? (variant >= 0 && variant < count ? Math.floor(variant) : hallOf(variant)) :
      Math.min(count - 1, Math.max(0, Math.floor(variant)));
    return district + (clampEra(era) - 1) * count + form;
  }
  if (type === 'wonder') return WONDER_BASE + wonderIndex(wonderOf(nation, era, variant).id);
  if (type === 'landmark') return LANDMARK_BASE + (landmarkAge(era, variant) - 1) * NATION_IDS.length + nationIndex(nation);
  if (type === 'town_hall' && nation === 'japan' && variant === CASTLE_PALACE_VARIANT) return PALACE_KEY;
  if (type === 'town_hall') return HALL_BASE + (nationIndex(nation) * ERAS + clampEra(era) - 1) * 2 * HALL_LEVELS + hallOf(variant);
  if (type === 'signal_tower' || type === 'dam') return modelKey(type, nation, SITE_ERA);
  return modelKey(type, nation, era);
}

/** Footprint a model is authored for (m): its WonderDef size for wonders, else its type's. */
export function modelSize(type: BuildingTypeId, nation: NationId, era: number, variant = -1): { w: number; d: number } {
  if (type === 'wonder') {
    const def = wonderOf(nation, era, variant);
    return { w: def.w, d: def.d };
  }
  const def = BUILDINGS[type];
  return { w: def.w, d: def.d };
}

export interface BuildingModel {
  readonly key: number;
  readonly type: BuildingTypeId;
  readonly nation: NationId;
  readonly era: number;
  /** -1, a WONDERS index (wonders), the holder age (landmarks) or a hallVariant (Town Halls). */
  readonly variant: number;
  /** Footprint the model is authored for (m); placed buildings stretch it to Building.w and d. */
  readonly w: number;
  readonly d: number;
  /** position, normal, color and bInfo (paint, layer, sway). */
  readonly geometry: THREE.BufferGeometry;
  /** Top of the model above its ground line (m). */
  readonly height: number;
  /** Culling sphere: centre (0, centerY, 0) and radius. */
  readonly centerY: number;
  readonly radius: number;
  readonly triangles: number;
  /** Footprint fit: 1 when the authored model already sits inside its footprint. */
  readonly fit: number;
  /** Main body boxes (x0, z0, x1, z1, top) in model space, for scaffolding. */
  readonly bodies: readonly number[];
  /** Smoke anchors (x, y, z triples in model space): its chimney tops and roof vents. */
  readonly vents: Float32Array;
  readonly arrowPorts: readonly number[];
}

/** Smoke anchors by model key, recorded as models are built (or generated for them on demand). */
const VENTS: (Float32Array | undefined)[] = new Array(KEY_COUNT);
const NO_VENTS = new Float32Array(0);

/**
 * The smoke anchors of a model when they are known already (its model was built, or asked for
 * before), else undefined. Never builds anything.
 */
export function knownSmokeAnchors(type: BuildingTypeId, nation: NationId, era: number, variant = -1): Float32Array | undefined {
  return VENTS[variantKey(type, nation, era, variant)];
}

/**
 * Smoke anchors of a building model per type, nation, era (and variant): x, y, z triples in model
 * space (the front faces +z, y up from the ground line), one per chimney top or roof vent; empty when
 * the model has no hearth. Runs the kit generator once when the model was never built (a few ms).
 */
export function smokeAnchors(type: BuildingTypeId, nation: NationId, era: number, variant = -1): Float32Array {
  const k = variantKey(type, nation, era, variant);
  const known = VENTS[k];
  if (known !== undefined) return known;
  const v = ventsOf(generate(type, nation, era, variant).m);
  VENTS[k] = v;
  return v;
}

function ventsOf(m: Mesher): Float32Array {
  return m.vents.length > 0 ? Float32Array.from(m.vents) : NO_VENTS;
}

type Gen = (m: Mesher, s: Style, w: number, d: number) => void;

const GENERATORS: Record<BuildingTypeId, Gen> = {
  // Variant type: generateRaw passes the level and the ornate flag; this is the default look.
  town_hall: (m, s, w, d) => townHall(m, s, w, d, HALL_DEFAULT_LEVEL, false),
  farm,
  woodcutter,
  mine,
  market,
  library,
  university,
  barracks,
  stable,
  siege_works: siegeWorks,
  temple,
  // Wall pieces at their style's nominal size (render/forts draws placed pieces at their own size).
  wall: (m, s, w) => {
    const l = lookOf(s.nation, s.era);
    wallSegment(m, l, w, l.wallT, l.wallH, 0, rng(11));
  },
  gate: (m, s, w) => {
    const l = lookOf(s.nation, s.era);
    gate(m, l, w, l.gateD, l.wallH, 0, rng(12), 0);
  },
  tower: (m, s) => {
    const l = lookOf(s.nation, s.era);
    tower(m, l, l.towerS, l.towerH, 0, rng(13));
  },
  watch_fort: watchFort,
  border_fort: borderFort,
  supply_fort: supplyFort,
  siege_fort: siegeFort,
  river_fort: riverFort,
  // Variant types dispatch in generateRaw; these keep the table complete.
  wonder: (m, s, w, d) => wonder(m, wonderOf(s.nation, s.era, -1), w, d),
  signal_tower: signalTower,
  landmark: (m, s, w, d) => landmark(m, s.nation, landmarkAge(s.era, -1), w, d),
  dam,
  // The lifting deck and winch chains move independently (Drawbridge.ts).
  drawbridge: bridgeFrame,
  // A ditch piece's two spoil banks (render/forts/ditches.ts draws placed pieces, trench and water).
  ditch: (m, _s, w, d) => {
    const hw = w / 2;
    const hd = d / 2;
    m.set(COMMON.soil).box(-hw, 0, -hd - 0.9, hw, 0.35, -hd);
    m.set(COMMON.soil).box(-hw, 0, hd, hw, 0.35, hd + 0.9);
  },
  // Play-test round 5: a general's siege camp (kit/camp.ts).
  siege_camp: siegeCamp,
  // Play-test round 6: a small house per nation and era (kit/house.ts).
  house,
  // Play-test round 10b: the Forge, a smithy and its work yard per nation and era (kit/forge.ts).
  forge,
  // Play-test round 10b: the signature buildings, each in its own nation's materials (kit/signatures.ts).
  royal_keep: royalKeep,
  castra: castraPraetoria,
  relay_station: relayStation,
  royal_stables: royalStables,
};

/** Room kept between geometry and the footprint edge (m). */
const EDGE = 0.02;

/** Run a type's generator as authored (no footprint fit). For tests and tools. */
export function generateRaw(type: BuildingTypeId, nation: NationId, era: number, variant = -1): Mesher {
  const detail = serviceLook(variant);
  if (detail && detail.nation === nation && detail.type === type) {
    const { w, d } = modelSize(type, nation, era);
    const s = styleOf(nation, clampEra(era));
    // Seed from the host, so upgrading doesn't change the tint of existing stones.
    const m = serviceModel(detail, s, w, d) ?? generateRaw(type, nation, era, detail.base);
    serviceDetails(m, detail, s, w, d);
    return m;
  }
  const { w, d } = modelSize(type, nation, era, variant);
  const m = new Mesher(variantKey(type, nation, era, variant) * 7919 + 13);
  if (hasRus(nation, type)) {
    rus(m, styleOf(nation, clampEra(era)), type, w, d, variant);
    return m;
  }
  if (hasUrban(nation, type)) {
    const s = styleOf('rome', clampEra(era));
    if (type === 'town_hall') {
      const palace = variant >= 2 * HALL_LEVELS;
      const v = palace ? variant - 2 * HALL_LEVELS : variant;
      imperialHall(m, s.era, w, d, hallLevel(v), hallOrnate(v), palace);
    } else {
      // Keep the projecting cornice inside the original lot. The slab above
      // must sit behind the arcade faces, without rescaling the smith's yard.
      const floor = type === 'farm' ? 0 : grassVariant(variant);
      const inset = floor ? .6 : 0;
      const lift = floor ? arcades(m, type, w - inset, d - inset, floor) : 0;
      m.push().move(0, lift, 0);
      imperialDistrict(m, s, type, w - inset, d - inset, floor);
      m.pop();
    }
    return m;
  }
  if (hasDistrictModel(nation, type)) {
    const s = styleOf(nation, clampEra(era));
    if (steppe(m, s, nation, type, w, d, variant) || nativeModel(m, s, nation, type, w, d, variant)) return m;
  }
  if (type === 'wonder') wonder(m, wonderOf(nation, era, variant), w, d);
  else if (type === 'landmark') landmark(m, nation, landmarkAge(era, variant), w, d);
  else if (type === 'signal_tower' || type === 'dam') GENERATORS[type](m, styleOf(nation, SITE_ERA), w, d);
  else if (type === 'town_hall' && nation === 'japan' && variant === CASTLE_PALACE_VARIANT) {
    townHall(m,styleOf('japan',3),w,d,5,true,true);
  } else if (type === 'town_hall') townHall(m, styleOf(nation, clampEra(era)), w, d, hallLevel(variant), hallOrnate(variant));
  else GENERATORS[type](m, matsOf(type, nation, era), w, d);
  return m;
}

/** Run a type's generator and fit the result inside its footprint. */
function generate(type: BuildingTypeId, nation: NationId, era: number, variant: number): { m: Mesher; fit: number } {
  const { w, d } = modelSize(type, nation, era, variant);
  const m = generateRaw(type, nation, era, variant);
  const min = new THREE.Vector3();
  const max = new THREE.Vector3();
  m.bounds(min, max);
  const kx = Math.min(1, (w / 2 - EDGE) / Math.max(1e-6, Math.abs(min.x), Math.abs(max.x)));
  const kz = Math.min(1, (d / 2 - EDGE) / Math.max(1e-6, Math.abs(min.z), Math.abs(max.z)));
  if (kx < 1 || kz < 1) m.scaleXZ(kx, kz);
  return { m, fit: Math.min(kx, kz) };
}

/** The (nation, era) a model's materials come from: a wonder's own, else the asked ones. */
function lookNation(type: BuildingTypeId, nation: NationId, era: number, variant: number): [NationId, number, number] {
  const detail = serviceLook(variant);
  if (detail && detail.nation === nation && detail.type === type) return [nation, clampEra(era), variant];
  if (nation === 'haudenosaunee' && woodlandVariants(type) > 1) return [nation, clampEra(era), Math.max(0, variant)];
  if ((hasUrban(nation, type) || (nation === 'kievan_rus' && type === 'stable')) && variant >= 0) return [nation, clampEra(era), variant];
  if (type === 'wonder') {
    const def = wonderOf(nation, era, variant);
    return [def.nation, wonderStyle(def).era, wonderIndex(def.id)];
  }
  if (type === 'landmark') return [nation, clampEra(era), landmarkAge(era, variant)];
  if (type === 'signal_tower' || type === 'dam') return [nation, SITE_ERA, -1];
  if (type === 'town_hall') return [nation, clampEra(era), hallOf(variant)];
  if (type === 'farm' && nation === 'mongols') return [nation, clampEra(era), grassVariant(variant)];
  return [nation, clampEra(era), -1];
}

function finish(m: Mesher, type: BuildingTypeId, nation: NationId, era: number, variant: number, fit: number): BuildingModel {
  const out = m.buildArchitecture();
  shadeArchitecture(out.geometry);
  const height = Math.max(0.5, out.max.y);
  const centerY = height / 2;
  const ex = Math.max(Math.abs(out.min.x), Math.abs(out.max.x));
  const ez = Math.max(Math.abs(out.min.z), Math.abs(out.max.z));
  const [n, e, v] = lookNation(type, nation, era, variant);
  const size = modelSize(type, nation, era, variant);
  out.geometry.name = `building:${type}:${n}:${e}${v >= 0 ? `:${v}` : ''}`;
  return {
    key: variantKey(type, nation, era, variant),
    type,
    nation: n,
    era: e,
    variant: v,
    w: size.w,
    d: size.d,
    geometry: out.geometry,
    height,
    centerY,
    radius: Math.sqrt(ex * ex + ez * ez + centerY * centerY),
    triangles: out.triangles,
    fit,
    bodies: m.bodies.slice(),
    vents: ventsOf(m),
    arrowPorts: m.arrowPorts.slice(),
  };
}

/** Build one model (no cache). Records its smoke anchors. */
export function buildModel(type: BuildingTypeId, nation: NationId, era: number, variant = -1): BuildingModel {
  const { m, fit } = generate(type, nation, era, variant);
  const out = finish(m, type, nation, era, variant, fit);
  VENTS[out.key] = out.vents;
  return out;
}

/**
 * The construction site of a model: the model itself (clipped by the renderer as it rises), plus
 * scaffolding around its bodies, a dirt patch and building materials (site layer, never clipped).
 * Wonder sites get scaffolding up to their full height around more bodies, and a crane.
 */
export function buildSiteModel(type: BuildingTypeId, nation: NationId, era: number, variant = -1): BuildingModel {
  const { m, fit } = generate(type, nation, era, variant);
  const [sn, se] = lookNation(type, nation, era, variant);
  const s = matsOf(type, sn, se);
  const size = modelSize(type, nation, era, variant);
  const big = type === 'wonder';
  m.layer = Layer.Site;
  m.jitter = 0.06;
  const hw = size.w / 2 - 0.1;
  const hd = size.d / 2 - 0.1;
  if (type === 'farm') {
    // Frame the shed from the moment the plot is ordered. Leave the field open for the crew.
    const [x0, z0, x1, z1, top] = m.bodies;
    if (m.bodies.length) scaffold(m, s, x0, z0, x1, z1, top, hw, hd, 2.55);
    else {
      // A temporary timber frame marks the crew's workplace on beds with no permanent shed.
      scaffold(m, s, -5.8, 3.6, -3.3, 5.6, 1.5, hw, hd, 2.55);
      // The round garden's raised soil is above the clip plane at the start of construction.
      if (nation === 'haudenosaunee') m.set(COMMON.soil).cyl(0, 0, 0, PAD_Y, 6.9, 6.9, 36);
    }
    if (hasCropRows(nation)) {
      farmWorkRails(m, s);
      // Mark the rows above the soil. The pasture and round garden don't have rectangular furrows.
      const y = PAD_Y + 0.022;
      m.set(mix(COMMON.soilLight, COMMON.dirt, 0.5));
      for (const [z, a, b] of fieldRows(sn)) {
        m.quad([a, y, z - 0.19], [b, y, z - 0.19], [b, y, z + 0.19], [a, y, z + 0.19], [0, 1, 0]);
      }
    }
    // Stacked boards on two bearers beside the frame, clear of the row lanes.
    m.set(s.timber);
    for (const x of [-1.58, -0.18]) m.block(x, PAD_Y, hd - 0.75, 0.18, 0.2, 0.96);
    for (let i = 0; i < 4; i++) {
      m.set(i % 2 === 0 ? s.fresh : tone(s.fresh, 0.8));
      m.block(-0.9 + i * 0.045, PAD_Y + 0.2 + i * 0.16, hd - 0.75, 2.08, 0.15, 0.83 - i * 0.04);
    }
    // Stakes and lines marking out the field.
    m.set(s.fresh);
    for (const [x, z] of [
      [-hw + 0.3, -hd + 0.3],
      [hw - 0.3, -hd + 0.3],
      [hw - 0.3, hd - 0.3],
      [-hw + 0.3, hd - 0.3],
    ] as const) {
      m.block(x, PAD_Y - 0.2, z, 0.15, 1.28, 0.15);
      m.player().block(x, PAD_Y + 0.74, z, 0.18, 0.2, 0.18);
      m.set(s.fresh);
    }
    m.set(COMMON.rope);
    m.box(-hw + 0.3, PAD_Y + 0.55, -hd + 0.28, hw - 0.3, PAD_Y + 0.58, -hd + 0.32);
    m.box(-hw + 0.3, PAD_Y + 0.55, hd - 0.32, hw - 0.3, PAD_Y + 0.58, hd - 0.28);
    m.box(-hw + 0.28, PAD_Y + 0.55, -hd + 0.3, -hw + 0.32, PAD_Y + 0.58, hd - 0.3);
    m.box(hw - 0.32, PAD_Y + 0.55, -hd + 0.3, hw - 0.28, PAD_Y + 0.58, hd - 0.3);
  } else if (type === 'drawbridge') {
    // Keep the water below visible throughout the rebuild.
    for (let i = 0; i < m.bodies.length; i += 5) {
      scaffold(m, s, m.bodies[i]!, m.bodies[i + 1]!, m.bodies[i + 2]!, m.bodies[i + 3]!, m.bodies[i + 4]!, hw, hd, 7);
    }
    for (let i = 0; i < 4; i++) m.set(s.fresh).block(0, 0.54 + i * 0.18, 3.05, 5.4 - i * 0.14, 0.16, 0.48);
  } else if (type === 'siege_camp') {
    // The tents go up by themselves: canvas, poles and stakes, no scaffolding.
    campSite(m, s, hw, hd);
  } else {
    m.set(mix(COMMON.dirt, s.ground, 0.25)).box(-hw, PAD_Y - 0.02, -hd, hw, PAD_Y + 0.06, hd);
    const maxBodies = big ? 6 : 3;
    const bodies = m.bodies.length > 0 ? m.bodies.slice(0, maxBodies * 5) : [-hw + 1, -hd + 1, hw - 1, hd - 1, 3];
    for (let i = 0; i < bodies.length; i += 5) {
      scaffold(m, s, bodies[i]!, bodies[i + 1]!, bodies[i + 2]!, bodies[i + 3]!, bodies[i + 4]!, hw, hd, big ? 30 : 14);
    }
    // Building materials in two corners.
    m.set(s.fresh);
    for (let k = 0; k < 4; k++) m.box(-hw + 0.2, PAD_Y + 0.06 + k * 0.13, hd - 1.1 + k * 0.04, -hw + 1.6, PAD_Y + 0.17 + k * 0.13, hd - 0.3);
    m.set(s.stone);
    for (let k = 0; k < 3; k++) m.block(hw - 0.6 - (k % 2) * 0.55, PAD_Y + 0.06 + Math.floor(k / 2) * 0.4, hd - 0.6, 0.5, 0.4, 0.5);
    if (big) {
      // A crane at a front corner lifts the great stones.
      siteCrane(m, s, hw - 1.6, hd - 1.6, Math.min(16, Math.max(7, size.w * 0.5)));
      m.set(s.stone);
      for (let k = 0; k < 6; k++) m.block(-hw + 2.2 + (k % 3) * 0.9, PAD_Y + 0.06 + Math.floor(k / 3) * 0.6, -hd + 0.9, 0.8, 0.6, 0.9);
    }
  }
  return finish(m, type, nation, era, variant, fit);
}

/**
 * A builder's crane on the site layer (sites hide props until finished): a mast with a jib reaching
 * in over the footprint, its hoist rope and stone, and a treadwheel at the foot. Corner (x, z) is a
 * front-right corner; the jib points back toward the middle.
 */
function siteCrane(m: Mesher, s: Style, x: number, z: number, h: number): void {
  const pole = s.era >= 3 ? tone(s.timber, 0.9) : s.fresh;
  const top = PAD_Y + h;
  m.set(pole).block(x, PAD_Y - 0.3, z, 0.34, h + 0.3, 0.34);
  // Legs braced out to the footprint corner and sideways.
  m.beam([x + 0.9, PAD_Y, z + 0.9], [x, PAD_Y + h * 0.35, z], 0.16);
  m.beam([x - 1.2, PAD_Y, z + 0.5], [x, PAD_Y + h * 0.35, z], 0.16);
  m.beam([x + 0.5, PAD_Y, z - 1.2], [x, PAD_Y + h * 0.35, z], 0.16);
  // Jib toward the middle (-x, -z), with a stay to the mast top.
  const jx = x - h * 0.42;
  const jz = z - h * 0.42;
  m.beam([x, top - 1.2, z], [jx, top - 0.4, jz], 0.2);
  m.beam([x, top + 0.6, z], [jx, top - 0.3, jz], 0.07);
  m.set(COMMON.rope).box(jx - 0.03, PAD_Y + h * 0.42, jz - 0.03, jx + 0.03, top - 0.4, jz + 0.03);
  m.set(s.stone).block(jx, PAD_Y + h * 0.42 - 0.7, jz, 0.8, 0.7, 0.8);
  // Treadwheel by the mast foot.
  m.set(s.wood).rod([x - 1.6, PAD_Y + 1.2, z - 0.4], [x - 1.6, PAD_Y + 1.2, z + 0.4], 1.1, 10, false);
  m.set(s.timber).rod([x - 1.6, PAD_Y + 1.2, z - 0.5], [x - 1.6, PAD_Y + 1.2, z + 0.5], 0.12, 6);
}

/** Scaffolding around one body box, kept inside the footprint (hw, hd), at most `cap` m tall. */
function scaffold(m: Mesher, s: Style, x0: number, z0: number, x1: number, z1: number, top: number, hw: number, hd: number, cap: number): void {
  const gap = 0.55;
  const ax = Math.max(-hw + 0.06, x0 - gap);
  const az = Math.max(-hd + 0.06, z0 - gap);
  const bx = Math.min(hw - 0.06, x1 + gap);
  const bz = Math.min(hd - 0.06, z1 + gap);
  const h = Math.min(cap, top + 0.9);
  const pole = s.era === 4 ? s.metal : s.fresh;
  const plank = s.era === 4 ? tone(s.fresh, 0.9) : tone(s.fresh, 0.85);
  const side = (px: number, pz: number, qx: number, qz: number, out: [number, number]): void => {
    const len = Math.hypot(qx - px, qz - pz);
    const n = Math.max(1, Math.round(len / 2.4));
    m.set(pole);
    // The front and back runs already supply the corner posts.
    const skip = px === qx ? 1 : 0;
    for (let i = skip; i <= n - skip; i++) {
      const f = i / n;
      m.block(px + (qx - px) * f, PAD_Y - 0.3, pz + (qz - pz) * f, 0.12, h + 0.3, 0.12);
    }
    const levels = Math.max(1, Math.floor((h - 0.6) / 1.8));
    for (let k = 1; k <= levels; k++) {
      const y = PAD_Y + k * 1.8;
      if (y > h) break;
      // Ledger and the walking boards inside it.
      m.set(pole);
      m.box(Math.min(px, qx) - 0.06, y - 0.05, Math.min(pz, qz) - 0.06, Math.max(px, qx) + 0.06, y + 0.05, Math.max(pz, qz) + 0.06);
      m.set(plank);
      const ix = -out[0] * 0.35;
      const iz = -out[1] * 0.35;
      m.box(Math.min(px, qx) + (ix < 0 ? ix : 0), y + 0.05, Math.min(pz, qz) + (iz < 0 ? iz : 0), Math.max(px, qx) + (ix > 0 ? ix : 0), y + 0.1, Math.max(pz, qz) + (iz > 0 ? iz : 0));
    }
    // One diagonal brace per side.
    m.set(pole);
    m.beam([px, PAD_Y + 0.1, pz], [px + (qx - px) * Math.min(1, 2.4 / len), Math.min(h, PAD_Y + 2.0), pz + (qz - pz) * Math.min(1, 2.4 / len)], 0.08);
  };
  side(ax, bz, bx, bz, [0, 1]);
  side(ax, az, bx, az, [0, -1]);
  side(ax, az, ax, bz, [-1, 0]);
  side(bx, az, bx, bz, [1, 0]);
  // A ladder on the front.
  m.set(s.timber);
  const lx = (ax + bx) / 2 + 0.8;
  m.beam([lx - 0.25, PAD_Y, bz + 0.0], [lx - 0.25, Math.min(h, PAD_Y + 2.0), bz - 0.25], 0.06);
  m.beam([lx + 0.25, PAD_Y, bz + 0.0], [lx + 0.25, Math.min(h, PAD_Y + 2.0), bz - 0.25], 0.06);
}

/** Rubble of a razed building: broken wall stubs, chunks and charred beams over a scorched pad. */
export function buildRubbleModel(type: BuildingTypeId, nation: NationId, era: number, variant = -1): BuildingModel {
  const [sn, se] = lookNation(type, nation, era, variant);
  const s = matsOf(type, sn, se);
  const size = modelSize(type, nation, era, variant);
  const key = variantKey(type, nation, era, variant);
  const m = new Mesher(key * 104729 + 7);
  if (type === 'drawbridge') {
    brokenBridge(m);
    return finish(m, type, nation, era, variant, 1);
  }
  if (type === 'dam') {
    // A breached dam: both ends stand with broken faces, the middle lies in the riverbed.
    damRuin(m, s, size.w, size.d);
    return finish(m, type, nation, era, variant, 1);
  }
  m.jitter = 0.12;
  const hw = size.w / 2 - 0.1;
  const hd = size.d / 2 - 0.1;
  m.set(mix(s.ground, COMMON.ash, 0.55)).box(-hw, FOUNDATION, -hd, hw, PAD_Y, hd);
  let seed = key * 2654435761;
  const rnd = (): number => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  // Bodies of the intact model give the ruin's shape.
  const { m: src } = generate(type, nation, era, variant);
  const maxBodies = type === 'wonder' ? 6 : 3;
  const bodies = src.bodies.length > 0 ? src.bodies.slice(0, maxBodies * 5) : [-hw + 1, -hd + 1, hw - 1, hd - 1, 3];
  for (let i = 0; i < bodies.length; i += 5) {
    const x0 = Math.max(-hw + 0.3, bodies[i]!);
    const z0 = Math.max(-hd + 0.3, bodies[i + 1]!);
    const x1 = Math.min(hw - 0.3, bodies[i + 2]!);
    const z1 = Math.min(hd - 0.3, bodies[i + 3]!);
    const top = bodies[i + 4]!;
    // Wall stubs along the edges.
    const edges: [number, number, number, number][] = [
      [x0, z1, x1, z1],
      [x0, z0, x1, z0],
      [x0, z0, x0, z1],
      [x1, z0, x1, z1],
    ];
    for (const [ax, az, bx, bz] of edges) {
      const len = Math.hypot(bx - ax, bz - az);
      const n = Math.max(1, Math.round(len / 1.2));
      for (let k = 0; k < n; k++) {
        if (rnd() < 0.35) continue;
        const f0 = k / n;
        const f1 = (k + 0.8) / n;
        const hh = 0.3 + rnd() * Math.min(2.2, top * 0.45);
        m.set(rnd() < 0.6 ? s.wall : s.stone);
        m.box(Math.min(ax + (bx - ax) * f0, ax + (bx - ax) * f1) - 0.15, PAD_Y - 0.1, Math.min(az + (bz - az) * f0, az + (bz - az) * f1) - 0.15, Math.max(ax + (bx - ax) * f0, ax + (bx - ax) * f1) + 0.15, PAD_Y + hh, Math.max(az + (bz - az) * f0, az + (bz - az) * f1) + 0.15);
      }
    }
    // Chunks and beams inside.
    const area = (x1 - x0) * (z1 - z0);
    const chunks = Math.min(40, Math.max(6, Math.round(area * 0.6)));
    for (let k = 0; k < chunks; k++) {
      const x = x0 + rnd() * (x1 - x0);
      const z = z0 + rnd() * (z1 - z0);
      const sz = 0.25 + rnd() * 0.55;
      m.set(rnd() < 0.5 ? s.wall : rnd() < 0.5 ? s.roof : COMMON.rubble);
      m.tbox(x, PAD_Y - 0.1, z, sz, sz * (0.5 + rnd() * 0.6), sz * (0.7 + rnd() * 0.5), rnd() * 3);
    }
    const beams = Math.max(2, Math.round(area * 0.08));
    m.set(COMMON.charred);
    for (let k = 0; k < beams; k++) {
      const x = x0 + rnd() * (x1 - x0);
      const z = z0 + rnd() * (z1 - z0);
      const a = rnd() * Math.PI;
      const l = 1.2 + rnd() * 1.8;
      const dx = Math.cos(a) * l * 0.5;
      const dz = Math.sin(a) * l * 0.5;
      const ex = Math.max(x0, Math.min(x1, x + dx));
      const ez = Math.max(z0, Math.min(z1, z + dz));
      const sx = Math.max(x0, Math.min(x1, x - dx));
      const sz2 = Math.max(z0, Math.min(z1, z - dz));
      m.beam([sx, PAD_Y + 0.1, sz2], [ex, PAD_Y + 0.25 + rnd() * 0.6, ez], 0.18);
    }
  }
  return finish(m, type, nation, era, variant, 1);
}

/** Lazily built models, sites, rubble and crop layers, kept until dispose. */
export class ModelCache {
  private readonly models: (BuildingModel | undefined)[] = new Array(KEY_COUNT);
  private readonly sites: (BuildingModel | undefined)[] = new Array(KEY_COUNT);
  private readonly rubble: (BuildingModel | undefined)[] = new Array(KEY_COUNT);
  private readonly crops: (BuildingModel | undefined)[] = [undefined, undefined, undefined];
  /** Models built so far (all kinds), for stats and tests. */
  built = 0;

  model(type: BuildingTypeId, nation: NationId, era: number, variant = -1): BuildingModel {
    const k = variantKey(type, nation, era, variant);
    let m = this.models[k];
    if (!m) {
      m = buildModel(type, nation, era, variant);
      this.models[k] = m;
      this.built++;
    }
    return m;
  }

  site(type: BuildingTypeId, nation: NationId, era: number, variant = -1): BuildingModel {
    const k = variantKey(type, nation, era, variant);
    let m = this.sites[k];
    if (!m) {
      m = buildSiteModel(type, nation, era, variant);
      this.sites[k] = m;
      this.built++;
    }
    return m;
  }

  ruin(type: BuildingTypeId, nation: NationId, era: number, variant = -1): BuildingModel {
    const k = variantKey(type, nation, era, variant);
    let m = this.rubble[k];
    if (!m) {
      m = buildRubbleModel(type, nation, era, variant);
      this.rubble[k] = m;
      this.built++;
    }
    return m;
  }

  /** True when the model (not its site or ruin) of this key is built. */
  has(type: BuildingTypeId, nation: NationId, era: number, variant = -1): boolean {
    return this.models[variantKey(type, nation, era, variant)] !== undefined;
  }

  /** The crop layer of a nation's farms (base at y = 0, full grown height about 1 m). */
  crop(nation: NationId): BuildingModel {
    const i = nationIndex(nation);
    let m = this.crops[i];
    if (!m) {
      const out = finish(buildCrops(nation), 'farm', nation, 1, -1, 1);
      m = { ...out, key: -1 - i };
      this.crops[i] = m;
      this.built++;
    }
    return m;
  }

  dispose(): void {
    for (const list of [this.models, this.sites, this.rubble, this.crops]) {
      for (let i = 0; i < list.length; i++) {
        list[i]?.geometry.dispose();
        list[i] = undefined;
      }
    }
    this.built = 0;
  }
}
