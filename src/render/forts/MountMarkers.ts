// Mounted engines on the battlements share the moving models, animation and
// instanced draws used for the field versions. The upgrade's own reload clock
// drives the animation, independently of the tower's ordinary volleys.
import * as THREE from 'three';
import { clamp, turnToward } from '../../core/math';
import { MOUNTS, type MountId } from '../../data/castle';
import type { NationId } from '../../data/nations';
import { upgradeList, type PieceUpgrades } from '../../sim/forts/upgradeState';
import type { Building, Projectile } from '../../sim/types';
import type { World } from '../../sim/World';
import { ModelBatch, NO_CLIP } from '../buildings/Batch';
import type { BuildingMaterials } from '../buildings/material';
import { EnginePoser } from '../units/artillery/enginePose';
import { buildPiece, pieceKey, type GunModel, type PieceKey } from '../units/artillery/gunModels';
import { PieceState } from '../units/artillery/pieceState';
import { ENGINE_BONES } from '../units/artillery/rig';
import { M34 } from '../units/mount/mat34';
import { RigidBatch } from '../units/mount/rigidBatch';
import { wallPlatform } from './kit/mounts';
import { mountShots } from './mountShots';
import type { Anchor } from './TrapMarkers';

/** Where a building's engine stands (false when hidden, gone or razed). */
export type DeckFn = (b: Building, out: Anchor) => boolean;

interface Engine {
  model: GunModel;
  batch: RigidBatch;
}

class MountPose extends PieceState {
  left = 0;
  launch: Projectile | undefined;

  constructor(id: number, yaw: number, readonly mount: MountId) {
    super(id, 0, 0);
    this.facing = yaw;
    this.limb = 0;
  }

  update(world: World, u: PieceUpgrades, a: Anchor, now: number, dt: number): void {
    const t = u.target === -1 ? undefined : world.getSquad(u.target);
    const fired = u.shotT > this.left;
    this.left = u.shotT;
    this.launch = undefined;
    if (fired) {
      // Match the actual launch, including a shot at the edge of a large formation.
      // A very short flight may already be over by the next displayed frame.
      const shot = world.projectiles.find(p => p.building === u.b.id && p.kind === (this.mount === 'ballista' ? 'bolt' : 'stone'));
      if (shot) {
        this.launch = shot;
        this.facing = Math.atan2(shot.vx, shot.vz);
        this.elev = clamp(Math.atan2(shot.vy, Math.hypot(shot.vx, shot.vz)), -0.32, 0.45);
      } else if (t && this.seen) {
        this.facing = Math.atan2(t.anchor.x - a.x, t.anchor.z - a.z);
      }
      // Revealing a previously hidden deck mid-reload must not play a fresh shot.
      this.at = shot || this.seen ? now : now - Math.max(0, MOUNTS[this.mount].period - this.left);
      this.shot = true;
    } else if (t && !t.destroyed && (!this.shot || now - this.at > 0.16)) {
      const dx = t.anchor.x - a.x, dz = t.anchor.z - a.z;
      this.facing = turnToward(this.facing, Math.atan2(dx, dz), 3.6 * dt);
      const dy = world.surfaceY(t.anchor.x, t.anchor.z) - a.y;
      this.elev = turnToward(this.elev, clamp(Math.atan2(dy, Math.hypot(dx, dz)), -0.32, 0.45), dt);
    }
    this.seen = true;
    if (this.shot) {
      const elapsed = Math.max(0, now - this.at);
      this.p = this.left > 0 ? elapsed / (elapsed + this.left) : 1;
    }
  }
}

export class MountMarkers {
  private readonly engines = new Map<PieceKey, Engine>();
  private readonly poses = new WeakMap<PieceUpgrades, MountPose>();
  private readonly poser = new EnginePoser();
  private readonly bones = new Float32Array(ENGINE_BONES * M34);
  private readonly anchor: Anchor = { x: 0, y: 0, z: 0, rot: 0 };
  private readonly sphere = new THREE.Sphere();
  private platform: ModelBatch | null = null;
  drawn = 0;

  constructor(private readonly parent: THREE.Object3D, private readonly materials: BuildingMaterials) {}

  sync(world: World, frustum: THREE.Frustum, opacity: number, dt: number, now: number, nationOf: (owner: number) => NationId, colorOf: (owner: number) => THREE.Color, deckOf: DeckFn): void {
    for (const { batch } of this.engines.values()) batch.count = 0;
    if (this.platform) this.platform.count = 0;
    this.drawn = 0;
    for (const u of upgradeList(world)) {
      const b = u.b;
      if (!u.mount || opacity <= 0 || b.state !== 'done' || world.getBuilding(b.id) !== b) continue;
      const a = this.anchor;
      if (!deckOf(b, a)) continue;
      let st = this.poses.get(u);
      if (!st || st.mount !== u.mount) {
        st = new MountPose(b.id, a.rot, u.mount);
        this.poses.set(u, st);
      }
      st.update(world, u, a, now, dt);
      this.sphere.center.set(a.x, a.y + 1, a.z);
      this.sphere.radius = 4;
      if (!frustum.intersectsSphere(this.sphere)) continue;
      const c = colorOf(b.owner);
      if (b.type === 'wall') {
        this.platform ??= new ModelBatch(this.parent, wallPlatform(), this.materials.main, this.materials.depth, 'wall platforms', 4);
        a.y += 0.28;
        this.platform.add(a.x, a.y, a.z, Math.cos(a.rot), Math.sin(a.rot), 1, 1, c.r, c.g, c.b, NO_CLIP);
      }
      const nation = nationOf(b.owner);
      // Use the stationary versions. A wheeled cart would hang over the parapet.
      const key = u.mount === 'stoneThrower' ? pieceKey('ishihajiki', nation) : nation === 'japan' ? 'oyumi' : 'scorpio';
      let engine = this.engines.get(key);
      if (!engine) {
        const model = buildPiece(key);
        const batch = new RigidBatch(this.parent, 'mounts:' + u.mount + ':' + key, model.built.geometry, model.bones, 4);
        engine = { model, batch };
        this.engines.set(key, engine);
      }
      const { model, batch } = engine;
      this.poser.pose(st, model, now, this.bones);
      const i = batch.next();
      const scale = u.mount === 'ballista' ? 1.25 : 0.72;
      if (st.launch?.kind === 'bolt') {
        const p = st.launch;
        // Start at the posed tip for the first interpolated frame. If frames
        // were skipped and the bolt has already left, keep the current flight.
        if (p.px === b.x && p.pz === b.z) {
          const y = model.muzzle[1] - model.trunnion[1], z = model.muzzle[2] - model.trunnion[2];
          const c = Math.cos(st.elev), s = Math.sin(st.elev);
          const forward = (model.trunnion[2] + z * c - y * s) * scale;
          const up = (model.trunnion[1] + y * c + z * s) * scale;
          mountShots.set(p, { x: b.x, z: b.z, dx: forward * Math.sin(st.facing), dy: a.y + up - p.py, dz: forward * Math.cos(st.facing) });
        }
      }
      batch.root(i, a.x, a.y, a.z, Math.cos(st.facing), Math.sin(st.facing), scale);
      batch.data.set(this.bones, batch.bonesAt(i));
      batch.paint(i, c.r, c.g, c.b, st.paint[3]!, 1, 1, 1, 0, 0, 0);
      this.drawn++;
    }
    this.platform?.commit();
    for (const { batch } of this.engines.values()) {
      batch.setOpacity(opacity);
      batch.commit();
    }
  }

  get drawCalls(): number {
    let n = this.platform?.mesh.visible ? 1 : 0;
    for (const { batch } of this.engines.values()) if (batch.mesh.visible) n++;
    return n;
  }

  dispose(): void {
    this.platform?.mesh.geometry.dispose();
    this.platform?.dispose();
    this.platform = null;
    for (const { batch } of this.engines.values()) batch.dispose();
    this.engines.clear();
  }
}
