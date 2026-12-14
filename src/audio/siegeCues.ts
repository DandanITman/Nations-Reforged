// Which sounds siege events make (docs/TECH.md section 23.4), and when the capture drums play.
// Pure TypeScript; the cue lists are built once, so looking one up never allocates.

import type { WallMaterial } from '../data/forts';
import type { ProjectileKind } from '../data/weapons';
import type { TrapLook } from '../render/effects/trapLooks';
import type { City, RangedResult, SimEvent, StructureHitCause } from '../sim/types';
import type { SoundId } from './sounds';

/** One sound of a cue list, at `weight` times its normal level. */
export interface Cue {
  readonly sound: SoundId;
  readonly weight: number;
}

const cue = (sound: SoundId, weight = 1): Cue => ({ sound, weight });
const NONE: readonly Cue[] = [];

// ---- Siege projectiles ----

const SLING_SHOT = [cue('sling')];
const POT_THROW = [cue('swish', 1.3)];
const BOLT_SHOT = [cue('ballista')];
const STONE_SHOT = [cue('trebuchet')];
const STONE_SHOT_SMALL = [cue('trebuchet', 0.8)];
const STONE_SHOT_BIG = [cue('trebuchet', 1.4)];

/** The release of a siege projectile of `kind` from `weapon` (traction throwers creak less, the Warwolf more). */
export function shotCues(kind: ProjectileKind, weapon: string): readonly Cue[] {
  switch (kind) {
    case 'sling':
      return SLING_SHOT;
    case 'firepot':
      return POT_THROW;
    case 'bolt':
      return BOLT_SHOT;
    case 'stone':
      return weapon === 'warwolf' ? STONE_SHOT_BIG : weapon === 'stone_thrower' ? STONE_SHOT_SMALL : STONE_SHOT;
    default:
      return NONE;
  }
}

const SLING_MISS = [cue('thud', 0.6)];
const SLING_SHIELD = [cue('knock', 0.6)];
const SLING_ARMOR = [cue('tick', 0.8)];
const SLING_HIT = [cue('hit', 0.7)];
const BOLT_MISS = [cue('thud', 1.2)];
const BOLT_SHIELD = [cue('knock', 1)];
const BOLT_ARMOR = [cue('tick', 1)];
const BOLT_HIT = [cue('hit', 1)];
const STONE_GROUND = [cue('stoneHit', 0.8), cue('shotThud', 0.8)];
const POT_BURST = [cue('firepot')];

/** A siege projectile of `kind` ending: on the ground (`miss`) or on a soldier with `result`. */
export function impactCues(kind: ProjectileKind, miss: boolean, result: RangedResult): readonly Cue[] {
  switch (kind) {
    case 'sling':
      return miss ? SLING_MISS : result === 'shield' ? SLING_SHIELD : result === 'armor' ? SLING_ARMOR : SLING_HIT;
    case 'bolt':
      return miss ? BOLT_MISS : result === 'shield' ? BOLT_SHIELD : result === 'armor' ? BOLT_ARMOR : BOLT_HIT;
    case 'stone':
      return STONE_GROUND;
    case 'firepot':
      return POT_BURST;
    default:
      return NONE;
  }
}

// ---- Structures ----

const HEAVY_ON_STONE = [cue('stoneHit')];
const HEAVY_ON_WOOD = [cue('stoneHit', 0.8), cue('knock', 1.2)];
const HEAVY_ON_EARTH = [cue('stoneHit', 0.7), cue('shotThud', 1)];
const RAM_BLOW = [cue('ram')];
const POT_ON_WALL = [cue('firepot')];
const BOLT_ON_WOOD = [cue('knock', 1.1)];
const BOLT_ON_STONE = [cue('tick', 1), cue('thud', 0.6)];
const BLOW_ON_WOOD = [cue('chop', 0.9)];
const BLOW_ON_STONE = [cue('tick', 0.6)];
const SHOT_ON_WOOD = [cue('thud', 0.7)];
const SHOT_ON_STONE = [cue('tick', 0.6)];
/** A torch landing (play-test round 2): a soft thud. Burn ticks ('fire') make no hit sound: the crackle covers them. */
const TORCH_ON_WALL = [cue('thud', 0.45)];

/** Soft materials soak a blow: they thud rather than crack. */
const soft = (m: WallMaterial): boolean => m === 'earth' || m === 'sand' || m === 'hesco';

/** A structure of `material` struck by `cause`. Gates are timber whatever their wall. */
export function structureHitCues(cause: StructureHitCause, material: WallMaterial, gate: boolean): readonly Cue[] {
  const wood = gate || material === 'wood';
  switch (cause) {
    case 'stone':
    case 'roundshot':
      return wood ? HEAVY_ON_WOOD : soft(material) ? HEAVY_ON_EARTH : HEAVY_ON_STONE;
    case 'ram':
      return RAM_BLOW;
    case 'firepot':
      return POT_ON_WALL;
    case 'bolt':
      return wood || soft(material) ? BOLT_ON_WOOD : BOLT_ON_STONE;
    case 'melee':
      return wood ? BLOW_ON_WOOD : BLOW_ON_STONE;
    case 'torch':
      return TORCH_ON_WALL;
    case 'fire':
      return NONE;
    default:
      return wood || soft(material) ? SHOT_ON_WOOD : SHOT_ON_STONE;
  }
}

const TOWER_ARROWS = [cue('twang'), cue('whoosh', 0.4)];
const TOWER_GUNS = [cue('crack')];
const TOWER_CANNON = [cue('boom')];

/** A tower, Town Hall or fort shooting a projectile of `kind`: bow volleys, gun cracks, cannon booms. */
export function towerShotCues(kind: ProjectileKind | null): readonly Cue[] {
  return kind === 'bullet' ? TOWER_GUNS : kind === 'roundshot' ? TOWER_CANNON : TOWER_ARROWS;
}

const COLLAPSE_BIG = [cue('crumble')];
const COLLAPSE_SMALL = [cue('crumble', 0.6)];

/** A building razed: walls, towers, forts and Town Halls come down loud, other buildings less so. */
export function razedCues(structure: boolean): readonly Cue[] {
  return structure ? COLLAPSE_BIG : COLLAPSE_SMALL;
}

// ---- Traps ----

/** What each trap look sounds like. */
export const TRAP_CUES: Readonly<Record<TrapLook, readonly Cue[]>> = {
  pit: [cue('trapThump')],
  barrier: [cue('trapThump'), cue('knock', 0.6)],
  small: [cue('trapSnap')],
  sand: [cue('trapThump', 0.7), cue('crumble', 0.35)],
  tunnel: [cue('crumble', 0.8), cue('trapThump')],
  oil: [cue('sizzle')],
  holes: [cue('stoneHit', 0.6)],
  drop: [cue('stoneHit', 0.7)],
  logs: [cue('crumble', 0.5), cue('trapThump', 0.8)],
  rocks: [cue('crumble', 0.6), cue('stoneHit', 0.5)],
  firepots: [cue('firepot')],
  bolts: [cue('ballista')],
  grape: [cue('boom'), cue('roar')],
  loopholes: [cue('crack', 1.2)],
  blast: [cue('blast')],
  drawbridge: [cue('ram'), cue('crumble', 0.4)],
};

// ---- Notices for the human player ----

const WATER_GONG = cue('gong');
const VICTORY = cue('victory');
const DEFEAT = cue('defeat');

/**
 * The human hears a gong when the enemy cuts the water, and a sting on victory or defeat.
 * Watchtower signals repeat while enemies are nearby, so their warnings stay visual.
 */
export function noticeCue(e: SimEvent, human: number): Cue | null {
  switch (e.kind) {
    case 'waterCut':
      return e.owner === human && e.cut ? WATER_GONG : null;
    case 'victory':
      return e.player === human ? VICTORY : null;
    case 'playerDefeated':
      return e.player === human ? DEFEAT : null;
    default:
      return null;
  }
}

// ---- Capture drums ----

/** Seconds the drums keep going after a capture bar last rose (the sim ticks at 20 Hz, frames come faster). */
export const DRUM_HOLD = 0.75;

/**
 * Watches the capture bars the human player cares about: their own cities being taken, and enemy
 * cities they are taking. The drums play while such a bar is filling and stop soon after it stops.
 */
export class CaptureWatch {
  /** True while a watched bar is filling. */
  active = false;
  /** The filling city nearest the listener (valid while `active`). */
  x = 0;
  z = 0;
  private last = new Float32Array(32);
  private rose = new Float32Array(32).fill(-Infinity);

  /** Look at `cities` at clock `now` (s) for player `human`, listener at (lx, lz). Returns `active`. */
  update(cities: readonly City[], human: number, now: number, lx: number, lz: number): boolean {
    let active = false;
    let best = Infinity;
    for (let i = 0; i < cities.length; i++) {
      const c = cities[i]!;
      const id = c.id;
      if (id >= this.last.length) this.grow(id);
      const prev = this.last[id]!;
      this.last[id] = c.capture;
      const losing = c.owner === human && c.capturer >= 0 && c.capturer !== human;
      const taking = c.capturer === human && c.owner !== human;
      if (!losing && !taking) continue;
      if (c.capture > prev + 1e-6) this.rose[id] = now;
      if (now - this.rose[id]! > DRUM_HOLD) continue;
      active = true;
      const d = (c.x - lx) * (c.x - lx) + (c.z - lz) * (c.z - lz);
      if (d < best) {
        best = d;
        this.x = c.x;
        this.z = c.z;
      }
    }
    this.active = active;
    return active;
  }

  /** Make the per-city arrays hold `id` (rare growth). */
  private grow(id: number): void {
    let n = this.last.length;
    while (n <= id) n *= 2;
    const last = new Float32Array(n);
    last.set(this.last);
    const rose = new Float32Array(n).fill(-Infinity);
    rose.set(this.rose);
    this.last = last;
    this.rose = rose;
  }
}
