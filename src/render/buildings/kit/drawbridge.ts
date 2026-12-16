// Model +z points out from the gate. The hinge stays on the inner bank while the deck swings
// up between the posts. The ground and the water below belong to DitchView, even in ruins.
import { hangingBanner } from '../../forts/kit/geom';
import { lin } from '../../world/palette';
import { Mesher, type P3 } from './Mesher';
import { COMMON, tone } from './style';

const OAK = lin(0x96643e);
const BEAM = lin(0x593b2b);
const PLANK = lin(0xc89357);
const IRON = lin(0x343337);
const RIM = lin(0x666261);
const STONE = lin(0x918c80);
const POST = 3.08;
export const HINGE = -2.85;
export const AXLE = 0.4;
export const HOIST = 5.92;
export const CHAIN_X = 2.57;
export const EYE_Y = 0.21;
export const EYE_Z = 5.24;

/** Approach sills, counterbraced winch posts and banded pulleys. */
export function bridgeFrame(m: Mesher): void {
  for (const bank of [-1, 1]) {
    const z = bank * 3.15;
    m.set(STONE).block(0, -3, z, 5.85, 3.22, 0.6);
    m.set(BEAM).block(0, 0.22, z, 5.72, 0.18, 0.58);
    m.set(PLANK).block(0, AXLE, z, 5.5, 0.12, 0.56);
  }
  m.set(IRON).rod([-3.45, AXLE, HINGE], [3.45, AXLE, HINGE], 0.13, 8);
  for (const side of [-1, 1]) {
    const x = side * POST;
    m.body(x - 0.24, HINGE - 0.24, x + 0.24, HINGE + 0.24, 6.1);
    m.set(STONE).frustum(x, HINGE, -3, 0.62, 1.24, 1.2, 0.96, 0.94);
    m.set(OAK).block(x, 0.62, HINGE, 0.56, 5.74, 0.56);
    m.set(BEAM).beam([x, 0.27, -1.58], [x, 3.48, HINGE], 0.3);
    m.set(OAK).block(x, -2.1, -1.58, 0.46, 2.66, 0.46);
    m.set(IRON);
    for (const y of [0.65, 1.05, 3.52, 5.45, 6.15]) m.block(x, y, HINGE, 0.64, 0.15, 0.64);
    m.block(x, 0.34, -1.58, 0.52, 0.11, 0.52);
    m.set(BEAM).frustum(x, HINGE, 6.36, 6.78, 0.78, 0.78, 0.08, 0.08);
    hangingBanner(m, x, HINGE + 0.3, 5.38, 0.78, 1.18, COMMON.rope);
    const wheel = side * CHAIN_X;
    m.set(IRON).rod([side * 2.32, HOIST, HINGE], [side * 3.48, HOIST, HINGE], 0.11, 8);
    m.set(OAK).rod([wheel - 0.1, HOIST, HINGE], [wheel + 0.1, HOIST, HINGE], 0.28, 10);
    for (const dx of [-0.12, 0.12]) {
      m.set(RIM).rod([wheel + dx - 0.035, HOIST, HINGE], [wheel + dx + 0.035, HOIST, HINGE], 0.36, 10);
    }
    // Short timber piles mark the landing on the far bank.
    m.set(BEAM).block(x, -2, 3.02, 0.43, 3.08, 0.43);
    m.set(IRON).block(x, 0.88, 3.02, 0.5, 0.14, 0.5);
    m.player().block(x, 0.55, 3.02, 0.46, 0.22, 0.46);
  }
}

/** Hinge-local deck. The iron straps, bolts and underside braces rotate with the boards. */
export function bridgeDeck(m: Mesher): void {
  for (let i = 0; i < 15; i++) {
    const z = (i + 0.5) * 0.38;
    m.set(tone(PLANK, 0.83 + (i * 5 % 7) * 0.045));
    m.block(0, -0.07, z, 5.44, 0.19, 0.35, true);
    for (const x of [-2.05, 2.05]) m.set(RIM).cyl(x, z, 0.157, 0.194, 0.064, 0.055, 6);
  }
  for (const side of [-1, 1]) {
    const x = side * 2.05;
    m.set(IRON).block(x, 0.12, 2.85, 0.21, 0.04, 5.68, true);
    m.set(BEAM).block(x, -0.28, 2.85, 0.31, 0.21, 5.64, true);
    m.set(OAK).block(side * 2.57, 0.12, 2.85, 0.26, 0.14, 5.66, true);
    for (const z of [0.33, 2.85, EYE_Z]) {
      m.set(IRON).block(side * CHAIN_X, 0.1, z, 0.33, 0.22, 0.19, true);
    }
    m.set(BEAM).beam([x, -0.16, 0.15], [-x, -0.16, 5.55], 0.21);
  }
  // The owner's shield on the underside faces out when closed.
  m.set(IRON).cyl(0, 2.85, -0.33, -0.24, 0.8, 0.8, 10, true, true);
  m.player().cyl(0, 2.85, -0.36, -0.33, 0.7, 0.7, 10, false, true);
  m.set(COMMON.rope).cyl(0, 2.85, -0.47, -0.36, 0.13, 0.29, 8, false, true);
}

/** One oval link along local +z. Successive instances turn a quarter turn. */
export function bridgeLink(m: Mesher): void {
  const at = (i: number): P3 => [Math.sin(i * Math.PI / 4) * 0.085, 0, Math.cos(i * Math.PI / 4) * 0.16];
  m.set(IRON);
  for (let i = 0; i < 8; i++) m.rod(at(i), at(i + 1), 0.037, 4, false);
}

/** Splintered piers, a broken axle and loose boards leave the channel visibly open. */
export function brokenBridge(m: Mesher): void {
  for (const side of [-1, 1]) {
    const x = side * POST;
    const top = side < 0 ? 1.86 : 1.2;
    m.set(STONE).frustum(x, HINGE, -3, 0.62, 1.24, 1.2, 0.96, 0.94);
    m.set(COMMON.charred).block(x, 0.62, HINGE, 0.55, top - 0.62, 0.55);
    m.set(OAK).frustum(x - 0.12, HINGE, top, top + 0.52, 0.21, 0.5, 0.04, 0.09);
    m.set(IRON).rod([x, AXLE, HINGE], [side * 1.65, 0.24, HINGE + 0.43], 0.15);
    m.set(BEAM).block(x, -2.1, 3.02, 0.42, 2.8, 0.42);
    m.set(OAK).tbox(side * 1.45, 0.2, side * 2.34, 3.5, 0.18, 0.36, side * 0.44);
    m.set(COMMON.charred).tbox(side * 1.84, 0.42, side * 2.65, 2.2, 0.16, 0.29, -side * 0.21);
  }
}
