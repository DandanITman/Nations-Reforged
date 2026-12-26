import { viewerOf } from '../../game/viewer';
// Combat effects (docs/TECH.md section 15.8). Projectiles in flight, stuck arrows, muzzle smoke and
// flash, dust from charges and round shot, splinters and sparks. Economy effects (section 22.4) come
// from EconomyEffects: site dust, chimney smoke, wood chips, trade sparkles and the age-up burst.
// Siege effects (section 23.4) come from SiegeEffects: siege projectiles, structure hits, collapses,
// fires, tower fire, traps, capture and beacons, and torches thrown at buildings (play-test round 2).
// Army effects (section 24.7) come from ArmyEffects:
// Rally, Inspire, Forced March, field works and disarming. Objective effects (section 26.6) come from
// ObjectiveEffects: beacon fires, ruins, relics, gold, the dam's flood and wonders.
// Heavy shot (play-test round 8) comes from HeavyEffects: shadows under balls and stones in flight,
// gun blast marks, craters, earth and clods with physics, chunks off struck walls, scars and rubble.
// Fire arrows and burning men (play-test round 10) come from BurningMen: flame trails and flames on bodies.
// The Forges' work and the weapon glint of a finished Forge tier (play-test round 10b) come from ForgeEffects.
// Fog of war (section 24.7): FogFilter keeps effects of enemies the viewer cannot see, and projectiles
// whose shooter and impact are both hidden, off the screen.
// Reads world.projectiles, world.buildings and world.events; never writes to the sim. Fixed pools:
// no allocations per frame.

import * as THREE from 'three';
import { Rng } from '../../core/rng';
import { shieldStripUntil } from '../../sim/abilities/hooks';
import { wallLift } from '../../sim/combat/wallMen';
import type { SimEvent, Squad } from '../../sim/types';
import { SIM_DT, type World } from '../../sim/World';
import { ARMY_GLOW_CAP, ARMY_SMOKE_CAP, ArmyEffects } from './ArmyEffects';
import { BellEffects } from './BellEffects';
import { Arrows, SHAFT_ARROW, SHAFT_BENT, SHAFT_JAVELIN } from './Arrows';
import { makeEffectAtlas } from './atlas';
import { BillboardLayer } from './BillboardLayer';
import { BURN_GLOW_CAP, BURN_SMOKE_CAP, BurningMen } from './BurningMen';
import { Debris } from './Debris';
import { ECON_GLOW_CAP, ECON_SMOKE_CAP, EconomyEffects } from './EconomyEffects';
import { BUILDING_FLAME_CAP, COLUMN_CAP, columnThin, EMITTER_FLAME_CAP } from './Fires';
import { FlameLayer } from './FlameLayer';
import { FogFilter } from './fog';
import { ForgeEffects } from './ForgeEffects';
import { HeavyEffects, HIT_SKIP } from './HeavyEffects';
import { onFace } from './materials';
import { shakeAt } from './math';
import { OBJECTIVE_GLOW_CAP, OBJECTIVE_SMOKE_CAP, ObjectiveEffects } from './ObjectiveEffects';
import { ProjectileCache } from './ProjectileCache';
import { Puffs } from './Puffs';
import { Recipes } from './recipes';
import { RoundShot, viewScale } from './RoundShot';
import { SIEGE_FLAME_CAP, SIEGE_GLOW_CAP, SIEGE_SMOKE_CAP, SiegeEffects } from './SiegeEffects';
import { SIGNATURE_GLOW_CAP, SIGNATURE_SMOKE_CAP, SignatureEffects } from './SignatureEffects';
import { SoldierFinder } from './soldiers';
import { Sparks } from './Sparks';
import { StreakLayer } from './StreakLayer';
import { projectileOf } from './weapons';
import { shotAge, structureArrowRelease, updateStructureArrows } from './structureArrows';

type Ev<K extends SimEvent['kind']> = Extract<SimEvent, { kind: K }>;

/** Play-test round 9: room for the musket smoke banks (2 big puffs a ball, 9 s) and their flashes. */
const SMOKE_CAP = 3200;
const GLOW_CAP = 400;
const SPARK_CAP = 256;
const TRACER_CAP = 512;
/** Round shot, siege stones, sling stones and two streaks per defensive arrow or bolt. */
const TRAIL_CAP = 240 + 2 * 256;
const DEBRIS_CAP = 640;
/** Splinters, clods and coins of army and objective effects (one shared pool: one draw call). */
const BITS_CAP = 256;

/** At and above this strategic zoom only big smoke shows (faintly). */
const SMALL_HIDE = 0.5;
/** Chest height on foot and in the saddle (shield and armour hits). */
const CHEST = 1.2;
const RIDER_CHEST = 2.1;
/** Seconds from a knockdown to the body landing (dust). */
const KNOCKDOWN_LAND = 0.35;
/** Round 18 (combat): front men of a charge who show their crash, how far ahead of them (m) and over how long (s). */
const CLASH_MEN = 10;
const CLASH_AHEAD = 0.9;
const CLASH_SPREAD = 0.3;
/** Bullet tracer: length (m) and alpha. Very faint. */
const TRACER_LEN = 2.2;
const TRACER_ALPHA = 0.2;

/** Shake: strength at the source and the distance (m) where it halves. */
const CANNON_SHAKE = 0.55;
const CANISTER_SHAKE = 0.65;
const CANNON_SHAKE_HALF = 45;
const CHARGE_SHAKE = 0.45;
const CHARGE_SHAKE_HALF = 25;
/** Cavalry impacts shake less when the camera is high (halves at this height). */
const CHARGE_SHAKE_HEIGHT = 120;
/** Shake below this is dropped (distant guns do not jiggle the view all battle long). */
const SHAKE_MIN = 0.02;
/** A bombard's blast shakes harder than a field gun's. */
const BOMBARD_SHAKE = 1.4;
/** Round shot skipping off the ground nearby (play-test round 8). */
const SKIP_SHAKE = 0.16;

/** The human player (effects are drawn for them), or player 0. */
function humanOf(world: World): number {
  return viewerOf(world);
}

export class Effects {
  /** Camera shake wanted this frame (0 none to 1 strong), from nearby cannon fire and charges. */
  shake = 0;

  private readonly world: World;
  private readonly rng = new Rng(0xeffec7);
  private readonly atlas: THREE.Texture;
  private readonly smokeLayer: BillboardLayer;
  private readonly glowLayer: BillboardLayer;
  /** Flame tongues, ground glows and hazes of building fires, razing fires and fire patches (play-test round 12). */
  private readonly flames: FlameLayer;
  private readonly tracers: StreakLayer;
  private readonly trails: StreakLayer;
  private readonly smoke: Puffs;
  private readonly glow: Puffs;
  private readonly sparks: Sparks;
  private readonly debris: Debris;
  private readonly arrows: Arrows;
  private readonly balls: RoundShot;
  private readonly recipes: Recipes;
  private readonly finder: SoldierFinder;
  private readonly economy: EconomyEffects;
  private readonly siege: SiegeEffects;
  private readonly bits: Debris;
  private readonly army: ArmyEffects;
  /** The Last Bell (play-test round 17). */
  private readonly bell: BellEffects;
  private readonly objectives: ObjectiveEffects;
  /** Signature powers: beacon fires, the legion's muster, relay riders, the Nile's glow (play-test round 10b). */
  private readonly signature: SignatureEffects;
  private readonly burning: BurningMen;
  /** The Forges' sparks, steam and hearth light, and the weapon glint of a finished tier (play-test round 10b). */
  private readonly forge: ForgeEffects;
  /** Craters, shadows, physics chunks and wall scars (play-test round 8). */
  readonly heavy: HeavyEffects;
  /** What the viewer sees through the fog of war. */
  readonly fog: FogFilter;
  private readonly cache = new ProjectileCache();
  private readonly onEvent = (e: SimEvent): void => this.handle(e);

  private lastSeq: number;
  private time = 0;
  private alpha = 1;
  private shakeSum = 0;
  private camX = 0;
  private camY = 0;
  private camZ = 0;
  private camFx = 0;
  private camFy = -1;
  private camFz = 0;
  /** Ground point the camera looks at (worked out on demand, once per frame). */
  private focusReady = false;
  private focusX = 0;
  private focusY = 0;
  private focusZ = 0;
  /** Canister and cannon shot events of one gun in one tick show one blast, not two. */
  private canisterShooter = -1;
  private canisterTick = -1;
  private cannonShooter = -1;
  private cannonTick = -1;
  /** A tower's canister: its 'structureShot' (no projectile) comes just before the cone, which gives the direction. */
  private towerCanisterTick = -1;
  private towerCanisterY = 0;

  /** `viewer` is whose fog of war applies: the human player by default. */
  constructor(scene: THREE.Scene, world: World, viewer = humanOf(world)) {
    this.world = world;
    this.fog = new FogFilter(world, viewer);
    this.atlas = makeEffectAtlas();
    this.smokeLayer = new BillboardLayer(scene, this.atlas, SMOKE_CAP + ECON_SMOKE_CAP + SIEGE_SMOKE_CAP + ARMY_SMOKE_CAP + OBJECTIVE_SMOKE_CAP + BURN_SMOKE_CAP + SIGNATURE_SMOKE_CAP + COLUMN_CAP, false, 5);
    this.glowLayer = new BillboardLayer(
      scene,
      this.atlas,
      GLOW_CAP + ECON_GLOW_CAP + SIEGE_GLOW_CAP + SIEGE_FLAME_CAP + ARMY_GLOW_CAP + OBJECTIVE_GLOW_CAP + BURN_GLOW_CAP + SIGNATURE_GLOW_CAP,
      true,
      7,
    );
    this.trails = new StreakLayer(scene, TRAIL_CAP, false, 6);
    this.flames = new FlameLayer(scene, BUILDING_FLAME_CAP + EMITTER_FLAME_CAP, 6.5);
    this.tracers = new StreakLayer(scene, TRACER_CAP + SPARK_CAP, true, 8);
    this.smoke = new Puffs(SMOKE_CAP, this.rng);
    this.glow = new Puffs(GLOW_CAP, this.rng);
    this.sparks = new Sparks(SPARK_CAP);
    this.debris = new Debris(scene, DEBRIS_CAP, this.rng);
    this.arrows = new Arrows(scene, world, this.rng);
    this.balls = new RoundShot(scene, world, this.smoke, this.rng);
    this.recipes = new Recipes(world, this.smoke, this.glow, this.sparks, this.debris, this.rng);
    this.heavy = new HeavyEffects(scene, world, this.rng, this.smoke);
    this.finder = new SoldierFinder(world);
    this.economy = new EconomyEffects(scene, world, this.rng, this.fog);
    this.siege = new SiegeEffects(scene, world, this.rng, this.recipes, this.sparks, this.balls, this.fog, this.heavy);
    this.heavy.stoneRadius = (id) => this.siege.shots.stoneRadius(id);
    this.bits = new Debris(scene, BITS_CAP, this.rng);
    this.army = new ArmyEffects(world, this.rng, this.bits, this.fog);
    this.bell = new BellEffects(scene, world, this.rng, this.army, this.siege.emitters);
    this.objectives = new ObjectiveEffects(world, this.rng, this.bits, this.fog);
    this.signature = new SignatureEffects(scene, world, this.rng, this.fog);
    this.burning = new BurningMen(world, this.rng, this.fog);
    this.forge = new ForgeEffects(world, this.rng, this.sparks, this.economy.smoke, this.economy.glow, this.fog);
    this.lastSeq = world.events.lastSeq;
  }

  update(alpha: number, dt: number, camera: THREE.Camera, strategicT: number): void {
    const world = this.world;
    this.time += dt;
    this.alpha = alpha;
    this.shakeSum = 0;
    this.focusReady = false;
    const e = camera.matrixWorld.elements;
    this.camX = e[12]!;
    this.camY = e[13]!;
    this.camZ = e[14]!;
    const fl = Math.sqrt(e[8]! * e[8]! + e[9]! * e[9]! + e[10]! * e[10]!) || 1;
    this.camFx = -e[8]! / fl;
    this.camFy = -e[9]! / fl;
    this.camFz = -e[10]! / fl;
    const persp = camera as THREE.PerspectiveCamera;
    if (persp.isPerspectiveCamera === true && typeof window !== 'undefined') {
      const pixel = (2 * Math.tan((persp.fov * Math.PI) / 360)) / Math.max(200, window.innerHeight || 900);
      this.tracers.setMinWidth(pixel * 0.9);
      this.trails.setMinWidth(pixel * 0.9);
    }

    // What the viewer sees of everything in flight, and its directions, first: this frame's impacts use them.
    this.fog.update(world.projectiles);
    const mask = this.fog.mask;
    this.cache.update(world.projectiles);
    updateStructureArrows(world);
    this.siege.beginFrame(this.time, this.camX, this.camY, this.camZ);
    this.lastSeq = world.events.forEachSince(this.lastSeq, this.onEvent);
    this.siege.flush();
    this.shakeSum += this.siege.shake;

    this.smoke.update(dt);
    this.glow.update(dt);
    this.sparks.update(dt);
    this.debris.update(dt);
    this.bits.update(dt);
    this.arrows.update(dt, this.time, alpha);
    this.balls.update(dt);
    this.heavy.update(dt);

    const small = strategicT < SMALL_HIDE;
    if (small) this.findFocus();
    // Work strokes fall at the sim time the units are drawn at (between the last two ticks), with the blows.
    const shown = world.time - (1 - alpha) * SIM_DT;
    this.economy.update(dt, this.focusX, this.focusZ, strategicT, shown);
    this.forge.update(this.focusX, this.focusZ, strategicT, shown);
    this.siege.update(dt, alpha, this.focusX, this.focusZ, strategicT);
    this.army.update(dt, this.focusX, this.focusZ, strategicT, shown);
    this.bell.update(dt);
    this.objectives.update(dt, this.focusX, this.focusZ, strategicT);
    this.signature.update(dt, this.focusX, this.focusZ, strategicT);
    this.burning.update(dt, alpha, this.focusX, this.focusZ, small, world.projectiles, mask);

    this.smokeLayer.begin();
    this.smoke.write(this.smokeLayer, strategicT);
    this.economy.writeSmoke(this.smokeLayer, strategicT);
    this.siege.writeSmoke(this.smokeLayer, strategicT);
    this.army.writeSmoke(this.smokeLayer, strategicT);
    this.objectives.writeSmoke(this.smokeLayer, strategicT);
    this.signature.writeSmoke(this.smokeLayer, strategicT);
    this.burning.writeSmoke(this.smokeLayer, strategicT);
    this.siege.fires.column.write(this.smokeLayer, strategicT, columnThin(-this.camFy));
    this.smokeLayer.end();

    // Economy, siege and objective light stay on in strategic zoom (the age-up burst, signal beacons and
    // held signal towers fade to a faint glow there).
    this.glowLayer.begin();
    if (small) this.glow.write(this.glowLayer, strategicT);
    this.economy.writeGlow(this.glowLayer, strategicT);
    this.siege.writeGlow(this.glowLayer, strategicT, alpha);
    this.army.writeGlow(this.glowLayer, strategicT);
    this.objectives.writeGlow(this.glowLayer, strategicT);
    this.signature.writeGlow(this.glowLayer, strategicT);
    this.burning.writeGlow(this.glowLayer, strategicT);
    this.glowLayer.end();

    this.flames.begin(this.time);
    this.siege.fires.writeFlames(this.flames, this.camX, this.camY, this.camZ, strategicT);
    this.siege.emitters.writeFlames(this.flames, this.camX, this.camY, this.camZ, strategicT);
    this.flames.end();

    this.tracers.begin();
    if (small) {
      this.writeTracers(alpha, mask);
      this.sparks.write(this.tracers);
    }
    this.tracers.end();

    this.trails.begin();
    this.balls.write(world.projectiles, alpha, this.time, this.camX, this.camY, this.camZ, this.trails, small, mask);
    this.siege.writeMeshes(alpha, this.trails, small);
    this.arrows.write(world.projectiles, alpha, this.time, small, mask, this.fog, this.trails, camera.position);
    this.trails.end();

    this.debris.write(small);
    this.bits.write(small);
    this.heavy.write(small, world.projectiles, alpha, this.camX, this.camY, this.camZ, mask);
    this.economy.writeChips(small);

    const s = this.shakeSum * (1 - strategicT);
    this.shake = s < SHAKE_MIN ? 0 : Math.min(1, s);
  }

  /** Live puffs, sparks and bits in every pool (for tests and debug). */
  get liveParticles(): number {
    let n = this.smoke.count + this.glow.count + this.sparks.count + this.debris.count + this.bits.count;
    n += this.economy.smoke.count + this.economy.glow.count + this.economy.chips.count;
    n += this.siege.smoke.count + this.siege.glow.count + this.siege.debris.count;
    n += this.army.smoke.count + this.army.glow.count + this.objectives.smoke.count + this.objectives.glow.count;
    n += this.heavy.chunks.count + this.burning.glow.count + this.burning.smoke.count;
    n += this.signature.smoke.count + this.signature.glow.count + this.siege.fires.column.count;
    return n;
  }

  dispose(): void {
    this.smokeLayer.dispose();
    this.glowLayer.dispose();
    this.flames.dispose();
    this.tracers.dispose();
    this.trails.dispose();
    this.debris.dispose();
    this.arrows.dispose();
    this.balls.dispose();
    this.economy.dispose();
    this.siege.dispose();
    this.bell.dispose();
    this.bits.dispose();
    this.heavy.dispose();
    this.signature.dispose();
    this.atlas.dispose();
  }

  // ---- Events ----

  private handle(e: SimEvent): void {
    if (!this.fog.seen(e)) {
      this.unseen(e);
      return;
    }
    switch (e.kind) {
      case 'shot':
        this.onShot(e);
        break;
      case 'canister':
        this.onCanister(e);
        break;
      case 'impact':
        this.onImpact(e);
        break;
      case 'bounce':
        this.onBounce(e);
        break;
      case 'chargeImpact':
        this.onCharge(e);
        break;
      case 'swing':
        if (e.result === 'shield' || e.result === 'armor' || e.result === 'parry') this.onBlowStopped(e);
        else if (e.result !== 'miss') this.onBlowLanded(e);
        break;
      case 'death':
        // Canister strikes men without an 'impact' event: show the blow (round shot has its own impacts).
        if (e.cause === 'canister') this.bodyDust(e.soldier, 1, 0, 0, 0);
        break;
      case 'knockdown':
        // Dust where the man lands, a moment later.
        this.bodyDust(e.soldier, 0.2, e.dirX * 0.7, e.dirZ * 0.7, KNOCKDOWN_LAND);
        break;
      case 'buildingDone':
      case 'tradeArrived':
      case 'ageUp':
        this.economy.handle(e);
        break;
      case 'researchDone':
        this.forge.researchDone(e.owner, e.tech);
        break;
      case 'structureShot':
        this.onStructureShot(e);
        break;
      case 'structureHit':
      case 'buildingRazed':
      case 'trapFired':
      case 'cityCaptured':
      case 'cityDestroyed':
      case 'castleRevealed':
      case 'signal':
      case 'torchThrown':
        this.siege.handle(e);
        break;
      case 'skillUsed':
      case 'heroAbility':
      case 'cryPaid':
      case 'warMove':
      case 'abilityUsed':
      case 'fieldworkDone':
      case 'fieldworkRazed':
      case 'fieldworkHit':
      case 'trapDisarmed':
      case 'healed':
      case 'retreatCaught':
        this.army.handle(e);
        break;
      case 'lastBell':
        this.bell.handle(e);
        break;
      case 'thievesPrize':
      case 'ruinExplored':
      case 'relicTaken':
      case 'relicHoused':
      case 'relicDropped':
      case 'bribed':
      case 'mercenariesHired':
      case 'goldRush':
      case 'eventStarted':
      case 'damBroken':
      case 'wonderDone':
      case 'objectiveCaptured':
        this.objectives.handle(e);
        break;
      case 'signaturePower':
        this.signature.handle(e);
        break;
      default:
        break;
    }
  }

  /** An event hidden by the fog: nothing shows, but a siege shot still tells its stone's size. */
  private unseen(e: SimEvent): void {
    if ((e.kind === 'shot' || e.kind === 'structureShot') && projectileOf(e.weapon) === 'stone') this.siege.shots.noteShot(e.projectile, e.weapon);
  }

  private onShot(e: Ev<'shot'>): void {
    const kind = projectileOf(e.weapon);
    if (kind === null || kind === 'arrow') return;
    const siegeKind = kind === 'sling' || kind === 'firepot' || kind === 'bolt' || kind === 'stone';
    const gy = this.world.surfaceY(e.x, e.z);
    // Fire direction: the projectile's flight, else the shooter's (or gun's) facing.
    let dx = 0;
    let dz = 1;
    if (this.cache.get(e.projectile) && Math.abs(this.cache.dirY) < 0.98) {
      const h = Math.sqrt(this.cache.dirX * this.cache.dirX + this.cache.dirZ * this.cache.dirZ);
      dx = this.cache.dirX / h;
      dz = this.cache.dirZ / h;
    } else if (this.finder.place(e.shooter, this.alpha)) {
      const f = this.finder.squad!.gun?.facing ?? this.finder.facing;
      dx = Math.sin(f);
      dz = Math.cos(f);
    }
    if (siegeKind) {
      this.siege.onShot(e, kind, dx, dz);
      return;
    }
    if (kind === 'bullet') {
      // The muzzle is at shoulder height; tolerate an event placed at the feet.
      const y = e.y < gy + 0.6 ? gy + 1.45 : e.y;
      // Every ball gets its flash and smoke, and leaves its share of the volley's smoke bank (play-test round 9).
      this.recipes.musketShot(e.x, y, e.z, dx, dz, true);
      return;
    }
    this.cannonShooter = e.shooter;
    this.cannonTick = e.tick;
    if (e.shooter === this.canisterShooter && e.tick === this.canisterTick) return;
    const y = e.y < gy + 0.3 ? gy + 1 : e.y;
    const bombard = e.weapon === 'bombard';
    this.recipes.cannonShot(e.x, y, e.z, dx, dz, bombard);
    this.heavy.muzzleBlast(e.x, e.z, dx, dz, bombard);
    this.blastShake(e.x, y, e.z, bombard ? CANNON_SHAKE * BOMBARD_SHAKE : CANNON_SHAKE);
  }

  /** A tower, Town Hall or fort fired: the projectile's flight gives the direction, else the building's front. */
  private onStructureShot(e: Ev<'structureShot'>): void {
    if (e.projectile < 0 && projectileOf(e.weapon) === 'roundshot') {
      // Canister: the cone event right after it draws the blast.
      this.towerCanisterTick = e.tick;
      this.towerCanisterY = e.y;
      return;
    }
    const release = projectileOf(e.weapon) === 'arrow' ? structureArrowRelease(this.world, e.projectile) : undefined;
    if (release) {
      this.siege.onStructureShot({ ...e, x: release.x, y: release.y, z: release.z }, release.dirX, release.dirZ);
      return;
    }
    let dx = 0;
    let dz = 1;
    const h = this.cache.get(e.projectile) ? Math.sqrt(this.cache.dirX * this.cache.dirX + this.cache.dirZ * this.cache.dirZ) : 0;
    if (h > 1e-3) {
      dx = this.cache.dirX / h;
      dz = this.cache.dirZ / h;
    } else {
      const b = this.world.getBuilding(e.building);
      if (b !== undefined) {
        dx = Math.sin(b.rot);
        dz = Math.cos(b.rot);
      }
    }
    this.siege.onStructureShot(e, dx, dz);
  }

  private onCanister(e: Ev<'canister'>): void {
    this.recipes.canisterCone(e.x, e.z, e.dir);
    if (e.shooter < 0 && e.tick === this.towerCanisterTick) {
      // From a tower: the blast and its smoke ring at the tower top, toward the cone.
      this.siege.towerCannon(e.x, this.towerCanisterY, e.z, Math.sin(e.dir), Math.cos(e.dir));
      return;
    }
    this.canisterShooter = e.shooter;
    this.canisterTick = e.tick;
    if (e.shooter === this.cannonShooter && e.tick === this.cannonTick) return;
    const y = this.world.surfaceY(e.x, e.z) + 1;
    this.recipes.cannonShot(e.x, y, e.z, Math.sin(e.dir), Math.cos(e.dir));
    this.heavy.muzzleBlast(e.x, e.z, Math.sin(e.dir), Math.cos(e.dir), false);
    this.blastShake(e.x, y, e.z, CANISTER_SHAKE);
  }

  private onImpact(e: Ev<'impact'>): void {
    // Flight direction (falls back to a steep drop toward +z).
    let dx = 0;
    let dy = -0.7;
    let dz = 0.7;
    let speed = 0;
    let javelin = false;
    if (this.cache.get(e.projectile)) {
      dx = this.cache.dirX;
      dy = this.cache.dirY;
      dz = this.cache.dirZ;
      speed = this.cache.speed;
      javelin = this.cache.javelin;
    }
    const hl = Math.sqrt(dx * dx + dz * dz);
    const hx = hl > 1e-4 ? dx / hl : 0;
    const hz = hl > 1e-4 ? dz / hl : 1;
    const miss = e.target < 0 || e.result === 'miss';
    switch (e.projectileKind) {
      case 'arrow':
        // Javelins and pila (round 10b): a pilum that stripped the shield sticks there bent; any other
        // javelin glances off a shield.
        if (miss) this.arrowInGround(e.x, e.z, dx, dy, dz, javelin);
        else if (e.result === 'shield' && !javelin) this.arrowInShield(e, dx, dy, dz, hx, hz, SHAFT_ARROW);
        else if (e.result === 'shield' && this.pilumSticks(e.target)) this.arrowInShield(e, dx, dy, dz, hx, hz, SHAFT_BENT);
        else if (e.result === 'shield' || e.result === 'armor') this.arrowGlance(e, dx, dy, dz, hx, hz, javelin ? SHAFT_JAVELIN : SHAFT_ARROW);
        break;
      case 'bullet':
        if (miss) this.recipes.kick(e.x, e.z);
        else if (e.result === 'shield') this.hitOnTarget(e.target, e.x, e.y, e.z, -hx, -hz, true);
        else if (e.result === 'armor') this.hitOnTarget(e.target, e.x, e.y, e.z, -hx, -hz, false);
        break;
      case 'roundshot':
        if (e.target < 0) {
          // Held to the end of the frame's events: it may have struck a wall this tick.
          this.siege.pend('roundshot', e.projectile, e.x, e.y, e.z, hx, hz, speed * hl);
        } else {
          const gy = this.world.surfaceY(e.x, e.z);
          this.recipes.bodyPuff(e.x, Math.max(e.y, gy + 0.9), e.z);
        }
        break;
      case 'sling':
        if (miss) this.siege.slingPuff(e.x, e.z);
        else if (e.result === 'shield') this.hitOnTarget(e.target, e.x, e.y, e.z, -hx, -hz, true);
        else if (e.result === 'armor') this.hitOnTarget(e.target, e.x, e.y, e.z, -hx, -hz, false);
        else this.bodyDust(e.target, 1.1, 0, 0, 0);
        break;
      case 'bolt':
        if (miss) {
          // A bolt that ended on a structure's face sticks there (its 'structureHit' draws it).
          if (!onFace(this.world, e.x, e.y, e.z)) this.siege.boltGround(e.x, e.z, dx, dy, dz);
        } else if (e.result === 'shield') this.hitOnTarget(e.target, e.x, e.y, e.z, -hx, -hz, true);
        else if (e.result === 'armor') this.hitOnTarget(e.target, e.x, e.y, e.z, -hx, -hz, false);
        else this.bodyDust(e.target, 1.1, 0, 0, 0);
        break;
      case 'stone':
      case 'firepot':
        // The burst shows once per projectile, whoever it struck in its splash.
        this.siege.pend(e.projectileKind, e.projectile, e.x, e.y, e.z, hx, hz, speed * hl);
        break;
    }
  }

  private onBounce(e: Ev<'bounce'>): void {
    let hx = 0;
    let hz = 1;
    if (this.cache.get(e.projectile)) {
      const h = Math.sqrt(this.cache.dirX * this.cache.dirX + this.cache.dirZ * this.cache.dirZ);
      if (h > 1e-4) {
        hx = this.cache.dirX / h;
        hz = this.cache.dirZ / h;
      }
    }
    // Grown for a far view (play-test round 12) so the skip reads at play zoom.
    const view = viewScale(Math.hypot(e.x - this.camX, e.y - this.camY, e.z - this.camZ));
    this.recipes.dirtBurst(e.x, e.z, hx, hz, false, 1 + (view - 1) * 0.7);
    // A gouge in the turf, a fountain of earth and clods that bounce; the view jolts when it is near.
    this.heavy.shotGround(HIT_SKIP, e.x, e.z, hx, hz, view);
    this.blastShake(e.x, e.y, e.z, SKIP_SHAKE);
  }

  private onCharge(e: Ev<'chargeImpact'>): void {
    const sq = this.world.getSquad(e.squad);
    const cavalry = sq !== undefined ? sq.type.mount === 'horse' : e.force >= 2;
    this.recipes.chargeDust(e.x, e.z, e.force, cavalry);
    if (sq !== undefined) this.clashAlong(sq, e.x, e.z, cavalry);
    if (!cavalry) return;
    this.findFocus();
    const dx = e.x - this.focusX;
    const dz = e.z - this.focusZ;
    const height = Math.max(0, this.camY - this.focusY) / CHARGE_SHAKE_HEIGHT;
    const strength = CHARGE_SHAKE * Math.min(1, e.force / 6);
    this.shakeSum += shakeAt(strength, Math.sqrt(dx * dx + dz * dz), CHARGE_SHAKE_HALF) / (1 + height * height);
  }

  /**
   * Round 18 (combat): the event tells of the first charger only. The rest of the front rank crashes in along
   * the line in the next moments, the men beside him first.
   */
  private clashAlong(sq: Squad, x: number, z: number, heavy: boolean): void {
    const dx = Math.sin(sq.facing);
    const dz = Math.cos(sq.facing);
    let n = 0;
    for (let i = 0; i < sq.soldiers.length && n < CLASH_MEN; i++) {
      const so = sq.soldiers[i]!;
      if (!so.alive || so.slot >= sq.files) continue;
      n++;
      const side = Math.abs((so.pos.x - x) * dz - (so.pos.z - z) * dx);
      this.recipes.clash(so.pos.x + dx * CLASH_AHEAD, so.pos.z + dz * CLASH_AHEAD, dx, dz, Math.min(CLASH_SPREAD, side * 0.05) + this.rng.next() * 0.08, heavy);
    }
  }

  /** Round 18 (combat): a melee blow that wounds or fells its man. */
  private onBlowLanded(e: Ev<'swing'>): void {
    const f = this.finder;
    if (!f.place(e.target, this.alpha)) return;
    const x = f.x;
    const z = f.z;
    const y = this.world.surfaceY(x, z) + wallLift(f.squad!, this.alpha) + (f.squad!.type.mount === 'horse' ? RIDER_CHEST : CHEST);
    let dx = -Math.sin(f.facing);
    let dz = -Math.cos(f.facing);
    if (f.place(e.attacker, this.alpha)) {
      const l = Math.hypot(x - f.x, z - f.z);
      if (l > 1e-3) {
        dx = (x - f.x) / l;
        dz = (z - f.z) / l;
      }
    }
    this.recipes.blowLanded(x - dx * 0.2, y, z - dz * 0.2, dx, dz, e.result === 'kill');
  }

  /** A melee blow stopped by a shield (splinters), parry or armour (a spark). */
  private onBlowStopped(e: Ev<'swing'>): void {
    const f = this.finder;
    if (!f.place(e.target, this.alpha)) return;
    const tx = f.x;
    const tz = f.z;
    const mounted = f.squad!.type.mount === 'horse';
    const lift = wallLift(f.squad!, this.alpha);
    let ax = Math.sin(f.facing);
    let az = Math.cos(f.facing);
    if (f.place(e.attacker, this.alpha)) {
      const dx = f.x - tx;
      const dz = f.z - tz;
      const l = Math.sqrt(dx * dx + dz * dz);
      if (l > 1e-3) {
        ax = dx / l;
        az = dz / l;
      }
    }
    const gy = this.world.surfaceY(tx, tz) + lift;
    const rng = this.rng;
    const chest = mounted ? RIDER_CHEST : CHEST;
    if (e.result === 'shield') {
      const y = gy + chest + (rng.next() - 0.5) * 0.25;
      this.recipes.splinters(tx + ax * 0.36, y, tz + az * 0.36, ax, az, 4 + Math.floor(rng.next() * 3));
    } else {
      // A parry meets the incoming swing in front of the defender, clear of the torso.
      const reach = e.result === 'parry' ? 0.62 : 0.24;
      const y = gy + chest + 0.15 + (rng.next() - 0.5) * 0.35;
      this.recipes.spark(tx + ax * reach, y, tz + az * reach, ax, az);
    }
  }

  /** Dust at soldier `id`, `height` m up, offset by (ox, oz), after `delay` s. */
  private bodyDust(id: number, height: number, ox: number, oz: number, delay: number): void {
    const f = this.finder;
    if (!f.place(id, this.alpha)) return;
    const x = f.x + ox;
    const z = f.z + oz;
    this.recipes.bodyPuff(x, this.world.surfaceY(x, z) + height, z, delay);
  }

  // ---- Arrow impacts ----

  private arrowInGround(x: number, z: number, dx: number, dy: number, dz: number, javelin = false): void {
    if (this.recipes.isWater(x, z)) {
      this.recipes.splash(x, z, false);
      return;
    }
    this.arrows.stickGround(x, this.world.surfaceY(x, z), z, dx, dy, dz, this.time, this.time, javelin ? SHAFT_JAVELIN : SHAFT_ARROW);
  }

  /** Whether soldier `target`'s shield is stripped by a pilum now (the sim sets it in the impact's tick). */
  private pilumSticks(target: number): boolean {
    const f = this.finder;
    return f.place(target, this.alpha) && this.world.time < shieldStripUntil(f.squad!, f.soldier!);
  }

  /** An arrow (or a bent pilum, `kind` SHAFT_BENT) stuck in soldier e.target's shield. */
  private arrowInShield(e: Ev<'impact'>, dx: number, dy: number, dz: number, hx: number, hz: number, kind: number): void {
    const f = this.finder;
    const rng = this.rng;
    if (!f.place(e.target, this.alpha)) {
      // Target gone: the arrow just falls.
      const gy = this.world.surfaceY(e.x, e.z);
      this.arrows.drop(e.x, Math.max(e.y, gy + 1), e.z, dx, dy, dz, -hx, 1, -hz, this.time, this.time, kind);
      return;
    }
    const so = f.soldier!;
    const sq = f.squad!;
    const s = Math.sin(f.facing);
    const c = Math.cos(f.facing);
    // Flight direction in the soldier's frame (x: local +x, z: forward).
    const ldx = dx * c - dz * s;
    const ldz = dx * s + dz * c;
    // On the shield arm, in front of the chest.
    const ox = 0.1 + (rng.next() - 0.5) * 0.24;
    const oz = 0.3 + rng.next() * 0.06;
    const oy = (sq.type.mount === 'horse' ? RIDER_CHEST : CHEST) + (rng.next() - 0.5) * 0.26;
    // A pilum's point and thin shank go through the board.
    const bite = kind === SHAFT_BENT ? 0.16 : 0.05;
    this.arrows.stickShield(sq.id, f.index, so.id, ox + ldx * bite, oy + dy * bite, oz + ldz * bite, ldx, dy, ldz, this.time, kind);
    const gy = this.world.surfaceY(f.x, f.z);
    this.recipes.splinters(f.x + ox * c + oz * s, gy + oy, f.z - ox * s + oz * c, -hx, -hz, 2 + Math.floor(rng.next() * 2));
  }

  /** An arrow or javelin (`kind`) glancing off armour (a spark) or, a javelin, off a shield (splinters). */
  private arrowGlance(e: Ev<'impact'>, dx: number, dy: number, dz: number, hx: number, hz: number, kind: number): void {
    const f = this.finder;
    const rng = this.rng;
    let x = e.x;
    let z = e.z;
    let y = e.y;
    if (f.place(e.target, this.alpha)) {
      x = f.x - hx * 0.2;
      z = f.z - hz * 0.2;
      y = this.world.surfaceY(f.x, f.z) + (f.squad!.type.mount === 'horse' ? RIDER_CHEST : CHEST) + 0.2;
    }
    if (e.result === 'shield') this.recipes.splinters(x, y, z, -hx, -hz, 3);
    else this.recipes.spark(x, y, z, -hx, -hz);
    // The arrow skips off and falls nearby.
    this.arrows.drop(
      x,
      y,
      z,
      -dx * 0.4 + (rng.next() - 0.5),
      Math.abs(dy) * 0.5 + 0.3,
      -dz * 0.4 + (rng.next() - 0.5),
      -hx * (1 + rng.next()) + (rng.next() - 0.5),
      1.5 + rng.next() * 1.5,
      -hz * (1 + rng.next()) + (rng.next() - 0.5),
      this.time,
      this.time,
      kind,
    );
  }

  /** A bullet stopped by a shield (splinters) or armour (spark) on soldier `target`. */
  private hitOnTarget(target: number, x: number, y: number, z: number, bx: number, bz: number, shield: boolean): void {
    const f = this.finder;
    if (f.place(target, this.alpha)) {
      const chest = f.squad!.type.mount === 'horse' ? RIDER_CHEST : CHEST;
      x = f.x + bx * 0.3;
      z = f.z + bz * 0.3;
      y = this.world.surfaceY(f.x, f.z) + chest + (this.rng.next() - 0.3) * 0.3;
    }
    if (shield) this.recipes.splinters(x, y, z, bx, bz, 4);
    else this.recipes.spark(x, y, z, bx, bz);
  }

  // ---- Drawing helpers ----

  private writeTracers(alpha: number, mask: Uint8Array): void {
    const list = this.world.projectiles;
    for (let i = 0; i < list.length; i++) {
      const p = list[i]!;
      if (p.kind !== 'bullet' || mask[i] === 0) continue;
      const s = Math.sqrt(p.vx * p.vx + p.vy * p.vy + p.vz * p.vz);
      if (s < 1) continue;
      const x = p.px + (p.x - p.px) * alpha;
      const y = p.py + (p.y - p.py) * alpha;
      const z = p.pz + (p.z - p.pz) * alpha;
      if (p.building >= 0) {
        const d = Math.hypot(x - this.camX, y - this.camY, z - this.camZ);
        const k = Math.min(shotAge(p, alpha), 0.04, d * 0.1 / s);
        const w = Math.min(0.25, d * 0.0016);
        this.tracers.push(x - p.vx * k, y - p.vy * k, z - p.vz * k, w * 0.25, x, y, z, w, 2.4, 1.15, 0.32, 0.9);
      } else {
        const k = TRACER_LEN / s;
        this.tracers.push(x - p.vx * k, y - p.vy * k, z - p.vz * k, 0.004, x, y, z, 0.011, 2.4, 2.05, 1.5, TRACER_ALPHA);
      }
    }
  }

  // ---- Camera shake ----

  private blastShake(x: number, y: number, z: number, strength: number): void {
    const dx = x - this.camX;
    const dy = y - this.camY;
    const dz = z - this.camZ;
    this.shakeSum += shakeAt(strength, Math.sqrt(dx * dx + dy * dy + dz * dz), CANNON_SHAKE_HALF);
  }

  /** Where the view ray meets the ground (two refinement steps on the heightfield). */
  private findFocus(): void {
    if (this.focusReady) return;
    this.focusReady = true;
    const world = this.world;
    const fy = this.camFy;
    if (fy > -0.05) {
      this.focusX = this.camX + this.camFx * 100;
      this.focusZ = this.camZ + this.camFz * 100;
      this.focusY = world.groundY(this.focusX, this.focusZ);
      return;
    }
    let gy = world.groundY(this.camX, this.camZ);
    for (let k = 0; k < 3; k++) {
      const t = Math.max(0, (this.camY - gy) / -fy);
      this.focusX = this.camX + this.camFx * t;
      this.focusZ = this.camZ + this.camFz * t;
      gy = world.groundY(this.focusX, this.focusZ);
    }
    this.focusY = gy;
  }
}
