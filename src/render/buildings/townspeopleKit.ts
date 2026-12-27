// City visitors wear civilian colours from their nation's existing unit art. Item groups
// let a carrier put down a load without swapping to another body or adding another draw.
import type { NationId } from '../../data/nations';
import { UNIT_TYPES } from '../../data/units';
import { Bone } from '../units/rig';
import { VISUALS } from '../units/visuals';
import { addBody, band, hull, TORSO } from '../units/visuals/body';
import { ball, box, cone, cyl, dome, rod, taper } from '../units/visuals/shapes';
import type { Parts, VisualDef } from '../units/visuals/types';

export const townGoods = { walker: 0, basket: 1, sack: 2, seller: 3, scribe: 4, talk: 5, pelts: 6, kneel: 0, pray: 0, can: 7, fill: 7, water: 8, rug: 9, weave: 0, sit: 0, lead: 0 } as const;
export type TownRole = keyof typeof townGoods;

const H = Bone.Head;
const T = Bone.Torso;
const P = Bone.Pelvis;
const R = Bone.ForearmR;

/** Distinct silhouettes from above, from knotted wraps to split braids and fur caps. */
function headwear(p: Parts, nation: NationId): void {
  p.add(H, 'hair', dome(0.122, [0, 1.63, -0.012], [1, 0.96, 1.04], 7, 2));
  p.add(H, 'hair', taper(0.158, 0.06, 0.206, 0.09, 0.125, [0, 1.605, -0.08]));
  switch (nation) {
    case 'japan': case 'chinese':
      p.add(H, 'wood', cone(0.248, 0.14, 10, [0, 1.758, 0]), { color: 0xdca856 });
      p.add(H, 'cloth1', cyl(0.239, 0.249, 0.022, 10, [0, 1.685, 0]));
      p.add(H, 'player', cone(0.084, 0.06, 10, [0, 1.815, 0]));
      break;
    case 'mexica': case 'inca': case 'haudenosaunee':
      for (const side of [-1, 1]) {
        p.add(H, 'hair', rod([side * 0.084, 1.638, -0.066], [side * 0.104, 1.416, -0.1], 0.04, 5, 0.022));
        p.add(H, 'accent', cyl(0.031, 0.03, 0.033, 5, [side * 0.103, 1.45, -0.095]));
      }
      p.add(H, 'cloth1', cyl(0.131, 0.134, 0.051, 9, [0, 1.66, 0]));
      p.add(H, 'accent', cyl(0.127, 0.132, 0.018, 9, [0, 1.684, 0]));
      break;
    case 'egypt': case 'persians':
      p.add(H, 'cloth2', dome(0.144, [0, 1.654, 0], [1, 0.9, 1], 8, 2), { color: 0xf8e7c5 });
      p.add(H, 'cloth2', cyl(0.148, 0.152, 0.063, 8, [0, 1.68, 0], [0, 0, 12]), { color: 0xe1c699 });
      p.add(H, 'cloth2', box(0.116, 0.24, 0.037, [0.064, 1.552, -0.12], [13, 0, 8]), { color: 0xf8e7c5 });
      break;
    case 'khmer': case 'rome':
      p.add(H, 'hair', ball(0.077, [0, 1.73, -0.072], [1, 1.18, 1], 6, 4));
      p.add(H, 'accent', cyl(0.126, 0.13, 0.03, 8, [0, 1.652, 0]));
      break;
    default:
      p.add(H, 'cloth1', dome(0.148, [0, 1.674, -0.022], [1, 0.94, 1.04], 8, 2));
      p.add(H, 'cloth2', cyl(0.156, 0.159, 0.069, 8, [0, 1.668, -0.01]));
      p.add(H, 'accent', box(0.046, 0.046, 0.026, [-0.072, 1.668, 0.123], [0, -26, 45]));
  }
}

/** Both hands bracket the rim. The basket moves with the chest through each stride. */
function produce(p: Parts): void {
  const group = townGoods.basket;
  p.add(T, 'wood', cyl(0.218, 0.157, 0.208, 9, [0, 1.022, 0.382]), { group, color: 0xc88738 });
  p.add(T, 'leather', cyl(0.207, 0.197, 0.026, 9, [0, 1.05, 0.382]), { group });
  p.add(T, 'wood', cyl(0.231, 0.227, 0.035, 9, [0, 1.118, 0.382]), { group, color: 0xf0bf66 });
  for (let i = 0; i < 5; i++) {
    const angle = i * 2 * Math.PI / 5;
    const color = [0xbac340, 0xeb5726, 0xf9b82f, 0x82a739, 0xc83314][i];
    p.add(T, 'accent', ball(0.083, [0.113 * Math.sin(angle), 1.147, 0.382 + 0.113 * Math.cos(angle)], undefined, 5, 3), { group, color });
  }
  p.add(T, 'accent', ball(0.09, [0, 1.202, 0.382], undefined, 5, 3), { group, color: 0xefa33d });
}

/** A gardener's can in the right fist, tipped `tilt` degrees about it. */
function can(p: Parts, group: number, tilt: number): void {
  const a = tilt * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  const at = (y: number, z: number): [number, number, number] => [-0.215, 0.825 + y * c - z * s, y * s + z * c];
  p.add(R, 'metal', cyl(0.105, 0.125, 0.2, 5, at(-0.2, 0.02), [tilt, 0, 0]), { group, color: 0xc7873c });
  p.add(R, 'metal', rod(at(-0.25, 0.1), at(-0.08, 0.36), 0.032, 4, 0.055), { group, color: 0xc7873c });
}

function goods(p: Parts): void {
  produce(p);
  // A bulging meal sack over the right shoulder, its gathered neck caught in the fist.
  const sack = { group: townGoods.sack, color: 0xeac481 };
  p.add(T, 'cloth2', ball(0.197, [-0.211, 1.509, -0.148], [0.89, 1, 1.46], 7, 4), sack);
  p.add(T, 'cloth2', rod([-0.218, 1.57, -0.067], [-0.215, 1.471, 0.245], 0.155, 7, 0.041), sack);
  p.add(T, 'leather', cyl(0.062, 0.061, 0.045, 6, [-0.215, 1.485, 0.216], [108, 0, 0]), { group: townGoods.sack });
  p.add(T, 'cloth2', rod([-0.215, 1.47, 0.245], [-0.215, 1.436, 0.336], 0.038, 6, 0.08), sack);

  // Three furs over the right shoulder, tied in the middle.
  for (let i = 0; i < 3; i++) {
    const color = [0x7a4a26, 0xb06a34, 0x5a3a26][i];
    p.add(T, 'cloth2', rod([-0.16 - i * 0.055, 1.52 - i * 0.012, 0.22], [-0.16 - i * 0.055, 1.24 - i * 0.05, -0.36], 0.085, 6, 0.05), { group: townGoods.pelts, color });
  }
  p.add(T, 'leather', cyl(0.13, 0.13, 0.05, 6, [-0.215, 1.44, 0.02], [70, 0, 0]), { group: townGoods.pelts });

  // Carried upright, and tipped over a bed with the water running (the arm is held out 67 degrees then).
  can(p, townGoods.can, 0);
  can(p, townGoods.water, 100);
  for (const side of [-1, 1]) {
    p.add(R, 'cloth2', rod([-0.215 + side * 0.02, 0.5, -0.12], [-0.215 + side * 0.07, 0.29, -0.62], 0.022, 3, 0.03), { group: townGoods.water, color: 0x9fdcf5 });
  }

  // A finished carpet, rolled up on the right shoulder.
  const rug = { group: townGoods.rug };
  p.add(T, 'cloth1', rod([-0.215, 1.545, 0.62], [-0.215, 1.545, -0.7], 0.115, 5, 0.115), { ...rug, color: 0xc22a28 });
  for (const z of [-0.68, -0.05, 0.6]) p.add(T, 'accent', rod([-0.215, 1.545, z - 0.035], [-0.215, 1.545, z + 0.035], 0.126, 5, 0.126), { ...rug, color: 0xf2b749 });

  // An apron, and a tied parcel attached to the hand that offers it across the stall.
  const seller = { group: townGoods.seller };
  p.add(T, 'cloth2', taper(0.28, 0.033, 0.191, 0.032, 0.334, [0, 1.234, 0.109]), { ...seller, color: 0xf7e6c0 });
  p.add(P, 'cloth2', taper(0.331, 0.033, 0.281, 0.034, 0.454, [0, 0.774, 0.151], [-7, 0, 0]), { ...seller, color: 0xe1c195 });
  p.add(R, 'cloth2', box(0.209, 0.17, 0.153, [-0.215, 0.78, 0.105]), { ...seller, color: 0xf5bb69 });
  p.add(R, 'cloth1', box(0.215, 0.028, 0.161, [-0.215, 0.78, 0.105]), { ...seller, color: 0xa5331b });
  p.add(R, 'cloth1', box(0.027, 0.178, 0.165, [-0.215, 0.78, 0.105]), { ...seller, color: 0xa5331b });

  // Writing tablet, little ink marks and a reed pen. The pen is authored down the
  // hanging forearm so it tilts onto the page as that hand turns inwards.
  const scribe = { group: townGoods.scribe };
  p.add(T, 'cloth2', hull(TORSO, 0.013), scribe);
  p.add(T, 'wood', box(0.372, 0.038, 0.268, [0.038, 1.136, 0.351], [-12, 0, 0]), scribe);
  p.add(T, 'cloth2', box(0.347, 0.019, 0.244, [0.038, 1.162, 0.346], [-12, 0, 0]), { ...scribe, color: 0xffefc2 });
  for (let i = 0; i < 3; i++) {
    p.add(T, 'hair', box(0.195 - i * 0.032, 0.009, 0.014, [0.027, 1.18 + i * 0.009, 0.365 + i * 0.042], [-12, 0, 0]), scribe);
  }
  p.add(R, 'wood', rod([-0.18, 0.765, -0.093], [-0.286, 0.891, 0.21], 0.009, 5, 0.019), scribe);
  p.add(R, 'accent', rod([-0.286, 0.891, 0.21], [-0.307, 0.919, 0.278], 0.033, 5, 0.003), scribe);
  // A cross-body satchel on people stopping for a chat.
  p.add(T, 'leather', box(0.058, 0.502, 0.024, [0, 1.233, 0.112], [0, 0, -34]), { group: townGoods.talk });
  p.add(P, 'leather', box(0.164, 0.157, 0.096, [-0.129, 0.932, 0.154]), { group: townGoods.talk });
}

/** Where the citizens' own cloth has the colour of the roofs and the stone, townspeople wear another: the Khmer go to the temple in white. */
const DRESS: Partial<Record<NationId, Partial<VisualDef['palette']>>> = { khmer: { cloth1: 0xf6ecd6, cloth2: 0xf0b13c } };

export function townCostume(nation: NationId): VisualDef {
  const citizen = UNIT_TYPES.find(u => u.nation === nation && u.role === 'citizen')!;
  const warm = nation === 'egypt' || nation === 'rome' || nation === 'mexica' || nation === 'khmer' || nation === 'inca';
  return {
    weapon: 'staff', shield: false, palette: { ...VISUALS[citizen.visual].palette, ...DRESS[nation] },
    build(p) {
      addBody(p, {
        torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth2', cuff: 'skin', thigh: 'cloth2',
        shin: warm ? 'skin' : 'leather', foot: 'leather',
      });
      const skirt = { w0: 0.427, d0: 0.307, w1: 0.338, d1: 0.24, y0: 0.697, y1: 1.034 };
      p.add(P, 'cloth1', hull(skirt));
      p.add(P, 'accent', band(skirt, 0.738, 0.027));
      p.add(P, 'player', band(skirt, 0.987, 0.082, 0.016));
      p.add(T, 'player', band(TORSO, 1.395, 0.056, 0.018));
      p.add(T, 'accent', box(0.055, 0.055, 0.024, [0, 1.36, 0.13], [0, 0, 45]));
      headwear(p, nation);
      goods(p);
    },
  };
}
