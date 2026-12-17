// The Forge's smiths (play-test round 10b, docs/IDEAS_round10.md section 6): two free figures that come
// with each finished Forge. They are not citizens and not sim units. While the Forge researches, the
// smith hammers at the anvil on the shared work beat (render/workBeat.ts, the 'hammer' beat) and his
// helper works the bellows on a beat of his own (the 'hoe' beat, the length of one pump); every 6th
// blow the smith quenches the work in the trough. With nothing queued they stand and talk and the fire
// is low. Their places in the yard (FORGE_SPOTS) are authored with the model (buildings/kit/forge.ts),
// and their blows are a pure function of the building and sim time, so the figures
// (units/ForgeSmiths.ts), the sparks, steam and hearth glow (effects/ForgeEffects.ts) and the anvil's
// clink (effects/workSites.ts, heard by the audio) agree without sharing state.
// Plain TypeScript, no three.js, no allocations.

import { fromKits } from '../data/nations';
import { BUILDINGS } from '../data/buildings';
import type { NationId } from '../data/nations';
import type { Building } from '../sim/types';
import { beatIndex, strikesIn } from './workBeat';

type P3 = readonly [number, number, number];

/** Where the smiths work in a Forge model (model space: y up from the ground line, the front faces +z). */
export interface ForgeSpots {
  /** Centre of the anvil's face (x, y, z): the hammer lands here. */
  readonly anvil: P3;
  /** Centre of the fire bed on the hearth (x, y, z): its glow and the smoke vent sit over it. */
  readonly hearth: P3;
  /** Water surface of the quench trough (x, y, z): the steam rises here. */
  readonly quench: P3;
  /** Where the smith and the helper stand (x, z) and the facing (rad, model space) they work toward. */
  readonly smith: P3;
  readonly helper: P3;
  /** The smith kneels at a low anvil (the low hammer clip); else he stands at a tall one. */
  readonly kneel: boolean;
}

/** The figures stand on the yard pad (buildings/kit/parts.ts PAD_Y). */
export const FORGE_STAND_Y = 0.08;
/** Height of one vaulted storey under a Byzantine district (buildings/kit/urban.ts). */
export const BYZANTINE_FLOOR_Y = 2.45;

/** Only the Byzantine model puts its work yard above ground. Use the current look after capture. */
export function forgeYardRise(b: Building, nation: NationId): number {
  return nation === 'byzantines' ? (b.floor ?? 0) * BYZANTINE_FLOOR_Y : 0;
}

/** Every this many hammer beats the smith quenches the work: a steam puff at the trough. */
export const QUENCH_EVERY = 6;

/** Hammer head reach (m) from where the smith stands to the anvil: kneeling (low clip) and standing. */
const REACH_KNEEL = 0.8;
const REACH_STAND = 0.75;
/** Anvil face height (m, model space) for a kneeling and a standing smith. */
const ANVIL_LOW = 0.47;
const ANVIL_HIGH = 1.1;
/** The smith stands right of the anvil facing -x (toward the hearth side); the helper left of the hearth facing +x. */
const SMITH: P3 = [1.05, 1.35, -Math.PI / 2];
const HELPER: P3 = [-3.75, 0.45, Math.PI / 2];
const HEARTH_X = -2.0;
const HEARTH_Z = 0.45;
const QUENCH: P3 = [0.45, 0.58, 2.45];

function spots(kneel: boolean, hearthTop: number): ForgeSpots {
  const reach = kneel ? REACH_KNEEL : REACH_STAND;
  return {
    anvil: [SMITH[0] - reach, kneel ? ANVIL_LOW : ANVIL_HIGH, SMITH[1]],
    hearth: [HEARTH_X, hearthTop + 0.04, HEARTH_Z],
    quench: QUENCH,
    smith: SMITH,
    helper: HELPER,
    kneel,
  };
}

/**
 * The smiths' places per nation. Japanese and Egyptian smiths kneel at a low anvil by a hearth on the
 * floor; English and Roman smiths stand at an anvil on a stump by a raised hearth.
 */
export const FORGE_SPOTS: Readonly<Record<NationId, ForgeSpots>> = fromKits<ForgeSpots>({
  japan: spots(true, 0.48),
  egypt: spots(true, 0.33),
  england: spots(false, 0.93),
  rome: spots(false, 0.93),
});

/** Beat key of a Forge's smith (slot 0) or helper (slot 1): negative, so it never meets a squad's (workKey). */
export function forgeKey(building: number, slot: 0 | 1): number {
  return -(building + 1) * 128 + slot;
}

/** The Forge works: finished, and a research runs. */
export function forgeBusy(b: Building): boolean {
  return b.type === 'forge' && b.state === 'done' && b.research !== null;
}

/** True when the smith of Forge `b` lands a blow on the anvil in the sim time span (t0, t1]. */
export function forgeStrikes(b: Building, t0: number, t1: number): boolean {
  return forgeBusy(b) && strikesIn('hammer', forgeKey(b.id, 0), t0, t1);
}

/** True when the helper of Forge `b` pushes the bellows in (t0, t1]: the hearth flares. */
export function bellowsPushes(b: Building, t0: number, t1: number): boolean {
  return forgeBusy(b) && strikesIn('hoe', forgeKey(b.id, 1), t0, t1);
}

/** Model (x, z) of the anvil whatever the nation (kneeling and standing anvils differ by a few cm). */
export const FORGE_ANVIL_X = SMITH[0] - (REACH_KNEEL + REACH_STAND) / 2;
export const FORGE_ANVIL_Z = SMITH[1];

/** True when hammer beat `n` is a quench (every QUENCH_EVERY-th beat). */
export function quenchOn(n: number): boolean {
  return ((n % QUENCH_EVERY) + QUENCH_EVERY) % QUENCH_EVERY === 0;
}

/** The smith's hammer beat in progress at sim time `t` (its blow fell at its start). */
export function smithBeat(b: Building, t: number): number {
  return beatIndex('hammer', forgeKey(b.id, 0), t);
}

/**
 * World (x, z) of model point (lx, lz) of building `b`, into `out`: the model stretched to the
 * building's own footprint and turned by its rot (local +x is (cos f, -sin f), forward (sin f, cos f)).
 */
export function forgePoint(b: Building, lx: number, lz: number, out: { x: number; z: number }): void {
  const def = BUILDINGS[b.type];
  const x = lx * (b.w > 0 ? b.w / def.w : 1);
  const z = lz * (b.d > 0 ? b.d / def.d : 1);
  const c = Math.cos(b.rot);
  const s = Math.sin(b.rot);
  out.x = b.x + x * c + z * s;
  out.z = b.z - x * s + z * c;
}
