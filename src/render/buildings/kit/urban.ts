// The two planned cities have distinct skylines. Imperial floors retain their building's
// original upper model so the same workshop, library or market is recognisable after a refit.
import type { BuildingTypeId } from '../../../data/buildings';
import type { NationId } from '../../../data/nations';
import { CITY_TIERS } from '../../../sim/cities/urban';
import type { Mesher } from './Mesher';
import { banner, coneRoof, FOUNDATION, hall, pad } from './parts';
import { COMMON, styleOf, tone, type Style } from './style';

export function hasUrban(n: NationId, t: BuildingTypeId): boolean {
  return (n === 'byzantines' && (t === 'town_hall' || !!CITY_TIERS[t])) ||
    (n === 'kievan_rus' && (t === 'stable' || t === 'town_hall'));
}

/** The arched masonry apron supports one or two additional inhabited storeys. */
export function arcades(m: Mesher, w: number, d: number, count: number): number {
  const height = 2.45 * count;
  m.set(COMMON.paving).block(0, FOUNDATION, 0, w + 0.1, height - FOUNDATION, d + 0.1);
  for (let row = 0; row < count; row++) {
    const y = row * 2.45;
    m.set(COMMON.pompeian).block(0, y + 2.13, 0, w + 0.58, 0.25, d + 0.58);
    m.set(COMMON.gold).block(0, y + 2.38, 0, w + 0.42, 0.09, d + 0.42);
    for (let face = 0; face < 4; face++) {
      const length = face % 2 ? d : w;
      const n = Math.max(3, Math.floor(length / 4) * 2 + 1);
      const width = length / n;
      m.push().turn(face * Math.PI / 2).move(0, y, (face % 2 ? w : d) / 2 + 0.05);
      for (let i = 0; i <= n; i++) {
        const x = i * width - length / 2;
        m.set(COMMON.white).block(x, 0.02, 0.04, 0.18, 1.6, 0.23);
        m.set(COMMON.white).block(x, 1.62, 0.05, 0.32, 0.17, 0.27);
        if (i === n) continue;
        const door = !row && !face && 2 * i + 1 === n;
        const cx = x + width / 2;
        m.set(door ? COMMON.charred : COMMON.slateEdge).block(cx, door ? 0 : 0.42, 0.04, width * .69, door ? 1.68 : 1.26, .12);
        // A small fan of voussoirs, approximated by four short blocks around the arch.
        for (let k = 0; k < 4; k++) {
          const a = Math.PI * k / 4, b = Math.PI * (k + 1) / 4;
          m.set(COMMON.white).beam([cx + width * .46 * Math.cos(a), 1.65 + .42 * Math.sin(a), .13],
            [cx + width * .46 * Math.cos(b), 1.65 + .42 * Math.sin(b), .13], .16);
        }
      }
      m.pop();
    }
  }
  return height;
}

function cupola(m: Mesher, x: number, y: number, z: number, r: number): void {
  m.set(COMMON.pompeian).cyl(x, z, y, y + .54 * r, r, r, 16);
  m.set(COMMON.white).cyl(x, z, y + .48 * r, y + .61 * r, r * 1.07, r * 1.07, 16);
  m.set(COMMON.gold).dome(x, z, y + .6 * r, r, r * .8, 16, 5);
  m.set(COMMON.gold).cyl(x, z, y + 1.36 * r, y + 1.83 * r, r * .1, 0, 8);
}

export function imperialHall(m: Mesher, era: number, w: number, d: number, level: number, ornate: boolean, palace: boolean): void {
  const s = styleOf('rome', era);
  pad(m, w, d, COMMON.paving);
  const h = 3.15 + level * .51 + (palace ? 1 : 0);
  const top = hall(m, s, 0, -1.4, 7.8, 6.7, h, { wall: COMMON.white, roof: 'none', frame: false });
  m.set(COMMON.pompeian).block(0, top, -1.4, 8.2, .33, 7.1);
  cupola(m, 0, top + .32, -1.4, palace ? 3.1 : 1.95);
  // Colonnade facing the courtyard.
  for (const x of [-3.4, -2.1, -.86, .86, 2.1, 3.4]) {
    m.set(COMMON.white).cyl(x, 3.45, .1, 2.9, .24, .18, 8);
    m.set(COMMON.gold).block(x, 2.8, 3.45, .57, .22, .57);
  }
  m.set(COMMON.pompeian).block(0, 3, 2.8, 7.7, .34, 2.22);
  for (const side of [-1, 1] as const) {
    const x = side * 4.55;
    banner(m, s, x, 4.45, .12, 4.2, 1.4, .95, 'vexillum', side);
    if (palace || level > 2) {
      m.set(COMMON.paving).cyl(x, .3, .08, h * .88, 1.28, 1.15, 10);
      cupola(m, x, h * .88, .3, 1.17);
    }
    if (ornate) m.player().block(side * 2.8, top - 1.85, 1.99, .84, 1.81, .16);
  }
}

function turret(m: Mesher, s: Style, x: number, z: number, h: number, r: number): void {
  m.set(s.timber).cyl(x, z, .04, h, r * .8, r * .81, 8);
  m.set(s.wood).cyl(x, z, h, h + .85, r, r, 8);
  m.player().cyl(x, z, h + .53, h + .69, r * 1.04, r * 1.04, 8);
  coneRoof(m, s, x, z, r, h + .85, r * 1.65, .16, 8);
}

export function cityfortHall(m: Mesher, s: Style, w: number, d: number, level: number, ornate: boolean): void {
  pad(m, w, d, COMMON.dirt);
  const h = 3.3 + level * .55;
  const top = hall(m, s, 0, -.95, 7.2, 6.4, h, { wall: s.wood, roof: 'slate', rise: 2.38 });
  for (const x of [-4.25, 4.25]) {
    turret(m, s, x, 1.55, h * .81, 1.31);
    if (level > 1) turret(m, s, x, -4.15, h * .66, 1.04);
  }
  if (ornate || level > 2) cupola(m, 0, top - .6, -.95, 1.14);
  banner(m, s, -2.25, 3.33, .1, h + 1.3, 1.59, 1.02, 'pennant');
}

/** A pair of watch posts and a low timber stockade flank the existing stable yard. */
export function sich(m: Mesher, s: Style, w: number, d: number): void {
  const z = d * .43;
  for (const side of [-1, 1] as const) {
    const x = side * (w / 2 - 1.08);
    turret(m, s, x, z, 3.2, 1.01);
    banner(m, s, x, z, 5.46, 1.76, 1.23, .77, 'pennant', -side as 1 | -1);
    for (let u = 1.54; u < w / 2 - 1.3; u += .33) {
      const t = side * u;
      m.set(tone(s.wood, .85)).cyl(t, z, .08, 1.9, .18, .18, 6);
      m.set(s.fresh).cyl(t, z, 1.9, 2.25, .18, .01, 6);
    }
  }
}
