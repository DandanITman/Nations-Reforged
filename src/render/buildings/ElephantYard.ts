// The live elephants of the Khmer Elephant Yard and the Royal Elephant Stables. One in its war howdah is led round the ring by its mahout and halts
// twice a round: while the yard trains Elephant Guard it rears there and stamps the dust up, else it takes a treat
// from the ground. The other eats at the trough, and its keeper brings the fodder. Raise elephants (data/districts.ts) adds a calf
// that trots behind. Render only: everything but the drill's ease in and out is a function of the match clock.

import type * as THREE from 'three';
import { angleDiff, clamp, smoothstep, wrapAngle } from '../../core/math';
import { raided } from '../../sim/nations/western';
import type { Building } from '../../sim/types';
import type { World } from '../../sim/World';
import { buildElephant, ELEPHANT_JOINTS } from '../units/mount/elephant';
import { ELEPHANT_PHASES, ELEPHANT_STANCE, ELEPHANT_STRIDE, poseElephant } from '../units/mount/elephantPose';
import { HorseState } from '../units/mount/horseState';
import { RigidBatch } from '../units/mount/rigidBatch';
import type { Dust } from './Dust';
import type { Standing } from './Errands';
import { ROYAL_HERD, TROUGH } from './kit/nativeModels';
import { PAD_Y } from './kit/parts';
import { stroll, type StrollPoint } from './strolls';
import type { Townspeople } from './townspeople';

/** The ring in the yard: its middle, half its straight and the radius of its turns (m). */
const RING = { x: 1.55, z: 1.05, half: 1.2, r: 1.2 };
const LAP = 4 * RING.half + 2 * Math.PI * RING.r;
/** Where the second one eats, before its trough. */
const EATER = { x: TROUGH.x, z: 0.2 };
const SIZE = 0.8;
const CALF = 0.42;
/** Walking pace (m/s), seconds of starting and stopping, and of each halt. */
const PACE = 0.95;
const EASE = 0.9;
const HALT = 5.6;
const HALF = HALT + LAP / 2 / PACE + EASE;
/** How far before the elephant the mahout goes, and how far behind it the calf (m along the ring). */
const LEAD = 3;
const TAIL = 2.75;
/** When in a halt the front feet come down (s). */
const STAMP = 3.2;
/** Seconds between two looks for enemies. */
const LOOK = 2;

/** The keeper: hay from the stack behind, past the elephant to the trough. */
const KEEPER: readonly StrollPoint[] = [
  { x: -3.15, y: 0, z: -1.95, wait: 3, role: 'kneel', face: -2.2 }, { x: -2.72, y: 0, z: -1.3 }, { x: -2.72, y: 0, z: 1.7 },
  { x: -3.05, y: 0, z: TROUGH.z, wait: 4, role: 'kneel', face: -Math.PI / 2 }, { x: -2.72, y: 0, z: 1.7 }, { x: -2.72, y: 0, z: -1.3 },
];

interface Spot { x: number; z: number; yaw: number }

/** The ring at `s` metres from the middle of its front straight. */
function ring(s: number, out: Spot): Spot {
  const { x, z, half, r } = RING;
  let d = ((s + half) % LAP + LAP) % LAP;
  const back = d >= LAP / 2;
  if (back) d -= LAP / 2;
  const sign = back ? -1 : 1;
  const a = Math.max(0, d - 2 * half) / r;
  const along = Math.min(d, 2 * half) - half;
  out.x = x + sign * (d < 2 * half ? along : half + r * Math.sin(a));
  out.z = z + sign * r * Math.cos(a);
  out.yaw = Math.PI / 2 + a + (back ? Math.PI : 0);
  return out;
}

/** Metres walked by `t`, the share of the walking pace, and the seconds into a halt (-1: on the way). */
function walked(t: number, out: { s: number; move: number; halt: number }): void {
  const n = Math.floor(t / HALF), u = t - n * HALF - HALT;
  const end = HALF - HALT;
  const w = clamp(u, 0, end);
  const v = Math.min(1, w / EASE, (end - w) / EASE);
  const far = w < EASE ? w * w / 2 / EASE : w > end - EASE ? LAP / 2 / PACE - (end - w) ** 2 / 2 / EASE : w - EASE / 2;
  out.s = n * LAP / 2 + far * PACE;
  out.move = Math.max(0, v);
  out.halt = u < 0 ? u + HALT : -1;
}

interface Yard { look: number; calm: boolean; drill: number; last: number }

export class ElephantYard {
  private readonly war: RigidBatch;
  private readonly tame: RigidBatch;
  private readonly yards = new WeakMap<Building, Yard>();
  private readonly guard = new HorseState(11);
  private readonly eater = new HorseState(23);
  private readonly calf = new HorseState(37);
  private readonly triangles: readonly [number, number];
  private readonly go = { s: 0, move: 0, halt: 0 };
  private readonly at: Spot = { x: 0, z: 0, yaw: 0 };
  private readonly foot: Spot = { x: 0, z: 0, yaw: 0 };
  private readonly royal = {} as Standing;
  private readonly keeper: StrollPoint[] = KEEPER.map((p) => ({ ...p }));

  constructor(parent: THREE.Object3D, private readonly world: World, private readonly people: Townspeople, private readonly dust: Dust) {
    const war = buildElephant('war'), tame = buildElephant('tame');
    this.triangles = [war.triangles, tame.triangles];
    this.war = new RigidBatch(parent, 'yard-elephants:war', war.geometry, ELEPHANT_JOINTS.length, 2);
    this.tame = new RigidBatch(parent, 'yard-elephants:tame', tame.geometry, ELEPHANT_JOINTS.length, 4);
    for (const st of [this.guard, this.calf]) st.feet = new Float32Array(16);
    for (const st of [this.guard, this.eater, this.calf]) st.elephant = true;
  }

  begin(): void {
    this.war.count = this.tame.count = 0;
  }

  get drawCalls(): number {
    return Number(this.war.count > 0) + Number(this.tame.count > 0);
  }

  get drawnTriangles(): number {
    return this.war.count * this.triangles[0] + this.tame.count * this.triangles[1];
  }

  /** The yard `s` at sim time `now`; `own`: friends of its owner see what it trains. */
  draw(s: Standing, now: number, own: boolean, tint: THREE.Color, color: number, eyeSq: number): void {
    const { b } = s;
    let y = this.yards.get(b);
    if (!y) this.yards.set(b, y = { look: 0, calm: true, drill: 0, last: now });
    if (now >= y.look || now < y.look - LOOK) {
      y.look = now + LOOK;
      y.calm = !raided(this.world, b);
    }
    const dt = clamp(now - y.last, 0, 0.5);
    const drills = own && b.queue[0]?.typeId === 'kh_elite';
    y.drill = clamp(y.drill + (drills ? dt : -dt) * 1.5, 0, 1);
    const last = y.last;
    y.last = now;
    if (!y.calm) return;
    if (b.type === 'royal_stables') {
      const { x, z } = ROYAL_HERD, { sin, cos } = s;
      s = Object.assign(this.royal, { b, x: s.x + x * cos + z * sin, y: s.y, z: s.z - x * sin + z * cos, rot: s.rot, sin, cos });
    }

    const t = now + b.id * 3.7;
    const { go, guard, eater, calf } = this;
    walked(t, go);
    // The rear: up, a moment on the hind legs, and down with a stamp.
    const { halt } = go;
    const treat = halt < 0 ? 0 : (smoothstep(0.7, 1.5, halt) - smoothstep(4.2, 5, halt)) * (1 - y.drill);
    guard.rear = halt < 0 ? 0 : y.drill * smoothstep(0.7, 1.7, halt) * (1 - smoothstep(STAMP - 0.5, STAMP, halt));
    guard.pull = Math.max(guard.rear, halt < 0 ? 0 : 0.8 * y.drill * (smoothstep(STAMP, STAMP + 0.4, halt) - smoothstep(4.5, 5.2, halt)));
    guard.hold = treat * smoothstep(2.3, 2.9, halt);
    guard.reach = treat - guard.hold;
    this.walker(guard, SIZE, go.s, go.move, t);
    this.put(this.war, guard, s, SIZE, tint);
    if (y.drill > 0.5 && halt >= STAMP && halt - (now - last) < STAMP && now > last) {
      const { at } = this, f = 0.85 * SIZE;
      const lx = at.x + Math.sin(at.yaw) * f, lz = at.z + Math.cos(at.yaw) * f;
      this.dust.burst(s.x + lx * s.cos + lz * s.sin, s.y + PAD_Y, s.z - lx * s.sin + lz * s.cos, s.rot + at.yaw, 1.3, 0.6, 9, 0.75);
    }
    if (b.practice === 'sanctuary') {
      this.walker(calf, CALF, go.s - TAIL, go.move, t);
      this.put(this.tame, calf, s, CALF, tint);
    }

    // A trunkful out of the trough, up to the mouth, and chewed.
    const { at } = this;
    const bite = (now + b.id) % 6.5;
    const down = smoothstep(0, 1.1, bite) - smoothstep(4, 4.8, bite);
    eater.hold = down * smoothstep(2, 2.8, bite);
    eater.reach = 0.8 * (down - eater.hold);
    eater.clock = now;
    eater.move = 0;
    eater.phase = 0;
    at.x = EATER.x;
    at.z = EATER.z;
    at.yaw = 0;
    this.put(this.tame, eater, s, SIZE, tint);
    this.folk(s, go, t, color, eyeSq);
  }

  /** An elephant of size `k` at `s` metres along the ring, each foot where it was set down. Leaves its place in `at`. */
  private walker(st: HorseState, k: number, s: number, move: number, clock: number): void {
    const step = ELEPHANT_STRIDE * k;
    const at = ring(s, this.at);
    const feet = st.feet!;
    st.move = move;
    st.clock = clock;
    st.phase = ((s / step) % 1 + 1) % 1;
    const sn = Math.sin(at.yaw), cs = Math.cos(at.yaw);
    for (let leg = 0; leg < 4; leg++) {
      const [jx, , jz] = ELEPHANT_JOINTS[7 + leg * 3]!;
      const u = (st.phase + ELEPHANT_PHASES[leg]!) % 1;
      const swing = Math.max(0, (u - ELEPHANT_STANCE) / (1 - ELEPHANT_STANCE));
      const e = (1 - Math.cos(swing * Math.PI)) / 2;
      let x = 0, z = 0, yaw = 0;
      // Where it stands in this step, and where it comes down for the next.
      for (let i = 0; i < 2; i++) {
        const p = ring(s + (i + ELEPHANT_STANCE / 2 - u) * step, this.foot);
        const w = i ? e : 1 - e, ps = Math.sin(p.yaw), pc = Math.cos(p.yaw);
        x += w * (p.x + k * (jx * pc + jz * ps) - at.x);
        z += w * (p.z + k * (jz * pc - jx * ps) - at.z);
        yaw += w * angleDiff(at.yaw, p.yaw);
      }
      feet[leg * 4] = (x * cs - z * sn) / k;
      feet[leg * 4 + 1] = (x * sn + z * cs) / k;
      feet[leg * 4 + 2] = Math.sin(swing * Math.PI) ** 2 * move;
      feet[leg * 4 + 3] = yaw;
    }
  }

  /** Pose `st` and queue it at the place in `at`. */
  private put(batch: RigidBatch, st: HorseState, s: Standing, k: number, tint: THREE.Color): void {
    const { at } = this;
    poseElephant(st);
    st.paint[0] = tint.r;
    st.paint[1] = tint.g;
    st.paint[2] = tint.b;
    const i = batch.next(), a = s.rot + at.yaw;
    batch.root(i, s.x + at.x * s.cos + at.z * s.sin, s.y + PAD_Y, s.z - at.x * s.sin + at.z * s.cos, Math.cos(a), Math.sin(a), k);
    batch.data.set(st.bones, batch.bonesAt(i));
    batch.paintFrom(i, st.paint);
  }

  private folk(s: Standing, go: { s: number; move: number; halt: number }, t: number, color: number, eyeSq: number): void {
    const id = s.b.id * 41;
    // The mahout turns round to his elephant when it halts.
    const p = ring(go.s + LEAD, this.at), e = ring(go.s, this.foot);
    const k = go.halt < 0 ? 0 : smoothstep(0, 0.6, go.halt) - smoothstep(HALT - 0.6, HALT, go.halt);
    const yaw = p.yaw + wrapAngle(Math.atan2(e.x - p.x, e.z - p.z) - p.yaw) * k;
    this.people.add(s.x + p.x * s.cos + p.z * s.sin, s.y + PAD_Y, s.z - p.x * s.sin + p.z * s.cos, s.rot + yaw, 'khmer', color, id,
      k > 0.5 ? 'talk' : 'walker', go.s, go.move, eyeSq);
    for (let i = 0; i < KEEPER.length; i++) {
      const q = KEEPER[i]!, o = this.keeper[i]!;
      o.x = s.x + q.x * s.cos + q.z * s.sin;
      o.y = s.y + PAD_Y;
      o.z = s.z - q.x * s.sin + q.z * s.cos;
      if (q.face !== undefined) o.face = s.rot + q.face;
    }
    stroll(this.people, this.keeper, t, 0, 1.1, 'khmer', color, id + 1, (leg) => leg < 3 ? 'basket' : 'walker', eyeSq);
  }

  end(opacity: number): void {
    for (const batch of [this.war, this.tame]) {
      if (opacity <= 0) batch.hide();
      else {
        batch.setOpacity(opacity);
        batch.commit();
      }
    }
  }

  dispose(): void {
    this.war.dispose();
    this.tame.dispose();
  }
}
