// Signature power effects (play-test round 10b, data/signatures.ts, sim/signature). Read from the sim's
// pure state reads, so they also show after a load in the middle of a power:
//   Beacon Fires (England): a fire on top of every lit tower, fort and the Royal Keep, each catching at
//     its own time in the chain outward from the keep (beaconLightAt), burning until the power ends.
//   Legion Muster (Rome): a golden flash and dust at the Castra's gate, and the eagle glinting (on the
//     'signaturePower' event; the veteran squads themselves are real sim squads).
//   Swift Relay (Japan): the lookout fire burns on the relay station; courier riders gallop from its
//     gate toward each of the owner's armies (army centres from world.armies), and small signal fires
//     light along each route behind the first rider. Fresh Remounts (Mongols) keeps the lookout
//     fire and flashes on the troops themselves, without drawing a cross-country courier route.
//   Nile Inundation (Egypt): the water near each of the owner's cities glows blue-gold and rises (soft
//     additive glows on the shore water), and gold motes rise over every farm near water.
// The Mexica's New Fire (sim/nations/western.ts) burns the same way on top of the Great Pyramid, for half a minute.
// Fog of war: effects of a side the viewer cannot see are not drawn (the viewer's own side and allies
// always are). Fixed pools and tables; no allocations per frame (a city's shore points are found once,
// the first time its inundation shows).

import * as THREE from 'three';
import { patchFaceDepth } from '../faceDepth';
import type { Rng } from '../../core/rng';
import { BUILDINGS } from '../../data/buildings';
import { SIGNATURE } from '../../data/signatures';
import { beaconLightAt, beaconLit, farmNearWater, inundationOn, powerCastAt, powerUntil, relayOn } from '../../sim/signature';
import type { Building, SimEvent } from '../../sim/types';
import type { World } from '../../sim/World';
import { newFire } from '../../sim/nations/western';
import { Mesher } from '../buildings/kit/Mesher';
import { CASTRA_EAGLE, CASTRA_GATE_Z, KEEP_BEACON } from '../buildings/kit/signatures';
import { RELAY_FIRE } from '../buildings/kit/signaturesEast';
import { standLevel } from '../buildings/placement';
import { FRAME_DOT, FRAME_FLASH, FRAME_TWINKLE } from './atlas';
import type { BillboardLayer } from './BillboardLayer';
import { BEACON_FLARE, BEACON_SMOKE, EMBER, FLAME, FLAME_CORE } from './Fires';
import type { FogFilter } from './fog';
import { Instances } from './Instances';
import { structureTop } from './materials';
import { Puffs } from './Puffs';
import { puff } from './recipes';

type Ev<K extends SimEvent['kind']> = Extract<SimEvent, { kind: K }>;

/** Pool sizes. The layers that draw these pools must have room for them on top of the others. */
export const SIGNATURE_SMOKE_CAP = 640;
export const SIGNATURE_GLOW_CAP = 1100;

/** At and above this strategic zoom small effects are hidden; flares and the water glow stay faintly. */
const SMALL_HIDE = 0.5;
/** Lasting sources emit within this distance of the view's ground focus (m). */
const EMIT_RANGE = 340;
/** Beacon emission per second: flames, cores, smoke, embers, and the flare (kept in strategic zoom). */
const BEACON_RATE = [8, 4, 1.2, 1, 5];
/** Fires die down over the last seconds of a power. */
const FADE_OUT = 3;
/** The New Fire on the braziers over the pyramid's twin shrines (model metres), its size and how much more it burns. */
const PYRAMID_FIRE = [1.11, 13.2, -0.45] as const;
const RITUAL_SIZE = 1.8;
const RITUAL_RATE = 4;
/** Beacons tracked (by building id; a collision only shares an accumulator). */
const BEACON_TABLE = 256;
/** Fire spread over a tower top (m). */
const BEACON_SPREAD = 0.9;

/** Swift Relay: routes (one per army), riders per route and their spacing (s), speed (m/s), gallop. */
const MAX_ROUTES = 24;
const RIDERS_PER_ROUTE = 2;
const RIDER_GAP = 3.5;
const RIDER_SPEED = 24;
const GALLOP_HZ = 2.6;
const GALLOP_BOB = 0.14;
/** Signal fires along a route: about this far apart (m), at most this many per route. */
const FIRE_STEP = 45;
const FIRES_PER_ROUTE = 8;
/** Route fire emission per second: flames, smoke, flare. */
const ROUTE_FIRE_RATE = [4, 0.6, 3];

/** Nile Inundation: shore points kept per city, how far round a city water glows (m), rates per second. */
const SHORE_POINTS = 64;
const SHORE_REACH = 110;
const WATER_RATE = 14;
const WATER_SPARKLE_RATE = 5;
const FARM_MOTE_RATE = 3;

// Light (additive layer). Colours are linear; above 1 glows.
const IGNITE = puff({ life: 0.4, lifeJitter: 0.1, size0: 3, size1: 6, alpha: 0.85, r: 3, g: 1.8, b: 0.6, drag: 0, lift: 0, wind: 0, fadeIn: 0, fadePow: 1.6, frame: FRAME_FLASH, spin: 0, big: true });
const GATE_FLASH = puff({ life: 0.9, lifeJitter: 0.1, size0: 6, size1: 12, alpha: 0.7, r: 2.6, g: 2, b: 0.8, drag: 0, lift: 0, wind: 0, fadeIn: 0.05, fadePow: 1.7, frame: FRAME_DOT, spin: 0, big: true });
const FLOOD_FLASH = { ...GATE_FLASH, r: 0.5, g: 1.5, b: 2.4, size0: 10, size1: 20 };
const GOLD_SPARK = puff({ life: 1.6, lifeJitter: 0.3, size0: 0.7, size1: 0.2, alpha: 1, r: 2.7, g: 2.0, b: 0.6, drag: 1.2, lift: 0.9, wind: 0.2, fadeIn: 0.08, fadePow: 1.1, frame: FRAME_TWINKLE, spin: 2.4 });
const GLINT = puff({ life: 0.7, lifeJitter: 0.1, size0: 1.4, size1: 3.2, alpha: 1, r: 3.2, g: 2.6, b: 1.2, drag: 0, lift: 0, wind: 0, fadeIn: 0.15, fadePow: 1.4, frame: FRAME_TWINKLE, spin: 1.5, big: true });
const GLINT_HALO = puff({ life: 1.0, lifeJitter: 0.1, size0: 2.5, size1: 4.5, alpha: 0.4, r: 2.4, g: 1.9, b: 0.8, drag: 0, lift: 0, wind: 0, fadeIn: 0.1, fadePow: 1.6, frame: FRAME_DOT, spin: 0, big: true });
const REMOUNT_GLOW = { ...GLINT_HALO, r: 0.5, g: 1.6, b: 2.5, big: false };
/** The Nile's glow: a soft blue-gold sheen on the water that swells and rises a little. */
const WATER_GLOW = puff({ life: 3.2, lifeJitter: 0.3, size0: 4, size1: 8, alpha: 0.28, r: 0.9, g: 1.5, b: 1.9, drag: 0.5, lift: 0.08, wind: 0.1, fadeIn: 0.3, fadePow: 1.5, frame: FRAME_DOT, spin: 0, big: true });
const WATER_GOLD = { ...WATER_GLOW, r: 2.0, g: 1.6, b: 0.7, alpha: 0.22, size0: 3, size1: 6 };
const WATER_SPARK = puff({ life: 1.4, lifeJitter: 0.3, size0: 0.6, size1: 0.2, alpha: 1, r: 1.6, g: 2.2, b: 2.6, drag: 1, lift: 0.4, wind: 0.2, fadeIn: 0.1, fadePow: 1.1, frame: FRAME_TWINKLE, spin: 2 });
const FARM_MOTE = puff({ life: 2.4, lifeJitter: 0.3, size0: 0.55, size1: 0.18, alpha: 1, r: 2.6, g: 2.0, b: 0.6, drag: 0.8, lift: 0.9, wind: 0.25, fadeIn: 0.12, fadePow: 1.1, frame: FRAME_TWINKLE, spin: 1.8 });

// Dust (normal layer).
const GATE_DUST = puff({ life: 2.8, size0: 0.8, size1: 3.6, alpha: 0.4, r: 0.62, g: 0.55, b: 0.42, drag: 1.8, lift: 0.1, wind: 0.6, fadeIn: 0.06, fadePow: 1.4 });

/** Local model point (lx, ly, lz) of building `b` in the world, y over its ground line; into `out`. */
function toWorld(world: World, b: Building, lx: number, ly: number, lz: number, out: Float64Array): void {
  const def = BUILDINGS[b.type];
  const kx = def.w > 0 ? b.w / def.w : 1;
  const kz = def.d > 0 ? b.d / def.d : 1;
  const x = lx * kx;
  const z = lz * kz;
  const c = Math.cos(b.rot);
  const s = Math.sin(b.rot);
  out[0] = b.x + x * c + z * s;
  out[1] = standLevel(world.map, b) + ly;
  out[2] = b.z - x * s + z * c;
}

/** A courier and his horse at the gallop, facing +z (one geometry: coat, rider and saddle cloth). */
function riderGeometry(): THREE.BufferGeometry {
  const m = new Mesher(7);
  const coat: [number, number, number] = [0.3, 0.17, 0.08];
  m.set(coat);
  // Legs stretched fore and back.
  m.beam([-0.14, 0.95, 0.45], [-0.14, 0.15, 1.05], 0.11);
  m.beam([0.14, 0.95, 0.4], [0.14, 0.25, 0.9], 0.11);
  m.beam([-0.14, 0.95, -0.5], [-0.14, 0.2, -1.05], 0.11);
  m.beam([0.14, 0.95, -0.45], [0.14, 0.15, -0.95], 0.11);
  m.box(-0.21, 0.8, -0.66, 0.21, 1.24, 0.62);
  m.beam([0, 1.1, 0.5], [0, 1.45, 0.95], 0.24);
  m.box(-0.1, 1.28, 0.9, 0.1, 1.5, 1.3);
  m.set([0.12, 0.08, 0.06]).beam([0, 1.15, -0.64], [0, 1.05, -1.0], 0.1);
  // The rider leaning forward, in dark cloth with a straw hat.
  m.set([0.16, 0.15, 0.18]).box(-0.17, 1.24, -0.25, 0.17, 1.95, 0.08);
  m.set([0.85, 0.66, 0.5]).block(0, 1.95, 0.0, 0.2, 0.22, 0.2);
  m.set([0.62, 0.5, 0.26]).cyl(0, 0.0, 2.12, 2.32, 0.3, 0.0, 6, false, true);
  return m.build().geometry;
}

/** The courier's owner-coloured parts: saddle cloth and the little flag on his back (white, tinted per instance). */
function clothGeometry(): THREE.BufferGeometry {
  const m = new Mesher(9);
  m.jitter = 0;
  m.set([1, 1, 1]);
  m.box(-0.25, 1.1, -0.35, 0.25, 1.27, 0.25);
  m.box(-0.02, 1.6, -0.3, 0.02, 2.75, -0.26);
  m.panel([0.02, 2.75, -0.28], [0.02, 2.75, -0.75], [0.02, 2.35, -0.75], [0.02, 2.35, -0.28], [1, 0, 0]);
  return m.build().geometry;
}

export class SignatureEffects {
  readonly smoke: Puffs;
  readonly glow: Puffs;

  private readonly world: World;
  private readonly rng: Rng;
  private readonly fog: FogFilter | null;
  private readonly at = new Float64Array(3);
  /** Per player: its Beacon Fires burn now (refreshed each frame). */
  private readonly lit: Uint8Array;
  // Beacons by building id: emission accumulators, and the cast each one last caught in (its flash).
  private readonly beaconId = new Int32Array(BEACON_TABLE).fill(-1);
  private readonly beaconAcc = new Float32Array(BEACON_TABLE * 5);
  private readonly beaconCast = new Float64Array(BEACON_TABLE).fill(-Infinity);
  // Swift Relay routes: owner (-1 free), army id, the cast they belong to, start, the end at the cast,
  // fires along it (count, positions, accumulators, lit flags).
  private readonly routeOwner = new Int32Array(MAX_ROUTES).fill(-1);
  private readonly routeArmy = new Int32Array(MAX_ROUTES);
  private readonly routeCast = new Float64Array(MAX_ROUTES);
  private readonly routeSx = new Float32Array(MAX_ROUTES);
  private readonly routeSz = new Float32Array(MAX_ROUTES);
  private readonly routeEx = new Float32Array(MAX_ROUTES);
  private readonly routeEz = new Float32Array(MAX_ROUTES);
  private readonly fireCount = new Uint8Array(MAX_ROUTES);
  private readonly fireX = new Float32Array(MAX_ROUTES * FIRES_PER_ROUTE);
  private readonly fireZ = new Float32Array(MAX_ROUTES * FIRES_PER_ROUTE);
  private readonly fireAt = new Float32Array(MAX_ROUTES * FIRES_PER_ROUTE);
  private readonly fireLit = new Uint8Array(MAX_ROUTES * FIRES_PER_ROUTE);
  private readonly fireAcc = new Float32Array(MAX_ROUTES * FIRES_PER_ROUTE * 3);
  /** Per player: the cast its routes were laid out for (-Infinity: none). */
  private readonly routesFor: Float64Array;
  /** Relay station fire accumulators per player (flames, cores, smoke, embers, flare). */
  private readonly stationAcc: Float32Array;
  // Nile Inundation: shore points per city (found once), and accumulators per city slot and farm.
  private readonly shores = new Map<number, Float32Array>();
  private readonly cityAcc = new Float32Array(BEACON_TABLE * 2);
  private readonly farmAcc = new Float32Array(BEACON_TABLE);
  // Riders: one instanced mesh for horse and rider, one for the owner-coloured cloth.
  private readonly riderGeo: THREE.BufferGeometry;
  private readonly clothGeo: THREE.BufferGeometry;
  private readonly riderMat: THREE.MeshLambertMaterial;
  private readonly clothMat: THREE.MeshLambertMaterial;
  private readonly riders: Instances | null;
  private readonly cloth: Instances | null;
  private readonly tint = new THREE.Color();
  /** Riders drawn this frame (for tests and debug). */
  riderCount = 0;
  private time = 0;

  constructor(scene: THREE.Scene | null, world: World, rng: Rng, fog: FogFilter | null = null) {
    this.world = world;
    this.rng = rng;
    this.fog = fog;
    this.smoke = new Puffs(SIGNATURE_SMOKE_CAP, rng);
    this.glow = new Puffs(SIGNATURE_GLOW_CAP, rng);
    const n = Math.max(1, world.players.length);
    this.lit = new Uint8Array(n);
    this.routesFor = new Float64Array(n).fill(-Infinity);
    this.stationAcc = new Float32Array(n * 5);
    this.riderGeo = riderGeometry();
    this.clothGeo = clothGeometry();
    this.riderMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this.clothMat = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true, side: THREE.DoubleSide });
    this.riderMat.onBeforeCompile = this.clothMat.onBeforeCompile = patchFaceDepth;
    const cap = MAX_ROUTES * RIDERS_PER_ROUTE;
    this.riders = scene !== null ? new Instances(scene, this.riderGeo, this.riderMat, cap, false, 0) : null;
    this.cloth = scene !== null ? new Instances(scene, this.clothGeo, this.clothMat, cap, true, 0) : null;
  }

  /** A 'signaturePower' event (Effects passes every one; the fog is checked here). */
  handle(e: Ev<'signaturePower'>): void {
    const b = this.world.getBuilding(e.building);
    if (b === undefined || !this.shown(b.owner, b.x, b.z)) return;
    if (e.power === 'legionMuster') this.muster(b);
    else if (e.power === 'beaconFires') {
      toWorld(this.world, b, KEEP_BEACON[0], KEEP_BEACON[1], KEEP_BEACON[2], this.at);
      this.glow.emit(IGNITE, this.at[0]!, this.at[1]! + 0.8, this.at[2]!, 0, 0, 0, -1e9, 1.6);
    } else if (e.power === 'swiftRelay') {
      toWorld(this.world, b, RELAY_FIRE[0], RELAY_FIRE[1], RELAY_FIRE[2], this.at);
      this.glow.emit(IGNITE, this.at[0]!, this.at[1]! + 0.6, this.at[2]!, 0, 0, 0, -1e9);
      if (this.world.players[e.owner]?.nation === 'mongols') this.remounts(e.owner);
    } else if (e.power === 'nileInundation') {
      this.inundationBurst(e.owner);
      // And where it was called: a blue flash and gold over the stables' court.
      toWorld(this.world, b, 0, 1, 0, this.at);
      this.glow.emit(FLOOD_FLASH, this.at[0]!, this.at[1]! + 3, this.at[2]!, 0, 0, 0, -1e9);
      for (let k = 0; k < 24; k++) {
        this.glow.emit(FARM_MOTE, this.at[0]! + (this.rng.next() - 0.5) * b.w * 0.8, this.at[1]!, this.at[2]! + (this.rng.next() - 0.5) * b.d * 0.8, 0, 1 + this.rng.next() * 1.5, 0, -1e9, 2.4, this.rng.next() * 1.2);
      }
    }
  }

  /** Age the pools and run every power that is on, around the view focus (focusX, focusZ). */
  update(dt: number, focusX: number, focusZ: number, strategicT: number): void {
    this.time += dt;
    this.smoke.update(dt);
    this.glow.update(dt);
    const world = this.world;
    const emit = strategicT < SMALL_HIDE;
    let beacons = false;
    let relays = false;
    let floods = false;
    const players = world.players;
    for (let p = 0; p < players.length && p < this.lit.length; p++) {
      const b = beaconLit(world, p);
      this.lit[p] = b ? 1 : 0;
      if (b) beacons = true;
      if (relayOn(world, p)) relays = true;
      if (inundationOn(world, p)) floods = true;
      if (players[p]!.nation === 'mexica') beacons = true;
    }
    if (beacons) this.beacons(dt, focusX, focusZ, emit);
    this.relays(dt, focusX, focusZ, emit, relays, strategicT);
    if (floods) this.floods(dt, focusX, focusZ, emit);
  }

  /** Dust into the normal-blend layer (between its begin and end). */
  writeSmoke(layer: BillboardLayer, strategicT: number): void {
    this.smoke.write(layer, strategicT);
  }

  /** Fires, flashes, glints and glows into the additive layer (between its begin and end). */
  writeGlow(layer: BillboardLayer, strategicT: number): void {
    this.glow.write(layer, strategicT);
  }

  dispose(): void {
    this.riders?.dispose();
    this.cloth?.dispose();
    this.riderGeo.dispose();
    this.clothGeo.dispose();
    this.riderMat.dispose();
    this.clothMat.dispose();
  }

  /** Effects of `owner` at (x, z) are shown. */
  private shown(owner: number, x: number, z: number): boolean {
    return this.fog === null || this.fog.friendly(owner) || this.fog.at(x, z);
  }

  /** How strong a running power's fires are: 1, dying down over the last FADE_OUT seconds. */
  private fade(owner: number): number {
    const left = powerUntil(this.world, owner) - this.world.time;
    return left >= FADE_OUT ? 1 : left <= 0 ? 0 : left / FADE_OUT;
  }

  // ---- Beacon Fires ----

  /** A fire on every lit tower, fort and keep top whose beacon has caught. */
  private beacons(dt: number, focusX: number, focusZ: number, emit: boolean): void {
    const world = this.world;
    const list = world.buildings;
    const now = world.time;
    const r2 = EMIT_RANGE * EMIT_RANGE;
    const rng = this.rng;
    for (let i = 0; i < list.length; i++) {
      const b = list[i]!;
      if (b.owner < 0 || b.state === 'razed') continue;
      const ritual = b.service === 'mx_pyramid' ? newFire(world, b) : 0;
      if (ritual <= 0) {
        if (this.lit[b.owner] !== 1) continue;
        if (b.type !== 'tower' && b.type !== 'royal_keep' && BUILDINGS[b.type].kind !== 'fort') continue;
        if (!(now >= beaconLightAt(world, b))) continue;
      }
      if (!this.shown(b.owner, b.x, b.z)) continue;
      const ox = b.x - focusX;
      const oz = b.z - focusZ;
      const near = ox * ox + oz * oz <= r2;
      if (emit && !near) continue;
      const k = b.id & (BEACON_TABLE - 1);
      const acc = this.beaconAcc;
      const a = k * 5;
      if (this.beaconId[k] !== b.id) {
        this.beaconId[k] = b.id;
        for (let j = 0; j < 5; j++) acc[a + j] = rng.next();
        this.beaconCast[k] = -Infinity;
      }
      // The two braziers of a pyramid by turns.
      this.beaconTop(b, rng.next() < 0.5 ? -1 : 1);
      const x = this.at[0]!;
      const y = this.at[1]!;
      const z = this.at[2]!;
      // It just caught: a flash and a gout of flame.
      const cast = ritual > 0 ? b.legacy!.fireReady! : powerCastAt(world, b.owner);
      if (this.beaconCast[k] !== cast) {
        this.beaconCast[k] = cast;
        this.glow.emit(IGNITE, x, y + 0.8, z, 0, 0, 0, -1e9);
        if (emit) {
          for (let j = 0; j < 8; j++) this.glow.emit(FLAME, x + (rng.next() - 0.5), y + 0.3, z + (rng.next() - 0.5), (rng.next() - 0.5) * 1.4, 1.5 + rng.next() * 2, (rng.next() - 0.5) * 1.4, -1e9, 1.1 + rng.next() * 0.5);
        }
      }
      const f = ritual > 0 ? RITUAL_RATE * Math.min(1, ritual / FADE_OUT) : this.fade(b.owner);
      const big = ritual > 0 ? RITUAL_SIZE : 1;
      if (emit) {
        let n = acc[a]! + dt * BEACON_RATE[0]! * f;
        for (; n >= 1; n -= 1) this.glow.emit(FLAME, x + (rng.next() - 0.5) * BEACON_SPREAD / big, y + 0.25 * big, z + (rng.next() - 0.5) * BEACON_SPREAD / big, (rng.next() - 0.5) * 0.4, (0.5 + rng.next()) * big, (rng.next() - 0.5) * 0.4, -1e9, (0.9 + 0.5 * rng.next()) * big);
        acc[a] = n;
        n = acc[a + 1]! + dt * BEACON_RATE[1]! * f;
        for (; n >= 1; n -= 1) this.glow.emit(FLAME_CORE, x, y + 0.15, z, 0, 0.4 + rng.next() * 0.6, 0, -1e9, 1.1 * big);
        acc[a + 1] = n;
        n = acc[a + 2]! + dt * BEACON_RATE[2]! * f;
        for (; n >= 1; n -= 1) this.smoke.emit(BEACON_SMOKE, x + (rng.next() - 0.5), y + 1.4, z + (rng.next() - 0.5), 0, 0.8 + rng.next() * 0.8, 0, y - 1, 0.6);
        acc[a + 2] = n;
        n = acc[a + 3]! + dt * BEACON_RATE[3]! * f;
        for (; n >= 1; n -= 1) this.glow.emit(EMBER, x + (rng.next() - 0.5) * 0.8, y + 0.6, z + (rng.next() - 0.5) * 0.8, (rng.next() - 0.5) * 1.2, 1.5 + rng.next() * 2, (rng.next() - 0.5) * 1.2, -1e9);
        acc[a + 3] = n;
      }
      let n = acc[a + 4]! + dt * BEACON_RATE[4]! * Math.min(1, f);
      for (; n >= 1; n -= 1) this.glow.emit(BEACON_FLARE, x, y + 1.2, z, 0, 0, 0, -1e9, (0.7 + 0.3 * rng.next()) * (ritual > 0 ? 0.55 : 1));
      acc[a + 4] = n;
    }
  }

  /** Where `b`'s beacon burns, into `at`: the keep's brazier, else on top of the tower or fort. */
  private beaconTop(b: Building, side: number): void {
    if (b.service === 'mx_pyramid') {
      toWorld(this.world, b, side * PYRAMID_FIRE[0], PYRAMID_FIRE[1], PYRAMID_FIRE[2], this.at);
      return;
    }
    if (b.type === 'royal_keep') {
      toWorld(this.world, b, KEEP_BEACON[0], KEEP_BEACON[1], KEEP_BEACON[2], this.at);
      return;
    }
    this.at[0] = b.x;
    this.at[1] = this.world.surfaceY(b.x, b.z) + structureTop(b) + 0.4;
    this.at[2] = b.z;
  }

  // ---- Legion Muster ----

  /** The legion musters: a golden flash and dust rolling out of the gate, sparks, and the eagle glinting twice. */
  private muster(b: Building): void {
    const rng = this.rng;
    const fx = Math.sin(b.rot);
    const fz = Math.cos(b.rot);
    toWorld(this.world, b, 0, 1.6, CASTRA_GATE_Z + 0.4, this.at);
    const gx = this.at[0]!;
    const gy = this.at[1]!;
    const gz = this.at[2]!;
    const ground = gy - 1.6;
    this.glow.emit(GATE_FLASH, gx, gy, gz, 0, 0, 0, -1e9);
    for (let k = 0; k < 18; k++) {
      const s = (rng.next() - 0.5) * 3;
      this.glow.emit(GOLD_SPARK, gx + fz * s, gy - 0.6 + rng.next() * 2, gz - fx * s, fx * (0.5 + rng.next()), 0.8 + rng.next() * 1.5, fz * (0.5 + rng.next()), -1e9, 0.8 + rng.next() * 0.5, rng.next() * 0.4);
    }
    for (let k = 0; k < 12; k++) {
      const s = (rng.next() - 0.5) * 3.2;
      const v = 1.5 + rng.next() * 2;
      this.smoke.emit(GATE_DUST, gx + fz * s, ground + 0.3, gz - fx * s, fx * v + (rng.next() - 0.5), 0.2, fz * v + (rng.next() - 0.5), ground, 1, k * 0.08);
    }
    toWorld(this.world, b, CASTRA_EAGLE[0], CASTRA_EAGLE[1] + 0.5, CASTRA_EAGLE[2], this.at);
    for (const delay of [0, 0.7]) {
      this.glow.emit(GLINT, this.at[0]!, this.at[1]!, this.at[2]!, 0, 0, 0, -1e9, 1, delay);
      this.glow.emit(GLINT_HALO, this.at[0]!, this.at[1]!, this.at[2]!, 0, 0, 0, -1e9, 1, delay);
    }
    for (let k = 0; k < 8; k++) {
      const a = rng.next() * Math.PI * 2;
      this.glow.emit(GOLD_SPARK, this.at[0]!, this.at[1]!, this.at[2]!, Math.cos(a) * 1.4, 0.4 + rng.next(), Math.sin(a) * 1.4, -1e9, 0.7, 0.1);
    }
  }

  // ---- Swift Relay ----

  /** One shimmer across each boosted front rank. ArmyEffects supplies dust as the squads move. */
  private remounts(owner: number): void {
    for (const sq of this.world.squads) {
      if (sq.owner !== owner || sq.army < 0 || sq.destroyed || sq.garrison >= 0 || sq.speedMult !== SIGNATURE.relay.marchSpeed) continue;
      const { x, z } = sq.anchor;
      if (!this.shown(owner, x, z)) continue;
      const y = this.world.surfaceY(x, z) + (sq.type.mount === 'horse' ? 2 : 1.2);
      const dx = Math.cos(sq.facing);
      const dz = -Math.sin(sq.facing);
      this.glow.emit(REMOUNT_GLOW, x, y, z, 0, 0, 0, -1e9);
      for (let k = -1; k <= 1; k++) {
        this.glow.emit(GOLD_SPARK, x + k * dx, y, z + k * dz, 0, 1, 0, -1e9, 1, (k + 1) * 0.08);
      }
    }
  }

  /** Station fires, couriers and route fires of every Swift Relay that runs; riders are hidden when none does. */
  private relays(dt: number, focusX: number, focusZ: number, emit: boolean, on: boolean, strategicT: number): void {
    const world = this.world;
    let drawn = 0;
    if (on) {
      const players = world.players;
      for (let p = 0; p < players.length && p < this.routesFor.length; p++) {
        if (!relayOn(world, p)) continue;
        const cast = powerCastAt(world, p);
        if (players[p]!.nation !== 'mongols' && this.routesFor[p] !== cast) this.layRoutes(p, cast);
        this.stationFire(dt, p, focusX, focusZ, emit);
      }
      const now = world.time;
      const r2 = EMIT_RANGE * EMIT_RANGE;
      const rng = this.rng;
      const show = strategicT < SMALL_HIDE && this.riders !== null;
      for (let r = 0; r < MAX_ROUTES; r++) {
        const owner = this.routeOwner[r]!;
        if (owner < 0) continue;
        if (!relayOn(world, owner) || this.routeCast[r] !== powerCastAt(world, owner)) {
          this.routeOwner[r] = -1;
          continue;
        }
        const since = now - this.routeCast[r]!;
        // Where the army is now (its centre at the cast when it is gone).
        let ex = this.routeEx[r]!;
        let ez = this.routeEz[r]!;
        if (this.armyCentre(this.routeArmy[r]!)) {
          ex = this.at[0]!;
          ez = this.at[2]!;
        }
        const sx = this.routeSx[r]!;
        const sz = this.routeSz[r]!;
        const dx = ex - sx;
        const dz = ez - sz;
        const len = Math.sqrt(dx * dx + dz * dz);
        if (show && len > 1) {
          const heading = Math.atan2(dx, dz);
          for (let k = 0; k < RIDERS_PER_ROUTE; k++) {
            const run = (since - k * RIDER_GAP) * RIDER_SPEED;
            if (run < 0) continue;
            const t = (run % len) / len;
            const x = sx + dx * t;
            const z = sz + dz * t;
            if (!this.shown(owner, x, z)) continue;
            const y = world.surfaceY(x, z) + Math.abs(Math.sin((this.time + k * 0.37 + r * 0.21) * GALLOP_HZ * Math.PI)) * GALLOP_BOB;
            this.writeRider(drawn, x, y, z, heading, owner);
            drawn++;
          }
        }
        // Signal fires along the route catch as the first rider passes them.
        const travelled = since * RIDER_SPEED;
        const f = this.fade(owner);
        for (let k = 0; k < this.fireCount[r]!; k++) {
          const i = r * FIRES_PER_ROUTE + k;
          if (travelled < this.fireAt[i]!) break;
          const x = this.fireX[i]!;
          const z = this.fireZ[i]!;
          if (!this.shown(owner, x, z)) continue;
          const ox = x - focusX;
          const oz = z - focusZ;
          const near = ox * ox + oz * oz <= r2;
          if (emit && !near) continue;
          const y = world.surfaceY(x, z) + 0.4;
          if (this.fireLit[i] === 0) {
            this.fireLit[i] = 1;
            this.glow.emit(IGNITE, x, y + 0.4, z, 0, 0, 0, -1e9, 0.6);
          }
          const a = i * 3;
          const acc = this.fireAcc;
          if (emit) {
            let n = acc[a]! + dt * ROUTE_FIRE_RATE[0]! * f;
            for (; n >= 1; n -= 1) this.glow.emit(FLAME, x + (rng.next() - 0.5) * 0.5, y, z + (rng.next() - 0.5) * 0.5, 0, 0.4 + rng.next() * 0.6, 0, -1e9, 0.6 + 0.3 * rng.next());
            acc[a] = n;
            n = acc[a + 1]! + dt * ROUTE_FIRE_RATE[1]! * f;
            for (; n >= 1; n -= 1) this.smoke.emit(BEACON_SMOKE, x, y + 1, z, 0, 0.6 + rng.next() * 0.5, 0, y - 0.4, 0.35);
            acc[a + 1] = n;
          }
          let n = acc[a + 2]! + dt * ROUTE_FIRE_RATE[2]! * f;
          for (; n >= 1; n -= 1) this.glow.emit(BEACON_FLARE, x, y + 0.7, z, 0, 0, 0, -1e9, 0.45);
          acc[a + 2] = n;
        }
      }
    }
    this.riderCount = drawn;
    if (this.riders !== null && this.cloth !== null) {
      this.riders.commit(drawn);
      this.cloth.commit(drawn);
    }
  }

  /** Lay out one route per army of `owner` for the cast at `cast`: from its relay station's gate to the army. */
  private layRoutes(owner: number, cast: number): void {
    const world = this.world;
    this.routesFor[owner] = cast;
    for (let r = 0; r < MAX_ROUTES; r++) if (this.routeOwner[r] === owner) this.routeOwner[r] = -1;
    let station: Building | undefined;
    const list = world.buildings;
    for (let i = 0; i < list.length; i++) {
      const b = list[i]!;
      if (b.type === 'relay_station' && b.owner === owner && b.state === 'done') {
        station = b;
        break;
      }
    }
    if (station === undefined) return;
    toWorld(world, station, 0, 0, BUILDINGS.relay_station.d / 2 + 0.5, this.at);
    const sx = this.at[0]!;
    const sz = this.at[2]!;
    const armies = world.armies;
    let r = 0;
    for (let i = 0; i < armies.length; i++) {
      const army = armies[i]!;
      if (army.owner !== owner || !this.armyCentre(army.id)) continue;
      while (r < MAX_ROUTES && this.routeOwner[r]! >= 0) r++;
      if (r >= MAX_ROUTES) return;
      const ex = this.at[0]!;
      const ez = this.at[2]!;
      this.routeOwner[r] = owner;
      this.routeArmy[r] = army.id;
      this.routeCast[r] = cast;
      this.routeSx[r] = sx;
      this.routeSz[r] = sz;
      this.routeEx[r] = ex;
      this.routeEz[r] = ez;
      const len = Math.sqrt((ex - sx) * (ex - sx) + (ez - sz) * (ez - sz));
      const n = Math.min(FIRES_PER_ROUTE, Math.floor(len / FIRE_STEP));
      this.fireCount[r] = n;
      for (let k = 0; k < n; k++) {
        const i2 = r * FIRES_PER_ROUTE + k;
        const t = (k + 1) / (n + 1);
        // A little off the road, alternating sides.
        const side = (k % 2 === 0 ? 1 : -1) * 3;
        const nx = len > 0 ? -(ez - sz) / len : 0;
        const nz = len > 0 ? (ex - sx) / len : 0;
        this.fireX[i2] = sx + (ex - sx) * t + nx * side;
        this.fireZ[i2] = sz + (ez - sz) * t + nz * side;
        this.fireAt[i2] = len * t;
        this.fireLit[i2] = 0;
        this.fireAcc[i2 * 3] = this.rng.next();
        this.fireAcc[i2 * 3 + 1] = this.rng.next();
        this.fireAcc[i2 * 3 + 2] = this.rng.next();
      }
      r++;
    }
  }

  /** Mean anchor of army `id`'s living field squads into at[0] and at[2]; false when it has none. */
  private armyCentre(id: number): boolean {
    const world = this.world;
    const armies = world.armies;
    for (let i = 0; i < armies.length; i++) {
      const a = armies[i]!;
      if (a.id !== id) continue;
      let n = 0;
      let x = 0;
      let z = 0;
      const ids = a.squads;
      for (let k = 0; k < ids.length; k++) {
        const s = world.getSquad(ids[k]!);
        if (s === undefined || s.destroyed || s.garrison >= 0) continue;
        x += s.anchor.x;
        z += s.anchor.z;
        n++;
      }
      if (n === 0) return false;
      this.at[0] = x / n;
      this.at[2] = z / n;
      return true;
    }
    return false;
  }

  /** The lookout fire on `owner`'s relay stations while Swift Relay runs. */
  private stationFire(dt: number, owner: number, focusX: number, focusZ: number, emit: boolean): void {
    const world = this.world;
    const list = world.buildings;
    const rng = this.rng;
    const f = this.fade(owner);
    const a = owner * 5;
    const acc = this.stationAcc;
    for (let i = 0; i < list.length; i++) {
      const b = list[i]!;
      if (b.type !== 'relay_station' || b.owner !== owner || b.state !== 'done') continue;
      if (!this.shown(owner, b.x, b.z)) continue;
      const ox = b.x - focusX;
      const oz = b.z - focusZ;
      if (emit && ox * ox + oz * oz > EMIT_RANGE * EMIT_RANGE) continue;
      toWorld(world, b, RELAY_FIRE[0], RELAY_FIRE[1], RELAY_FIRE[2], this.at);
      const x = this.at[0]!;
      const y = this.at[1]!;
      const z = this.at[2]!;
      if (emit) {
        let n = acc[a]! + dt * BEACON_RATE[0]! * 0.7 * f;
        for (; n >= 1; n -= 1) this.glow.emit(FLAME, x + (rng.next() - 0.5) * 0.6, y + 0.2, z + (rng.next() - 0.5) * 0.6, 0, 0.5 + rng.next(), 0, -1e9, 0.75 + 0.4 * rng.next());
        acc[a] = n;
        n = acc[a + 1]! + dt * BEACON_RATE[1]! * f;
        for (; n >= 1; n -= 1) this.glow.emit(FLAME_CORE, x, y + 0.1, z, 0, 0.4 + rng.next() * 0.5, 0, -1e9, 0.9);
        acc[a + 1] = n;
        n = acc[a + 2]! + dt * BEACON_RATE[2]! * f;
        for (; n >= 1; n -= 1) this.smoke.emit(BEACON_SMOKE, x, y + 1.2, z, 0, 0.8 + rng.next() * 0.6, 0, y - 1, 0.5);
        acc[a + 2] = n;
        n = acc[a + 3]! + dt * BEACON_RATE[3]! * f;
        for (; n >= 1; n -= 1) this.glow.emit(EMBER, x, y + 0.5, z, (rng.next() - 0.5) * 1.2, 1.5 + rng.next() * 2, (rng.next() - 0.5) * 1.2, -1e9);
        acc[a + 3] = n;
      }
      let n = acc[a + 4]! + dt * BEACON_RATE[4]! * f;
      for (; n >= 1; n -= 1) this.glow.emit(BEACON_FLARE, x, y + 1, z, 0, 0, 0, -1e9, 0.6);
      acc[a + 4] = n;
    }
  }

  /** Rider instance `i` at (x, y, z) heading `h`, its cloth in `owner`'s colour. */
  private writeRider(i: number, x: number, y: number, z: number, h: number, owner: number): void {
    const riders = this.riders;
    const cloth = this.cloth;
    if (riders === null || cloth === null) return;
    const c = Math.cos(h);
    const s = Math.sin(h);
    for (let k = 0; k < 2; k++) {
      const e = k === 0 ? riders.matrices : cloth.matrices;
      const o = i * 16;
      e[o] = c;
      e[o + 1] = 0;
      e[o + 2] = -s;
      e[o + 3] = 0;
      e[o + 4] = 0;
      e[o + 5] = 1;
      e[o + 6] = 0;
      e[o + 7] = 0;
      e[o + 8] = s;
      e[o + 9] = 0;
      e[o + 10] = c;
      e[o + 11] = 0;
      e[o + 12] = x;
      e[o + 13] = y;
      e[o + 14] = z;
      e[o + 15] = 1;
    }
    const color = this.world.players[owner]?.color ?? 0xffffff;
    this.tint.setHex(color);
    const col = cloth.colors;
    col[i * 3] = this.tint.r;
    col[i * 3 + 1] = this.tint.g;
    col[i * 3 + 2] = this.tint.b;
  }

  // ---- Nile Inundation ----

  /** The water near every city of every player whose Nile Inundation runs glows, and farms near water shed gold motes. */
  private floods(dt: number, focusX: number, focusZ: number, emit: boolean): void {
    const world = this.world;
    const rng = this.rng;
    const waterY = world.map.waterLevel;
    const r2 = EMIT_RANGE * EMIT_RANGE;
    const cities = world.cities;
    for (let i = 0; i < cities.length; i++) {
      const c = cities[i]!;
      if (c.owner < 0 || c.ruined || !inundationOn(world, c.owner)) continue;
      const ox = c.x - focusX;
      const oz = c.z - focusZ;
      if (emit && ox * ox + oz * oz > (EMIT_RANGE + SHORE_REACH) * (EMIT_RANGE + SHORE_REACH)) continue;
      const pts = this.shoreOf(c.id, c.x, c.z);
      const n2 = pts.length >> 1;
      if (n2 === 0) continue;
      const f = this.fade(c.owner);
      // Fewer, bigger glows in strategic zoom (they are kept faintly there).
      const k = (c.id & (BEACON_TABLE - 1)) * 2;
      let n = this.cityAcc[k]! + dt * WATER_RATE * f * (emit ? 1 : 0.35);
      for (; n >= 1; n -= 1) {
        const j = Math.floor(rng.next() * n2) * 2;
        const x = pts[j]! + (rng.next() - 0.5) * 3;
        const z = pts[j + 1]! + (rng.next() - 0.5) * 3;
        if (emit && (x - focusX) * (x - focusX) + (z - focusZ) * (z - focusZ) > r2) continue;
        if (!this.shown(c.owner, x, z)) continue;
        this.glow.emit(rng.next() < 0.35 ? WATER_GOLD : WATER_GLOW, x, waterY + 0.15, z, 0, 0.1 + rng.next() * 0.15, 0, waterY, emit ? 1 : 1.6);
      }
      this.cityAcc[k] = n;
      if (!emit) continue;
      n = this.cityAcc[k + 1]! + dt * WATER_SPARKLE_RATE * f;
      for (; n >= 1; n -= 1) {
        const j = Math.floor(rng.next() * n2) * 2;
        const x = pts[j]! + (rng.next() - 0.5) * 4;
        const z = pts[j + 1]! + (rng.next() - 0.5) * 4;
        if (!this.shown(c.owner, x, z)) continue;
        this.glow.emit(WATER_SPARK, x, waterY + 0.3, z, 0, 0.3 + rng.next() * 0.4, 0, waterY);
      }
      this.cityAcc[k + 1] = n;
    }
    if (!emit) return;
    const list = world.buildings;
    for (let i = 0; i < list.length; i++) {
      const b = list[i]!;
      if (b.type !== 'farm' || b.state !== 'done' || b.owner < 0 || !inundationOn(world, b.owner)) continue;
      const ox = b.x - focusX;
      const oz = b.z - focusZ;
      if (ox * ox + oz * oz > r2 || !farmNearWater(world, b) || !this.shown(b.owner, b.x, b.z)) continue;
      const k = b.id & (BEACON_TABLE - 1);
      let n = this.farmAcc[k]! + dt * FARM_MOTE_RATE * this.fade(b.owner);
      const c = Math.cos(b.rot);
      const s = Math.sin(b.rot);
      for (; n >= 1; n -= 1) {
        const lx = (rng.next() - 0.5) * b.w * 0.9;
        const lz = (rng.next() - 0.5) * b.d * 0.9;
        const x = b.x + lx * c + lz * s;
        const z = b.z - lx * s + lz * c;
        const g = world.surfaceY(x, z);
        this.glow.emit(FARM_MOTE, x, g + 0.6 + rng.next() * 0.6, z, (rng.next() - 0.5) * 0.3, 0.6 + rng.next() * 0.8, (rng.next() - 0.5) * 0.3, g, 0.8 + rng.next() * 0.5);
      }
      this.farmAcc[k] = n;
    }
  }

  /** The cast: a wave of light over the water round each of `owner`'s cities the viewer sees. */
  private inundationBurst(owner: number): void {
    const world = this.world;
    const rng = this.rng;
    const waterY = world.map.waterLevel;
    const cities = world.cities;
    for (let i = 0; i < cities.length; i++) {
      const c = cities[i]!;
      if (c.owner !== owner || c.ruined) continue;
      const pts = this.shoreOf(c.id, c.x, c.z);
      for (let j = 0; j + 1 < pts.length; j += 4) {
        const x = pts[j]!;
        const z = pts[j + 1]!;
        if (!this.shown(owner, x, z)) continue;
        this.glow.emit(WATER_GOLD, x, waterY + 0.2, z, 0, 0.3, 0, waterY, 1.5, rng.next() * 0.6);
      }
    }
  }

  /**
   * Shore points of the water near a city (x, z pairs of height-grid vertices under the water level
   * with a dry neighbour, within SHORE_REACH), at most SHORE_POINTS of them spread evenly. Found once
   * per city and kept; empty when the city has no water near it.
   */
  private shoreOf(id: number, cx: number, cz: number): Float32Array {
    const known = this.shores.get(id);
    if (known !== undefined) return known;
    const map = this.world.map;
    const res = map.heightRes;
    const h = map.heights;
    const sea = map.waterLevel;
    const hw = map.hw;
    const hdv = map.hd;
    const ix0 = Math.max(1, Math.floor((cx - SHORE_REACH) / res));
    const ix1 = Math.min(hw - 2, Math.ceil((cx + SHORE_REACH) / res));
    const iz0 = Math.max(1, Math.floor((cz - SHORE_REACH) / res));
    const iz1 = Math.min(hdv - 2, Math.ceil((cz + SHORE_REACH) / res));
    const found: number[] = [];
    const r2 = SHORE_REACH * SHORE_REACH;
    for (let iz = iz0; iz <= iz1; iz++) {
      for (let ix = ix0; ix <= ix1; ix++) {
        const v = iz * hw + ix;
        if (!(h[v]! < sea)) continue;
        const dx = ix * res - cx;
        const dz = iz * res - cz;
        if (dx * dx + dz * dz > r2) continue;
        if (h[v - 1]! < sea && h[v + 1]! < sea && h[v - hw]! < sea && h[v + hw]! < sea) continue;
        found.push(ix * res, iz * res);
      }
    }
    const count = found.length >> 1;
    const keep = Math.min(SHORE_POINTS, count);
    const out = new Float32Array(keep * 2);
    for (let k = 0; k < keep; k++) {
      const j = Math.floor((k * count) / keep) * 2;
      out[k * 2] = found[j]!;
      out[k * 2 + 1] = found[j + 1]!;
    }
    this.shores.set(id, out);
    return out;
  }
}
