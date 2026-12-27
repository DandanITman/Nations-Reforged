// The Mongol stud farm: the horses that wait for riders graze in the pen, up to three of them, and a herder trots a young
// one round him on a long rope for as long as the stud breeds. A new mount walks out of the tent, and one that is
// sold or gets a rider goes in to be saddled. Render only: it follows the numbers the sim keeps (sim/nations/easternWagons.ts),
// which guests get too, and keeps nothing but where its horses stand now.
import * as THREE from 'three';
import { smoothstep } from '../../core/math';
import { hash01 } from '../../core/rng';
import { amount, has } from '../../sim/nations/easternRules';
import type { Building } from '../../sim/types';
import type { World } from '../../sim/World';
import { NO_CLIP } from './Batch';
import { PAD_Y } from './kit/parts';
import { STRIDE, TROT, type Field, type Pasture } from './Pasture';
import type { Townspeople } from './townspeople';

type Point = readonly [number, number];

/** The ring the young horse trots on, clear of the fence and the tent; it rests at the far side. */
const RING = { x: 2.9, z: 1.05, r: 1.95 };
const REST = Math.PI / 2;
/** Two grazing spots for each waiting horse, and its way there out of the tent. The far corner fills first, so nobody
 * walks through another. */
const SPOTS: readonly (readonly [Point, Point])[] = [
  [[-3.6, 3.1], [-2.7, 3.05]],
  [[4.1, -2.75], [4.2, -2.25]],
  [[.4, -2.7], [1.2, -2.65]],
];
const TENT: Point = [-2.75, -1.2], DOOR: Point = [-2.75, 1.75], LANE: Point = [-.1, .3], BACK: Point = [.1, -2.5];
const WAYS: readonly (readonly Point[])[] = [[TENT, DOOR], [TENT, DOOR, LANE, BACK], [TENT, DOOR, LANE, BACK]];
/** From the tent's door to the middle of the ring. */
const HERDER: readonly Point[] = [[-2.75, .95], [-1, 1.6], [RING.x, RING.z]];
const HERDER_WAY = HERDER.reduce((sum, p, i) => sum + (i ? Math.hypot(p[0] - HERDER[i - 1]![0], p[1] - HERDER[i - 1]![1]) : 0), 0);
const TAU = 2 * Math.PI;
const WALK = 1.1, TROTTING = 2.7, PACE = 1.35, TURN = 1.7;

interface Horse {
  x: number;
  z: number;
  face: number;
  /** Strides walked, and how much it walks, turns and grazes now (0 to 1). */
  phase: number;
  step: number;
  pivot: number;
  graze: number;
  /** Points it still walks to, and seconds it grazes before the next stroll. */
  way: Point[];
  wait: number;
  spot: number;
  /** On its way out of the tent or back into it, one horse at a time. */
  moves: boolean;
  leaving: boolean;
}

interface Pen {
  now: number;
  breed: number;
  /** Until when the last step of the breeding shows it is going on, and the rest after a horse is ready. */
  until: number;
  rest: number;
  horses: (Horse | null)[];
  /** The young horse: its angle on the ring, speed and strides. */
  angle: number;
  speed: number;
  phase: number;
  graze: number;
  /** Metres the herder has walked from the tent. */
  out: number;
}

export const hasStud = (world: World, b: Building): boolean =>
  b.type === 'stable' && has(b, 'mo_horse') && world.players[b.owner]?.nation === 'mongols';

const turnTo = (from: number, to: number): number => Math.atan2(Math.sin(to - from), Math.cos(to - from));
const ease = (v: number, to: number, by: number): number => v < to ? Math.min(to, v + by) : Math.max(to, v - by);

export class Stud {
  private readonly pens = new WeakMap<Building, Pen>();
  private readonly rope = new THREE.Matrix4();
  private readonly from = new THREE.Vector3();
  private readonly to = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();
  private readonly side = new THREE.Vector3();
  private readonly up = new THREE.Vector3();

  constructor(private readonly world: World, private readonly herd: Pasture, private readonly people: Townspeople) {}

  draw(s: Field & { b: Building; owner: number; rot: number }, color: THREE.Color, dress: number, now: number, calm: boolean, distanceSq: number): void {
    const { herd } = this;
    const count = Math.min(SPOTS.length, amount(this.world.playerStates[s.owner], 'moHorses'));
    const breed = amount(s.b, 'moBreed');
    let pen = this.pens.get(s.b);
    // Just built, or out of sight for a while: everybody is where they belong.
    if (!pen || now < pen.now || now - pen.now > 5) {
      pen = { now, breed, until: -1, rest: -1, horses: SPOTS.map((_, i) => i < count ? standing(i) : null), angle: REST, speed: 0, phase: 0, graze: 1, out: 0 };
      this.pens.set(s.b, pen);
    }
    if (breed !== pen.breed) {
      if (breed < pen.breed) pen.rest = now + 6;
      pen.until = now + 1.5;
      pen.breed = breed;
    }
    const dt = Math.min(.1, now - pen.now);
    pen.now = now;
    const plane = herd.begin(s);

    const { horses } = pen;
    const have = horses.reduce((n, h) => n + (h ? 1 : 0), 0);
    if (have !== count && !horses.some((h) => h?.moves)) {
      const i = have < count ? have : have - 1;
      if (have < count) horses[i] = { ...standing(i), x: TENT[0], z: TENT[1], face: 0, graze: 0, moves: true, way: [...WAYS[i]!.slice(1), SPOTS[i]![0]] };
      else Object.assign(horses[i]!, { moves: true, leaving: true, way: [...WAYS[i]!].reverse() });
    }
    for (let i = 0; i < SPOTS.length; i++) {
      const h = horses[i];
      if (!h) continue;
      if (!walk(h, i, dt)) {
        horses[i] = null;
        continue;
      }
      const seed = s.b.id * 13 + i;
      // It ducks under the lintel.
      const duck = h.moves && Math.abs(h.x - TENT[0]) < .4 ? .75 * smoothstep(1.7, .7, h.z) : 0;
      const nod = duck + .053 * Math.sin(now * 3.4 + seed) + .07 * h.step * Math.sin(h.phase * TAU);
      herd.animal(true, h.x, h.z, h.face, h.phase, h.step, h.pivot, h.graze * 1.45 * (1 - toss(now, seed)) - .5 * toss(now, seed) * Math.cos(now * 9) + nod, 0, color);
    }

    // The young horse: the herder walks out to it, it trots round him, and stops at the far side when he is done.
    const work = calm && now < pen.until && now >= pen.rest;
    const there = pen.out >= HERDER_WAY;
    let left = (((REST - pen.angle) % TAU) + TAU) % TAU * RING.r;
    if (work && there) pen.speed = ease(pen.speed, TROTTING, 1.6 * dt);
    else if (pen.speed > 0) {
      pen.speed = Math.max(.35, Math.min(pen.speed, Math.sqrt(2 * 1.6 * left)));
      if (left <= pen.speed * dt) {
        pen.angle = REST;
        pen.speed = left = 0;
      }
    }
    pen.angle = (pen.angle + pen.speed * dt / RING.r) % TAU;
    const trot = pen.speed > 1.5;
    pen.phase += pen.speed * dt / (trot ? TROT : STRIDE);
    pen.graze = ease(pen.graze, pen.speed > 0 || pen.out > 0 ? 0 : 1, dt);
    const x = RING.x + RING.r * Math.sin(pen.angle), z = RING.z + RING.r * Math.cos(pen.angle);
    const shake = toss(now, s.b.id);
    herd.animal(true, x, z, pen.angle + Math.PI / 2, pen.phase, Math.min(1, pen.speed), 0,
      pen.graze * 1.45 - .4 * shake * Math.cos(now * 9) + .05 * Math.sin(pen.phase * 2 * TAU), 0, color, trot);

    if (!calm) pen.out = 0;
    else pen.out = Math.min(HERDER_WAY, Math.max(0, pen.out + (work ? 1 : pen.speed > 0 || now < pen.rest + 1 ? 0 : -1) * PACE * dt));
    if (pen.out <= 0) return;
    let hx = RING.x, hz = RING.z, face = pen.angle, moving = .3 * Math.min(1, pen.speed), stride = pen.phase * .5;
    if (pen.out < HERDER_WAY) {
      let gone = pen.out;
      for (let i = 1; i < HERDER.length; i++) {
        const a = HERDER[i - 1]!, b = HERDER[i]!;
        const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (gone > d) {
          gone -= d;
          continue;
        }
        hx = a[0] + (b[0] - a[0]) * gone / d;
        hz = a[1] + (b[1] - a[1]) * gone / d;
        face = Math.atan2(b[0] - a[0], b[1] - a[1]) + (work ? 0 : Math.PI);
        break;
      }
      moving = 1;
      stride = pen.out;
    }
    const at = this.from.set(hx, 0, hz).applyMatrix4(plane);
    this.people.add(at.x, at.y, at.z, s.rot + face, 'mongols', dress, s.b.id * 31 + 9, there ? 'lead' : 'walker', stride, moving, distanceSq);
    if (!there) return;
    // The rope: from his right hand to the halter, slack in the middle.
    const sin = Math.sin(face), cos = Math.cos(face);
    const head = RING.r - .1, ahead = 1.12;
    const ax = hx + sin * .5 - cos * .2, az = hz + cos * .5 + sin * .2;
    const bx = hx + sin * head + cos * ahead, bz = hz + cos * head - sin * ahead;
    const mx = (ax + bx) / 2, mz = (az + bz) / 2;
    this.line(ax, 1.17, az, mx, 1.02, mz, plane, color);
    this.line(mx, 1.02, mz, bx, 1.5 - .5 * pen.graze, bz, plane, color);
  }

  private line(ax: number, ay: number, az: number, bx: number, by: number, bz: number, plane: THREE.Matrix4, color: THREE.Color): void {
    const { from, to, dir, side, up } = this;
    dir.subVectors(to.set(bx, by, bz), from.set(ax, ay, az));
    side.set(dir.z, 0, -dir.x).normalize();
    up.crossVectors(dir, side).normalize();
    this.rope.makeBasis(side, up, dir).setPosition(from).premultiply(plane);
    this.herd.batches[5].addMatrix(this.rope.elements, 1, color.r, color.g, color.b, NO_CLIP);
  }
}

/** Now and then a horse throws up its head: 0 to 1. */
function toss(now: number, seed: number): number {
  const t = (now / 7.3 + hash01(seed * 7 + 3)) % 1;
  return smoothstep(0, .06, t) * (1 - smoothstep(.16, .24, t));
}

function standing(i: number): Horse {
  const [a, b] = SPOTS[i]!;
  return { x: a[0], z: a[1], face: Math.atan2(b[0] - a[0], b[1] - a[1]), phase: 0, step: 0, pivot: 0, graze: 1, way: [], wait: 3 + 3 * i, spot: 0, moves: false, leaving: false };
}

/** Turn to the next point, walk there, graze at the end of the way. False: it is back in the tent. */
function walk(h: Horse, i: number, dt: number): boolean {
  const to = h.way[0];
  if (!to) {
    if (h.leaving) return false;
    h.moves = false;
    h.step = ease(h.step, 0, 4 * dt);
    h.pivot = ease(h.pivot, 0, 4 * dt);
    h.graze = ease(h.graze, 1, dt / .7);
    if ((h.wait -= dt) <= 0) {
      h.spot = 1 - h.spot;
      h.way = [SPOTS[i]![h.spot]!];
      h.wait = 6 + 5 * hash01(i * 11 + Math.floor(h.phase));
    }
    return true;
  }
  h.graze = ease(h.graze, 0, dt / .5);
  if (h.graze > .4) return true;
  const dx = to[0] - h.x, dz = to[1] - h.z;
  const d = Math.hypot(dx, dz);
  const off = turnTo(h.face, Math.atan2(dx, dz));
  // It turns on the spot before it goes, and bends its way a little as it walks.
  const go = Math.abs(off) < .25;
  h.face += Math.sign(off) * Math.min(Math.abs(off), TURN * dt);
  h.step = ease(h.step, go ? 1 : 0, 4 * dt);
  h.pivot = ease(h.pivot, go ? 0 : 1, 4 * dt);
  const gone = Math.min(d, WALK * h.step * dt);
  if (d > 1e-6) {
    h.x += dx / d * gone;
    h.z += dz / d * gone;
  }
  h.phase += gone / STRIDE + h.pivot * dt;
  if (d - gone < .05) h.way.shift();
  return true;
}
