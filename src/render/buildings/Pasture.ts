// Decorative livestock. Six instanced draws for every visible pasture and stud combined.
import * as THREE from 'three';
import { smoothstep } from '../../core/math';
import { hash01 } from '../../core/rng';
import { lin } from '../world/palette';
import { ModelBatch, NO_CLIP } from './Batch';
import { Layer, Mesher } from './kit/Mesher';
import { PAD_Y } from './kit/parts';
import { herdBody, herdHead } from './kit/steppe';
import type { BuildingMaterials } from './material';

export interface Field {
  id: number; x: number; y: number; z: number;
  cos: number; sin: number; kx: number; kz: number; gx: number; gz: number;
}

// Pairs of grazing spots inside the fences, clear of the hay shelter, bales and trough.
// The first two paths allow for the longer stride and turning radius of the horses.
const paths = [
  [-.24, -4.36, 4.34, -4.78], [4.38, -1.15, -.19, -1.63],
  [-4.94, -2.25, -4.58, 1.94], [-2.57, 1.43, -2.68, -2.05],
  [-1.14, .44, 2.77, .58], [2.82, 2.91, -.68, 2.57],
  [-1.77, 4.88, .85, 5.04], [-3.68, 3.19, -3.25, 5.27],
] as const;

/** Metres of a horse's stride at a walk and at a trot. */
export const STRIDE = 1.32;
export const TROT = 1.8;

export class Pasture {
  readonly batches;
  private readonly field = new THREE.Matrix4();
  private readonly root = new THREE.Matrix4();
  private readonly part = new THREE.Matrix4();

  constructor(parent: THREE.Group, materials: BuildingMaterials) {
    const make = (name: string, draw: (m: Mesher) => void, capacity: number) => {
      const m = new Mesher();
      m.layer = Layer.Prop;
      draw(m);
      return new ModelBatch(parent, m.build().geometry, materials.main, materials.depth, 'pasture:' + name, capacity);
    };
    this.batches = [
      make('horse', m => herdBody(m, true), 16),
      make('horse-head', m => herdHead(m, true), 16),
      make('sheep', m => herdBody(m, false), 48),
      make('sheep-head', m => herdHead(m, false), 48),
      make('leg', m => {
        m.set(lin(0x402a24)).block(0, 0, 0, .12, 1, .13);
        m.set(lin(0x211916)).block(0, 0, .02, .14, .17, .17);
      }, 256),
      // A metre of the long rope a herder works a young horse on (Stud.ts).
      make('rope', m => m.set(lin(0xd9c08a)).block(0, 0, .5, .05, .05, 1), 8),
    ] as const;
  }

  /** The plane and transform of the field or pen the next animals stand in. A hoof at y=0 touches the grass on slopes too. */
  begin(s: Field): THREE.Matrix4 {
    return this.field.set(
      s.cos * s.kx, 0, s.sin * s.kz, s.x,
      s.gx * s.kx, 1, s.gz * s.kz, s.y + PAD_Y,
      -s.sin * s.kx, 0, s.cos * s.kz, s.z,
      0, 0, 0, 1,
    );
  }

  add(s: Field, color: THREE.Color, now: number): void {
    this.begin(s);
    for (let i = 0; i < paths.length; i++) {
      const [x, z, tx, tz] = paths[i]!;
      const horse = i < 2;
      const seed = s.id * 89 + i * 5;
      const length = Math.hypot(tx - x, tz - z);
      const travel = length / ((horse ? 1.06 : .77) + hash01(seed) * .3);
      const turn = horse ? 1.6 : 1.15;
      const period = travel + 2.1 + hash01(seed + 1) * 1.9 + turn;
      const time = Math.max(0, now) + 2 * period * hash01(seed + 2);
      const t = time % period;
      const back = Math.floor(time / period) % 2;
      const u = smoothstep(0, travel, t);
      const along = back ? 1 - u : u;
      const turning = smoothstep(period - turn, period, t);
      const graze = smoothstep(0, .64, Math.min(t - travel, period - turn - t));
      const facing = Math.atan2(tx - x, tz - z) + Math.PI * (back + turning);
      // Distance drives the four-beat walk. Short steps turn the animal in place after feeding.
      const phase = u * length / (horse ? STRIDE : .82) + turning * 2;
      const step = smoothstep(0, .3, Math.min(t, travel - t));
      const pivot = smoothstep(0, .25, Math.min(t - period + turn, period - t));
      const nod = .053 * Math.sin(time * 4) + .07 * step * Math.sin(phase * 2 * Math.PI);
      this.animal(horse, x + (tx - x) * along, z + (tz - z) * along, facing, phase, step, pivot, graze * 1.45 + nod, graze, color);
    }
  }

  /** One animal in the field of `begin`: `phase` counts strides, `step` and `pivot` say how much it walks and turns,
   * `pitch` lowers the head. At a trot the diagonal legs swing together. */
  animal(horse: boolean, x: number, z: number, facing: number, phase: number, step: number, pivot: number, pitch: number,
         graze: number, color: THREE.Color, trot = false): void {
    const [horses, horseHeads, sheep, sheepHeads, legs] = this.batches;
    const root = this.root.makeRotationY(facing).setPosition(x, 0, z).premultiply(this.field);
    const stride = horse ? trot ? TROT : STRIDE : .82;
    const bob = (horse ? trot ? .055 : .033 : .022) * Math.sin(phase * 4 * Math.PI) * (step + pivot);
    const part = this.part.makeTranslation(0, bob, 0).premultiply(root);
    (horse ? horses : sheep).addMatrix(part.elements, 1, color.r, color.g, color.b, NO_CLIP);

    const neck = horse ? 1 : .59, shoulder = horse ? .53 : .28;
    const c = Math.cos(pitch), sn = Math.sin(pitch);
    part.makeRotationX(pitch).setPosition(0, bob + neck * (1 - c) + shoulder * sn,
      shoulder * (1 - c) - neck * sn + (horse ? 0 : .18 * graze)).premultiply(root);
    (horse ? horseHeads : sheepHeads).addMatrix(part.elements, 1, color.r, color.g, color.b, NO_CLIP);

    for (let leg = 0; leg < 4; leg++) {
      const side = leg < 2 ? 1 : -1;
      const cycle = (phase + (trot ? (leg === 1 || leg === 2 ? .5 : 0) : leg * .25)) % 1;
      const swing = smoothstep(.62, 1, cycle);
      const reach = (.31 - Math.min(.62, cycle) + .62 * swing) * stride * (step + side * .45 * pivot);
      const lift = Math.sin(swing * Math.PI) * (horse ? trot ? .24 : .15 : .095) * (step + pivot);
      const hip = (horse ? .54 : .32) * (leg % 2 ? 1 : -1);
      part.set(
        1, 0, 0, side * .19,
        0, (horse ? .84 : .47) + bob - lift, 0, lift,
        0, -reach, 1, hip + reach,
        0, 0, 0, 1,
      ).premultiply(root);
      legs.addMatrix(part.elements, 1, color.r, color.g, color.b, NO_CLIP);
    }
  }
}
