// Fire arrows and burning men (play-test round 10). A flaming arrow in flight (Projectile.fire, a Watch
// Fort's fire arrows) trails small flames and sparks from its head. A burning man (sim/combat/burning.ts)
// shows flickering flames on his body and a thin dark smoke, the nearest MAX_MEN to the view only and
// only where the viewer sees his squad. Its own small pools; the puff kinds come from Fires.ts so the
// flames look like the building fires. Fixed pools, no allocations per frame.

import type { Rng } from '../../core/rng';
import { burningMen } from '../../sim/combat/burning';
import { mounted } from '../../sim/combat/tables';
import { wallLift } from '../../sim/combat/wallMen';
import type { Projectile } from '../../sim/types';
import type { World } from '../../sim/World';
import type { BillboardLayer } from './BillboardLayer';
import { EMBER, FIRE_SMOKE, FLAME, FLAME_CORE } from './Fires';
import type { FogFilter } from './fog';
import { Puffs, type PuffKind } from './Puffs';
import { structureArrowPose, type ArrowPose } from './structureArrows';

const arrowPose: ArrowPose = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
const previousPose: ArrowPose = { ...arrowPose };

/** Pool sizes. Effects.ts adds them to its layers. */
export const BURN_GLOW_CAP = 360;
export const BURN_SMOKE_CAP = 160;

/** Burning men shown at once (the nearest to the view), and how far from the view's focus (m). */
const MAX_MEN = 40;
const MEN_RANGE = 240;
/** Chest height on foot and in the saddle (m): the flames sit a little below it. */
const BODY_Y = 1.0;
const RIDER_Y = 1.9;

/** Flames on a man: smaller and quicker than a building's. */
const MAN_FLAME: PuffKind = { ...FLAME, life: 0.45, size0: 0.55, size1: 0.18, lift: 2.2 };
const MAN_CORE: PuffKind = { ...FLAME_CORE, life: 0.3, size0: 0.32, size1: 0.12 };
const MAN_SMOKE: PuffKind = { ...FIRE_SMOKE, life: 3.5, size0: 0.4, size1: 2.4, alpha: 0.32, big: false };
/** The head of a flaming arrow: a short bright flame left behind in the air. */
const TIP_FLAME: PuffKind = { ...FLAME, life: 0.22, lifeJitter: 0.3, size0: 0.42, size1: 0.12, lift: 0.6, drag: 3, wind: 0.1 };

export class BurningMen {
  readonly glow: Puffs;
  readonly smoke: Puffs;
  /** Emission debts per projectile slot (flame trail) and per shown man. */
  private readonly accTip = new Float32Array(1024);
  private readonly accFlame = new Float32Array(MAX_MEN);
  private readonly accSmoke = new Float32Array(MAX_MEN);
  private readonly accEmber = new Float32Array(MAX_MEN);
  /** Soldier ids in the shown slots (a slot keeps its debts while it holds the same man). */
  private readonly ids = new Int32Array(MAX_MEN).fill(-1);
  /** Burning men drawn this frame (for tests and debug). */
  shown = 0;

  constructor(
    private readonly world: World,
    private readonly rngFx: Rng,
    private readonly fog: FogFilter | null = null,
  ) {
    this.glow = new Puffs(BURN_GLOW_CAP, rngFx);
    this.smoke = new Puffs(BURN_SMOKE_CAP, rngFx);
  }

  /** Age the pools; emit the arrow trails and the flames of burning men near (focusX, focusZ) when `emit`. */
  update(dt: number, alpha: number, focusX: number, focusZ: number, emit: boolean, projectiles: readonly Projectile[], mask: Uint8Array | null): void {
    this.glow.update(dt);
    this.smoke.update(dt);
    this.shown = 0;
    if (!emit || !(dt > 0)) return;
    this.trails(dt, alpha, projectiles, mask);
    this.men(dt, alpha, focusX, focusZ);
  }

  writeGlow(layer: BillboardLayer, strategicT: number): void {
    this.glow.write(layer, strategicT);
  }

  writeSmoke(layer: BillboardLayer, strategicT: number): void {
    this.smoke.write(layer, strategicT);
  }

  clear(): void {
    this.glow.clear();
    this.smoke.clear();
    this.ids.fill(-1);
  }

  /** Flames left in the air behind the heads of flaming arrows, and a spark now and then. */
  private trails(dt: number, alpha: number, projectiles: readonly Projectile[], mask: Uint8Array | null): void {
    const rng = this.rngFx;
    const n = Math.min(projectiles.length, this.accTip.length);
    for (let i = 0; i < n; i++) {
      const p = projectiles[i]!;
      if (p.fire !== true) {
        this.accTip[i] = 0;
        continue;
      }
      if (mask !== null && mask[i] === 0) continue;
      const fromSlit = structureArrowPose(p, alpha, arrowPose);
      const x = fromSlit ? arrowPose.x : p.px + (p.x - p.px) * alpha;
      const y = fromSlit ? arrowPose.y : p.py + (p.y - p.py) * alpha;
      const z = fromSlit ? arrowPose.z : p.pz + (p.z - p.pz) * alpha;
      // Sample one tick behind the tip, clamped at the slit so sparks never start inside the tower.
      if (fromSlit) structureArrowPose(p, alpha - 1, previousPose);
      const vx = fromSlit ? x - previousPose.x : p.x - p.px;
      const vy = fromSlit ? y - previousPose.y : p.y - p.py;
      const vz = fromSlit ? z - previousPose.z : p.z - p.pz;
      // Incendiary Shot (play-test round 10b): a burning stone trails bigger flames. So does a rocket arrow (round 17).
      const big = p.kind === 'stone' || p.rocket === true ? 2.4 : 1;
      let acc = this.accTip[i]! + dt * 40;
      while (acc >= 1) {
        acc -= 1;
        // Spread the puffs back along the last step so a fast arrow leaves a line, not dots.
        const t = rng.next();
        this.glow.emit(TIP_FLAME, x - vx * t, y - vy * t, z - vz * t, 0, 0.2, 0, -1e9, (0.8 + rng.next() * 0.4) * big);
        if (rng.next() < 0.12) this.glow.emit(EMBER, x, y, z, (rng.next() - 0.5) * 0.8, 0.4 + rng.next() * 0.6, (rng.next() - 0.5) * 0.8, -1e9, 0.8);
      }
      this.accTip[i] = acc;
    }
  }

  /** Flames, embers and smoke on the burning men nearest the focus. */
  private men(dt: number, alpha: number, focusX: number, focusZ: number): void {
    const list = burningMen(this.world);
    if (list.length === 0) {
      this.ids.fill(-1);
      return;
    }
    const rng = this.rngFx;
    const world = this.world;
    const r2 = MEN_RANGE * MEN_RANGE;
    let k = 0;
    for (let i = 0; i < list.length && k < MAX_MEN; i++) {
      const m = list[i]!;
      const so = m.so;
      if (!so.alive) continue;
      const x = so.prevPos.x + (so.pos.x - so.prevPos.x) * alpha;
      const z = so.prevPos.z + (so.pos.z - so.prevPos.z) * alpha;
      const dx = x - focusX;
      const dz = z - focusZ;
      if (dx * dx + dz * dz > r2) continue;
      if (this.fog !== null && !this.fog.squad(m.sq)) continue;
      if (this.ids[k] !== so.id) {
        this.ids[k] = so.id;
        this.accFlame[k] = rng.next();
        this.accSmoke[k] = rng.next();
        this.accEmber[k] = 0;
      }
      const gy = world.surfaceY(x, z) + wallLift(m.sq, alpha);
      const y = gy + (mounted(m.sq.type) ? RIDER_Y : BODY_Y);
      // He flares up when he catches and dies down as the fire burns out.
      const lv = Math.min(1, 0.5 + m.left * 0.15);
      let acc = this.accFlame[k]! + dt * 14 * lv;
      while (acc >= 1) {
        acc -= 1;
        const ox = (rng.next() - 0.5) * 0.5;
        const oz = (rng.next() - 0.5) * 0.5;
        const oy = (rng.next() - 0.6) * 0.9;
        this.glow.emit(MAN_FLAME, x + ox, y + oy, z + oz, ox * 0.4, 0.8 + rng.next() * 0.6, oz * 0.4, -1e9, 0.8 + 0.4 * lv);
        if (rng.next() < 0.5) this.glow.emit(MAN_CORE, x + ox * 0.5, y + oy * 0.5, z + oz * 0.5, 0, 0.6, 0, -1e9);
      }
      this.accFlame[k] = acc;
      acc = this.accEmber[k]! + dt * 3;
      while (acc >= 1) {
        acc -= 1;
        this.glow.emit(EMBER, x, y + 0.4, z, (rng.next() - 0.5) * 1.2, 1 + rng.next() * 1.2, (rng.next() - 0.5) * 1.2, -1e9, 0.8);
      }
      this.accEmber[k] = acc;
      acc = this.accSmoke[k]! + dt * 2.5;
      while (acc >= 1) {
        acc -= 1;
        this.smoke.emit(MAN_SMOKE, x + (rng.next() - 0.5) * 0.4, y + 0.8, z + (rng.next() - 0.5) * 0.4, 0, 0.6 + rng.next() * 0.4, 0, gy);
      }
      this.accSmoke[k] = acc;
      k++;
    }
    for (let i = k; i < MAX_MEN; i++) this.ids[i] = -1;
    this.shown = k;
  }
}
