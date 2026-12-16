// Siege effects (docs/TECH.md section 23.4): siege projectiles in flight and their impacts, hits on
// walls, gates, towers, forts and Town Halls by cause and material, collapses, fires on timber,
// towers shooting, traps firing, cities taken or destroyed, a hidden castle revealed and beacons on a
// signal chain. Effects passes it the siege events and the new projectile kinds. Its own pools, so a
// siege never thins out battle smoke. Fixed pools; no allocations per frame.
// Torches (play-test round 2, TECH 33.x): torches in flight from 'torchThrown' (TorchFlights), a light
// spark of embers where one lands ('structureHit' cause 'torch'); burn ticks (cause 'fire') show only
// through the building's flames (Fires.ts), never as hits.
// Heavy shot (play-test round 8): with a HeavyEffects, stones, balls and pots also leave craters and
// scorch, earth and clods with physics, chunks off struck faces, scars on wall pieces and rubble.

import type * as THREE from 'three';
import type { Rng } from '../../core/rng';
import { STANDALONE } from '../../data/forts';
import { RANGED, type ProjectileKind } from '../../data/weapons';
import type { Building, SimEvent } from '../../sim/types';
import type { World } from '../../sim/World';
import { greatWallOf } from '../../sim/forts/greatWall';
import type { BillboardLayer } from './BillboardLayer';
import { Debris } from './Debris';
import { BuildingFires, Emitters } from './Fires';
import type { FogFilter } from './fog';
import { HIT_BALL, type HeavyEffects } from './HeavyEffects';
import { exitDistance, faceToward, footprintGap, onFace, type Face } from './materials';
import { shakeAt } from './math';
import { Puffs } from './Puffs';
import type { Recipes } from './recipes';
import { Rollers } from './Rollers';
import { type RoundShot, viewScale } from './RoundShot';
import { FAKE_POT, SiegeProjectiles } from './SiegeProjectiles';
import { SiegeRecipes } from './siegeRecipes';
import { TORCH_FLAME_CAP, TorchFlights } from './TorchFlights';
import type { Sparks } from './Sparks';
import type { StreakLayer } from './StreakLayer';
import { trapLookOf } from './trapLooks';
import { projectileOf, stoneRadiusOf } from './weapons';

type Ev<K extends SimEvent['kind']> = Extract<SimEvent, { kind: K }>;

/** Pool sizes. The layers that draw these pools must have room for them on top of combat and economy. */
export const SIEGE_SMOKE_CAP = 1600;
export const SIEGE_GLOW_CAP = 640;
/** Flames on pots in flight go straight into the glow layer: two quads per pot. */
const POT_FLAME_CAP = 96;
/** Flames on pots and torches in flight (the glow layer has room for both). */
export const SIEGE_FLAME_CAP = POT_FLAME_CAP + TORCH_FLAME_CAP;
const SIEGE_DEBRIS_CAP = 480;

/** At and above this strategic zoom small effects are hidden and lasting sources stop emitting. */
const SMALL_HIDE = 0.5;
/** Impacts held until the frame's events are all read (a stone may have hit a wall this tick). */
const PENDING_CAP = 32;
/** Heavy structure hits remembered per frame, and projectiles whose burst was already shown. */
const RECENT_CAP = 32;
const SHOWN_CAP = 64;
/** Heavy hits within this distance (m) in the same tick are one splash: the first shows in full. */
const NEAR_HIT = 4;
/** A structure hit this close (m) to an impact reported the same strike; its footprint this close (m) was struck. */
const SAME_POINT = 0.3;
const STRUCK_GAP = 0.75;
/** Structure hits shown in full per frame; up to twice as many more show small, then none. */
const HITS_PER_FRAME = 12;
/** Collapses shown in full per frame (a destroyed capital razes every building at once). */
const COLLAPSES_PER_FRAME = 4;
/** Seconds between small hits (blows, bolts, light shot) shown on one structure. */
const SMALL_HIT_GAP = 0.22;
const BOLT_HIT_GAP = 0.1;
const GAP_TABLE = 512;
/** Beacons lit along one signal chain, and the delay from one link to the next (s). */
const MAX_BEACONS = 24;
const BEACON_STEP = 0.35;

/** Shake: strength at the source and the distance (m) where it halves. */
const STONE_SHAKE = 0.3;
const STONE_SHAKE_HALF = 40;
const WALL_SHAKE = 0.22;
const COLLAPSE_SHAKE = 0.55;
const COLLAPSE_SHAKE_HALF = 55;
const RAM_SHAKE = 0.16;
const RAM_SHAKE_HALF = 25;
const TRAP_SHAKE_HALF = 45;
const TOWER_CANNON_SHAKE = 0.4;
const TOWER_CANNON_HALF = 45;
/** Round shot striking the ground (play-test round 8). */
const BALL_SHAKE = 0.22;
const BALL_SHAKE_HALF = 35;

/** Pending impact kinds. */
const P_STONE = 1;
const P_POT = 2;
const P_BALL = 3;

export class SiegeEffects {
  /** Camera shake gathered this frame (Effects adds it to its own). */
  shake = 0;

  readonly smoke: Puffs;
  readonly glow: Puffs;
  readonly debris: Debris;
  readonly shots: SiegeProjectiles;
  readonly rollers: Rollers;
  readonly emitters: Emitters;
  readonly fires: BuildingFires;
  readonly recipes: SiegeRecipes;
  readonly torches: TorchFlights;

  private readonly world: World;
  private readonly combat: Recipes;
  private readonly balls: RoundShot;
  /** The viewer's fog of war (projectiles it hides, beacons on towers the viewer cannot see), or null for none. */
  private readonly fog: FogFilter | null;
  /** Craters, physics chunks, scars and rubble, or null for none. */
  private readonly heavy: HeavyEffects | null;

  private time = 0;
  private camX = 0;
  private camY = 0;
  private camZ = 0;
  private hits = 0;
  private collapses = 0;

  // Impacts waiting for the end of the frame's events.
  private pending = 0;
  private readonly pKind = new Uint8Array(PENDING_CAP);
  private readonly pX = new Float32Array(PENDING_CAP);
  private readonly pY = new Float32Array(PENDING_CAP);
  private readonly pZ = new Float32Array(PENDING_CAP);
  private readonly pHx = new Float32Array(PENDING_CAP);
  private readonly pHz = new Float32Array(PENDING_CAP);
  private readonly pSpeed = new Float32Array(PENDING_CAP);
  private readonly pR = new Float32Array(PENDING_CAP);
  // Heavy structure hits this frame.
  private recent = 0;
  private readonly rTick = new Int32Array(RECENT_CAP);
  private readonly rX = new Float32Array(RECENT_CAP);
  private readonly rZ = new Float32Array(RECENT_CAP);
  private readonly rB = new Int32Array(RECENT_CAP);
  // Stone and pot projectiles already shown (a splash may report several impacts).
  private readonly shown = new Int32Array(SHOWN_CAP).fill(-1);
  private shownNext = 0;
  // A melee strike and a torch often land together. Rate-limit each separately.
  private readonly gapId = new Int32Array(2 * GAP_TABLE).fill(-1);
  private readonly gapAt = new Float32Array(2 * GAP_TABLE);
  private readonly torchFace: Face = { px: 0, pz: 0, nx: 0, nz: 1, half: 1, depth: 1, tx: 1, tz: 0 };
  // Signal chain search (grown when the building list outgrows it; rare).
  private cand = new Int32Array(64);
  private depth = new Int16Array(64);
  private queue = new Int32Array(64);

  constructor(scene: THREE.Scene, world: World, rng: Rng, combat: Recipes, sparks: Sparks, balls: RoundShot, fog: FogFilter | null = null, heavy: HeavyEffects | null = null) {
    this.world = world;
    this.heavy = heavy;
    this.combat = combat;
    this.balls = balls;
    this.fog = fog;
    this.smoke = new Puffs(SIEGE_SMOKE_CAP, rng);
    this.glow = new Puffs(SIEGE_GLOW_CAP, rng);
    this.debris = new Debris(scene, SIEGE_DEBRIS_CAP, rng);
    this.emitters = new Emitters(world, this.smoke, this.glow, rng);
    this.fires = new BuildingFires(world, this.smoke, this.glow, rng, fog);
    this.shots = new SiegeProjectiles(scene, world, this.smoke, (kind, x, _y, z, dx, dy, dz) => this.onLand(kind, x, z, dx, dy, dz));
    this.rollers = new Rollers(scene, world, this.smoke, combat, rng, this.shots.rockGeo, this.shots.material);
    this.recipes = new SiegeRecipes(world, this.smoke, this.glow, this.debris, sparks, combat, this.emitters, this.shots, this.rollers, rng);
    this.torches = new TorchFlights(scene, world, this.smoke, this.glow, rng);
  }

  /** Start of a frame: the render clock and the camera position (shake falls off from it). */
  beginFrame(time: number, camX: number, camY: number, camZ: number): void {
    this.time = time;
    this.camX = camX;
    this.camY = camY;
    this.camZ = camZ;
    this.shake = 0;
    this.hits = 0;
    this.collapses = 0;
    this.recent = 0;
  }

  /** A siege event (structures, traps, capture, signals). */
  handle(e: SimEvent): void {
    switch (e.kind) {
      case 'structureHit':
        this.onStructureHit(e);
        break;
      case 'buildingRazed':
        this.onRazed(e);
        break;
      case 'trapFired':
        this.onTrap(e);
        break;
      case 'cityCaptured':
        this.recipes.cityBurst(e.x, e.z, false);
        break;
      case 'cityDestroyed': {
        this.recipes.cityBurst(e.x, e.z, true);
        const city = this.world.getCity(e.city);
        if (city !== undefined) this.recipes.razeCity(city);
        break;
      }
      case 'castleRevealed': {
        const b = this.world.getBuilding(e.building);
        if (b !== undefined) this.recipes.castleDust(b);
        break;
      }
      case 'signal':
        this.onSignal(e);
        break;
      case 'torchThrown': {
        const b = this.world.getBuilding(e.building);
        // Sim aims slightly inside the footprint. Keep the visible arc and flash on the struck face.
        if (b && (b.type === 'gate' || b.type === 'wall' || b.type === 'tower') && footprintGap(b, e.tx, e.tz) === 0) {
          const f = faceToward(b, e.tx, e.tz, this.torchFace);
          this.torches.launch(e.x, e.y, e.z, f.px + f.nx * 0.25, e.ty, f.pz + f.nz * 0.25, e.t);
        } else this.torches.launch(e.x, e.y, e.z, e.tx, e.ty, e.tz, e.t);
        break;
      }
      default:
        break;
    }
  }

  /** A 'shot' of a siege projectile kind, fired along (dx, dz). */
  onShot(e: Ev<'shot'>, kind: ProjectileKind, dx: number, dz: number): void {
    this.shots.noteShot(e.projectile, e.weapon);
    if (kind === 'stone' || kind === 'bolt' || kind === 'firepot') {
      this.recipes.engineRelease(kind, e.x, e.y, e.z, dx, dz, stoneRadiusOf(e.weapon));
    }
  }

  /** A tower, Town Hall or fort shot, fired along (dx, dz). */
  onStructureShot(e: Ev<'structureShot'>, dx: number, dz: number): void {
    this.shots.noteShot(e.projectile, e.weapon);
    const kind = projectileOf(e.weapon) ?? 'arrow';
    if (kind === 'roundshot') {
      this.towerCannon(e.x, e.y, e.z, dx, dz);
    } else if (kind === 'bolt' || kind === 'stone') {
      // Mounted engines kick up dust at the release height, well above the terrain.
      this.recipes.engineRelease(kind, e.x, e.y, e.z, dx, dz, stoneRadiusOf(e.weapon), e.y - 0.5);
    } else if (kind === 'bullet') {
      this.recipes.towerShot('bullet', e.x, e.y, e.z, dx, dz);
    } else {
      this.recipes.towerShot('arrow', e.x, e.y, e.z, dx, dz);
    }
  }

  /** A tower's cannon fired from (x, y, z) along (dx, dz): a flash, a smoke ring, a shake. */
  towerCannon(x: number, y: number, z: number, dx: number, dz: number): void {
    this.recipes.towerShot('roundshot', x, y, z, dx, dz);
    this.addShake(TOWER_CANNON_SHAKE, x, y, z, TOWER_CANNON_HALF);
  }

  /** A sling stone striking the ground at (x, z). */
  slingPuff(x: number, z: number): void {
    this.recipes.slingPuff(x, z);
  }

  /** A bolt that missed: it sticks in the ground at (x, z), flying along (dx, dy, dz). */
  boltGround(x: number, z: number, dx: number, dy: number, dz: number): void {
    this.recipes.boltGround(x, z, dx, dy, dz, this.time);
  }

  /**
   * A siege stone, fire pot or ball of round shot ended at (x, y, z) flying along (hx, hz) (unit, level)
   * at ground speed `speed`. One that ended up on a structure's face struck it: its 'structureHit'
   * shows the blow, and it drops at the foot. Shown after the frame's events are read.
   */
  pend(kind: 'stone' | 'firepot' | 'roundshot', projectile: number, x: number, y: number, z: number, hx: number, hz: number, speed: number): void {
    if (kind !== 'roundshot') {
      // A splash may end in several impacts: show it once.
      for (let i = 0; i < SHOWN_CAP; i++) if (this.shown[i] === projectile) return;
      this.shown[this.shownNext] = projectile;
      this.shownNext = (this.shownNext + 1) % SHOWN_CAP;
    }
    if (this.pending >= PENDING_CAP) this.flush();
    const i = this.pending++;
    this.pKind[i] = kind === 'stone' ? P_STONE : kind === 'firepot' ? P_POT : P_BALL;
    this.pX[i] = x;
    this.pY[i] = y;
    this.pZ[i] = z;
    this.pHx[i] = hx;
    this.pHz[i] = hz;
    this.pSpeed[i] = speed;
    this.pR[i] = kind === 'stone' ? this.shots.stoneRadius(projectile) : 0;
  }

  /** Show the impacts held this frame. Call after the frame's events. */
  flush(): void {
    const now = this.time;
    for (let i = 0; i < this.pending; i++) {
      let x = this.pX[i]!;
      let z = this.pZ[i]!;
      const atWall = onFace(this.world, x, this.pY[i]!, z);
      if (atWall) {
        // Drop at the foot of the face it came at: back toward where it came from, out of the
        // footprint of the structure it struck (a stone on a thick wall's top lands outside it).
        const b = this.struckAt(x, z);
        const back = b !== null ? exitDistance(b, x, z, -this.pHx[i]!, -this.pHz[i]!) : 0;
        const pad = 0.35 + this.pR[i]!;
        x -= this.pHx[i]! * (back + pad);
        z -= this.pHz[i]! * (back + pad);
      }
      const kind = this.pKind[i]!;
      if (kind === P_STONE) {
        const r = this.pR[i]!;
        if (atWall) {
          this.recipes.stoneAtWall(x, z, r, now);
        } else {
          const size = this.recipes.stoneGround(x, z, r, this.pHx[i]!, this.pHz[i]!, this.pSpeed[i]!, now);
          this.heavy?.stoneGround(x, z, r, this.pHx[i]!, this.pHz[i]!);
          this.addShake(STONE_SHAKE * size, x, this.world.surfaceY(x, z), z, STONE_SHAKE_HALF);
        }
      } else if (kind === P_POT) {
        // A pot that hit a wall already burst there.
        if (!atWall) {
          this.recipes.firepotBurst(x, z, RANGED.firepot.splash);
          this.heavy?.scorch(x, z, 1.1 + RANGED.firepot.splash * 0.35);
        }
      } else if (atWall) {
        // Round shot that struck a structure drops at its foot.
        this.combat.kick(x, z);
        if (!this.combat.isWater(x, z)) this.balls.addSpent(x, z, 0, 0, now);
      } else {
        const hx = this.pHx[i]!;
        const hz = this.pHz[i]!;
        // Grown for a far view (play-test round 12) so the strike reads at play zoom.
        const view = viewScale(Math.hypot(x - this.camX, this.pY[i]! - this.camY, z - this.camZ));
        this.combat.dirtBurst(x, z, hx, hz, true, 1 + (view - 1) * 0.7);
        this.heavy?.shotGround(HIT_BALL, x, z, hx, hz, view);
        this.addShake(BALL_SHAKE, x, this.world.surfaceY(x, z), z, BALL_SHAKE_HALF);
        if (!this.combat.isWater(x, z)) {
          const roll = Math.min(8, this.pSpeed[i]! * 0.35);
          this.balls.addSpent(x, z, hx * roll, hz * roll, now);
        }
      }
    }
    this.pending = 0;
  }

  /** Age the pools and lasting sources, emit fire, trails and dust around the view focus (focusX, focusZ). */
  update(dt: number, alpha: number, focusX: number, focusZ: number, strategicT: number): void {
    const emit = strategicT < SMALL_HIDE;
    this.smoke.update(dt);
    this.glow.update(dt);
    this.debris.update(dt);
    this.shots.update(dt, alpha, emit, this.fog?.mask ?? null);
    this.rollers.update(dt, emit);
    this.emitters.update(dt, focusX, focusZ, emit);
    this.fires.update(dt, focusX, focusZ, emit);
    this.torches.update(dt, emit);
  }

  /** Smoke and dust into the normal-blend layer (between its begin and end). */
  writeSmoke(layer: BillboardLayer, strategicT: number): void {
    this.smoke.write(layer, strategicT);
  }

  /** Fire, flashes and pot flames into the additive layer (between its begin and end). */
  writeGlow(layer: BillboardLayer, strategicT: number, alpha: number): void {
    if (strategicT < SMALL_HIDE) {
      this.shots.writeFlames(layer, this.world.projectiles, alpha, this.time, POT_FLAME_CAP / 2, this.fog?.mask ?? null);
      this.torches.writeFlames(layer, this.time, TORCH_FLAME_CAP / 2, this.camX, this.camY, this.camZ);
    }
    this.glow.write(layer, strategicT);
  }

  /** Projectiles, rolling bodies and debris; stone and sling trails into `trails`. */
  writeMeshes(alpha: number, trails: StreakLayer, visible: boolean): void {
    this.shots.write(this.world.projectiles, alpha, this.time, this.camX, this.camY, this.camZ, trails, visible, this.fog?.mask ?? null);
    this.rollers.write(visible);
    this.debris.write(visible);
    this.torches.write(visible, this.camX, this.camY, this.camZ);
  }

  dispose(): void {
    this.shots.dispose();
    this.rollers.dispose();
    this.debris.dispose();
    this.torches.dispose();
  }

  // ---- Events ----

  private onStructureHit(e: Ev<'structureHit'>): void {
    const b = this.world.getBuilding(e.building);
    if (b === undefined) return;
    const cause = e.cause;
    // A burn tick: the building's flames (Fires.ts) show it; no chips, dust or shake every half second.
    if (cause === 'fire') return;
    const heavy = cause === 'stone' || cause === 'roundshot' || cause === 'firepot';
    let light = false;
    if (heavy) {
      // A splash hits several structures: the first shows in full, its neighbours smaller.
      light = this.nearHit(e.tick, e.x, e.z);
      if (this.recent < RECENT_CAP) {
        const i = this.recent++;
        this.rTick[i] = e.tick;
        this.rX[i] = e.x;
        this.rZ[i] = e.z;
        this.rB[i] = b.id;
      }
    } else if (cause !== 'ram') {
      const k = (b.id & (GAP_TABLE - 1)) + (cause === 'torch' ? GAP_TABLE : 0);
      const gap = cause === 'bolt' ? BOLT_HIT_GAP : SMALL_HIT_GAP;
      if (this.gapId[k] === b.id && this.time - this.gapAt[k]! < gap) return;
      this.gapId[k] = b.id;
      this.gapAt[k] = this.time;
    }
    this.hits++;
    if (this.hits > HITS_PER_FRAME * 3) return;
    if (this.hits > HITS_PER_FRAME) light = true;
    this.recipes.structureHit(b, cause, e.x, e.y, e.z, e.damage, light, this.time);
    this.heavy?.structureHit(b, cause, e.x, e.y, e.z, e.damage, light);
    if (cause === 'ram') this.addShake(RAM_SHAKE, e.x, e.y, e.z, RAM_SHAKE_HALF);
    else if ((cause === 'stone' || cause === 'roundshot') && !light) {
      this.addShake(WALL_SHAKE * Math.min(2, e.damage / 150), e.x, e.y, e.z, STONE_SHAKE_HALF);
    }
  }

  private onRazed(e: Ev<'buildingRazed'>): void {
    const b = this.world.getBuilding(e.building);
    if (b === undefined) return;
    this.collapses++;
    const size = this.recipes.collapse(b, this.collapses > COLLAPSES_PER_FRAME, e.cause);
    this.heavy?.razed(b, this.collapses > COLLAPSES_PER_FRAME);
    this.addShake(COLLAPSE_SHAKE * size, b.x, this.world.surfaceY(b.x, b.z), b.z, COLLAPSE_SHAKE_HALF);
  }

  private onTrap(e: Ev<'trapFired'>): void {
    const world = this.world;
    const trap = world.getTrap(e.trap);
    let host: Building | null = null;
    if (trap !== undefined && trap.host >= 0) host = world.getBuilding(trap.host) ?? null;
    // Out from the defenders toward the enemies.
    let ox = 0;
    let oz = 0;
    if (host !== null) {
      ox = e.x - host.x;
      oz = e.z - host.z;
      if (ox * ox + oz * oz < 0.25) {
        const city = world.getCity(host.city);
        ox = city !== undefined ? host.x - city.x : Math.sin(host.rot);
        oz = city !== undefined ? host.z - city.z : Math.cos(host.rot);
      }
    } else {
      const city = this.nearestCity(e.owner, e.x, e.z);
      if (city !== null) {
        ox = e.x - city.x;
        oz = e.z - city.z;
      }
    }
    const l = Math.sqrt(ox * ox + oz * oz);
    if (l > 1e-3) {
      ox /= l;
      oz /= l;
    } else {
      ox = 0;
      oz = 1;
    }
    const look = trapLookOf(e.trapType);
    const shake = this.recipes.trap(look, e.x, e.z, host, ox, oz);
    if (look === 'blast') this.heavy?.scorch(e.x, e.z, 2.6);
    if (shake > 0) this.addShake(shake, e.x, world.surfaceY(e.x, e.z), e.z, TRAP_SHAKE_HALF);
  }

  /**
   * Light a beacon on every watch fort and tower of the signalling chain (`e.chain` is its lowest
   * member id), starting at the member nearest where the enemy was seen and running down the links.
   * When the chain's root is gone, the chain of the member nearest the sighting lights up.
   */
  private onSignal(e: Ev<'signal'>): void {
    if (e.beacon !== undefined) {
      const wall = greatWallOf(this.world, e.owner);
      const tower = this.world.getBuilding(e.beacon);
      const start = tower?.fort?.greatWall;
      if (!wall || !tower || start === undefined) return;
      if (this.fog === null || this.fog.building(tower)) this.recipes.beacon(tower, 0);
      for (const dir of [1, -1]) {
        let delay = 0;
        for (let at = start + dir; at >= 0 && at < wall.pieces.length; at += dir) {
          const b = wall.pieces[at]!;
          if (b.state !== 'done' || b.owner !== e.owner || this.world.getBuilding(b.id) !== b) break;
          if (b.type !== 'tower') continue;
          delay += BEACON_STEP;
          if (this.fog === null || this.fog.building(b)) this.recipes.beacon(b, delay);
        }
      }
      return;
    }
    const list = this.world.buildings;
    if (this.cand.length < list.length) {
      let n = this.cand.length;
      while (n < list.length) n *= 2;
      this.cand = new Int32Array(n);
      this.depth = new Int16Array(n);
      this.queue = new Int32Array(n);
    }
    let n = 0;
    let root = -1;
    for (let i = 0; i < list.length; i++) {
      const b = list[i]!;
      if (b.owner !== e.owner || b.state !== 'done' || b.fort?.greatWall !== undefined || (b.type !== 'watch_fort' && b.type !== 'tower')) continue;
      if (b.id === e.chain) root = n;
      this.depth[n] = -1;
      this.cand[n++] = i;
    }
    if (n === 0) return;
    if (root >= 0) {
      // Keep only the chain's members: everything linked to its root. The rest sit out (-2).
      const reached = this.spread(root, n, n);
      for (let k = 0; k < n; k++) this.depth[k] = -2;
      for (let q = 0; q < reached; q++) this.depth[this.queue[q]!] = -1;
    }
    let start = -1;
    let best = Infinity;
    for (let k = 0; k < n; k++) {
      if (this.depth[k] !== -1) continue;
      const b = list[this.cand[k]!]!;
      const d = (b.x - e.x) * (b.x - e.x) + (b.z - e.z) * (b.z - e.z);
      if (d < best) {
        best = d;
        start = k;
      }
    }
    if (start < 0) return;
    // Each further link lights a moment later: the alarm runs down the chain.
    const lit = this.spread(start, n, MAX_BEACONS);
    for (let q = 0; q < lit; q++) {
      const c = this.queue[q]!;
      const b = list[this.cand[c]!]!;
      // An enemy chain lights up only on the towers the viewer can see.
      if (this.fog === null || this.fog.building(b)) this.recipes.beacon(b, this.depth[c]! * BEACON_STEP);
    }
  }

  /**
   * Breadth-first search over the `n` candidates whose depth is -1, from candidate `start`, along links
   * within STANDALONE.signalLink. Fills `queue` in visiting order and `depth` with the link count;
   * stops after `max` visits. Returns the number visited.
   */
  private spread(start: number, n: number, max: number): number {
    const list = this.world.buildings;
    const link2 = STANDALONE.signalLink * STANDALONE.signalLink;
    let head = 0;
    let tail = 0;
    this.queue[tail++] = start;
    this.depth[start] = 0;
    while (head < tail && head < max) {
      const c = this.queue[head++]!;
      const b = list[this.cand[c]!]!;
      for (let k = 0; k < n; k++) {
        if (this.depth[k] !== -1) continue;
        const o = list[this.cand[k]!]!;
        const dx = o.x - b.x;
        const dz = o.z - b.z;
        if (dx * dx + dz * dz > link2) continue;
        this.depth[k] = Math.min(32000, this.depth[c]! + 1);
        this.queue[tail++] = k;
      }
    }
    return Math.min(head, max);
  }

  /** A render-only flight thrown by a trap landed. */
  private onLand(kind: number, x: number, z: number, dx: number, dy: number, dz: number): void {
    if (kind === FAKE_POT) this.recipes.firepotBurst(x, z, 2);
    else this.recipes.boltGround(x, z, dx, dy, dz, this.time);
  }

  // ---- Helpers ----

  /**
   * The structure a heavy projectile that ended at (x, z) struck this frame (from its 'structureHit',
   * which a direct strike reports at the same point), or null. A splash reports every structure in it
   * at the burst point: the one whose footprint is nearest the point is the one it struck.
   */
  private struckAt(x: number, z: number): Building | null {
    let best: Building | null = null;
    let bestD = STRUCK_GAP;
    for (let i = 0; i < this.recent; i++) {
      const dx = this.rX[i]! - x;
      const dz = this.rZ[i]! - z;
      if (dx * dx + dz * dz > SAME_POINT * SAME_POINT) continue;
      const b = this.world.getBuilding(this.rB[i]!);
      if (b === undefined) continue;
      const d = footprintGap(b, x, z);
      if (d < bestD) {
        bestD = d;
        best = b;
      }
    }
    return best;
  }

  /** True when a heavy structure hit happened in tick `tick` within NEAR_HIT of (x, z). */
  private nearHit(tick: number, x: number, z: number): boolean {
    const r2 = NEAR_HIT * NEAR_HIT;
    for (let i = 0; i < this.recent; i++) {
      if (this.rTick[i] !== tick) continue;
      const dx = this.rX[i]! - x;
      const dz = this.rZ[i]! - z;
      if (dx * dx + dz * dz <= r2) return true;
    }
    return false;
  }

  private nearestCity(owner: number, x: number, z: number): { x: number; z: number } | null {
    const cities = this.world.cities;
    let best: { x: number; z: number } | null = null;
    let bestD = Infinity;
    for (let i = 0; i < cities.length; i++) {
      const c = cities[i]!;
      if (c.owner !== owner) continue;
      const d = (c.x - x) * (c.x - x) + (c.z - z) * (c.z - z);
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    return best;
  }

  private addShake(strength: number, x: number, y: number, z: number, half: number): void {
    const dx = x - this.camX;
    const dy = y - this.camY;
    const dz = z - this.camZ;
    this.shake += shakeAt(strength, Math.sqrt(dx * dx + dy * dy + dz * dz), half);
  }
}
