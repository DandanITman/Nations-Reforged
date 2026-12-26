// Which squads the viewer may see (docs/TECH.md sections 24.5 and 24.7), shared by every renderer of one
// world: own and allied squads always show, enemy squads (the neutral side included) only while
// world.vision says the viewer sees them, and sheltered squads (Squad.garrison >= 0) never. Answers are
// cached per sim tick and vision version, so the unit, gun, marker and icon renderers pay once.
//
// The filter is off (viewer -1) until a FogView sets the viewer: Game builds one for the human player,
// while tools and tests that never do keep seeing everything.

import { hostile } from '../../sim/cities/sides';
import type { Squad } from '../../sim/types';
import type { World } from '../../sim/World';

/** Seconds a squad fades in or out over where a renderer can fade cheaply (icons). */
export const SQUAD_FADE = 0.2;

/** Cached states. */
const UNKNOWN = 0;
const HIDDEN = 1;
const SHOWN = 2;

export class SquadVisibility {
  private readonly world: World;
  private viewerId = -1;
  /** Per squad id: the tick + 1 and vision version the answer is for, the answer, and when it flipped. */
  private tickOf = new Int32Array(256);
  private versionOf = new Float64Array(256);
  private state = new Uint8Array(256);
  private changedAt = new Float64Array(256).fill(-Infinity);

  constructor(world: World) {
    this.world = world;
  }

  /** Player whose eyes decide, or -1 (no filter, only sheltered squads hide). */
  get viewer(): number {
    return this.viewerId;
  }

  set viewer(player: number) {
    if (player === this.viewerId) return;
    this.viewerId = player;
    // New eyes: answers start over, with no fades.
    this.tickOf.fill(0);
    this.state.fill(UNKNOWN);
    this.changedAt.fill(-Infinity);
  }

  /** The squad is drawn for the viewer now. */
  shown(sq: Squad): boolean {
    const id = sq.id;
    if (id >= this.state.length) this.grow(id);
    const world = this.world;
    const tick = world.tick + 1;
    const viewer = this.viewerId;
    const version = viewer >= 0 ? world.vision.version(viewer) : 0;
    if (this.tickOf[id] === tick && this.versionOf[id] === version) return this.state[id] === SHOWN;
    const now = this.see(sq, viewer) ? SHOWN : HIDDEN;
    const before = this.state[id]!;
    if (before !== UNKNOWN && before !== now) this.changedAt[id] = world.time;
    this.state[id] = now;
    this.tickOf[id] = tick;
    this.versionOf[id] = version;
    return now === SHOWN;
  }

  /**
   * Eased presence 0..1 at interpolated sim time `now`: 1 while shown, easing to 0 over SQUAD_FADE
   * after the squad goes out of sight (and back up when it comes into sight).
   */
  fade(sq: Squad, now: number): number {
    const on = this.shown(sq);
    const t = (now - this.changedAt[sq.id]!) / SQUAD_FADE;
    if (!(t < 1)) return on ? 1 : 0;
    const u = t <= 0 ? 0 : t * t * (3 - 2 * t);
    return on ? u : 1 - u;
  }

  /**
   * What a soldier of `sq` (undefined: unknown) leaves at (x, z) when he falls (a corpse, a fallen horse,
   * a wreck) is drawn: his squad is shown, or the place is in the viewer's sight. An enemy that falls in
   * the fog leaves nothing, so the dark never tells where fights were.
   */
  seenAt(sq: Squad | undefined, x: number, z: number): boolean {
    if (sq === undefined || this.shown(sq)) return true;
    const viewer = this.viewerId;
    return viewer >= 0 && this.world.vision.visible(viewer, x, z);
  }

  private see(sq: Squad, viewer: number): boolean {
    if (sq.garrison >= 0) return false;
    if (viewer < 0 || (sq.guest !== true && !hostile(this.world, viewer, sq.owner))) return true;
    return this.world.vision.squadVisible(viewer, sq);
  }

  private grow(id: number): void {
    let n = this.state.length;
    while (n <= id) n *= 2;
    const tickOf = new Int32Array(n);
    tickOf.set(this.tickOf);
    const versionOf = new Float64Array(n);
    versionOf.set(this.versionOf);
    const state = new Uint8Array(n);
    state.set(this.state);
    const changedAt = new Float64Array(n).fill(-Infinity);
    changedAt.set(this.changedAt);
    this.tickOf = tickOf;
    this.versionOf = versionOf;
    this.state = state;
    this.changedAt = changedAt;
  }
}

const BY_WORLD = new WeakMap<World, SquadVisibility>();

/** The shared squad visibility of a world, made on first use. */
export function squadVisibility(world: World): SquadVisibility {
  let v = BY_WORLD.get(world);
  if (!v) {
    v = new SquadVisibility(world);
    BY_WORLD.set(world, v);
  }
  return v;
}
