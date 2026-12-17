// Forge effects (play-test round 10b, docs/IDEAS_round10.md section 6, render/forgeWork.ts): at each
// finished Forge near the view, the smith's blows throw sparks off the anvil (on his work beat, the
// beat his hammer clip strikes on and the anvil's clink is heard on), every 6th blow he quenches and
// steam rises from the trough, and the hearth glows: low with nothing to research, brighter while a
// research runs, flaring on each push of the bellows. When a Forge tier finishes, every squad of its
// owner that the tier touches (data/forge.ts forgeAffects) glints at weapon height, so the player sees
// the upgrade. Enemy Forges and squads only where the viewer sees them. Sparks go to the combat spark
// pool, steam and light to the economy's smoke and glow pools. No allocations per frame.

import type { Rng } from '../../core/rng';
import { forgeAffects } from '../../data/forge';
import { getTech } from '../../data/techs';
import { surfaceAt } from '../../sim/map/heightfield';
import type { Building } from '../../sim/types';
import type { World } from '../../sim/World';
import { BuildingLooks, type Look } from '../buildings/looks';
import { standLevel } from '../buildings/placement';
import { bellowsPushes, FORGE_SPOTS, forgeBusy, forgePoint, forgeStrikes, forgeYardRise, quenchOn, smithBeat } from '../forgeWork';
import { pulseCount } from '../workBeat';
import { FRAME_DOT, FRAME_TWINKLE } from './atlas';
import type { FogFilter } from './fog';
import type { Puffs } from './Puffs';
import { puff } from './recipes';
import type { Sparks } from './Sparks';

/** At and above this strategic zoom small effects are hidden (as EconomyEffects). */
const SMALL_HIDE = 0.5;
/** Forges show their work within this distance of the view's ground focus (m). */
export const FORGE_RANGE = 220;
/** Sparks off one blow, and their life (s). */
const BLOW_SPARKS = 7;
const SPARK_LIFE = 0.45;
/** Seconds between the hearth's glow puffs (they overlap into a steady light). */
const GLOW_PERIOD = 0.4;
/** Steam rises this long after the quenching blow (s): the work goes into the water. */
const QUENCH_DELAY = 0.35;
/** Weapon glints: squads within this distance of the focus (m), soldiers per squad and in all. */
const GLINT_RANGE = 320;
const GLINT_PER_SQUAD = 6;
const GLINT_MAX = 160;
/** Weapon height above the ground (m). */
const WEAPON_Y = 1.45;
/** Tiers waiting for the next update (their glints need the view's focus). */
const PENDING_CAP = 8;

// Steam: white, quick to rise and gone.
const STEAM = puff({ life: 2.0, lifeJitter: 0.25, size0: 0.3, size1: 1.9, alpha: 0.42, r: 0.93, g: 0.94, b: 0.96, drag: 1.6, lift: 0.9, wind: 0.55, fadeIn: 0.06, fadePow: 1.5, spin: 0.6 });
// Hearth light (additive layer): a low ember glow, the working fire and a flare on each push.
const HEARTH_LOW = puff({ life: 0.6, lifeJitter: 0.1, size0: 0.9, size1: 1.1, alpha: 0.28, r: 2.0, g: 0.7, b: 0.22, drag: 0, lift: 0.1, wind: 0, fadeIn: 0.3, fadePow: 1.2, frame: FRAME_DOT, spin: 0 });
const HEARTH = { ...HEARTH_LOW, size0: 1.2, size1: 1.5, alpha: 0.5, r: 2.3, g: 0.95, b: 0.3 };
const FLARE = puff({ life: 0.45, lifeJitter: 0.1, size0: 1.4, size1: 2.4, alpha: 0.7, r: 2.6, g: 1.3, b: 0.4, drag: 0, lift: 0.6, wind: 0, fadeIn: 0.1, fadePow: 1.6, frame: FRAME_DOT, spin: 0 });
/** A bright twinkle on a blade: the new gear. */
const GLINT = puff({ life: 0.55, lifeJitter: 0.2, size0: 0.65, size1: 0.12, alpha: 1, r: 2.6, g: 2.5, b: 2.1, drag: 0, lift: 0.3, wind: 0, fadeIn: 0.15, fadePow: 1.1, frame: FRAME_TWINKLE, spin: 3 });

export class ForgeEffects {
  private readonly world: World;
  private readonly rng: Rng;
  private readonly sparks: Sparks;
  private readonly smoke: Puffs;
  private readonly glow: Puffs;
  private readonly fog: FogFilter | null;
  private readonly looks: BuildingLooks;
  private readonly look: Look = { nation: 'england', era: 1, variant: -1 };
  private readonly at = { x: 0, z: 0 };
  /** Finished Forge tiers waiting for their glints: owner and tech id. */
  private readonly pendingOwner = new Int32Array(PENDING_CAP);
  private readonly pendingTech: string[] = new Array<string>(PENDING_CAP).fill('');
  private pending = 0;
  /** Sim time handled up to. */
  private lastT: number;

  constructor(world: World, rng: Rng, sparks: Sparks, smoke: Puffs, glow: Puffs, fog: FogFilter | null = null) {
    this.world = world;
    this.rng = rng;
    this.sparks = sparks;
    this.smoke = smoke;
    this.glow = glow;
    this.fog = fog;
    this.looks = new BuildingLooks(world);
    this.lastT = world.time;
  }

  /** A research finished (Effects passes on 'researchDone'): a Forge tier makes its owner's squads glint. */
  researchDone(owner: number, tech: string): void {
    if (getTech(tech)?.at !== 'forge' || this.pending >= PENDING_CAP) return;
    this.pendingOwner[this.pending] = owner;
    this.pendingTech[this.pending] = tech;
    this.pending++;
  }

  /**
   * Emit the Forges' sparks, steam and hearth light for the sim time passed since the last call, and
   * the glints of tiers finished since, around the view's ground focus (focusX, focusZ). `now` is the
   * sim time the smiths are drawn at, so the sparks fly with the blows on screen.
   */
  update(focusX: number, focusZ: number, strategicT: number, now = this.world.time): void {
    const t0 = this.lastT;
    const t1 = now > t0 ? now : t0;
    this.lastT = t1;
    if (strategicT >= SMALL_HIDE) {
      this.pending = 0;
      return;
    }
    for (let i = 0; i < this.pending; i++) this.glints(this.pendingOwner[i]!, this.pendingTech[i]!, focusX, focusZ);
    this.pending = 0;
    if (!(t1 > t0)) return;
    const list = this.world.buildings;
    const r2 = FORGE_RANGE * FORGE_RANGE;
    for (let i = 0; i < list.length; i++) {
      const b = list[i]!;
      if (b.type !== 'forge' || b.state !== 'done') continue;
      const dx = b.x - focusX;
      const dz = b.z - focusZ;
      if (dx * dx + dz * dz > r2 || (this.fog !== null && !this.fog.building(b))) continue;
      this.forge(b, t0, t1);
    }
  }

  /** One Forge's work over (t0, t1]. */
  private forge(b: Building, t0: number, t1: number): void {
    const busy = forgeBusy(b);
    const strike = busy && forgeStrikes(b, t0, t1);
    const push = busy && bellowsPushes(b, t0, t1);
    const lit = pulseCount(t0, t1, GLOW_PERIOD, (b.id % 7) * 0.057) > 0;
    if (!strike && !push && !lit) return;
    const nation = this.looks.shownLook(b, this.look).nation;
    const sp = FORGE_SPOTS[nation];
    const gy = standLevel(this.world.map, b) + forgeYardRise(b, nation);
    const at = this.at;
    const rng = this.rng;
    if (lit || push) {
      forgePoint(b, sp.hearth[0], sp.hearth[2], at);
      const y = gy + sp.hearth[1] + 0.15;
      if (lit) this.glow.emit(busy ? HEARTH : HEARTH_LOW, at.x, y, at.z, 0, 0, 0, y - 0.1);
      if (push) this.glow.emit(FLARE, at.x, y + 0.1, at.z, 0, 0.3, 0, y - 0.1);
    }
    if (!strike) return;
    forgePoint(b, sp.anvil[0], sp.anvil[2], at);
    const y = gy + sp.anvil[1] + 0.04;
    for (let k = 0; k < BLOW_SPARKS; k++) {
      const a = rng.next() * Math.PI * 2;
      const v = 1.2 + rng.next() * 2.4;
      this.sparks.emit(at.x, y, at.z, Math.cos(a) * v, 1.4 + rng.next() * 2.6, Math.sin(a) * v, SPARK_LIFE * (0.6 + 0.8 * rng.next()));
    }
    if (quenchOn(smithBeat(b, t1))) {
      forgePoint(b, sp.quench[0], sp.quench[2], at);
      const qy = gy + sp.quench[1];
      for (let k = 0; k < 3; k++) this.smoke.emit(STEAM, at.x + (rng.next() - 0.5) * 0.6, qy + 0.05, at.z + (rng.next() - 0.5) * 0.3, 0, 0.6, 0, qy, 0.8 + 0.4 * rng.next(), QUENCH_DELAY + k * 0.12);
    }
  }

  /** The weapon glints of Forge tier `tech` on `owner`'s squads it touches that the viewer sees near the focus. */
  private glints(owner: number, tech: string, focusX: number, focusZ: number): void {
    const world = this.world;
    const map = world.map;
    const squads = world.squads;
    const r2 = GLINT_RANGE * GLINT_RANGE;
    const rng = this.rng;
    let left = GLINT_MAX;
    for (let i = 0; i < squads.length && left > 0; i++) {
      const sq = squads[i]!;
      if (sq.owner !== owner || sq.destroyed || sq.garrison >= 0 || !forgeAffects(tech, sq.type)) continue;
      const dx = sq.anchor.x - focusX;
      const dz = sq.anchor.z - focusZ;
      if (dx * dx + dz * dz > r2 || (this.fog !== null && !this.fog.squad(sq))) continue;
      const men = sq.soldiers;
      // A few men spread through the squad, each a moment apart.
      const step = Math.max(1, Math.floor(men.length / GLINT_PER_SQUAD));
      let n = 0;
      for (let s = (sq.id * 3) % step; s < men.length && n < GLINT_PER_SQUAD && left > 0; s += step) {
        const so = men[s]!;
        if (!so.alive) continue;
        const x = so.pos.x + Math.sin(so.facing) * 0.25;
        const z = so.pos.z + Math.cos(so.facing) * 0.25;
        const g = surfaceAt(map, x, z);
        const y = g + WEAPON_Y;
        this.glow.emit(GLINT, x, y, z, 0, 0, 0, g, 1, n * 0.07 + rng.next() * 0.1);
        for (let k = 0; k < 2; k++) {
          const a = rng.next() * Math.PI * 2;
          this.sparks.emit(x, y, z, Math.cos(a) * 1.2, 0.8 + rng.next() * 1.2, Math.sin(a) * 1.2, 0.3 + 0.2 * rng.next());
        }
        n++;
        left--;
      }
    }
  }
}
