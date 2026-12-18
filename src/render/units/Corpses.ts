// Corpses (docs/TECH.md section 15.8). The dead are no longer in the squads' living lists, so the
// renderer keeps its own records: visual batch, player colour, skin tone and bone matrices. Near the
// camera a Verlet ragdoll poses the fall; farther away a canned fall clip plays. They are drawn through
// the same instanced batches as the living.
//
// Decay (play-test round 11): over CORPSE_DECAY (2.5 minutes) a body darkens to a dull brown (a decay
// level in its paint, material.ts) and settles a little into the ground; in its last seconds it sinks
// away while a pile of bones (bones.ts) fades in where it lay. The bones lie for BONES_KEEP, then fade
// out. At most CORPSE_CAP bodies lie at once (over that the oldest sink away to bones in CORPSE_SINK)
// and BONES_CAP piles (over that the oldest fade out early). Piles are one instanced draw, made once
// the owner gives a scene (setScene).

import * as THREE from 'three';
import { clamp } from '../../core/math';
import type { ActClip } from './anim/act';
import { poseBody } from './anim/bodyPose';
import { BonePiles } from './bones';
import { DECAY_STEPS, DECAY_STRIDE } from './material';
import { RagdollPool, type Ragdoll } from './ragdoll/Ragdoll';
import { Bone, BONES_SIZE, MAT_SIZE } from './rig';
import type { VisualBatch } from './VisualBatch';

/** Seconds a body takes to rot down to bones. */
export const CORPSE_DECAY = 150;
/** Seconds a body over the cap takes to sink away to bones. */
export const CORPSE_SINK = 3;
/** The last seconds of a body: it sinks under while its bones fade in. */
export const BONES_IN = 4;
/** Seconds a pile of bones lies, and fades out over. */
export const BONES_KEEP = 120;
export const BONES_FADE = 10;
/** How far a body settles into the ground while it rots, and sinks at the end (m). */
const SETTLE_DEPTH = 0.1;
const SINK_DEPTH = 0.7;
/** Bodies lying at once; over this the oldest sink away to bones. */
export const CORPSE_CAP = 600;
/** Piles of bones at once; over this the oldest fade out. */
export const BONES_CAP = 600;
/** Hard limit of records, bodies and bones: over it the oldest vanish at once. */
const HARD_CAP = 1400;
/** A canned fall from the saddle drops the body this fast (s to reach the ground). */
const SADDLE_DROP = 0.45;
/** Culling radius margin (m) for shadows just off screen. */
const SHADOW_MARGIN = 2;
/** Float offsets of the pelvis and head origins in the bone matrices (x, then z). */
const PELVIS_X = 3;
const PELVIS_Z = 11;
const HEAD_X = 2 * 12 + 3;
const HEAD_Z = 2 * 12 + 11;

export class Corpse {
  /** Soldier id. */
  id = 0;
  batch: VisualBatch | null = null;
  /** Bone matrices relative to the root (x, y, z) with facing cos/sin and height scale k. */
  readonly bones = new Float32Array(BONES_SIZE);
  x = 0;
  y = 0;
  z = 0;
  cos = 1;
  sin = 0;
  k = 1;
  r = 0.5;
  g = 0.5;
  b = 0.5;
  tone = 0;
  /** Sim time of death. */
  died = 0;
  /** Decay: progress p0 at time t0, reaching 1 (bones) at decayAt. The bones start to fade at fadeAt. */
  p0 = 0;
  t0 = 0;
  decayAt = 0;
  fadeAt = 0;
  /** Sinking away early (over the cap). */
  rush = false;
  /** Drawn as a body this frame (else as bones). */
  body = true;
  /** Ragdoll posing the fall (released once it sleeps). */
  rag: Ragdoll | null = null;
  /** Canned fall clip, its start (sim time) and the height it drops from (a rider's saddle). */
  fall: ActClip | null = null;
  fallAt = 0;
  drop = 0;
  /** Signed side of a Kirikomi cut or lion maul, zero for ordinary falls. */
  cut = 0;
  /** Final pose reached: nothing to update but the decay. */
  settled = false;
  /** The pile of bones: placed (from the final pose), ground point and heading. */
  placed = false;
  px = 0;
  pz = 0;
  pc = 1;
  ps = 0;
}

/** Decay progress of `c` at `now`, 0 (fresh) to 1 (bones). */
function progress(c: Corpse, now: number): number {
  const span = c.decayAt - c.t0;
  return c.p0 + (1 - c.p0) * (span > 0 ? clamp((now - c.t0) / span, 0, 1) : 1);
}

/** Share of the final sink and of the bones fading in, 0 to 1, at `now`. */
function under(c: Corpse, now: number): number {
  const span = Math.min(BONES_IN, c.decayAt - c.t0);
  return span > 0 ? clamp(1 - (c.decayAt - now) / span, 0, 1) : 1;
}

export class Corpses {
  /** Corpses by time of death, oldest first. */
  private readonly list: Corpse[] = [];
  private readonly spare: Corpse[] = [];
  private readonly pool: RagdollPool;
  private readonly sphere = new THREE.Sphere();
  private scene: THREE.Object3D | null = null;
  private piles: BonePiles | null = null;
  private lying = 0;
  private bodies = 0;
  private bonesN = 0;

  constructor(pool: RagdollPool) {
    this.pool = pool;
  }

  /** Where bone piles are drawn (without a scene bodies still rot, but leave no bones). */
  setScene(scene: THREE.Object3D): void {
    this.scene = scene;
  }

  /** Corpses on the field (bodies and bones). */
  get count(): number {
    return this.list.length;
  }

  /** Bodies not sinking away early. */
  get lyingCount(): number {
    return this.lying;
  }

  /** Bodies, and piles of bones (fading in or out included). */
  get bodyCount(): number {
    return this.bodies;
  }

  get bonesCount(): number {
    return this.bonesN;
  }

  /** Piles drawn last frame (tests and debug). */
  get pilesDrawn(): number {
    return this.piles !== null ? this.piles.count : 0;
  }

  /** A new corpse record, last in line. The caller fills it in. */
  add(id: number, batch: VisualBatch, now: number): Corpse {
    if (this.list.length >= HARD_CAP) this.remove(0);
    const c = this.spare.pop() ?? new Corpse();
    c.id = id;
    c.batch = batch;
    c.died = now;
    c.p0 = 0;
    c.t0 = now;
    c.decayAt = now + CORPSE_DECAY;
    c.fadeAt = c.decayAt + BONES_KEEP;
    c.rush = false;
    c.body = true;
    c.rag = null;
    c.fall = null;
    c.drop = 0;
    c.cut = 0;
    c.settled = false;
    c.placed = false;
    this.list.push(c);
    return c;
  }

  /** The newest corpse of soldier `id` (only recent deaths are looked at), or null. */
  recent(id: number): Corpse | null {
    const list = this.list;
    for (let i = list.length - 1; i >= 0 && i >= list.length - 64; i--) if (list[i]!.id === id) return list[i]!;
    return null;
  }

  /**
   * Advance falls and ragdoll poses; send the oldest bodies over the cap to bones and fade the oldest
   * piles over theirs; drop the faded. Hides the piles until write() draws them.
   */
  update(now: number): void {
    const list = this.list;
    let lying = 0;
    let piles = 0;
    for (let i = 0; i < list.length; i++) {
      const c = list[i]!;
      if (now < c.decayAt) {
        if (!c.rush) lying++;
      } else if (now < c.fadeAt) piles++;
    }
    let over = lying - CORPSE_CAP;
    let overBones = piles - BONES_CAP;
    let bodies = 0;
    let w = 0;
    for (let i = 0; i < list.length; i++) {
      const c = list[i]!;
      if (over > 0 && !c.rush && now < c.decayAt) {
        over--;
        lying--;
        c.p0 = progress(c, now);
        c.t0 = now;
        c.decayAt = now + CORPSE_SINK;
        c.fadeAt = c.decayAt + BONES_KEEP;
        c.rush = true;
      }
      if (overBones > 0 && now >= c.decayAt && now < c.fadeAt) {
        overBones--;
        c.fadeAt = now;
      }
      if (now > c.fadeAt + BONES_FADE) {
        this.retire(c);
        continue;
      }
      c.body = now < c.decayAt;
      if (c.body) {
        bodies++;
        if (!c.settled) this.pose(c, now);
      } else if (c.rag !== null) {
        // Rotted away before its ragdoll slept (sent to bones over the cap): the pose is final.
        this.pool.release(c.rag);
        c.rag = null;
        c.settled = true;
      }
      list[w++] = c;
    }
    list.length = w;
    this.lying = lying;
    this.bodies = bodies;
    this.bonesN = w - bodies;
    this.piles?.hide();
  }

  private pose(c: Corpse, now: number): void {
    const rag = c.rag;
    if (rag !== null) {
      if (now >= rag.wakeAt) rag.write(c.bones);
      if (!rag.awake) {
        rag.write(c.bones);
        this.pool.release(rag);
        c.rag = null;
        c.settled = true;
      }
      return;
    }
    const clip = c.fall;
    if (clip === null) {
      c.settled = true;
      return;
    }
    const t = now - c.fallAt;
    if (t < 0) return;
    poseBody(clip, t, c.bones);
    // Mass casualties over the ragdoll cap still part in the direction of the cut.
    // The canned fall rewrites the matrices each frame, so this never accumulates.
    if (c.cut) {
      const u = Math.min(1, t / 0.46);
      for (let b = Bone.Torso; b < Bone.ThighL; b++) {
        const o = b * MAT_SIZE;
        c.bones[o + 3] = c.bones[o + 3]! + c.cut * 0.93 * u * (2 - u);
        c.bones[o + 7] = c.bones[o + 7]! + 0.65 * u * (1 - u);
      }
    }
    if (t >= clip.dur && t >= SADDLE_DROP) {
      c.drop = 0;
      c.settled = true;
    }
  }

  /** Add every body to its batch's instance count (before the batches make room). */
  tally(): void {
    const list = this.list;
    for (let i = 0; i < list.length; i++) if (list[i]!.body) list[i]!.batch!.count++;
  }

  /**
   * Write the bodies inside the view into their batches, and the piles of bones into theirs (shown
   * `opacity`, the strategic zoom fade). Returns how many bodies were drawn.
   */
  write(frustum: THREE.Frustum, now: number, opacity = 1, camX = 0, camY = 0, camZ = 0): number {
    const list = this.list;
    const sphere = this.sphere;
    let n = 0;
    let piles: BonePiles | null = null;
    if (this.scene !== null && this.bonesN + this.bodies > 0) {
      piles = this.piles ??= new BonePiles(this.scene, 'human');
      piles.begin();
    }
    for (let i = 0; i < list.length; i++) {
      const c = list[i]!;
      const u = now < c.decayAt - BONES_IN ? 0 : under(c, now);
      if (piles !== null && u > 0) this.writePile(piles, c, frustum, now, u, opacity);
      if (!c.body) continue;
      const b = c.batch!;
      let y = c.y;
      if (c.fall !== null && !c.settled && c.drop > 0) {
        // Held in the saddle until the fall starts (a blow still landing), then dropped.
        const t = (now - c.fallAt) / SADDLE_DROP;
        if (t < 1) y += t > 0 ? c.drop * (1 - t * t) : c.drop;
      }
      // Rotting: it darkens (fast at first) and settles, then sinks away as its bones come.
      const p = progress(c, now);
      y -= SETTLE_DEPTH * p + SINK_DEPTH * u * u;
      const dark = 1 - (1 - p) * (1 - p);
      // Cull around the pelvis: a body thrown from a galloping horse lands meters from its anchor.
      const px = c.bones[PELVIS_X]!;
      const pz = c.bones[PELVIS_Z]!;
      sphere.center.set(c.x + (c.cos * px + c.sin * pz) * c.k, y + 0.3, c.z + (c.cos * pz - c.sin * px) * c.k);
      sphere.radius = b.radius * c.k + SHADOW_MARGIN;
      if (!frustum.intersectsSphere(sphere)) continue;
      const dx = c.x - camX;
      const dy = y - camY;
      const dz = c.z - camZ;
      b.write(b.count++, c.bones, c.x, y, c.z, c.cos, c.sin, c.k, c.r, c.g, c.b, c.tone + DECAY_STRIDE * Math.round(dark * DECAY_STEPS), dx * dx + dy * dy + dz * dz);
      n++;
    }
    piles?.commit();
    return n;
  }

  /** Hide the piles of bones (strategic zoom, where write() is not called). */
  hide(): void {
    this.piles?.hide();
  }

  /** Drop every corpse (releasing ragdolls) and the piles' mesh. */
  clear(): void {
    while (this.list.length > 0) this.remove(this.list.length - 1);
    this.piles?.dispose();
    this.piles = null;
  }

  /** A pile of bones where body `c` lies, shown `u` (fading in) and fading out after fadeAt. */
  private writePile(piles: BonePiles, c: Corpse, frustum: THREE.Frustum, now: number, u: number, opacity: number): void {
    if (!c.placed) this.place(c);
    const fade = Math.min(u, 1 - clamp((now - c.fadeAt) / BONES_FADE, 0, 1)) * opacity;
    if (fade <= 0.001) return;
    const sphere = this.sphere;
    sphere.center.set(c.px, c.y, c.pz);
    sphere.radius = piles.radius * c.k + 0.5;
    if (!frustum.intersectsSphere(sphere)) return;
    piles.add(c.px, c.y, c.pz, c.pc, c.ps, c.k, fade);
  }

  /** Lay the bones where the body lies: centred between pelvis and head, the skull toward the head. */
  private place(c: Corpse): void {
    const bo = c.bones;
    const lx = (bo[PELVIS_X]! + bo[HEAD_X]!) * 0.5;
    const lz = (bo[PELVIS_Z]! + bo[HEAD_Z]!) * 0.5;
    c.px = c.x + (c.cos * lx + c.sin * lz) * c.k;
    c.pz = c.z + (c.cos * lz - c.sin * lx) * c.k;
    const hx = bo[HEAD_X]! - bo[PELVIS_X]!;
    const hz = bo[HEAD_Z]! - bo[PELVIS_Z]!;
    let dx = c.cos * hx + c.sin * hz;
    let dz = c.cos * hz - c.sin * hx;
    const l = Math.hypot(dx, dz);
    if (l < 1e-3) {
      // Head straight over the pelvis (a pose that never fell): any heading will do.
      dx = Math.sin(c.id * 2.399963);
      dz = Math.cos(c.id * 2.399963);
    } else {
      dx /= l;
      dz /= l;
    }
    // The pile's head (+z) along (dx, dz): sin = dx, cos = dz.
    c.ps = dx;
    c.pc = dz;
    c.placed = true;
  }

  private remove(i: number): void {
    const c = this.list[i]!;
    this.list.splice(i, 1);
    this.retire(c);
  }

  private retire(c: Corpse): void {
    if (c.rag !== null) {
      this.pool.release(c.rag);
      c.rag = null;
    }
    c.batch = null;
    this.spare.push(c);
  }
}
