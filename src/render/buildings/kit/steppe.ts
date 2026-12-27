// Eastern districts. The Persian market doubles as a caravan hub in independent cities.
import type { NationId } from '../../../data/nations';
import type { BuildingTypeId } from '../../../data/buildings';
import { FORGE_SPOTS } from '../../forgeWork';
import { CHINESE_DISTRICTS, chineseModel } from './chinese';
import { PERSIAN_DISTRICTS, persianModel } from './persian';
import { flutter, flame, turnHoops } from './life';
import { lin } from '../../world/palette';
import { Layer, type Mesher } from './Mesher';
import { PAD_Y as G, pad } from './parts';
import { barrel, cart, clothesline, dummy, sack, stall, target } from './props';
import type { Style } from './style';

const felt = lin(0xffefd2), shadow = lin(0x452e24), wood = lin(0x935235);
const gilt = lin(0xf6b745), tile = lin(0x158489), lapis = lin(0x224773);
const pasture = [lin(0x94a654), lin(0xb1a557), lin(0xbe9059)];
const wool = lin(0xf4ddb4), mane = lin(0x402a24), chestnut = lin(0xae5936);

export function hasSteppe(nation: NationId, type: BuildingTypeId): boolean {
  if (nation === 'chinese') return CHINESE_DISTRICTS.includes(type);
  if (nation === 'persians') return PERSIAN_DISTRICTS.includes(type);
  return nation === 'mongols' && (type === 'house' || type === 'town_hall' || type === 'farm' ||
    type === 'stable' || type === 'forge' || type === 'temple' || type === 'market' ||
    type === 'barracks' || type === 'library' || type === 'university');
}

/** A circular lattice wall, felt roof, bound rim, smoke opening and south door. */
export function ger(m: Mesher, x: number, z: number, r: number, royal: boolean): void {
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
  // The crossed lattice and a separate pair of tension bands follow the
  // curved wall. Small auxiliary tents keep a simpler weave.
  for (let i=1; i<16; i++) {
    m.push().turn(i*Math.PI/8);
    m.set(i%2 ? wood : lin(0xaf7141));
    m.beam([-.19*r,.14*h,.999*r],[.19*r,.77*h,.999*r],.042*r);
    if (r>1.5 || royal) m.beam([.19*r,.14*h,.999*r],[-.19*r,.77*h,.999*r],.043*r);
    if (royal) {
      m.set(lapis).block(0,h*.795,r*1.022,r*.28,h*.16,r*.077);
      m.set(gilt).quad([-.116*r,h*.88,1.069*r],[0,h*.956,1.069*r],[.116*r,h*.88,1.069*r],[0,h*.80,1.069*r],[0,0,1]);
      m.set(wood).beam([0,h*.97,r*1.06],[0,h*.26,r*1.08],r*.028);
    }
    m.pop();
  }
  for (const h0 of [.14,.71]) m.set(royal ? gilt : wood).cyl(0,0,h*h0,h*(h0+.046),r*1.047,r*1.047,16,false);
  m.set(lapis).cyl(0,0,top-.096*r,top-.036*r,.44*r,.34*r,16,false);
  m.set(gilt).cyl(0,0,h+.048*r,h+.084*r,1.012*r,.956*r,16,false);
  for (const side of [-1,1]) {
    m.set(royal ? lapis : wood).block(side*r*.282,0,r*1.096,r*.114,.8*h,.094*r);
    m.set(gilt).block(side*r*.282,h*.12,r*1.144,r*.11,.062*h,.04*r);
    m.set(felt).beam([side*r*.04,.74*h,r*1.17],[side*r*.212,.3*h,r*1.17],.034*r);
  }
  m.player().block(0,h*.72,r*1.155,r*.62,h*.092,.075*r,true);
  if (r>1.5 && !royal) {
    m.set(wood).cyl(.88*r,.67*r,0,r*1.67,.047*r,.041*r,6);
    flutter(m,.88*r,r*1.6,.67*r,.44*r,.42*r,-1);
  }
  m.pop();
}

function standard(m: Mesher, x: number, z: number, h: number): void {
  m.set(wood).cyl(x, z, G, h, .09, .08, 6);
  m.set(gilt).cyl(x, z, h, h + .5, .17, .02, 6);
  // Streamers beneath the finial, and a free length of rippling cloth.
  const dir = x > 0 ? -1 : 1;
  flutter(m,x,h-.09,z,1.33,1.43,dir);
  m.set(gilt).block(x,h-.11,z,.74,.12,.17);
  for (let i=0;i<3;i++) {
    m.set(i%2 ? gilt : mane).cyl(x-dir*(.14+i*.11),z,h-.83-i*.1,h-.11,.062,.033,5);
  }
}

export function herdAnimal(m: Mesher, x: number, z: number, angle: number, horse: boolean): void {
  m.push().move(x, G, z).turn(angle);
  for (const side of [-1, 1]) for (const end of [-1, 1]) {
    m.set(mane).block(side * .19, 0, end * (horse ? .54 : .32), .12, horse ? .78 : .41, .13);
    if (!horse && end === 1) m.set(lin(0xd4b788)).block(side*.19,.12,.285,.139,.32,.16);
  }
  herdBody(m, horse);
  herdHead(m, horse);
  if (horse) for (const side of [-1, 1]) {
    m.set(wood).beam([side*.19,1.64,1.13],[side*.32,1.26,.18],.055);
  }
  m.pop();
}

/** The free-grazing animals and the tethered mounts share the same coats and tack. */
export function herdBody(m: Mesher, horse: boolean): void {
  if (horse) {
    m.set(chestnut).block(0, .73, 0, .58, .6, 1.46, true);
    m.set(mane).beam([0, 1.24, -.68], [0, .35, -.94], .19);
    m.player().block(0, 1.17, -.08, .63, .2, .66);
    m.set(wood).block(0,1.36,-.08,.51,.13,.5);
    for (const side of [-1,1]) {
      m.player().block(side*.289,1.02,-.08,.088,.23,.66);
      m.set(gilt).block(side*.334,1.02,-.08,.035,.054,.66);
    }
  } else {
    m.set(wool).block(0, .36, 0, .65, .57, .99, true);
    m.dome(0,0,.87,.34,.19,7,2);
    m.block(0,.64,-.52,.26,.26,.22);
  }
}

export function herdHead(m: Mesher, horse: boolean): void {
  if (horse) {
    m.set(chestnut).beam([0, 1, .53], [0, 1.67, .82], .38);
    m.block(0, 1.5, 1, .32, .32, .68, true);
    m.set(mane).beam([0, 1.2, .31], [0, 1.84, .67], .2);
    m.set(gilt).block(0,1.48,1.18,.35,.36,.073);
    m.set(mane).block(0,1.47,1.29,.34,.27,.2);
    for (const side of [-1,1]) {
      m.set(chestnut).beam([side*.11,1.74,.82],[side*.14,2,.76],.106);
      m.set(shadow).block(side*.165,1.69,.98,.046,.059,.069);
    }
  } else {
    m.set(mane).block(0, .53, .57, .41, .39, .34, true);
    m.set(wool).block(0, .88, .5, .46, .13, .34);
    for(const side of [-1,1]) {
      m.set(mane).beam([side*.17,.86,.56],[side*.34,.75,.49],.11);
      m.set(gilt).block(side*.12,.77,.742,.062,.055,.045);
    }
  }
}

/** `herd`: a stable shows its own three horses. A stud's horses move (Stud.ts). */
export function grazingGround(m: Mesher, w: number, d: number, stables: boolean, grass: number, herd = true): void {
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
  for (const side of [-1,1]) {
    m.set(wood).block(x*side,.34,0,.12,.11,z*2);
    for (let i=-2;i<=2;i++) {
      m.set(gilt).block(x*side,.84,z*i/2,.22,.09,.22);
      if (i<2) m.set(wood).beam([x*side,.16,z*i/2],[x*side,.76,z*(i+1)/2],.088);
    }
    m.set(wood).block(x*.31*side,G,z,.21,1.61,.21);
    m.player().block(x*.31*side,1.03,z,.23,.56,.23);
    m.set(gilt).cyl(x*.31*side,z,1.59,1.9,.18,.04,6);
  }
  if (stables) {
    ger(m, -2.75, -1.42, 2.06, false);
    standard(m, -4.37, 2.37, 3.8);
    if (!herd) return;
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
  standard(m,-5.45,4.27,3.84);
  // Three tied bales beside the manger.
  for (let i=0;i<3;i++) {
    const x=3.57-(i%2)*1.02,z=5.4;
    const y=.55+Math.floor(i/2)*.93;
    m.set(lin(0xc49940)).rod([x,y,z-.52],[x,y,z+.52],.49,10);
    for(const sign of [-1,1]) {
      m.set(wood).rod([x,y,z+sign*.27],[x,y,z+sign*.22],.51,10,false);
      m.set(gilt).rod([x,y,z+sign*.52],[x,y,z+sign*.56],.28,9);
    }
  }
  for (let i=0;i<4;i++) {
    const x=-5.22+.87*i;
    m.set(i%2 ? wood : shadow).beam([x,2.08,-5.97],[x,2.8,-4.7],.105);
    m.beam([x,2.8,-4.7],[x,2.08,-3.43],.105);
  }
  for(const x of [-4.6,-3.38]) m.set(shadow).block(x,G,-4.7,.11,1.05,1.44);
  m.set(wood).block(4.8, G, 3.5, 1.3, .54, 2.9);
  m.set(tile).block(4.8, .62, 3.5, 1, .04, 2.58);
  // The two horses and six sheep use the moving batches in Pasture.ts.
  m.layer = Layer.Prop;
  m.set(lin(0xcdc66a));
  for (let i = 0; i < 35 - grass * 14; i++) {
    const a = (i * 3.62) % 11.7 - 5.85, b = (i * 7.45) % 9.5 - 3.5;
    m.beam([a, G, b], [a + .15, .45, b], .13);
    m.beam([a, G, b], [a - .2, .37, b + .07], .12);
  }
  m.layer = Layer.Core;
}

/** Paired guards' tents, a rally drum between them and a small practice ring. */
function guardsCamp(m: Mesher, s: Style): void {
  for (const side of [-1, 1]) {
    ger(m, side * 2.74, -1.92, 2.02 + .04 * s.era, false);
    const x = side * 4.61;
    standard(m, x, 1.05, 5.14 + .08 * s.era);
    m.player().block(x, 4.54, 1.05, .26, .43, .26);
    target(m, s, side * 3.79, 2.87, -.87 * side);
    dummy(m, s, side * 2.52, 3.31, -.65 * side);
    // A raised painted drum, pegged to an A-frame in the central aisle.
    for (const end of [-1, 1]) {
      m.set(wood).beam([side * .85, G, end * .74], [side * .85, 2.71, 0], .15);
    }
    m.set(gilt).block(side * .85, 2.61, 0, .25, .31, .25);
  }
  m.set(wood).block(0, 1.65, 0, 2.08, .17, .16);
  m.set(chestnut).rod([0, 1.72, -.39], [0, 1.72, .39], .86, 12);
  m.set(felt).rod([0, 1.72, .38], [0, 1.72, .43], .76, 12);
  m.player().rod([0, 1.72, .42], [0, 1.72, .47], .37, 10);
  for (let i = 0; i < 12; i++) {
    const a = i * Math.PI / 6, x = .799 * Math.cos(a), y = 1.72 + .799 * Math.sin(a);
    m.set(gilt).rod([x, y, .389], [x, y, .46], .048, 5);
  }
  herdAnimal(m, -.48, 2.72, 1.14, true);
}

/** A trading lane under a striped awning, with an outbound cart full of rolled rugs. */
function tentMarket(m: Mesher, s: Style): void {
  ger(m, -2.22, -2.29, 1.97 + .06 * s.era, false);
  ger(m, 2.14, -2.62, 1.71, false);
  stall(m, s, -2.53, 1.52, 3.25, 1.97, .18, [gilt, chestnut, tile, gilt, mane]);
  stall(m, s, 2.53, 1.52, 3.25, 1.97, -.18, [tile, wool, gilt, chestnut, wool]);
  // The long line of pointing pennants above the traders is visible from either side.
  for (const side of [-1, 1]) {
    const x = side * 4.38;
    m.set(wood).cyl(x, .4, G, 3.88, .102, .075, 7);
    m.set(gilt).cyl(x, .4, 3.83, 4.2, .15, .02, 7);
    flutter(m, x, 3.71, .4, 1.32, .85, -side);
    m.set(wood).beam([x, 3.74, .4], [0, 3.21, .4], .078);
    for (let i = 0; i < 5; i++) {
      const u = .27 + .531 * i, y = 3.21 + u * .121;
      m.set(i % 2 ? gilt : tile).panelTri([side * (u - .222), y - .025, .4],
        [side * (u + .222), y + .025, .4], [side * u, y - .44, .4], [0, 0, 1]);
    }
  }
  m.push().move(-2.44, 0, 3.85).turn(Math.PI / 2);
  cart(m, s, 0, 0, 0);
  for (let i = 0; i < 5; i++) {
    const x = i < 3 ? (i - 1) * .4 : (i - 3.5) * .4, y = i < 3 ? 1.01 : 1.37;
    m.set([tile, chestnut, wool, lapis, gilt][i]!).rod([x, y, -.91], [x, y, 1.02], .198, 8);
    for (const z of [-.58, .58]) m.set(wood).rod([x, y, z], [x, y, z + .075], .21, 8, false);
  }
  m.pop();
  for (let i = 0; i < 4; i++) sack(m, 1.71 + .61 * i, 3.86, i * .73);
  barrel(m, s, 4.2, 3.43);
}

/** An archive carried entire on a timber wagon. The open desk faces the road. */
function archiveWagon(m: Mesher, s: Style): void {
  const z = -1.28;
  m.set(wood).block(0, .98, z, 5.38, .37, 5.16, true);
  m.set(gilt).block(0, 1.09, z, 5.5, .088, 5.25);
  m.push().move(0, 1.24, z);
  ger(m, 0, 0, 2.22 + .047 * s.era, false);
  m.pop();
  for (const side of [-1, 1]) {
    m.set(wood).beam([side * 1.37, 1.11, 1.13], [side * 1.19, .14, 3.96], .163);
    m.push().move(side * 3.03, 0, z).turn(side * Math.PI / 2);
    for (const end of [-1, 1]) {
      const x = end * 1.42, h = 1.08;
      m.set(mane).rod([x, h, -.14], [x, h, .14], 1, 12);
      m.set(wood).rod([x, h, -.68], [x, h, .24], .23, 8);
      m.set(gilt).rod([x, h, .23], [x, h, .29], .16, 8);
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4;
        m.set(wood).beam([x, h, .14], [x + .88 * Math.sin(a), h + .88 * Math.cos(a), .14], .11);
      }
    }
    m.pop();
    m.set(wood).block(side * 2.79, G, 2.26, 1.67, .7, .91);
    // Lacquered document tubes packed for travel.
    for (let i = -2; i <= 2; i++) {
      const x = side * 2.79 + i * .309, y = .94;
      m.set(i % 2 ? tile : chestnut).rod([x, y, 1.69], [x, y, 2.79], .147, 7);
      m.set(gilt).rod([x, y, 2.79], [x, y, 2.86], .146, 7);
    }
  }
  m.set(wood).block(0, G, 2.82, .38, 1.21, .33);
  m.set(lapis).block(0, 1.25, 2.82, 1.83, .19, 1.22);
  m.set(wool).block(0, 1.44, 2.82, 1.62, .03, 1.13);
  for (const z0 of [2.32, 3.32]) m.set(felt).rod([-.87, 1.51, z0], [.87, 1.51, z0], .104, 7);
  for (let i = -2; i <= 2; i++) m.set(lapis).block(.24 * i, 1.47, 2.82, .057, .021, .51);
}

/** Open teaching circle. The central tent and two smaller tents turn toward a portable star globe. */
function teachingCircle(m: Mesher, s: Style): void {
  ger(m, 0, -2.28, 2.13 + .046 * s.era, true);
  m.set(lapis).cyl(0, 1.52, G, .137, 1.72, 1.72, 16);
  m.set(gilt).cyl(0, 1.52, .137, .165, 1.44, 1.44, 16);
  m.player().cyl(0, 1.52, .165, .186, 1.32, 1.32, 16);
  for (const side of [-1, 1]) {
    m.push().move(side * 3.26, 0, .31).turn(-side * 1.09);
    ger(m, 0, 0, 1.39, false);
    m.pop();
    standard(m, side * 3.61, -2.52, 4.11);
    m.set(wood).cyl(side * 2.43, 3.46, G, 1.28, .143, .101, 6);
    m.set(gilt).cyl(side * 2.43, 3.46, 1.24, 1.6, .16, .41, 8);
    flame(m, side * 2.43, 1.6, 3.46, .68);
    for (let k = 0; k < 3; k++) {
      m.push().move(0, 0, 1.52).turn(side * (.36 + .56 * k));
      m.set(wood).block(0, G, 2.19, .96, .39, .57);
      m.set(wool).block(0, .47, 2.19, 1.02, .125, .61);
      m.pop();
    }
  }
  m.push().move(0, 0, 1.52);
  m.set(wood).cyl(0, 0, .18, 1.56, .64, .31, 8);
  m.set(gilt).cyl(0, 0, 1.51, 1.71, .37, .57, 8);
  m.set(tile).cyl(0, 0, 1.71, 2.69, .21, .116, 8);
  m.set(gilt).dome(0, 0, 2.69, .33, .31, 8, 3);
  turnHoops(m, 0, () => {
    for (const tilt of [-.88, 0, .88]) {
      const point = (a: number) => [1.13 * Math.sin(a), 2.69 + 1.13 * Math.cos(a) * Math.cos(tilt),
        1.13 * Math.cos(a) * Math.sin(tilt)] as const;
      m.set(tilt === 0 ? gilt : wood);
      for (let i = 0; i < 14; i++) m.beam(point(i * Math.PI / 7), point((i + 1) * Math.PI / 7), .093);
    }
  });
  m.pop();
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
  m.set(plaster).cyl(0,0,1.26,1.43,.14,.64,9);
  m.set(tile).cyl(0,0,1.43,1.49,.57,.57,9);
  for(let j=0;j<6;j++) {
    m.push().turn(j*Math.PI/3);
    m.set(lin(0x85d7ce)).beam([0,1.41,.55],[0,.55,.87],.075);
    m.pop();
  }
  m.set(plaster).block(0,G+h+1.85,3.86,4.13,.18,2.05);
  for (let i=0;i<7;i++) {
    const x=(i-3)*.41, y=h+1.57;
    m.set(i%2 ? gilt : plaster).quad([x-.17,y,4.92],[x,y+.165,4.92],[x+.17,y,4.92],[x,y-.165,4.92],[0,0,1]);
  }
  // The caravan court opens to the street under a tiled, pointed portal.
  for(const side of [-1,1]) {
    const x = 1.13*side;
    m.set(gilt).beam([x,h+.06,4.93],[0,h+1.08,4.93],.14);
    m.set(plaster).block(x,G,4.905,.165,h,.155);
    m.set(wood).block(side*.75,G,4.911,.61,h*.88,.08);
    for(let i=0;i<3;i++) m.set(gilt).block(side*.75,.32+i*.84,4.956,.62,.12,.06);
    // Embroidered awnings in the court, niches, roof crenellations.
    for(let j=-2;j<=2;j++) {
      const z=j*1.07;
      m.set(lapis).block(side*4.648,h*.33,z,.116,h*.54,.71);
      m.set(tile).block(side*4.72,h*.41,z,.08,h*.41,.52);
      m.set(plaster).block(side*4.74,h*.31,z,.22,.14,.85);
      m.set(sandstone).block(side*4.36,h+.32,z,.51,.49,.62);
    }
    for (const z of [-1.73,0,1.73]) {
      for(let k=0;k<4;k++) {
        const dz=z+(k-1.5)*.329;
        m.set(k%2 ? plaster : gilt).beam([side*2.51,2.39,dz],[side*1.82,1.9,dz],.083);
        m.set(k%2 ? lapis : tile).block(side*1.84,1.63,dz,.11,.27,.305,true);
      }
    }
    m.set(gilt).cyl(side*1.63,3.69,h+1.97,h+3.43,.073,.054,6);
    flutter(m,side*1.63,h+3.38,3.69,1.04,.94,side);
  }
  for(let j=-2;j<=2;j++) {
    const x=j*1.14;
    m.set(shadow).block(x,G,-2.85,.7,1.86,.13);
    m.set(tile).block(x,1.85,-2.79,.97,.2,.18);
    m.set(sandstone).block(x,h+.5,-4.29,.73,.34,.4);
  }
}

/** Keep the hearth, anvil and quench where the two animated smiths actually work. */
function workYard(m: Mesher, s: Style, n: NationId): void {
  const sp = FORGE_SPOTS[n];
  const [x, y, z] = sp.hearth, [ax, ay, az] = sp.anvil;
  const [qx, qy, qz] = sp.quench;
  m.set(s.stone).cyl(x,z,G,y-.04,.73,.64,10);
  m.set(shadow).cyl(x,z,y-.04,y-.01,.48,.48,10);
  for (let i=0;i<9;i++) {
    m.push().move(x,y,z).turn(2*Math.PI*i/9);
    m.set(i%2 ? s.stone : lin(0x6f5141)).block(0,-.056,.56,.34,.19,.18);
    m.pop();
  }
  flame(m,x,y,z,.85);
  m.vent(x,y+.83,z);
  m.set(wood).cyl(ax,az,G,ay-.19,.26,.23,8);
  m.set(s.metal).block(ax,ay-.19,az,.31,.19,.57);
  m.set(wood).block(qx,G,qz,1.41,qy-G-.05,.76);
  m.set(tile).block(qx,qy-.05,qz,1.18,.05,.53);
  for (const side of [-1,1]) {
    m.set(wood).block(qx,qy-.06,qz+.32*side,1.41,.12,.13);
    m.block(qx+.65*side,qy-.05,qz,.12,.11,.53);
  }
  m.set(wood).block(2.37,G,1.41,1.54,.71,1.37);
  for (let i=0;i<3;i++) for(let j=0; j<3-i;j++) {
    m.set(i%2 ? gilt : s.metal).frustum(2.37+(j-1+i*.5)*.44,1.41,.79+i*.21,1+i*.21,.44,.97,.28,.8);
  }
}

export function steppe(m: Mesher, s: Style, nation: NationId, type: BuildingTypeId, w: number, d: number, variant: number): boolean {
  if (!hasSteppe(nation, type)) return false;
  if (nation === 'chinese') chineseModel(m,type,w,d,s.era,variant);
  else if (nation === 'persians' && type === 'market') caravanserai(m, w, d, s.era);
  else if (nation === 'persians') persianModel(m,type,w,d,s.era,variant);
  else if (type === 'farm' || type === 'stable')
    grazingGround(m, w, d, type === 'stable', variant >= 2 ? 2 : variant >= 1 ? 1 : 0);
  else {
    pad(m, w, d, lin(0xb6a572));
    if (type === 'barracks') guardsCamp(m, s);
    if (type === 'market') tentMarket(m, s);
    if (type === 'library') archiveWagon(m, s);
    if (type === 'university') teachingCircle(m, s);
    if (type === 'house') {
      ger(m, 0, -.12, 1.55 + s.era*.032, false);
      clothesline(m, s, 2.1, G, .14, 2.42, Math.PI / 2);
      if (s.era>1) for (const x of [-1.33,-.97]) {
        m.set(wood).cyl(x,1.39,G,.53,.19,.17,7);
        m.set(gilt).cyl(x,1.39,.41,.46,.191,.19,7);
      }
    }
    if (type === 'town_hall' || type === 'temple') {
      const level = type === 'temple' ? 1 : variant < 0 ? 3 : (variant % 5) + 1;
      const r = Math.min(w, d) * (.251 + .017 * level + .004 * s.era);
      if (type==='temple') {
        // The Kurultai gathers around a sacred cairn and an open council fire.
        ger(m,0,-1.37,r*.82,true);
        m.set(s.stone).cyl(0,2.14,G,.58,1.16,.93,10);
        for(let k=0;k<10;k++) {
          m.push().move(0,0,2.14).turn(k*Math.PI/5);
          m.set(k%2 ? shadow : s.stone).block(0,.38,.94,.59,.36,.32);
          m.pop();
        }
        m.set(wood).rod([-.49,.65,2.19],[.49,.65,2.03],.158);
        m.rod([.11,.83,1.65],[-.12,.83,2.61],.17);
        flame(m,0,.85,2.14,1.04);
        m.vent(0,1.76,2.14);
      }
      else ger(m, 0, -.8, r, true);
      const carpetStart = type==='temple' ? .64 : -.8+1.18*r;
      const carpetEnd = type==='temple' ? 1.14 : d*.465;
      m.player().block(0,G,(carpetStart+carpetEnd)/2,r*.68,.06,carpetEnd-carpetStart);
      if(type==='town_hall') {
        const ornate = variant >= 5;
        for (const sign of [-1,1]) {
          const x = sign*r*.27;
          m.set(gilt).block(x,G+.06,(carpetStart+carpetEnd)/2,.094,.029,carpetEnd-carpetStart);
          if(ornate || level>=4) {
            m.set(wood).cyl(sign*2.43,4.62,G,1.23,.16,.11,6);
            m.set(gilt).cyl(sign*2.43,4.62,1.23,1.51,.13,.32,8);
            flame(m,sign*2.43,1.51,4.62,.71);
          }
          for(let j=0;j<level;j++) {
            const cx=sign*5.42,z=1.49-j*.76;
            m.set(wood).cyl(cx,z,G,1.91,.077,.055,6);
            m.set(gilt).cyl(cx,z,1.89,2.23,.13,.017,6);
            m.player().rod([cx,.91,z],[cx,.91,z+.08],.34,8);
          }
          if(ornate) {
            m.set(gilt).beam([sign*.69,r*1.43,-.8],[sign*.69,r*1.78,-.8],.095);
            flutter(m,sign*.69,r*1.76,-.8,.82,.51,sign);
          }
        }
      }
      for (const side of [-1, 1]) {
        standard(m, w * .29 * side, d * .32, r + 1.72);
        if (level >= 3 || type === 'temple') ger(m, w * .365 * side, -.35 * d, .115 * w, false);
        if (type==='temple') {
          m.set(wood).block(side*2.68,.22,1.2,1.15,.35,1.89,true);
          m.set(felt).block(side*2.68,.57,1.2,1.19,.18,1.94);
        }
      }
    }
    if (type === 'forge') {
      ger(m, -.82, -2.06, 1.76, false);
      standard(m, 3.04, -2.68, 4.15);
      // Lashed wagon of raw materials for the mobile workshop.
      m.set(wood).block(2.45,.53,-1.57,2.12,.23,1.78,true);
      for(const side of [-1,1]) {
        m.set(wood).block(2.45,.73,-1.57+.86*side,2.12,.53,.13);
        m.set(shadow).rod([2.45,.62,-1.57+.96*side],[2.45,.62,-1.57+1.11*side],.56,10);
        m.set(wood).rod([2.45,.62,-1.57+1.11*side],[2.45,.62,-1.57+1.18*side],.41,10);
        m.set(gilt).rod([2.45,.62,-1.57+1.18*side],[2.45,.62,-1.57+1.23*side],.14,7);
      }
      for(let i=0;i<4;i++) m.set(i%2 ? wood : s.metal).rod([1.51,.98+i*.18,-1.75],[3.35,.98+i*.18,-1.75],.155,8);
    }
  }
  if (type === 'forge') workYard(m,s,nation);
  return true;
}
