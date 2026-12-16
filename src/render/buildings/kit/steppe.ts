// Felt tents and grazing herds for the Mongol camp, plus the caravanserai shared
// by the Persian markets and autonomous towns along their routes.
import type { NationId } from '../../../data/nations';
import type { BuildingTypeId } from '../../../data/buildings';
import { lin } from '../../world/palette';
import { Layer, type Mesher } from './Mesher';
import { PAD_Y as G, pad } from './parts';
import type { Style } from './style';

const felt = lin(0xffefd2), shadow = lin(0x452e24), wood = lin(0x935235);
const gilt = lin(0xf6b745), tile = lin(0x158489), lapis = lin(0x224773);
const pasture = [lin(0x94a654), lin(0xb1a557), lin(0xbe9059)];
const wool = lin(0xf4ddb4), mane = lin(0x402a24), chestnut = lin(0xae5936);

export function hasSteppe(nation: NationId, type: BuildingTypeId): boolean {
  if (nation === 'persians') return type === 'market';
  return nation === 'mongols' && (type === 'house' || type === 'town_hall' || type === 'farm' ||
    type === 'stable' || type === 'forge' || type === 'temple');
}

/** A circular lattice wall, felt roof, bound rim, smoke opening and south door. */
function ger(m: Mesher, x: number, z: number, r: number, royal: boolean): void {
  m.push().move(x, G, z);
  const h = r * .92, top = h + r * .52;
  m.body(-r, -r, r, r, top);
  m.set(felt).cyl(0, 0, 0, h, r, r, 16, false);
  m.player(.75).cyl(0, 0, 0, h * .15, r * 1.02, r * 1.02, 16, false);
  m.player().cyl(0, 0, h * .76, h, r * 1.025, r * 1.025, 16, false);
  m.set(felt).cyl(0, 0, h, top, r * 1.07, r * .27, 16);
  m.set(royal ? gilt : wood).cyl(0, 0, top, top + r * .07, r * .28, r * .28, 12);
  m.set(shadow).cyl(0, 0, top + r * .07, top + r * .08, r * .215, r * .215, 12);
  m.vent(0, top + r * .08, 0);
  for (let i = 0; i < (royal ? 16 : 8); i++) {
    m.push().turn(i * Math.PI / (royal ? 8 : 4));
    m.set(royal ? gilt : wood).beam([0,h,r * 1.07], [0,top,r * .27], .034 * r);
    if (royal) m.block(0, h * .81, r * 1.025, .11 * r, .1 * h, .04 * r);
    m.pop();
  }
  m.set(wood).block(0, 0, r, .64*r, h * .86, r * .17);
  m.set(shadow).block(0, 0, r * 1.09, .46*r, h * .77, r * .04);
  m.set(gilt).block(0, h * .77, r * 1.09, .62*r, h * .06, r * .07);
  m.pop();
}

function standard(m: Mesher, x: number, z: number, h: number): void {
  m.set(wood).cyl(x, z, G, h, .09, .08, 6);
  m.set(gilt).cyl(x, z, h, h + .5, .17, .02, 6);
  m.player().block(x + .55, h - 1.6, z, 1.1, 1.5, .08, true);
  m.set(gilt).block(x + .55, h - 1.42, z, 1.12, .14, .09);
}

function herdAnimal(m: Mesher, x: number, z: number, angle: number, horse: boolean): void {
  m.push().move(x, G, z).turn(angle);
  const leg = horse ? .73 : .36;
  m.set(mane);
  for (const side of [-1, 1]) for (const end of [-1, 1])
    m.block(side * .19, 0, end * (horse ? .54 : .32), .12, leg + .05, .13);
  if (horse) {
    m.set(chestnut).block(0, leg, 0, .58, .6, 1.46, true);
    m.beam([0, 1, .53], [0, 1.67, .82], .38);
    m.block(0, 1.5, 1, .32, .32, .68, true);
    m.set(mane).beam([0, 1.2, .31], [0, 1.84, .67], .2);
    m.beam([0, 1.24, -.68], [0, .35, -.94], .19);
    m.player().block(0, 1.17, -.08, .63, .2, .66);
  } else {
    m.set(wool).block(0, leg, 0, .65, .57, .99, true);
    m.set(mane).block(0, .53, .57, .41, .39, .34, true);
    m.set(wool).block(0, .88, .5, .46, .13, .34);
  }
  m.pop();
}

function grazingGround(m: Mesher, w: number, d: number, stables: boolean, grass: number): void {
  const x = w / 2 - .48, z = d / 2 - .48;
  pad(m, w, d, stables ? lin(0xb79d63) : pasture[grass]!);
  m.set(wood);
  for (const side of [-1, 1]) {
    for (let i = -2; i <= 2; i++) {
      m.block(x * side, G, z * i / 2, .19, 1, .19);
      if (Math.abs(i) === 1) m.block(x * i / 2, G, z * side, .19, .95, .19);
    }
    m.block(x * side, .71, 0, .12, .15, z * 2);
    m.block(x * side * .65, .71, z, x * .7, .15, .12);
  }
  m.block(0, .71, -z, x * 2, .15, .12);
  if (stables) {
    ger(m, -2.75, -1.42, 2.06, false);
    standard(m, -4.37, 2.37, 3.8);
    herdAnimal(m, .9, .85, .95, true);
    herdAnimal(m, 3, -1.7, -.6, true);
    herdAnimal(m, 3.87, 1.8, -1.3, true);
    return;
  }
  // A bright hay shelter at the rear is the construction scaffold anchor.
  m.body(-5.7, -5.8, -2, -3.6, 2.1);
  for (const a of [-5.5, -2.2]) for (const b of [-5.6, -3.8])
    m.set(wood).block(a, G, b, .2, 2, .2);
  m.player().frustum(-3.85, -4.7, 2, 2.74, 4.2, 2.58, 2.4, .15);
  m.set(gilt).block(-4, G, -4.7, 2.1, 1, 1.4);
  m.set(wood).block(4.8, G, 3.5, 1.3, .54, 2.9);
  m.set(tile).block(4.8, .62, 3.5, 1, .04, 2.58);
  herdAnimal(m, 1.45, -3.9, -.8, true);
  herdAnimal(m, 4, -2.2, -.4, true);
  for (const [a,b,c] of [[-1, 1.7, .2], [-2.8, .5, -1.1], [-4.1, 1.96, 1.6],
      [-3, 4.57, 2], [.45, -.14, 3.2], [1.9, 3.2, -1.3]]) herdAnimal(m, a, b, c, false);
  m.layer = Layer.Prop;
  m.set(lin(0xcdc66a));
  for (let i = 0; i < 35 - grass * 14; i++) {
    const a = (i * 3.62) % 11.7 - 5.85, b = (i * 7.45) % 9.5 - 3.5;
    m.beam([a, G, b], [a + .15, .45, b], .13);
    m.beam([a, G, b], [a - .2, .37, b + .07], .12);
  }
  m.layer = Layer.Core;
}

function caravanserai(m: Mesher, w: number, d: number, tier: number): void {
  const sandstone = lin(0xddac79), plaster = lin(0xffdfac);
  const h = 2.4 + tier * .19;
  pad(m, w, d, lin(0xbb8766));
  m.body(-4.45, -4.45, 4.45, 4.45, h + 1);
  // Rooms encircle an open courtyard. Shaded arcades face the central well.
  for (const side of [-1, 1]) {
    m.set(sandstone).block(3.76 * side, G, 0, 1.78, h, 8.6);
    m.set(plaster).block(3.76 * side, h, 0, 1.9, .32, 8.65);
    m.set(sandstone).block(2.55 * side, G, 3.76, 1.55, h, 1.58);
    for (const z of [-1.73, 0, 1.73]) {
      m.set(shadow).block(2.86 * side, G, z, .1, 1.9, 1.02);
      m.player().frustum(2.51 * side, z, 1.88, 2.36, 1.35, 1.5, .08, 1.5);
      m.set(wood).block(2.12 * side, G, z, .75, .64, 1.31);
      m.set(z === 0 ? gilt : lin(0xbf472c)).dome(2.11 * side, z, .72, .36, .27, 6, 2);
    }
    for (const end of [-1, 1]) {
      const x = 3.94 * side, z = 3.94 * end;
      m.set(plaster).cyl(x, z, G, h + .74, .9, .77, 8);
      m.set(lapis).cyl(x, z, h + .74, h + 1.06, .83, .83, 8);
      m.set(tile).dome(x, z, h + 1.06, .83, .92, 8, 3);
      m.set(gilt).cyl(x, z, h + 1.96, h + 2.45, .11, .01, 6);
    }
  }
  m.set(sandstone).block(0, G, -3.78, 6, h + .26, 1.8);
  m.set(plaster).block(0, h + .26, -3.78, 6, .24, 1.9);
  m.set(lapis).block(0, G, 3.86, 3.92, h + 1.87, 1.84);
  m.set(tile).block(0, G, 4.8, 3.64, h + 1.69, .07);
  m.set(gilt).block(0, h + 1.26, 4.8, 3.75, .14, .12);
  for (const side of [-1, 1]) {
    m.set(plaster).block(1.68 * side, G, 4.83, .24, h + 1.22, .11);
    m.player().block(2.57 * side, h - 1.74, 4.63, .68, 1.84, .07);
  }
  m.set(shadow).block(0, G, 4.86, 2.14, h, .07);
  m.panelTri([-1.07, h + G, 4.895], [0, h + 1.02, 4.895], [1.07, h + G, 4.895], [0, 0, 1]);
  m.set(plaster).cyl(0, 0, G, .52, 1.24, 1.24, 8);
  m.set(tile).cyl(0, 0, .52, .55, 1, 1, 8);
  m.set(gilt).cyl(0, 0, .55, 1.27, .19, .13, 8);
}

export function steppe(m: Mesher, s: Style, nation: NationId, type: BuildingTypeId, w: number, d: number, variant: number): boolean {
  if (!hasSteppe(nation, type)) return false;
  if (type === 'market') caravanserai(m, w, d, s.era);
  else if (type === 'farm' || type === 'stable')
    grazingGround(m, w, d, type === 'stable', variant >= 2 ? 2 : variant >= 1 ? 1 : 0);
  else {
    pad(m, w, d, lin(0xb6a572));
    if (type === 'house') ger(m, 0, -.12, 1.68, false);
    if (type === 'town_hall' || type === 'temple') {
      const level = type === 'temple' ? 1 : variant < 0 ? 3 : (variant % 5) + 1;
      const r = Math.min(w, d) * (.26 + .017 * level);
      ger(m, 0, -.8, r, true);
      m.player().block(0, G, r - .15, r * .68, .06, d - 2 * r);
      for (const side of [-1, 1]) {
        standard(m, w * .29 * side, d * .32, r + 1.72);
        if (level >= 3 || type === 'temple') ger(m, w * .36 * side, -.34 * d, .115 * w, false);
      }
    }
    if (type === 'forge') {
      ger(m, -1.25, -.84, 2.45, false);
      m.set(s.stone).cyl(2.24, 1.62, G, 1.23, 1.21, 1.03, 9);
      m.set(lin(0xff7019)).cyl(2.24, 1.62, 1.23, 1.43, .8, .53, 8);
      m.vent(2.24, 1.45, 1.62);
      m.set(wood).block(-1.71, G, 2.84, 3, .71, .9);
      m.set(shadow).block(-1.71, .79, 2.84, 1.2, .36, .65);
      standard(m, 2.39, -2.37, 3.6);
    }
  }
  return true;
}
