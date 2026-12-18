// Kievan Rus. Tight, sculpted city blocks and working yards beyond the Cityfort.
import type { BuildingTypeId } from '../../../data/buildings';
import type { NationId } from '../../../data/nations';
import type { Mesher } from './Mesher';
import { chimney, pad, PAD_Y as G, patch } from './parts';
import { barrel, cart, chopBlock, crate, dummy, fence, hayBale, headframe, logPile, oreCart,
  sack, scarecrow, spoilHeap, stall, target, trough, wheel } from './props';
import { horse } from './signaturesEast';
import { COMMON, type Style } from './style';
import { fieldRows } from './works';
import { flame } from './life';
import { forge, FORGE_SPOTS } from './forge';
import { paddockHorse, siegeWorks } from './military';
import { blue, cabin, colours, copper, cresset, cut, dark, dormer, flag, gable, gild, ice, oak,
  pine, russet, shingles, sides, tower } from './rusCarving';
import { academy, citadel, cityfort, monastery, stockade } from './rusLandmarks';

const types = new Set<BuildingTypeId>([
  'town_hall', 'temple', 'royal_keep', 'library', 'university', 'barracks', 'stable',
  'house', 'woodcutter', 'market', 'farm', 'mine', 'forge', 'siege_works',
]);

export function hasRus(n: NationId, t: BuildingTypeId): boolean {
  return n === 'kievan_rus' && types.has(t);
}

/** House, trapper's hut and raised farm store. All have a front-facing gable and log notches. */
function izba(m: Mesher, s: Style, w: number, d: number, h: number, smoke: boolean): number {
  cabin(m, w, d, G, h, .95);
  const top = gable(m, w, d, G + h, 1.35, shingles(s));
  if (smoke) chimney(m, s, -.23 * w, -.21 * d, h, top + .37, .4);
  m.set(cut).block(0, G, d * .5 + .25, 1.5, .12, .55);
  return top;
}

function house(m: Mesher, s: Style): void {
  m.push().move(-.16, 0, -.46);
  const top = izba(m, s, 3.52, 2.19, 1.99 + s.era * .19, true);
  m.pop();
  barrel(m, s, -1.63, 1.23, .25, .62);
  flag(m, 0, top, .52, .73);
  // A private kitchen garden and picket fence.
  m.set(COMMON.soilDark).block(1.55, G, 1.34, 1.31, .14, .89);
  for (let i = 0; i < 3; i++) {
    m.set(i % 2 ? COMMON.leafDark : COMMON.leaf).dome(1.09 + .45 * i, 1.27, .22, .28, .36, 5, 2);
  }
  fence(m, s, [.83, 1.79, 2.32, 1.79, 2.32, .43], 'rail', .61);
}

function lodge(m: Mesher, s: Style): void {
  m.push().move(-.68, 0, -1.17);
  izba(m, s, 3.52, 2.48, 2.38, true);
  m.pop();
  logPile(m, s, -1.67, 2.03, 1.81, 3, .08, .158);
  chopBlock(m, s, -.02, 2.18);
  // A drying rack with shaped red, black and silver pelts tied over the crossbar.
  m.push().move(1.97, 0, -.09).turn(Math.PI / 2);
  for (const end of sides) {
    m.set(oak).block(1.93 * end, G, 0, .155, 2.56, .155);
    m.beam([1.93 * end, 1.48, 0], [1.93 * end, G, .63], .138);
  }
  m.set(cut).block(0, 2.31, 0, 4.17, .16, .17);
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * .89, h = i % 2 ? .85 : 1.12;
    m.set([russet, ice, dark, cut][i]!);
    m.frustum(x, .124, h, 2.11, .47, .16, .73, .14);
    m.frustum(x, .13, 2.11, 2.49, .73, .14, .38, .17);
    m.frustum(x, .13, h - .32, h, .18, .13, .47, .16);
    m.set(oak).block(x, 2.25, .148, .112, .31, .17);
  }
  m.pop();
  cresset(m, 1.72, 2.29, 1.12);
  flag(m, 1.96, 2.48, -2.02, 1.05, -1);
}

function farm(m: Mesher, s: Style): void {
  // The animated grain layer still uses these same rows and the same notch for the hut.
  for (const [z, left, right] of fieldRows('kievan_rus')) {
    for (const side of sides) {
      const edge = z + .37 * side;
      m.set(side < 0 ? COMMON.soilDark : COMMON.soilLight)
        .quad([left, .09, edge], [right, .09, edge], [right, .175, z], [left, .175, z], [0, 1, side * .3]);
    }
  }
  patch(m, -6.79, 2.28, -2.4, 6.87, s.ground);
  m.push().move(-4.66, 0, 3.99);
  const ridge = izba(m, s, 3.02, 2.41, 2.38, false);
  flag(m, 0, ridge, .87, 1.02);
  m.pop();
  fence(m, s, [-6.63, 5.96, -6.63, -6.68, 6.62, -6.68, 6.62, 6.71, -2.72, 6.71], 'rail', .87);
  hayBale(m, -3.2, 5.67, -.1);
  hayBale(m, -3.34, 6.34, .04);
  hayBale(m, -3.38, 6.04, -.07, false, .594);
  sack(m, -5.83, 5.93, .2);
  scarecrow(m, s, 1.3, -1.88, .41);
  wheel(m, s, -5.81, 5.48, .49, Math.PI / 2);
}

function market(m: Mesher, s: Style, gate: boolean): void {
  // Gabled trade warehouses at the back, timber arcade and a pair of striped market stalls.
  for (const side of sides) {
    m.push().move(2.08 * side, 0, -2.73);
    cabin(m, 3.45, 3.29, G, 2.93, 1.45);
    gable(m, 3.45, 3.29, 3.01, 1.77, side === 1 ? copper : russet);
    m.pop();
    const goods = side === 1 ? [COMMON.leaf, gild, russet, COMMON.leaf] : [ice, cut, blue, pine];
    stall(m, s, side * 2.61, 1.26, 3.16, 1.97, -.15 * side, goods);
    flag(m, side * 4, 2.49, .5, 1.19, side === 1 ? -1 : 1);
  }
  m.set(oak).block(0, 2.41, -.5, 8.52, .16, 1.35);
  m.set(cut).slab([-4.32, 2.62, .25], [4.32, 2.62, .25], [4.32, 3.11, -1.26],
    [-4.32, 3.11, -1.26], .13, [0, 1, .3]);
  for (const x of [-4.06, -1.07, 1.07, 4.06]) {
    m.set(oak).block(x, G, .061, .18, 2.53, .18);
    m.set(gild).block(x, 2.19, .061, .24, .21, .23);
  }
  // The guild's weighing scales on a bright sign over the centre aisle.
  m.push().move(0, 3.22, -.55);
  m.set(blue).block(0, -.42, 0, 1.94, 1.73, .19);
  m.set(gild).block(0, -.15, .13, .12, 1.27, .09);
  m.block(0, .76, .13, 1.65, .115, .12);
  for (const sign of sides) {
    m.set(gild).block(.61 * sign, .24, .13, .061, .58, .081);
    m.cyl(.61 * sign, .17, .15, .33, .132, .31, 8);
  }
  m.pop();
  barrel(m, s, -3.97, 3.82);
  crate(m, s, -3.07, G, 4.01, .79, .17);
  if (gate) {
    for (const z of [3.42,4.18]) barrel(m,s,3.76,z);
    crate(m,s,3.33,G,3.89,.69,-.21);
  } else cart(m, s, 2.65, 3.7, -Math.PI / 2, COMMON.hay);
}

/** A shingled pass-through with a gilded horseshoe above the open gate. */
function stableGate(m: Mesher, sich: boolean): void {
  m.push().move(0, 0, sich ? 3.66 : 3.03);
  const h = sich ? 3.62 : 3.15;
  for (const sign of sides) {
    const x = 1.48 * sign;
    m.set(COMMON.gravel).block(x, G, 0, .53, .47, .56);
    m.set(oak).block(x, .49, 0, .33, h - .44, .34);
    for (const y of [.53, h - .53]) m.set(cut).block(x, y, 0, .43, .15, .45);
    m.set(pine).beam([x,h-.91,0],[.76*sign,h-.11,0],.17);
    if (sich) m.player().block(x, 1.73, .19, .28, .83, .07);
  }
  m.set(oak).block(0,h-.27,0,3.78,.28,.39);
  m.set(cut).block(0,h-.28,.17,3.72,.093,.12);
  m.set(sich ? blue : copper).frustum(0,0,h,h+.66,4.17,1.36,3.22,.18);
  m.set(gild).block(0,h+.63,0,3.41,.086,.21);
  m.set(dark).block(0,h-.69,.47,1.1,1.08,.19);
  m.set(gild);
  for (const side of sides) {
    const point = (i: number) => [side*.34*Math.sin(i*.42), h-.13-.37*Math.cos(i*.42), .61] as const;
    for (let i=0; i<5; i++) m.beam(point(i),point(i+1),.107);
    m.block(.29*side,h+.03,.61,.15,.22,.105);
  }
  m.pop();
}

/** Long open stable with individually stalled horses, loading ramps and a remount exercise yard. */
function stable(m: Mesher, s: Style, sich: boolean): void {
  const h = 2.94 + .16 * s.era, w = 9.3;
  m.push().move(0, 0, -2.16);
  m.body(-w / 2, -1.56, w / 2, 1.56, h);
  m.set(pine).block(0, G, -1.52, w, h, .17);
  m.set(oak).block(0, h - .18, 0, w + .26, .23, 3.39, true);
  for (let i = 0; i <= 6; i++) {
    const x = (i - 3) * w / 6;
    m.set(oak).block(x, G, 1.49, .19, h - .19, .19);
    m.set(cut).block(x, G, 0, .113, 1.21, 3.12);
    m.set(cut).beam([x, h - .86, 1.48], [x, h - .18, .72], .14);
    if (i === 6) break;
    const centre = x + w / 12;
    m.set(i % 2 === 0 ? pine : cut).block(centre, G, 1.52, 1.46, 1.08, .116);
    m.set(oak).beam([centre - .7, .14, 1.61], [centre + .7, 1.06, 1.61], .103);
    if (i % 3 === 0) hayBale(m, centre, .29, .04, true);
    else horse(m, centre, .61, -.1, [pine, dark, ice][i % 3]!, russet);
  }
  const peak = gable(m, w, 3.22, h, 1.82, sich ? blue : shingles(s), true);
  // Airing dormer over the central pair of stalls.
  m.set(oak).block(0, peak - .66, 0, 2.26, 1.08, .85);
  for (let i = -2; i <= 2; i++) m.set(cut).block(i * .46, peak - .04, 0, .11, .47, .99);
  m.set(copper).frustum(0, 0, peak + .4, peak + .99, 2.61, 1.33, 1.67, .31);
  m.pop();
  for (const side of sides) {
    fence(m, s, [side * 5.49, -3.6, side * 5.49, 2.77, side * 1.71, 2.77], 'rail', 1.27);
    if (sich) {
      const head = tower(m, side * 4.6, 3.05, 2.92, 1.12, blue, true);
      flag(m, side * 4.6, head, 3.05, 1.22, side === 1 ? -1 : 1);
      stockade(m, side * 2.58, 3.67, 2.72, 1.89);
    }
  }
  stableGate(m, sich);
  m.push().move(-.61,0,-1.34);
  paddockHorse(m,-1);
  m.pop();
  trough(m, s, -1.26, 1.59, 1.58, Math.PI / 2);
  for (let i=0; i<3; i++) hayBale(m, 3.32, .68 + (i%2)*.99 + (i===2 ? .47 : 0), -.12, true, G + (i===2 ? .84 : 0));
  barrel(m,s,4.82,1.77);
  barrel(m,s,4.89,1.06);
  if (!sich) {
    flag(m, -4.66, h, -2.18, 1.23);
    cresset(m, 2.42, 3.49, 1.22);
  }
}

function barracks(m: Mesher, s: Style): void {
  m.push().move(0, 0, -1.85);
  cabin(m, 8.25, 3.84, G, 3.18, 2.16);
  const peak = gable(m, 8.25, 3.84, 3.26, 2.07, russet, true);
  dormer(m, 0, 3.79, 1.86, blue);
  // The Druzhina's round shields are set along the hall's eaves.
  for (const side of sides) {
    const flagX = side * 4.36;
    m.set(oak).block(flagX, G, 2.46, .14, peak - .02, .14);
    flag(m, flagX, peak, 2.46, 1.48, side === 1 ? -1 : 1);
    m.player().block(flagX, peak + 1.58, 2.46, .22, .26, .22);
    m.set(oak).block(side * 2.87, 2.39, 2.11, 3.05, .2, .18);
    for (let i = 0; i < 3; i++) {
      const x = side * (1.82 + 1.01 * i);
      m.set(gild).rod([x, 2.47, 2.17], [x, 2.47, 2.31], .476, 10);
      if (i === 1) m.set(blue); else m.player();
      m.rod([x, 2.47, 2.29], [x, 2.47, 2.36], .39, 10);
      m.set(gild).rod([x, 2.47, 2.35], [x, 2.47, 2.52], .14, 6);
    }
  }
  m.pop();
  for (const side of sides) {
    stockade(m, 5.13 * side, -.35, 7.21, 1.56, Math.PI / 2);
    // Timber watchboxes anchor the front corners of the drill yard.
    tower(m, 4.39*side, 3.38, 1.95, .84, blue, false);
    m.set(oak).block(1.37*side, G, .69, .22, 2.6, .23);
    m.set(cut).beam([1.37*side,1.73,.69],[.72*side,2.57,.69],.16);
    cresset(m, 1.38 * side, 3.78);
    target(m, s, -3.31, 2.41 + side * .93, Math.PI * .33);
    dummy(m, s, 2.91, 2.41 + side * .93, Math.PI * -.35);
  }
  m.set(blue).frustum(0,.45,2.52,2.98,3.38,1.31,2.27,.36);
  m.set(cut).block(0,2.44,1.08,3.38,.14,.135);
}

function mine(m: Mesher, s: Style): void {
  m.push().move(-2, 0, -1.88);
  izba(m, s, 1.95, 1.79, 2.25, false);
  m.pop();
  headframe(m, s, .8, -.8);
  spoilHeap(m, -1.88, 1.8, 1.27, 1.37, COMMON.oreGrey, 7);
  oreCart(m, s, .8, 2.4, 3.2, 0, COMMON.oreGrey);
  flag(m, 2.73, G, 2.87, 1.68, -1);
  cresset(m, -1.09, .35, 1.06);
}

/** Raised ridge vents preserve the workshop floor, its tools and smith animation. */
function workshop(m: Mesher, s: Style, w: number, d: number, siege: boolean): void {
  if (siege) siegeWorks(m, s, w, d);
  else {
    forge(m, s, w, d);
    const [x, y, z] = FORGE_SPOTS[s.nation].hearth;
    flame(m, x, y + .063, z, .65);
  }
  const x = siege ? -2.1 : -1.23, z = siege ? -2.7 : -2.29;
  const width = siege ? 3.62 : 2.59, y = siege ? 5.11 : 4.44;
  m.push().move(x, 0, z);
  m.set(oak).block(0, y - 1.44, 0, width, 1.41, 1.46);
  m.set(dark).block(0, y - .11, 0, width, .96, 1.46);
  for (let i = -3; i <= 3; i++) m.set(cut).block(i * width / 6, y - .22, 0, .116, 1.12, 1.58);
  m.set(russet).block(0, y + .63, 0, width + .21, .17, 1.62);
  const top = gable(m, width, 1.49, y + .81, siege ? 1.53 : .89, siege ? blue : copper, true);
  flag(m, -.38 * width, top, 0, siege ? .51 : 1.17);
  m.pop();
  if (siege) cresset(m, -5.31, 3.81);
}

export function rus(m: Mesher, base: Style, type: BuildingTypeId, w: number, d: number, variant: number, gate=false): void {
  const s = colours({ ...base, nation: 'england' });
  if (type === 'forge' || type === 'siege_works') return workshop(m, s, w, d, type === 'siege_works');
  pad(m, w, d, type === 'farm' ? COMMON.soil : s.ground);
  switch (type) {
    case 'town_hall': {
      const keyed = variant >= 0 && variant < 10;
      return cityfort(m, s, keyed ? 1 + Math.floor(variant) % 5 : 3, keyed && variant >= 5);
    }
    case 'temple': return monastery(m, s);
    case 'royal_keep': return citadel(m, s);
    case 'library':
    case 'university': return academy(m, s, type === 'university');
    case 'house': return house(m, s);
    case 'woodcutter': return lodge(m, s);
    case 'farm': return farm(m, s);
    case 'barracks': return barracks(m, s);
    case 'market': return market(m, s, gate);
    case 'stable': return stable(m, s, variant >= 1);
    case 'mine': return mine(m, s);
  }
}
