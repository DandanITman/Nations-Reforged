// Vermilion post-and-beam compounds. Tile courses sweep up at the corners. The
// crease where each hip meets the long roof carries its own glazed ridge.
import type { BuildingTypeId } from '../../../data/buildings';
import { lin, type RGB } from '../../world/palette';
import type { Mesher, P3 } from './Mesher';
import { PAD_Y as G, pad, patch } from './parts';
import { tone } from './style';
import { flame, flutter } from './life';
import { paddockHorse } from './military';
import { hayBale } from './props';
import { horse } from './signaturesEast';

const cinnabar = lin(0xb9341c), cream = lin(0xffe6af), gold = lin(0xf5be55);
const blue = lin(0x2f6989), green = lin(0x277067), ochre = lin(0xdc8628), slate = lin(0x47556a);
const coal = lin(0x36252a), timber = lin(0x74392a), stone = lin(0xaa9c87), ivory = lin(0xefe6cd);
const brick = lin(0xa05a3d);

export const CHINESE_DISTRICTS: readonly BuildingTypeId[] = [
  'town_hall', 'house', 'market', 'library', 'university', 'forge', 'barracks', 'temple', 'stable',
];

function roof(m: Mesher, w: number, d: number, y: number, rise: number, tiles: RGB, gilded = false, simple = false): void {
  const W = w * .5, D = d * .5, ridge = Math.max(.14, W - D * .82);
  const trim = gilded ? gold : tone(tiles, .52);
  const dark = tone(tiles, .48);
  const spans = !simple && w > 5 ? 12 : 8;
  for (let i = 0; i < 4; i++) {
    const end = i % 2 === 1;
    const a = end ? D : W, b = end ? W : D;
    const n = end ? spans / 2 : spans;
    m.push().turn(i * Math.PI * .5);
    // t increases from the eave to the summit. All four slopes share their boundaries.
    const at = (u: number, t: number): P3 => [
      u * (a * (1 - t) + (end ? 0 : ridge * t)),
      y + rise * (.33 * u ** 6 * (1 - t) ** 2 + .2 * t + .8 * t * t),
      b * (1 - t) + (end ? ridge * t : 0),
    ];
    const under = (u: number): P3 => {
      const p = at(u, 0);
      return [p[0], p[1] - .14, p[2]];
    };
    const point = (u: number, t: number): P3 => {
      const p = at(u, t);
      // Seat each rib in the tiles. The underside of a 65 mm batten
      // otherwise coincides with the downslope face of a short gate roof.
      return [p[0], p[1] + .024, p[2]];
    };
    for (let j = 0; j < n; j++) {
      const l = j * 2 / n - 1, r = (j + 1) * 2 / n - 1;
      const shade = j % 2 ? tiles : tone(tiles, .83);
      m.set(trim).quad(under(l), under(r), at(r,0), at(l,0), [0,0,1]);
      m.set(dark).quad(under(l), under(r), [r*a*.6, y-.17, b*.55], [l*a*.6, y-.17, b*.55], [0,-1,0]);
      for (let k = 0; k < 3; k++) {
        const v = k / 3, t = (k + 1) / 3;
        m.set(shade).quad(at(l,v), at(r,v), at(r,t), at(l,t), [0,1,1]);
        if (!j) m.set(trim).beam(point(l,v), point(l,t), .13);
        else if (!simple && w > 4 && k < 2 && j % 2 === 0) {
          m.set(tone(tiles, 1.22)).beam(point(l,v), point(l,t), .065);
        }
      }
    }
    // Upturned ridge ends, with a gilded bead at each corner.
    const p = at(-1, 0);
    m.set(trim).beam(p, [-a-.15,p[1]+.27,b+.15], .14);
    m.set(gilded ? gold : cinnabar).cyl(-a-.15, b+.15, p[1]+.23, p[1]+.4, .105,.02,5);
    m.pop();
  }
  m.set(trim).block(0,y+rise-.03,0,ridge*2+.38,.18,.21);
  for (const sign of [-1,1]) m.beam([sign*ridge,y+rise,0],[sign*(ridge+.25),y+rise+.34,0],.14);
}

export function lantern(m: Mesher, x: number, z: number, y: number): void {
  m.push().move(x,y,z);
  m.sway = (_x, v) => Math.max(0,Math.min(1,-v*.65));
  m.set(timber).cyl(0,0,-.26,0,.026,.026,4);
  m.set(cinnabar).cyl(0,0,-.51,-.24,.25,.16,8,false);
  m.cyl(0,0,-.77,-.51,.15,.25,8,false,true);
  m.set(gold).cyl(0,0,-.57,-.49,.26,.26,8,false);
  m.cyl(0,0,-.82,-.73,.12,.14,6);
  m.set(cinnabar).cyl(0,0,-1.12,-.8,.063,.036,5);
  m.sway = null;
  m.pop();
}

/** A raised hall with recessed lattice bays, bracket clusters and a tiled hip. */
export function pavilion(m: Mesher, w: number, d: number, h: number, tiles: RGB, royal = false, plain = false): number {
  m.body(-w/2, -d/2, w/2, d/2, h + .45);
  m.set(stone).frustum(0,0,0,.35,w+.7,d+.7,w+.5,d+.5);
  m.set(cream).block(0,.35,0,w,h-.38,d);
  m.set(timber).block(0,h-.27,0,w+.76,.27,d+.76,true);
  m.set(green).block(0,h-.34,0,w+.43,.16,d+.43);
  m.set(gold).block(0,h-.24,0,w+.51,.07,d+.51);
  for (let f = 0; f < 4; f++) {
    const width = f%2 ? d : w, depth = f%2 ? w : d;
    const count = plain && f !== 0 ? 1 : width > 6 ? 5 : width >= 3.5 ? 3 : 1;
    const pitch = width / count;
    m.push().turn(f*Math.PI/2).move(0,0,depth/2);
    for (let j = 0; j <= count; j++) {
      const x = -width/2 + j*pitch;
      if (j < count) {
        const door = !f && j === (count-1)/2;
        const a = door ? .35 : h*.36, b = h-.55;
        const cx = x + pitch/2;
        m.set(door ? timber : coal).block(cx,a,.028,pitch*.73,b-a,.11);
        m.set(cinnabar).block(cx,a,.103,.074,b-a,.07);
        m.set(door ? gold : timber).block(cx,a+(b-a)*.53,.099,pitch*.75,.09,.049);
        if (door) m.player().block(cx,b,.14,pitch*.86,.25,.115,true);
        else if (!plain) {
          m.set(timber).block(cx,a-.075,.09,pitch*.83,.093,.24,true);
          for (const side of [-1,1]) m.block(cx+side*pitch*.22,a,.081,.073,b-a,.08);
        }
      }
      if (f%2 && (j===0 || j===count)) continue;
      m.set(cinnabar).block(x,.34,.046,.18,h-.58,.22);
      if (!plain) {
        m.set(cream).block(x,.35,.06,.29,.22,.31);
        m.set(gold).block(x,h-.59,.13,.32,.135,.35);
        m.set(cinnabar).block(x,h-.46,.15,.53,.17,.49);
      }
    }
    m.pop();
  }
  const rise = Math.max(.77,d*.34);
  roof(m,w+1.23,d+1.23,h,rise,tiles,royal,plain);
  if (!plain || (w>3 && h>2.23)) for (const side of [-1,1]) lantern(m,side*(w*.5-.16),d*.5+.44,h-.04);
  return h+rise;
}

function stair(m: Mesher, z: number, height: number, width: number, n: number) {
  for (let i=0; i<n; i++) m.set(ivory).block(0,G,z+i*.29,width,height*(1-i/n),.31);
  for (const side of [-1,1]) {
    const x = side*width*.5;
    m.set(stone).beam([x,G+height+.09,z-.12],[x,G+.25,z+n*.29],.23);
  }
}

function standard(m: Mesher, x: number, z: number, h: number): void {
  m.set(stone).block(x,G,z,.55,.41,.55);
  m.set(cinnabar).cyl(x,z,.45,h,.082,.065,6);
  m.set(gold).cyl(x,z,h,h+.4,.17,.01,6);
  flutter(m,x,h-.16,z,1.05,1.55,x > 0 ? -1 : 1);
}

function kiln(m: Mesher, x: number, z: number, h: number): void {
  m.set(brick).cyl(x,z,G,h*.63,1.16,.94,12);
  m.cyl(x,z,h*.63,h,.93,.47,12);
  m.set(coal).cyl(x,z,h,h+.62,.47,.41,12);
  m.set(stone).cyl(x,z,h+.6,h+.85,.5,.48,12);
  m.set(coal).cyl(x,z,h+.85,h+.88,.36,.36,10);
  m.vent(x,h+.88,z);
  for (let i=1; i<=3; i++) {
    const y = i*h*.16, r = 1.21-i*.055;
    m.set(coal).cyl(x,z,y,y+.115,r,r-.025,12,false);
  }
  m.set(timber).block(x,G,z+1.0,1.06,1.2,.25);
  m.set(coal).block(x,G,z+1.14,.8,.95,.07);
  m.set(ochre).block(x,G,z+1.19,.65,.69,.06);
  flame(m,x,G,z+1.26,.9);
}

function ceramics(m: Mesher): void {
  for (const side of [-1,1]) {
    m.set(timber).block(2.7*side,G,3.5,2.81,.79,1.02);
    for (const a of [-1,1]) m.set(gold).block(2.7*side+a*1.14,.09,4.03,.1,.79,.09);
    for (let i=0; i<4; i++) {
      const x = 2.7*side + .64*(i-1.5), h = i%2 ? .86 : 1.09;
      m.set(ivory).cyl(x,3.5,.89,.89+h*.47,.17,.31,9,false);
      m.set(blue).cyl(x,3.5,.89+h*.47,.89+h*.64,.31,.29,9,false);
      m.set(ivory).cyl(x,3.5,.89+h*.64,.89+h,.29,.12,9,false);
      m.set(blue).cyl(x,3.5,.89+h,.97+h,.16,.16,9);
      m.set(coal).cyl(x,3.5,.97+h,.99+h,.12,.12,9);
    }
  }
}

function mill(m: Mesher): void {
  // Sheet moulds, bamboo poles, a slurry vat and paper hung out to dry.
  m.set(timber).cyl(-2.83,2.38,G,.98,.94,1.1,12);
  m.set(cream).cyl(-2.83,2.38,.98,1,.97,.97,12);
  m.set(coal).cyl(-2.83,2.38,.68,.78,1.08,1.09,12,false);
  for (const z of [1.5,3.4]) {
    for (const x of [-.65,3.72]) m.set(timber).block(x,G,z,.145,2.3,.145);
    m.set(timber).block(1.52,2.27,z,4.66,.135,.15);
    for(let i=0; i<4; i++) {
      const x = i*1.03;
      m.sway = (_x,v) => Math.max(0,(2.31-v)*.63);
      m.set(i%2 ? cream : ivory).panel([x-.45,2.31,z+.08],[x+.45,2.31,z+.08],
        [x+.45,.88,z+.06],[x-.45,.88,z+.06],[0,0,1]);
      m.sway = null;
      for(const side of [-1,1]) m.set(ochre).block(x+.33*side,2.2,z+.09,.085,.28,.15);
    }
  }
  for (let j=0;j<6;j++) {
    const x = -2.87+(j%3)*.25;
    m.set(green).rod([x,.18+Math.floor(j/3)*.19,.66],[x+.24,2.9-.19*j,.27],.095,6);
  }
}

function gate(m: Mesher, z: number, ink: RGB) {
  for(const sign of [-1,1]) {
    const x = 1.62*sign;
    m.set(stone).block(x,G,z,.55,.64,.6);
    m.set(cinnabar).block(x,.68,z,.27,2.31,.29);
    m.set(gold).block(x,2.58,z,.44,.26,.51);
    m.set(green).beam([x,2.37,z],[x+.65*sign,3.05,z],.16);
  }
  m.set(cinnabar).block(0,2.83,z,4.8,.27,.36);
  m.player().block(0,2.52,z+.22,1.44,.73,.08,true);
  m.set(gold).block(0,2.45,z+.22,1.55,.086,.12,true);
  m.push().move(0,0,z);
  roof(m,4.92,1.55,3.17,.66,ink);
  m.pop();
}

/** Open timber stalls under one continuous hip roof, with a raised central hayloft. */
function stable(m: Mesher, era: number, tiles: RGB): void {
  const eave = 3.13 + .09*era;
  m.body(-5,-3.7,5,-.86,eave);
  m.set(cream).block(0,G,-3.58,9.97,eave-G,.24);
  for (const z of [-3.73,-.76]) {
    m.set(timber).block(0,eave-.35,z,10.43,.36,.31);
    m.set(gold).block(0,eave-.21,z,10.51,.074,.355);
    for (let i=-2; i<=2; i++) {
      const x = i*2.46;
      m.set(cinnabar).block(x,G,z,.24,eave-G-.29,.24);
      m.set(stone).block(x,G,z,.4,.46,.41);
      m.set(green).block(x,eave-.65,z,.56,.18,.47);
      m.set(cinnabar).block(x,eave-.5,z,.86,.16,.61);
      if (z> -1 && Math.abs(i)===1) lantern(m,x,z+.32,eave-.37);
    }
  }
  for (let i=-2;i<=2;i++) {
    const x=i*2.46;
    m.set(timber).block(x,G,-2.21,.17,1.21,2.93);
    m.set(cinnabar).block(x,1.27,-2.21,.21,.13,2.94);
    if (i===2) break;
    // Half doors keep the animals visible above the lattice.
    const middle=x+1.23;
    m.set(timber).block(middle,G,-.79,2.24,.89,.12);
    m.set(gold).block(middle,.94,-.79,2.28,.09,.16);
    for (const s of [-1,1]) m.set(brick).beam([middle,.2,-.873],[middle+s,.92,-.873],.115);
    horse(m,middle,-1.2,i*.06,i%2 ? stone : timber,cinnabar);
  }
  m.push().move(0,0,-2.21);
  roof(m,11.16,3.83,eave,1.43,tiles,true);
  if (era>=2) {
    m.set(cinnabar).block(0,eave+.73,0,3.56,1.14,1.71);
    for (let i=-1;i<=1;i++) {
      m.set(coal).block(i*1.07,eave+1.04,.87,.77,.55,.08);
      m.set(ochre).block(i*1.07,eave+1.04,.94,.076,.55,.09);
    }
    roof(m,4.72,2.61,eave+1.87,.87,era>=3 ? ochre : green,true,true);
  }
  m.pop();
  patch(m,-5.28,.18,5.28,3.93,lin(0xcaa268));
  for (const side of [-1,1] as const) {
    paddockHorse(m,side);
    standard(m,side*5.43,.14,4.06);
    for (const x of [1.15,3.29,5.43]) {
      m.set(cinnabar).block(side*x,G,4.03,.21,1.15,.21);
      m.set(gold).block(side*x,1.22,4.03,.24,.14,.24);
    }
    for (const y of [.51,1]) {
      m.set(timber).block(side*3.29,y,4.03,4.29,.14,.126);
      m.block(side*5.43,y,2.09,.137,.15,3.87);
    }
    m.set(cinnabar).block(side*5.43,G,2.14,.21,1.15,.21);
  }
  hayBale(m,-4.64,1.63,.18);
  hayBale(m,-4.64,2.42,-.09);
  hayBale(m,-4.62,2.03,.06,false,G+.51);
  m.set(stone).frustum(4.63,2.09,G,.66,.66,2.71,.92,2.88);
  m.set(blue).block(4.63,.66,2.09,.68,.03,2.64);
}

export function chineseModel(m: Mesher, type: BuildingTypeId, w: number, d: number, era: number, variant: number): void {
  const level = variant < 0 ? 3 : 1+variant%5;
  const ornate = variant >= 5;
  const roofColour = era===1 ? slate : green;
  pad(m,w,d,type==='house' ? stone : lin(0xbba68b));
  if (type==='stable') return stable(m,era,roofColour);
  if (type==='house') {
    m.push().move(0,G,-.1);
    pavilion(m,3.10,1.82,2.11+era*.13,roofColour,false,true);
    m.pop();
    stair(m,.91,.35,1.68,2);
    m.vent(-.86,3.08+era*.13,-.1);
    if(era>1) for (const x of [-1.35,1.35]) {
      m.set(stone).block(x,G,1.32,.48,.35,.53);
      m.set(green).dome(x,1.32,.43,.36,.45,6,2);
    }
    return;
  }
  if (type==='town_hall') {
    const base = .41 + .1*level;
    const tiles = era===1 ? green : ochre;
    m.set(stone).frustum(0,-1.2,G,base,10,6.85,9.74,6.62);
    m.set(ivory).block(0,base,-1.2,9.94,.19,6.8);
    m.push().move(0,base+.19,-1.2);
    const h = 2.55+level*.27+era*.09;
    const top = pavilion(m,8.14,4.86,h,tiles,true);
    if (level > 1) {
      m.push().move(0,top-.65,0);
      pavilion(m,4.53,2.13,1.33+level*.14,tiles,true,true);
      m.pop();
    }
    if (ornate || level===5) {
      for (const x of [-2.41,2.41]) {
        m.set(gold).cyl(x,0,top-.52,top+.43,.16,.047,7);
        m.dome(x,0,top+.42,.16,.18,7,2);
      }
    }
    m.pop();
    stair(m,2.16,base+.46,3.82,5);
    for (const side of [-1,1]) {
      standard(m,side*5.11,3.63,4.3+level*.22);
      for(let i=0;i<level;i++) {
        const x = side*(2.13+i*.63);
        m.set(ivory).block(x,base+.19,1.98,.155,.63,.155);
        m.set(gold).dome(x,1.98,base+.82,.12,.14,6,2);
        if(i) m.set(ivory).block(x-side*.31,base+.51,1.98,.65,.15,.11);
      }
    }
    if (level>=3) gate(m,4.68,tiles);
    if (ornate) for (const side of [-1,1]) {
      const x=side*2.18;
      if (level<3) m.set(timber).block(x,G,4.91,.14,2.72,.18);
      lantern(m,x,level>=3 ? 5.09 : 4.99,level>=3 ? 3.2 : 2.8);
    }
    return;
  }
  if (type==='temple') {
    const floors = era >= 3 ? 4 : 3;
    stair(m,2.7,.42,2.18,4);
    let y = G;
    for(let i=0; i<floors; i++) {
      const size = 5.08-.77*i;
      m.push().move(0,y,0);
      const top = pavilion(m,size,size,i ? 1.82 : 2.97,i%2 ? blue : roofColour,true,i!==0);
      y += top - (i===floors-1 ? 0 : size*.26);
      m.pop();
    }
    m.set(gold).cyl(0,0,y,y+1.46,.23,.02,8);
    for(const k of [0,1,2]) m.cyl(0,0,y+.31*k,y+.31*k+.11,.42-.07*k,.42-.07*k,8);
    standard(m,-3.52,3.21,3.41);
    return;
  }
  if(type==='library') {
    m.push().move(0,G,-1.98);
    pavilion(m,6.41,2.94,2.46+era*.17,green);
    m.pop();
    mill(m);
    return;
  }
  if(type==='university') {
    patch(m,-1.3,.1,1.3,4.8,ivory);
    m.push().move(0,G,-2.48);
    pavilion(m,7.72,2.87,3+era*.15,blue);
    m.pop();
    // Banks of individual examination cells flanking the court.
    for(const side of [-1,1]) {
      m.push().move(side*3.45,G,1.68).turn(-side*Math.PI*.5);
      pavilion(m,3.95,1.26,2.17,slate,false,true);
      for(const x of [-1.32,0,1.32]) {
        m.set(timber).block(x,.47,.8,.81,.58,.36);
        m.set(cream).block(x,1.06,.8,.63,.04,.3);
      }
      m.pop();
    }
    gate(m,3.94,blue);
    return;
  }
  if(type==='forge' || type==='market') {
    const market = type==='market';
    m.push().move(-1.45,G,-d*.254);
    pavilion(m,market ? 4.98 : 4.15,market ? 2.93 : 1.96,2.65+era*.16,market ? blue : slate);
    m.pop();
    kiln(m,2.61,-1.6,3.84+era*.23);
    if (market) ceramics(m);
    return;
  }
  // Drums and pennons flank the raised command deck in the training yard.
  m.push().move(0,G,-1.99);
  pavilion(m,8.54,3.26,2.92+era*.18,slate);
  m.pop();
  stair(m,.13,.35,2.51,3);
  for(const side of [-1,1]) {
    standard(m,4.42*side,3.33,4.83);
    m.push().move(side*2.68,1.32,2.45);
    m.set(timber).block(0,-1.24,0,1.72,1.13,.85);
    m.set(cinnabar).rod([0,0,-.46],[0,0,.46],.87,12);
    for(const s of [-1,1]) {
      m.set(gold).rod([0,0,s*.46],[0,0,s*.54],.91,12);
      m.set(cream).rod([0,0,s*.54],[0,0,s*.56],.74,12);
    }
    m.pop();
  }
}
