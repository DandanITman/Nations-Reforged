// A static low poly horse for the Wild Horses corral (docs/TECH.md section 31): barrel, rump and chest,
// two-segment legs with hooves, neck, head, mane, ears and tail, about 2.5 m nose to tail and 1.5 m at
// the withers. It stands rigidly on the ground at its centre (a point item).

import type { P3 } from '../buildings/kit/Mesher';
import { tone } from '../buildings/kit/style';
import type { RGB } from '../world/palette';
import { RC } from './looks';
import type { RareMesher } from './RareMesher';

const lerp3 = (a: P3, b: P3, t: number): P3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/**
 * A horse at (x, z) facing `rot` (forward = (sin rot, cos rot)), coat and dark points (mane, tail).
 * `graze` 0 holds the head up and alert, 1 puts the muzzle in the grass.
 */
export function horse(m: RareMesher, x: number, z: number, rot: number, coat: RGB, dark: RGB, graze: number): void {
  m.point(x, z, () => {
    m.push().move(x, 0, z).turn(rot);
    const legs = tone(coat, 0.78);
    // The barrel, with a fuller rump and chest.
    m.set(coat).rod([0, 1.12, -0.6], [0, 1.16, 0.52], 0.33, 7);
    m.set(tone(coat, 1.05)).rod([0, 1.17, -0.84], [0, 1.2, -0.5], 0.3, 7);
    m.set(tone(coat, 0.95)).rod([0, 1.08, 0.46], [0, 1.18, 0.76], 0.27, 7);
    // Legs: forearm or gaskin, cannon, hoof (reaching a little into the ground for slopes).
    for (const sx of [-1, 1]) {
      const lx = sx * 0.17;
      m.set(coat).beam([lx, 1.0, 0.56], [lx, 0.52, 0.6], 0.15);
      m.set(legs).beam([lx, 0.54, 0.6], [lx, 0.04, 0.58], 0.1);
      m.set(RC.hoof).box(lx - 0.07, -0.14, 0.5, lx + 0.07, 0.08, 0.67);
      m.set(coat).beam([lx, 1.02, -0.62], [lx, 0.55, -0.8], 0.18);
      m.set(legs).beam([lx, 0.57, -0.8], [lx, 0.04, -0.7], 0.1);
      m.set(RC.hoof).box(lx - 0.07, -0.14, -0.79, lx + 0.07, 0.08, -0.62);
    }
    // Neck and head: from up and alert to the muzzle in the grass.
    const g = Math.max(0, Math.min(1, graze));
    const base: P3 = [0, 1.3, 0.62];
    const poll: P3 = [0, 1.95 + (0.66 - 1.95) * g, 0.98 + (1.12 - 0.98) * g];
    const nose: P3 = [0, 1.6 + (0.08 - 1.6) * g, 1.38 + (1.26 - 1.38) * g];
    m.set(coat).beam(base, poll, 0.3);
    m.set(tone(coat, 1.03)).beam(poll, lerp3(poll, nose, 0.78), 0.23);
    m.set(tone(coat, 0.55)).beam(lerp3(poll, nose, 0.74), nose, 0.18);
    // Mane along the top of the neck, forelock, ears.
    m.set(dark).beam([base[0], base[1] + 0.17, base[2] - 0.08], [poll[0], poll[1] + 0.1, poll[2] - 0.08], 0.08);
    for (const sx of [-1, 1]) m.set(tone(coat, 0.9)).cyl(sx * 0.06, poll[2] - 0.04, poll[1] + 0.06, poll[1] + 0.22, 0.045, 0, 4);
    // Tail.
    m.set(dark).beam([0, 1.22, -0.96], [0, 0.95, -1.08], 0.12);
    m.beam([0, 0.97, -1.07], [0, 0.48, -1.12], 0.1);
    m.pop();
  });
}
