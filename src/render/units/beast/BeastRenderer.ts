// Guard animals (play-test round 5, sim/guards): war mastiffs, war lions and Matagi hounds, and the
// kennels they live in. UnitRenderer calls begin() once a frame, squad() for every guard squad
// instead of drawing its soldiers, then commit(). One instanced draw per species (RigidBatch, bones
// posed on the CPU like horses). Deaths come from world.events: a dead animal falls on its side and
// rots like a horse (play-test round 11): it darkens and settles, sinks away to a small pile of bones
// (the horse's, scaled to the animal), which lies a while and fades out.

import * as THREE from 'three';
import { angleDiff, clamp } from '../../../core/math';
import { hash01 } from '../../../core/rng';
import type { BeastVisual } from '../../../data/units';
import { SWING_HIT } from '../../../sim/combat/constants';
import { surfaceAt } from '../../../sim/map/heightfield';
import type { SimEvent, Squad } from '../../../sim/types';
import { SIM_DT, type World } from '../../../sim/World';
import type { SquadVisibility } from '../../fog/visibility';
import { BonePiles } from '../bones';
import { BONES_FADE, BONES_IN, BONES_KEEP, CORPSE_DECAY } from '../Corpses';
import { RigidBatch } from '../mount/rigidBatch';
import { PAINT_DECAY } from '../mount/rigidMaterial';
import { buildBeast } from './beastModel';
import { BeastPoser, BeastState, type BeastInput } from './beastPose';
import { BEAST_BONES, SPECS } from './beastRig';
import { KennelProps } from './kennelProps';

const KINDS: readonly BeastVisual[] = ['en_mastiff', 'eg_lion', 'jp_hound'];

/** Coats per species: body colour, points (mask, ears, mane, tuft), weight. sRGB hex. */
const COATS: Record<BeastVisual, readonly (readonly [number, number, number])[]> = {
  en_mastiff: [
    [0xc49a64, 0x2a2420, 0.45],
    [0x8a6440, 0x221a14, 0.3],
    [0xd8b07a, 0x3a2c22, 0.25],
  ],
  eg_lion: [
    [0xc8a060, 0x6a3c1c, 0.5],
    [0xd4b274, 0x4a2a14, 0.3],
    [0xb88a4c, 0x8a5a2a, 0.2],
  ],
  jp_hound: [
    [0xc8743a, 0xf0e6d6, 0.5],
    [0xece4d8, 0xdcd2c4, 0.2],
    [0x6a5040, 0xe8dccc, 0.3],
  ],
};

/** A dead animal settles this far (m) as it rots, then sinks SINK_DEPTH as its bones come. */
const SETTLE_DEPTH = 0.1;
const SINK_DEPTH = 0.9;
/** Age its bones are gone at (s). */
const GONE = CORPSE_DECAY + BONES_KEEP + BONES_FADE;
/** Most dead animals kept, bodies and bones; past this the oldest bodies sink away to bones at once. */
const CORPSE_CAP = 80;
/** Horse bones scaled to an animal of culling radius r: r times this. */
const PILE_SCALE = 0.25;
const PRUNE_EVERY = 120;
const START_CAPACITY = 16;

export interface BeastRenderStats {
  living: number;
  corpses: number;
  drawCalls: number;
}

export class BeastRenderer {
  private readonly world: World;
  private readonly visibility: SquadVisibility;
  private readonly batches: RigidBatch[] = [];
  private readonly posers: BeastPoser[] = [];
  private readonly states: (BeastState | undefined)[] = [];
  private readonly corpses: BeastState[] = [];
  private readonly coats: Float32Array[] = [];
  private readonly weights: Float32Array[] = [];
  private readonly kennels: KennelProps;
  private readonly piles: BonePiles;
  private opacity = 1;
  private readonly input: BeastInput = { speed: 0, stride: 0, dt: 0, slope: 0, bite: -1, flinch: -1, down: 0 };
  private readonly rootV = new Float64Array(6);
  private readonly sphere = new THREE.Sphere();
  private readonly onEvent = (e: SimEvent): void => this.handle(e);
  private lastSeq: number;
  private frame = 0;
  private dt = 0;
  private clock = 0;
  private now = 0;
  private hidden = false;
  readonly stats: BeastRenderStats = { living: 0, corpses: 0, drawCalls: 0 };

  constructor(scene: THREE.Scene, world: World, visibility: SquadVisibility) {
    this.world = world;
    this.visibility = visibility;
    this.lastSeq = world.events.lastSeq;
    this.kennels = new KennelProps(scene, world);
    this.piles = new BonePiles(scene, 'horse', 4);
    const c = new THREE.Color();
    for (const id of KINDS) {
      const built = buildBeast(id);
      this.batches.push(new RigidBatch(scene, `beasts:${id}`, built.geometry, BEAST_BONES, START_CAPACITY));
      this.posers.push(new BeastPoser(SPECS[id]));
      const list = COATS[id];
      const cols = new Float32Array(list.length * 6);
      const acc = new Float32Array(list.length);
      let sum = 0;
      list.forEach(([coat, pts, w], i) => {
        c.setHex(coat);
        cols.set([c.r, c.g, c.b], i * 6);
        c.setHex(pts);
        cols.set([c.r, c.g, c.b], i * 6 + 3);
        sum += w;
        acc[i] = sum;
      });
      for (let i = 0; i < acc.length; i++) acc[i] = acc[i]! / sum;
      this.coats.push(cols);
      this.weights.push(acc);
    }
  }

  /** Start a frame at interpolated sim time `now`: deaths since the last frame, strategic fade. */
  begin(dt: number, strategicT: number, now: number): void {
    this.frame++;
    this.dt = dt > 0 ? Math.min(dt, 0.25) : 0;
    this.clock += this.dt;
    this.now = now;
    const opacity = 1 - clamp(strategicT, 0, 1);
    this.hidden = opacity <= 0;
    this.opacity = opacity;
    for (const b of this.batches) {
      b.count = 0;
      b.setOpacity(opacity);
    }
    this.stats.living = 0;
    this.lastSeq = this.world.events.forEachSince(this.lastSeq, this.onEvent);
    this.kennels.sync(this.visibility.viewer, this.clock, strategicT);
  }

  /** Pose and queue every living animal of a guard squad (`hidden`: out of the viewer's sight). */
  squad(sq: Squad, alpha: number, color: THREE.Color, frustum: THREE.Frustum, hidden: boolean): void {
    const kind = KINDS.indexOf(sq.type.visual as BeastVisual);
    if (kind < 0) return;
    const spec = SPECS[KINDS[kind]!];
    const map = this.world.map;
    const poser = this.posers[kind]!;
    const lion = sq.type.melee === 'claw';
    const list = sq.soldiers;
    for (let i = 0; i < list.length; i++) {
      const so = list[i]!;
      if (!so.alive) continue;
      let st = this.states[so.id];
      if (st === undefined || st.kind !== kind) {
        st = new BeastState(so.id);
        st.kind = kind;
        this.paintNew(st, kind);
        this.states[so.id] = st;
      }
      st.frame = this.frame;
      st.paint[0] = color.r;
      st.paint[1] = color.g;
      st.paint[2] = color.b;
      const x = so.prevPos.x + (so.pos.x - so.prevPos.x) * alpha;
      const z = so.prevPos.z + (so.pos.z - so.prevPos.z) * alpha;
      const facing = so.prevFacing + angleDiff(so.prevFacing, so.facing) * alpha;
      const y = surfaceAt(map, x, z);
      st.x = x;
      st.y = y;
      st.z = z;
      st.facing = facing;
      if (hidden) continue;
      const k = st.scale;
      this.sphere.center.set(x, y + spec.bodyY * k, z);
      this.sphere.radius = spec.radius * k;
      if (!frustum.intersectsSphere(this.sphere)) continue;
      // Slope along the body: ground ahead and behind.
      const sf = Math.sin(facing);
      const cf = Math.cos(facing);
      const reach = (spec.frontZ - spec.hindZ) * 0.5 * k;
      const yf = surfaceAt(map, x + sf * reach, z + cf * reach);
      const yb = surfaceAt(map, x - sf * reach, z - cf * reach);
      const v = this.input;
      v.speed = so.speed;
      v.stride = so.stride - so.speed * (1 - alpha) * SIM_DT;
      v.dt = this.dt;
      v.slope = Math.atan2(yb - yf, 2 * reach);
      const t = this.now - so.actionStart;
      v.bite = so.action === 'swing' ? t : -1;
      v.flinch = so.action === 'hit' || so.action === 'block' ? t : -1;
      st.down += ((so.action === 'knockdown' ? 1 : 0) - st.down) * (1 - Math.exp(-this.dt * 6));
      v.down = st.down < 0.01 ? 0 : st.down;
      // Aim the muzzle at this foe, then keep that reach through landing even after the foe falls.
      if (lion && v.bite >= 0 && v.bite <= SWING_HIT && so.foe >= 0) {
        const foe = this.world.soldier(so.foe);
        if (foe) {
          const nose = spec.headZ + spec.skullL / 2 + spec.muzzleL;
          st.reach = clamp(Math.hypot(foe.pos.x - x, foe.pos.z - z) / k - nose, -0.75, 1.05);
        }
      }
      v.pounce = lion ? st.reach : undefined;
      v.maul = lion && st.maulStart === so.actionStart;
      poser.pose(st, v);
      if (this.hidden) continue;
      this.write(st, x, y, z, facing);
      this.stats.living++;
    }
  }

  /** Upload this frame's animals and the dead ones still lying (culled by `frustum`). */
  commit(frustum: THREE.Frustum | null = null): void {
    const list = this.corpses;
    const piles = this.piles;
    piles.begin();
    let w = 0;
    for (let i = 0; i < list.length; i++) {
      const c = list[i]!;
      if (c.settled) c.age += this.dt;
      else this.posers[c.kind]!.poseDead(c, this.dt);
      if (c.age > GONE) continue;
      list[w++] = c;
      if (this.hidden) continue;
      const radius = SPECS[KINDS[c.kind]!].radius * c.scale;
      if (frustum !== null) {
        this.sphere.center.set(c.x, c.y + 0.3, c.z);
        this.sphere.radius = radius;
        if (!frustum.intersectsSphere(this.sphere)) continue;
      }
      // Rotting: it darkens and settles, then sinks away while its bones fade in, which later fade out.
      const u = clamp((c.age - (CORPSE_DECAY - BONES_IN)) / BONES_IN, 0, 1);
      if (u > 0) {
        const fade = Math.min(u, 1 - clamp((c.age - CORPSE_DECAY - BONES_KEEP) / BONES_FADE, 0, 1)) * this.opacity;
        piles.add(c.x, c.y, c.z, Math.cos(c.facing), Math.sin(c.facing), radius * PILE_SCALE, fade);
      }
      if (c.age >= CORPSE_DECAY) continue;
      const p = c.age / CORPSE_DECAY;
      c.paint[PAINT_DECAY] = 1 - (1 - p) * (1 - p);
      this.write(c, c.x, c.y - SETTLE_DEPTH * p - SINK_DEPTH * u * u, c.z, c.facing);
    }
    list.length = w;
    if (this.hidden) piles.hide();
    else piles.commit();
    this.stats.corpses = w;
    this.stats.drawCalls = 0;
    for (const b of this.batches) {
      if (this.hidden) b.hide();
      else b.commit();
      if (b.count > 0) this.stats.drawCalls++;
    }
    if (this.frame % PRUNE_EVERY === 0) this.prune();
  }

  dispose(): void {
    for (const b of this.batches) b.dispose();
    this.batches.length = 0;
    this.piles.dispose();
    this.states.length = 0;
    this.corpses.length = 0;
    this.kennels.dispose();
  }

  private handle(e: SimEvent): void {
    if (e.kind === 'swing' && e.result === 'kill') {
      const st = this.states[e.attacker];
      if (st) st.maulStart = this.world.soldier(e.attacker)?.actionStart ?? -1;
      return;
    }
    if (e.kind !== 'death') return;
    const sq = this.world.squadOfSoldier(e.soldier);
    if (sq === undefined || sq.type.mount !== 'beast') return;
    const st = this.states[e.soldier];
    if (st === undefined || st.dead) return;
    this.states[e.soldier] = undefined;
    // Fog of war (TECH 24.7): one that dies out of the viewer's sight leaves no body; nor one never drawn lately.
    if (st.frame < this.frame - 2 || !this.visibility.seenAt(sq, st.x, st.z)) return;
    st.dead = true;
    st.age = 0;
    st.settled = false;
    // It falls away from the blow: the push's side of the body.
    const side = -Math.sin(st.facing) * e.dirZ + Math.cos(st.facing) * e.dirX;
    st.side = Math.abs(side) > 0.2 ? (side > 0 ? 1 : -1) : hash01(e.soldier * 3 + 1) < 0.5 ? 1 : -1;
    this.corpses.push(st);
    let over = this.corpses.length - CORPSE_CAP;
    for (let i = 0; i < this.corpses.length && over > 0; i++) {
      const c = this.corpses[i]!;
      if (c.age < CORPSE_DECAY - BONES_IN) {
        c.age = CORPSE_DECAY - BONES_IN;
        over--;
      }
    }
  }

  private paintNew(st: BeastState, kind: number): void {
    const acc = this.weights[kind]!;
    const h = hash01(st.id * 5 + 9);
    let k = 0;
    while (k < acc.length - 1 && h > acc[k]!) k++;
    st.paint.set(this.coats[kind]!.subarray(k * 6, k * 6 + 3), 4);
    st.paint.set(this.coats[kind]!.subarray(k * 6 + 3, k * 6 + 6), 8);
  }

  private write(st: BeastState, x: number, y: number, z: number, facing: number): void {
    const b = this.batches[st.kind]!;
    const i = b.next();
    const r = this.rootV;
    r[0] = x;
    r[1] = y;
    r[2] = z;
    r[3] = Math.cos(facing);
    r[4] = Math.sin(facing);
    r[5] = st.scale;
    b.rootFrom(i, r);
    b.data.set(st.bones, b.bonesAt(i));
    b.paintFrom(i, st.paint);
  }

  /** Forget animals not drawn for a while. */
  private prune(): void {
    const cutoff = this.frame - PRUNE_EVERY;
    const states = this.states;
    for (let i = 0; i < states.length; i++) {
      const s = states[i];
      if (s !== undefined && s.frame < cutoff) states[i] = undefined;
    }
  }
}
