// Constantinople's striped masonry, glazed cupolas and sheltered courtyards.
// Coordinates are local to the current floor, including the working smith's yard.
import type { BuildingTypeId } from '../../../data/buildings';
import type { NationId } from '../../../data/nations';
import { CITY_TIERS } from '../../../sim/cities/urban';
import { BYZANTINE_FLOOR_Y } from '../../forgeWork';
import { lin, type RGB } from '../../world/palette';
import type { Mesher, P3 } from './Mesher';
import { FOUNDATION, pad, PAD_Y, gableRoof, patch } from './parts';
import { COMMON, tone, type Style } from './style';
import { forge } from './forge';
import { barrel, crane, crate, dummy, hayBale, sack, stall, trough, weaponRack, wheel } from './props';
import { paddockHorse } from './military';
import { flame, flutter, turnHoops } from './life';
import { grainFurrows } from './works';

const ivory = lin(0xf3dbad), pale = lin(0xffefd0), brick = lin(0xaa4931), tile = lin(0xce6039);
const gilt = lin(0xf7be46), bronze = lin(0xb77b28), jade = lin(0x278a83), lead = lin(0x37495d);
const purple = lin(0x82376b), recess = lin(0x34222b), glass = lin(0x345673), marble = lin(0xc7b5a3);
const leaf = lin(0x396747), timber = lin(0x744329);
const violet = lin(0x7d3bab), plum = lin(0x51205e), crimson = lin(0xba2c28);
const sides = [-1, 1] as const;

export function hasUrban(n: NationId, t: BuildingTypeId): boolean {
  return n === 'byzantines' && (t === 'town_hall' || t === 'farm' || !!CITY_TIERS[t]);
}

// Shallow inlays sit on the face of an existing wall or drum. No hidden backs.
function inlay(m: Mesher, x: number, y: number, z: number, w: number, h: number): void {
  const l=x-w/2, r=x+w/2;
  m.quad([l,y,z],[r,y,z],[r,y+h,z],[l,y+h,z],[0,0,1]);
}

// Radial voussoirs share a curved edge with the dark reveal. A projecting
// keystone and a real sill cast shadows even at a shallow camera angle.
function arch(m: Mesher, x: number, y: number, r: number, h: number, door = false): void {
  const cy = y + h - r, a = r * .77, count = door ? 8 : 4;
  const color = door ? recess : glass;
  inlay(m.set(color), x,y,.062,a*2,h-r);
  const polar = (angle: number, radius: number, z: number): P3 =>
    [x + radius * Math.cos(angle), cy + radius * Math.sin(angle), z];
  for (let i = 0; i < count; i++) {
    const t = i * Math.PI / count, u = (i + 1) * Math.PI / count;
    m.set(color).tri([x, cy, .062], polar(t, a, .062), polar(u, a, .062), [0,0,1]);
    m.set(i % 2 ? pale : brick).quad(polar(t,a,.1),polar(t,r,.1),polar(u,r,.1),polar(u,a,.1),[0,0,1]);
    if (door) m.quad(polar(t,a,.1),polar(t,a,0),polar(u,a,0),polar(u,a,.1),[0,-1,0]);
  }
  for (const s of sides) {
    inlay(m.set(pale), x + s * .9*r, y, .1, r * .22, h - r);
    inlay(m.set(ivory), x + s * .9*r, cy - .055, .144, r * .36, .11);
  }
  if (door) {
    for (const s of sides) m.set(timber).block(x + s*a*.69,y,.076,a*.53,h-r,.07);
    m.set(gilt).block(x, y + h - .16, .09, r*.27, .2, .19);
  } else {
    inlay(m.set(ivory),x,y-.09,.18,2.22*r,.1);
    m.quad([x-r*1.11,y+.01,0],[x-r*1.11,y+.01,.18],[x+r*1.11,y+.01,.18],[x+r*1.11,y+.01,0],[0,1,0]);
    inlay(m.set(bronze),x,y,.096,.055,h-r*.27);
    inlay(m,x,cy-.08,.11,1.55*r,.057);
  }
}

/** An inhabited rectangular wing with brick courses and windows on every face. */
function wing(m: Mesher, x: number, z: number, w: number, d: number, h: number, bays: number, door = true): void {
  m.push().move(x, 0, z);
  m.body(-w/2,-d/2,w/2,d/2,h);
  m.set(ivory).block(0,0,0,w,h,d);
  m.set(marble).block(0,.02,0,w+.18,.38,d+.18);
  for (const y of [.45,h-.33]) m.set(brick).block(0,y,0,w+.06,.13,d+.06);
  m.set(brick).block(0,h-.14,0,w+.32,.18,d+.32);
  m.set(pale).block(0,h+.04,0,w+.39,.1,d+.39);
  m.set(tile).block(0,h+.14,0,w+.48,.11,d+.48);
  for (let f = 0; f < 4; f++) {
    const span = f % 2 ? d : w;
    const n = f % 2 ? Math.max(1, Math.round(d / 1.65)) : bays;
    m.push().turn(f * Math.PI/2).move(0,0,(f % 2 ? w : d)/2);
    for (let i = 0; i < n; i++) {
      const main = !f && door && i*2+1 === n;
      const cx = span*((i+.5)/n-.5);
      const r = Math.min(span/n*.4, main ? .89 : .45);
      const sill = main ? .1 : Math.max(.72, h - 2.22);
      arch(m,cx,sill,r,Math.min(3.1,h - sill - .4),main);
    }
    if (h > 3.8) {
      for (let i = 0; i < n; i++) {
        if (!f && door && i*2+1 === n) continue;
        arch(m,span*((i+.5)/n-.5),.71,.41,1.18);
      }
    }
    m.pop();
  }
  if (h > 3.8) {
    m.set(brick).block(0,h-2.63,0,w+.17,.14,d+.17);
    m.set(pale).block(0,h-2.49,0,w+.23,.1,d+.23);
  }
  m.pop();
}

/** Vault drum, glazed lancets, contrasting ribs and ball finial. */
function cupola(m: Mesher, x: number, y: number, z: number, r: number, color: RGB, cross = false): void {
  const segments = r > 1.4 ? 16 : 10, head = .63*r, lift = .79*r;
  m.push().move(x,y,z);
  m.set(brick).cyl(0,0,0,head,r*.94,r*.94,segments,false);
  m.set(ivory).cyl(0,0,.03*r,.135*r,r,r,segments);
  m.set(gilt).cyl(0,0,head-.11*r,head,r,r*1.04,segments);
  m.set(color).dome(0,0,head,r,lift,segments,5);
  for (let i=0; i<segments; i++) {
    m.push().turn((i+.5) * Math.PI*2/segments);
    inlay(m.set(recess),0,.21*r,.944*r,r*.163,r*.265);
    inlay(m.set(pale),0,.46*r,.963*r,r*.21,.048*r);
    if (i%2===0 && r>.95) {
      inlay(m.set(pale),-.164*r,.13*r,.965*r,.066*r,.42*r);
      // Run ribs along polygon vertices so they sit against the roof.
      m.turn(-Math.PI/segments);
      const point = (k: number, side: number): P3 =>
        [side*r*.019,head + lift*Math.sin(k*Math.PI/10)*1.009,1.009*r*Math.cos(k*Math.PI/10)];
      m.set(color === gilt ? bronze : gilt);
      for (let j=0;j<5;j++) {
        m.quad(point(j,-1),point(j,1),point(j+1,1),point(j+1,-1),[0,1,1]);
      }
    }
    m.pop();
  }
  const top = head+lift;
  m.set(gilt).cyl(0,0,top-.07*r,top+.11*r,.16*r,.085*r,8);
  m.cyl(0,0,top+.1*r,top+.31*r,.087*r,0,7);
  if (cross) {
    const base = top + .22*r;
    m.block(0,base,0,.12,1.02,.12);
    m.block(0,base+.61,0,.69,.115,.12);
  }
  m.pop();
}

function cypress(m: Mesher, x: number, z: number, height: number): void {
  m.set(brick).cyl(x,z,.08,.5,.32,.41,8);
  m.set(ivory).cyl(x,z,.45,.54,.44,.44,8);
  m.set(timber).cyl(x,z,.5,.92,.09,.08,5);
  m.set(leaf).cyl(x,z,.76,height*.67,.35,.44,7);
  m.set(tone(leaf,1.35)).cyl(x,z,height*.62,height,.48,.04,7);
}

function brazier(m: Mesher, x: number, z: number, h: number): void {
  m.set(marble).block(x,PAD_Y,z,.57,.19,.57);
  m.set(ivory).cyl(x,z,.24,h-.19,.2,.14,8);
  m.set(bronze).cyl(x,z,h-.2,h,.18,.42,10);
  m.set(gilt).cyl(x,z,h,h+.085,.43,.42,10);
  flame(m,x,h+.085,z,.65);
}

function mast(m: Mesher, x: number, y: number, z: number, dir = 1): void {
  m.set(bronze).cyl(x,z,y,y+1.94,.066,.052,6);
  m.set(gilt).cyl(x,z,y+1.94,y+2.22,.115,0,6);
  flutter(m,x,y+1.83,z,1.09,.72,dir);
}

function porch(m: Mesher, x: number, z: number, w: number, h: number, bays: number): void {
  m.push().move(x,0,z);
  for (let i=0;i<=bays;i++) {
    const cx = w*(i/bays-.5);
    m.set(ivory).cyl(cx,0,.08,h-.21,.158,.12,8);
    m.set(marble).block(cx,.08,0,.45,.24,.45);
    m.set(gilt).block(cx,h-.37,0,.32,.14,.32);
    m.set(pale).block(cx,h-.23,0,.46,.22,.46);
  }
  m.set(brick).block(0,h-.04,-.56,w+.63,.21,1.76);
  m.set(pale).block(0,h+.15,-.55,w+.75,.12,1.86);
  m.set(tile).slab([-w/2-.44,h+.27,.48],[w/2+.44,h+.27,.48],[w/2+.44,h+.84,-1.55],[-w/2-.44,h+.84,-1.55],.1,[0,1,0]);
  for (let i=0;i<=bays*3;i++) {
    const cx = (w+.67)*(i/(3*bays)-.5);
    m.set(brick).beam([cx,h+.28,.48],[cx,h+.85,-1.55],.073);
  }
  m.pop();
}

// Pointed silk standards with a gold hem and diamond clasp.
function standard(m: Mesher, x: number, top: number, z: number, w: number, h: number, clasp = true): void {
  const y = top-h, tip = y-.31*w;
  inlay(m.set(violet),x,y,z,w*.86,h);
  m.tri([x-.43*w,y,z],[x,tip+.1*w,z],[x+.43*w,y,z],[0,0,1]);
  for (const side of sides) {
    inlay(m.set(gilt),x+side*.465*w,y,z,w*.07,h);
    m.quad([x+side*.5*w,y,z],[x,tip,z],[x,tip+.1*w,z],[x+side*.43*w,y,z],[0,0,1]);
  }
  m.set(gilt).block(x,top-.04,z,w+.18,.1,.095);
  if (!clasp) return;
  const mid = top-.42*h, r = w*.18;
  m.quad([x-r,mid,z+.03],[x,mid-r*1.5,z+.03],[x+r,mid,z+.03],[x,mid+r*1.5,z+.03],[0,0,1]);
}

// The cornice stays inside the lot, even on the narrow residential plots.
export function arcades(m: Mesher, type: BuildingTypeId, w: number, d: number, count: number): number {
  const height = BYZANTINE_FLOOR_Y * count;
  const fort = type === 'barracks' && count === 2;
  const works = type === 'siege_works' && count === 2;
  const trim = type === 'library' || type === 'stable' ? plum : type === 'temple' ? jade : brick;
  m.set(works ? lead : fort ? ivory : marble).block(0, FOUNDATION, 0, w, height - FOUNDATION, d);
  for (let row = 0; row < count; row++) {
    const y = row * BYZANTINE_FLOOR_Y;
    m.set(count === 2 ? trim : brick).block(0, y + 2.13, 0, w + .54, .25, d + .54);
    m.set(gilt).block(0, y + 2.38, 0, w + .42, .08, d + .42);
    for (let face = 0; face < 4; face++) {
      const length = face % 2 ? d : w;
      const n = fort || works ? 5 : Math.max(3, Math.floor(length / 4) * 2 + 1);
      const width = length / n;
      m.push().turn(face * Math.PI / 2).move(0, y, (face % 2 ? w : d) / 2);
      for (let i = 0; i < n; i++) {
        const x = (i + .5) * width - length / 2;
        const door = !row && !face && 2 * i + 1 === n;
        if (fort && !door) {
          inlay(m.set(marble),x,.45,.06,.55,1.32);
          inlay(m.set(recess),x,.56,.08,.2,1.12);
        } else if (row && (i===0 || i===n-1) && !works && type !== 'market') {
          standard(m,x,2.14,.12,Math.min(1.21,width*.69),1.51);
        } else arch(m,x,door ? .02 : .34,Math.min(.82,width * .39),door ? 2.05 : 1.68,door);
      }
      m.pop();
    }
  }
  return height;
}

function promenade(m: Mesher, width: number, z: number, depth: number): void {
  m.set(brick).block(0,.069,z,width,.045,depth);
  m.set(ivory).block(0,.095,z,width-.23,.03,depth);
  m.player().block(0,.116,z,width-.38,.024,depth);
  for (const side of sides) m.set(gilt).block(side*(width*.5-.32),.136,z,.064,.013,depth);
}

export function imperialHall(m: Mesher, era: number, w: number, d: number, level: number, ornate: boolean, palace: boolean): void {
  pad(m,w,d,marble);
  const top = 3.6 + level*.39 + (palace ? .96 : 0);
  wing(m,0,-1.53,7.45,6.64,top,5);
  cupola(m,0,top+.22,-1.53,palace ? 2.93 : 2.07,palace || ornate ? gilt : jade);
  promenade(m,2.15,3.81,4.05);
  porch(m,0,3.26,6.47,2.83,5);
  for (const side of sides) {
    const x = 4.36*side;
    if (palace || level>2) {
      const roof = top * .72;
      m.set(brick).cyl(x,.35,0,roof,1.31,1.31,10);
      for (const k of [.13,.38,.87]) m.set(ivory).cyl(x,.35,k*roof,k*roof+.21,1.36,1.36,10);
      for (let i=0;i<10;i++) {
        m.push().move(x,0,.35).turn((i+.5)*Math.PI/5).move(0,0,1.25);
        arch(m,0,roof*.5,.295,roof*.32);
        m.pop();
      }
      cupola(m,x,roof,.35,1.27,jade);
    }
    if (ornate || level>3) {
      const z = -3.8;
      wing(m,x,z,1.95,2.7,top*.84,1,false);
      cupola(m,x,top*.84+.23,z,1.08,lead);
    }
    if (era>1) cypress(m,side*5.25,4.69,2.9);
    cypress(m,side*4.25,3.5,2.4);
    brazier(m,1.58*side,4.83,1.35);
    mast(m,side*2.98,top+.21,1.18,side);
    if (palace) {
      m.player().block(side*2.96,top-2.1,1.97,.82,1.93,.11);
      m.set(gilt).block(side*2.96,top-1.97,2.04,.83,.11,.05);
    }
  }
}

function pantiles(m: Mesher, x: number, z: number, w: number, d: number, y: number, rise: number): void {
  gableRoof(m,x,z,w,d,y,rise,.28,true,tile,brick,pale,.13,Math.floor(w*1.75),'tile');
}

/** A tiled granary and a stone-lined channel outside the shared grain and worker lanes. */
function imperialFarm(m: Mesher, era: number, w: number, d: number): void {
  pad(m, w, d, COMMON.soil);
  grainFurrows(m, 'byzantines');
  patch(m, -6.85, 2.35, -2.42, 6.88, marble);
  const h = 2.31 + era * .15;
  wing(m, -4.65, 4.02, 3.24, 2.23, h, 3);
  pantiles(m, -4.65, 4.02, 3.24, 2.23, h + .24, 1.02);
  mast(m, -3.52, h + 1.18, 4.02, -1);
  for (const z of [5.76, 6.49]) hayBale(m, -3.29, z, .02);
  hayBale(m, -3.29, 6.09, -.04, false, .59);
  sack(m, -5.87, 5.86, .19);
  sack(m, -6.29, 6.31, -.24);
  for (const x of [6.26, 6.82]) m.set(ivory).block(x, PAD_Y, .23, .14, .33, 12.33);
  m.set(COMMON.water).block(6.54, PAD_Y, .23, .45, .21, 12.29);
  for (const z of [-5.94, -2.12, 2.14, 6.4]) m.set(brick).block(6.54, PAD_Y, z, .79, .45, .24);
  for (const x of [-6.45, 6.45]) cypress(m, x, -6.46, 2.75 + .16 * era);
  for (const [x, z, width, depth] of [[0, -6.71, 12.32, .25], [-6.66, -1.88, .25, 8.49], [1.99, 6.65, 8.56, .25]] as const) {
    m.set(marble).block(x, PAD_Y, z, width, .4, depth);
    m.set(tile).block(x, PAD_Y + .4, z, width + .06, .11, depth + .06);
  }
}

function cathedral(m: Mesher, era: number, floor: number): void {
  const h = 4.14+era*.18;
  wing(m,0,-.8,5.48,5.49,h,3);
  cupola(m,0,h+.21,-.8,2.57,floor===1 ? jade : floor===2 || era>1 ? gilt : lead,true);
  for (const side of sides) {
    const x = side*3;
    if (floor===2) {
      // Four chapels around the larger sanctuary, separate crosses on the skyline.
      for (const z of [-2.63,1.27]) {
        const top = z<0 ? 4.08 : 3.51;
        m.set(ivory).cyl(x,z,0,top,1.31,1.31,12);
        for (const y of [.46,top-.34]) m.set(brick).cyl(x,z,y,y+.18,1.37,1.37,12);
        cupola(m,x,top,z,1.31,jade,true);
        if (z>0) standard(m,x,top-.44,z+1.34,1.41,2.18);
      }
    } else {
      wing(m,x,-.83,1.94,4.26,3.09,1,false);
      if (floor===1) pantiles(m,x,-.83,1.94,4.26,3.33,1.2);
      else for (const z of [-2,.36]) cupola(m,x,3.31,z,.97,jade,true);
    }
    brazier(m,side*2.31,3.54,1.31);
  }
  porch(m,0,3.26,3.46,2.54,3);
  promenade(m,1.68,3.12,2.53);
}

// A gilded front-facing pediment, legible from a steep camera angle.
function pediment(m: Mesher, x: number, z: number, w: number, d: number, y: number, rise: number, glazed: boolean): void {
  gableRoof(m,x,z,w,d,y,rise,.3,false,glazed ? violet : tile,glazed ? plum : brick,glazed ? plum : crimson,.14,Math.ceil(d*1.9),'tile');
  for (const side of sides) {
    const face = z+side*(d/2+.31);
    for (const slope of sides) m.set(gilt).beam([x+slope*(w/2+.29),y-.08,face],[x,y+rise+.06,face],.16);
    m.set(gilt).cyl(x,face,y+rise+.02,y+rise+.35,.17,.07,7);
  }
}

function archives(m: Mesher, grand: boolean): void {
  const h = grand ? 4.62 : 3.48;
  wing(m,0,-1.23,4.3,5.1,h,3);
  pediment(m,0,-1.23,4.3,5.1,h+.24,grand ? 2.21 : 1.62,grand);
  // Recessed three-storey case of leather-bound volumes on the façade.
  m.set(timber).block(0,.25,1.58,3.7,h-.3,.55);
  inlay(m.set(recess),0,.39,1.86,3.38,h-.62);
  const books = [crimson,bronze,brick,glass,ivory,jade];
  for (let row=0;row<(grand ? 3 : 2);row++) {
    const y = .42+row*1.29;
    m.set(gilt).block(0,y,1.95,3.55,.14,.41);
    for (let i=0;i<10;i++) {
      const x = (i-4.5)*.32;
      m.set(books[(i+row*2)%books.length]!).block(x,y+.14,1.96,.29,.83+(i%3)*.09,.23);
      inlay(m.set(gilt),x,y+.38,2.08,.26,.08);
    }
  }
  for (const side of sides) {
    const x = side*3.21;
    wing(m,x,-.71,1.86,4.08,2.72,1,false);
    pediment(m,x,-.71,1.86,4.08,2.96,.81,grand);
    if (grand) standard(m,x,2.67,1.56,1.16,1.77);
  }
}

function academyHall(m: Mesher, grand: boolean): void {
  wing(m,0,-2.23,8.2,4.29,3.32,5);
  if (grand) {
    m.set(plum).frustum(0,-2.23,3.56,4.28,8.69,4.78,7.44,3.56);
    cupola(m,0,4.26,-2.27,1.86,gilt);
    for (const side of sides) {
      const x = 3.51*side;
      wing(m,x,.49,1.91,2.14,3.67,1,false);
      cupola(m,x,3.9,.49,.97,gilt);
      standard(m,x,3.52,1.77,1.16,2.21);
    }
  } else pantiles(m,0,-2.23,8.2,4.29,3.56,1.34);
  const width = grand ? 4.24 : 6.33;
  for (let i=0;i<6;i++) {
    const x = width*(i/5-.5);
    m.set(ivory).cyl(x,1.26,.1,3.21,.24,.18,8);
    for (const y of [.1,3.14]) m.set(gilt).cyl(x,1.26,y,y+.22,.32,.33,8);
  }
  m.set(pale).block(0,3.34,.58,width+.7,.25,2.01);
  pediment(m,0,.58,width+.7,2.01,3.59,1.41,grand);
  if (grand) {
    // Open codex on the portico.
    for (const side of sides) {
      m.set(gilt).block(.61*side,3.21,1.94,1.22,1.22,.13);
      m.set(pale).block(.54*side,3.35,2.02,1,.99,.08);
      for (let j=0;j<3;j++) inlay(m.set(brick),.54*side,3.55+.25*j,2.07,.64,.07);
    }
  }
}

function college(m: Mesher, academy: boolean, era: number, floor: number): void {
  if (floor) {
    if (academy) academyHall(m,floor===2);
    else archives(m,floor===2);
  } else {
    const h = 3 + era*.21;
    wing(m,0,-1.99,academy?7.94:7.43,3.65,h,5);
    pantiles(m,0,-1.99,academy?7.94:7.43,3.65,h+.24,1.04);
    porch(m,0,1.17,5.7,2.34,5);
    for (const side of sides) {
      if (academy || side===-1) {
        const x=side*(academy?3.47:3.11);
        wing(m,x,1.41,1.93,3.64,h+.2,1,false);
        cupola(m,x,h+.42,1.54,1.06,academy?jade:lead);
      }
    }
  }
  for (const side of sides) cypress(m,side*(academy?2.98:2.21),3.85,2.32);
  if (academy) {
    m.set(ivory).cyl(0,2.94,.08,.95,.93,.62,12);
    m.set(brick).cyl(0,2.94,.95,1.1,.75,.75,12);
    // Three intersecting hoops, including an oblique ecliptic band.
    turnHoops(m, 2.94, () => {
      for(let j=0;j<3;j++) {
        const ring=(k:number):P3=>{
          const a=k*Math.PI/8, x=.86*Math.cos(a), z=.86*Math.sin(a);
          return j===2 ? [x,2.01+z*.46,2.94+z*.89] :
            [j===0?x:0,2.01+z,2.94+(j===0?0:x)];
        };
        for(let i=0;i<16;i++) m.set(gilt).beam(ring(i),ring(i+1),.07);
      }
    });
    m.set(jade).dome(0,2.94,1.87,.29,.46,8,4);
    m.set(bronze).cyl(0,2.94,1.06,2.37,.05,.05,6);
  } else {
    // Reading court with a stone lectern and painted manuscript.
    m.set(ivory).block(0,.1,2.8,1.1,.96,.72);
    m.set(timber).block(0,1.06,2.8,1.75,.13,.98);
    for (const side of sides) m.set(pale).block(side*.4,1.19,2.8,.77,.09,.87);
    for (let i=0;i<4;i++) m.set(brick).block(-.4,1.28,2.55+.13*i,.55,.02,.04);
    brazier(m,3.17,2.48,1.43);
  }
  if (!floor) mast(m,1.83,2.65,1.41);
  else if (academy) mast(m,-3.89,3.2,-.43,1);
  else mast(m,-3.21,3.72,-.38,1);
}

function pavilion(m: Mesher, x: number, z: number, w: number, d: number, top: number): void {
  wing(m,x,z,w,d,top,1,false);
  m.set(tile).frustum(x,z,top+.24,top+1.27,w+.5,d+.5,.36,.36);
  for (const sx of sides) for (const sz of sides) {
    m.set(brick).beam([x+sx*(w/2+.24),top+.27,z+sz*(d/2+.24)],[x+sx*.15,top+1.28,z+sz*.15],.11);
  }
  m.set(gilt).cyl(x,z,top+1.24,top+1.71,.21,.08,7);
}

function residence(m: Mesher): void {
  wing(m,0,-.94,4.08,1.39,3.09,3);
  pantiles(m,0,-.94,4.08,1.39,3.33,.82);
  for (const side of sides) {
    const x = side*1.48, h = side<0 ? 4.37 : 3.62;
    pavilion(m,x,.57,1.37,1.99,h);
    standard(m,x,h-.42,1.77,.87,1.52);
    m.set(bronze).block(side*.59,.1,.54,.12,1.84,.12);
  }
  m.set(tile).block(0,1.9,.18,1.71,.17,1.25);
  flutter(m,-.58,1.93,.84,1.11,.7);
  cypress(m,-.46,1.47,1.81);
  m.set(ivory).block(1.62,3.36,-1.2,.44,1.42,.41);
  m.set(brick).block(1.62,4.77,-1.2,.54,.16,.52);
  m.vent(1.62,4.93,-1.2);
}

function arsenal(m: Mesher): void {
  wing(m,0,-2.46,4.32,2.36,4.77,3);
  cupola(m,0,4.98,-2.33,1.55,gilt);
  for (const side of sides) {
    const x = 3.12*side;
    pavilion(m,x,-2.42,1.93,2.35,3.92);
    standard(m,x,3.83,-1.01,1.21,1.96);
  }
  // Crossed blades on the apron over the working smith's hearth.
  standard(m,0,4.96,-1.04,2.45,1.49,false);
  for (const side of sides) {
    const z = -.81+side*.11;
    m.set(gilt).beam([1.01*side,3.27,z],[.53*side,3.7,z],.14);
    m.set(gilt).beam([.48*side,3.41,z],[.88*side,3.78,z],.13);
    m.set(pale).beam([.64*side,3.62,z],[-.91*side,4.76,z],.2);
  }
}

function keep(m: Mesher, x: number, z: number, h: number, r: number): void {
  m.set(ivory).cyl(x,z,0,h,r,r,12);
  for (const y of [.42,h-2.13]) m.set(brick).cyl(x,z,y,y+.31,r+.06,r+.06,12);
  m.set(marble).cyl(x,z,h-.41,h,r,r+.3,12);
  m.set(pale).cyl(x,z,h,h+.31,r+.3,r+.3,12);
  for (let i=0;i<8;i++) {
    m.push().move(x,0,z).turn(i*Math.PI/4);
    m.set(ivory).block(0,h+.3,r+.05,r*.43,.69,.41);
    inlay(m.set(recess),0,h-1.62,r+.01,.17,.84);
    m.pop();
  }
  mast(m,x,h+.31,z,x>0 ? -1 : 1);
}

function garrison(m: Mesher, s: Style): void {
  m.body(-4.61,-3.56,4.61,1.17,4.15);
  m.set(ivory).block(0,0,-1.99,9.19,3.39,2.44);
  for (const side of sides) {
    m.set(ivory).block(side*3.73,0,-.19,1.51,3.27,5.02);
    m.set(marble).block(side*3.73,3.26,-.19,1.74,.26,5.34);
    for (let i=0;i<4;i++) m.set(pale).block(side*4.29,3.51,-2.67+i*.93,.51,.57,.45);
    keep(m,side*3.71,2.04,4.51,1.36);
    dummy(m,s,1.91*side,2.91,.33*side);
    for (let i=0;i<2;i++) m.set(pale).block(side*(2.22+i*.88),3.38,-2.93,.46,.57,.46);
  }
  keep(m,0,-2.06,5.82,2.01);
  m.push().move(0,0,-.02);
  arch(m,0,.08,1.38,2.79,true);
  standard(m,0,5.51,.2,2.24,2.09);
  m.pop();
  promenade(m,1.88,1.94,4.16);
  weaponRack(m,s,-2.24,.54,1.68,.16);
}

function foundry(m: Mesher, s: Style): void {
  // Soot-dark kiln with a flared, open smokestack beside the tiled casting hall.
  m.body(-5.08,-4.14,4.64,-.58,4.21);
  m.set(lead).block(0,0,-2.21,9.84,3.42,3.56);
  for (const y of [.35,2.94]) m.set(brick).block(0,y,-2.21,10,.2,3.71);
  pantiles(m,0,-2.21,9.84,3.56,3.42,1.21);
  m.set(lead).block(-1.22,0,-1.87,4.41,4.6,4.33);
  pediment(m,-1.22,-1.87,4.41,4.33,4.6,1.46,false);
  m.push().move(-1.22,0,.31);
  arch(m,0,.08,1.89,3.79,true);
  m.set(recess).block(0,.08,.18,2.84,1.86,.19);
  m.set(bronze).block(0,.1,.48,3.3,.37,.84);
  for (const dx of [-.81,0,.81]) flame(m,dx,.47,.59,dx ? 1.61 : 2.39);
  m.pop();
  for (const x of [-4.34,3.61]) {
    const h = x<0 ? 6.27 : 7.73, r = x<0 ? .77 : 1.12;
    m.set(lead).cyl(x,-2,3.36,h,r*1.47,r,10);
    for (const y of [h-1.39,h-.3]) m.set(bronze).cyl(x,-2,y,y+.31,r+.19,r+.19,10);
    m.set(COMMON.charred).cyl(x,-2,h,h+.04,r*.86,r*.86,10);
    m.vent(x,h,-2);
  }
  // Bronze-banded bombard on its wheeled carriage, angled out of the yard.
  m.push().move(2.74,0,2.36).turn(-.58);
  m.set(timber).block(0,.57,0,1.46,.91,2.65);
  for (const side of sides) {
    m.set(bronze).block(side*.61,1.4,0,.27,.53,2.19);
    for (const z of [-.8,.8]) wheel(m,s,side*.82,z,.68,0);
  }
  m.set(lead).rod([0,1.89,-1.41],[0,2.29,2.19],.62,12);
  for (const z of [-1.31,.08,1.88]) m.set(gilt).rod([0,2.05+z/9,z],[0,2.08+z/9,z+.29],.69,12);
  m.set(COMMON.charred).rod([0,2.29,2.18],[0,2.3,2.21],.46,12);
  m.pop();
  for (const x of [-4.27,-3.39]) for (const z of [2.29,3.17]) {
    m.set(lead).cyl(x,z,PAD_Y,.51,.25,.47,8);
    m.dome(x,z,.51,.47,.48,8,4);
  }
  m.set(lead).dome(-3.83,2.73,.83,.48,.76,8,4);
  mast(m,-1.22,6.03,-.44);
}

export function imperialDistrict(m: Mesher,s: Style,type: BuildingTypeId,w: number,d: number,floor: number): void {
  if (type === 'farm') return imperialFarm(m, s.era, w, d);
  const grand = floor===2;
  // Keep the smith, bellows and anvil aligned with their work animations.
  if (type === 'forge') {
    if (grand) return forge(m,s,w,d,arsenal);
    forge(m,s,w,d);
    wing(m,2.96,-2.18,1.83,2.55,3.63,1,false);
    cupola(m,2.96,3.85,-2.18,1.06,lead);
    for (let i=0;i<7;i++) m.set(i%2 ? gilt : purple).block(-3.55+i*.73,2.07,-.27,.58,.45,.09);
    mast(m,1.36,2.89,-.58,-1);
    return;
  }
  pad(m,w,d,marble);
  const era=s.era;
  switch(type) {
    case 'temple': cathedral(m,era,floor); break;
    case 'library':
    case 'university': college(m,type==='university',era,floor); break;
    case 'house': {
      if (grand) return residence(m);
      const h = 2.74 + .21*era;
      wing(m,0,-.44,4.11,2.49,h,3);
      pantiles(m,0,-.44,4.11,2.49,h+.24,1.14);
      m.set(brick).block(0,h-1.45,1.16,3.69,.15,.86);
      for(const x of [-1.71,-.56,.56,1.71]) m.set(ivory).cyl(x,1.47,.08,h-1.44,.096,.086,6);
      for(let i=0;i<10;i++) m.set(bronze).block(-1.66+i*.37,h-1.34,1.51,.055,.49,.065);
      m.set(ivory).block(0,h-.86,1.52,3.58,.091,.13);
      m.set(brick).block(-1.29,h+.46,-.7,.49,1.23,.49);
      m.set(ivory).block(-1.29,h+1.63,-.7,.64,.18,.63);
      m.vent(-1.29,h+1.81,-.7);
      flutter(m,-1.64,h-.85,1.61,.85,.55);
      break;
    }
    case 'market': {
      wing(m,0,-2.58,8.46,3.45,3.3,5);
      if (grand) cupola(m,0,3.51,-2.5,2.13,gilt);
      else if (floor) pantiles(m,0,-2.58,8.46,3.45,3.54,1.3);
      for(const side of sides) {
        if (!floor) cupola(m,side*2.84,3.51,-2.58,1.3,jade);
        else if (grand) pantiles(m,side*3.26,-2.58,1.67,3.45,3.54,1.07);
        stall(m,s,side*2.78,2.26,3.24,2.32,-.13*side,[gilt,crimson,ivory,leaf],grand ? [violet,plum] : floor ? [crimson,pale] : undefined);
        mast(m,side*4.22,.34,-.16,-side);
      }
      // Bolts of silk hanging from the awning, with a brass hem.
      porch(m,0,.41,6.9,2.37,5);
      for(let i=0;i<6;i++){
        const x=(i<3?-3.18:1.3)+(i%3)*.92;
        m.set([purple,gilt,jade][i%3]!).block(x,1.32,.73,.75,1.05,.09);
        m.set(gilt).block(x,1.37,.79,.75,.07,.06);
      }
      promenade(m,1.6,1.95,5.52);
      break;
    }
    case 'barracks':
    case 'stable':
    case 'siege_works': {
      const barracks=type==='barracks', yard=type==='siege_works';
      if (grand && barracks) return garrison(m,s);
      if (grand && yard) return foundry(m,s);
      const top=2.62+era*.25;
      const len=w-1.62;
      if (grand) {
        for (const side of sides) {
          const x = side*2.78;
          wing(m,x,-1.51,4.97,4.91,top,3);
          pediment(m,x,-1.51,4.97,4.91,top+.24,1.94,true);
          standard(m,x,top+1.51,1.16,1.31,1.43);
        }
      } else {
        wing(m,0,-2.04,len,3.29,top,5);
        pantiles(m,0,-2.04,len,3.29,top+.23,1.01);
      }
      if (barracks) {
        for (const side of sides) {
          const x=4.03*side;
          wing(m,x,.36,1.86,2.07,top+.52,1,false);
          for(let k=-1;k<=1;k++) m.set(ivory).block(x+.7*k,top+.75,1.26,.36,.54,.36);
          dummy(m,s,2.52*side,2.83,.3*side);
          mast(m,x,top+.73,.23,-side);
        }
        promenade(m,1.7,1.89,4.1);
        weaponRack(m,s,-4.14,2.83,2.1,1.15);
        brazier(m,4.43,3.44,1.6);
      } else if (yard) {
        crane(m,s,2.45,1.44,4.7,.52);
        for (let i=0;i<3;i++) wheel(m,s,-3.6+i*.72,1.93,.93,1.57);
        crate(m,s,1.45,.08,3.46,1.28,.22);
        barrel(m,s,-4.67,3.53);
        brazier(m,-4.78,.28,1.42);
        mast(m,-4.4,top+.61,-1.79);
      } else {
        if (!grand) porch(m,0,.93,len-.42,2.67,5);
        for(const side of sides) {
          trough(m,s,side*3.17,3.74,2.52,0);
          paddockHorse(m,side);
          for (const x of [1.47,4.31]) m.set(timber).block(side*x,.08,1.5,.16,1.19,.16);
          m.set(timber).block(side*2.89,1.19,1.5,2.96,.14,.17);
          hayBale(m,5*side,2.83,side*.11);
          mast(m,4.87*side,grand ? top+.42 : 2.92,grand ? .62 : 1.13,-side);
        }
      }
      break;
    }
  }
}
